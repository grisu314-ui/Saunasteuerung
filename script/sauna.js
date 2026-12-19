// ===== Saunasteuerung Shelly Plus 1 + Sensor-Add-on =====
// Relais switch:0  = Saunaofen (schaltet die Spule des Betriebsschuetzes K1)
// input:101        = Taster digital (Ein/Aus umschalten)
// input:100        = Taster analog (nur Aus)
// Ausfuehrliche Erklaerung: docs/skript-erklaerung.md

// ---------- EINSTELLUNGEN ----------
let CFG = {
  CEIL_ID: 101,          // Sensor Decke (Uebertemperatur)
  HEAD_ID: 102,          // Sensor Kopfhoehe (Regelung)
  BENCH_ID: 100,         // Sensor Sitzbank (nur Anzeige)

  CEIL_MAX: 110,         // Decke: Heizpause ab diesem Wert (C)
  CEIL_HYST: 2,          // Decke: wieder heizen bei CEIL_MAX - CEIL_HYST
  HEAD_SET: 80,          // Kopfhoehe: Solltemperatur (C)
  HEAD_HYST: 2,          // Kopfhoehe: wieder heizen bei HEAD_SET - HEAD_HYST
  BENCH_READY: 60,       // Sitzbank: Meldung "Sauna bereit" ab (C)

  SESSION_MAX_MIN: 90,   // max. Dauer einer Saunasitzung gesamt (min)
  PLAUS_MIN: 15,         // Plausibilitaet: nach x min Dauerheizen ...
  PLAUS_RISE: 10,        // ... muss die Decke um mind. y K gestiegen sein, sonst AUS
  TEMP_MIN_VALID: -20,   // Messwerte ausserhalb gelten als Sensorfehler
  TEMP_MAX_VALID: 124,   // DS18B20 misst max. 125 C

  POLL_MS: 2000,         // Regelintervall (ms)
  BTN_LOCK_MS: 800,      // Entprellung / Sperrzeit nach Tasterdruck (ms)
  ANALOG_PRESS: 20,      // Analogtaster gilt als gedrueckt unter x %
  ANALOG_RELEASE: 80,    // ... und als losgelassen ueber x %

  READY_URL: ""          // optional: URL, die bei "Sauna bereit" aufgerufen wird (z.B. ntfy.sh)
};
// ---------- ENDE EINSTELLUNGEN ----------

// ---------- ZUSTAND (Variablen, die sich zur Laufzeit aendern) ----------
let session = false, sessionStart = 0;          // laeuft gerade eine Saunasitzung? seit wann?
let ceilPause = false, headPause = false;       // Heizpause wegen Decke bzw. Kopfhoehe aktiv?
let relayOn = false;                            // letzter bekannter Zustand des Relais
let expectOut = null, expectUntil = 0;          // Merker: "das Skript hat selbst geschaltet"
let lastBtn = 0, analogArmed = true;            // Entprellung der Taster
let readySent = false;                          // "Sauna bereit" schon gemeldet?
let plausT0 = null, plausDone = false;          // Plausibilitaetspruefung: Startwert, erledigt?

// Zeit seit Start des Shelly in ms. Fuer alle Zeitmessungen, braucht kein Internet.
function now() { return Shelly.getUptimeMs(); }

// Liest einen Temperaturfuehler. Gibt die Temperatur zurueck
// oder null, wenn der Fuehler fehlt oder einen unplausiblen Wert liefert.
function readT(id) {
  let s = Shelly.getComponentStatus("temperature", id);
  if (!s || typeof s.tC !== "number") return null;
  if (s.tC < CFG.TEMP_MIN_VALID || s.tC > CFG.TEMP_MAX_VALID) return null;
  return s.tC;
}

// Schaltet das Relais. Merkt sich vorher, dass DAS SKRIPT geschaltet hat,
// damit der Status-Handler unten die eigene Schaltung nicht mit einer
// Schaltung aus der App verwechselt.
function setRelay(on) {
  if (relayOn === on) return;          // schon im gewuenschten Zustand -> nichts tun
  expectOut = on;                      // erwartetes Ergebnis ...
  expectUntil = now() + 3000;          // ... innerhalb der naechsten 3 s
  relayOn = on;
  Shelly.call("Switch.Set", { id: 0, on: on });
}

// Startet eine Saunasitzung und setzt alle Merker zurueck.
function startSession(reason) {
  session = true;
  sessionStart = now();
  ceilPause = false; headPause = false;
  readySent = false;
  plausT0 = readT(CFG.CEIL_ID);        // Deckentemperatur zu Beginn merken
  plausDone = false;
  print("Sauna START: " + reason);
  control();                           // sofort regeln, nicht erst in 2 s
}

// Beendet die Sitzung und schaltet den Ofen aus.
function stopSession(reason) {
  if (session) print("Sauna STOP: " + reason);
  session = false;
  setRelay(false);
}

// Die eigentliche Regelung. Laeuft alle POLL_MS (2 s).
function control() {
  // Keine Sitzung: Relais muss aus sein.
  if (!session) {
    if (relayOn && now() > expectUntil) setRelay(false);
    return;
  }

  // 1. Fuehler lesen. Fehlt Decke oder Kopfhoehe -> sofort aus.
  let c = readT(CFG.CEIL_ID), h = readT(CFG.HEAD_ID), b = readT(CFG.BENCH_ID);
  if (c === null) { stopSession("Sensorfehler Decke"); return; }
  if (h === null) { stopSession("Sensorfehler Kopfhoehe"); return; }

  // 2. Maximale Sitzungsdauer.
  if (now() - sessionStart >= CFG.SESSION_MAX_MIN * 60000) { stopSession("Maximaldauer erreicht"); return; }

  // 3. Plausibilitaet: heizt der Ofen, muss es oben waermer werden (Sensor abgefallen?).
  //    Nur einmal, in der ersten Aufheizphase.
  if (!plausDone) {
    if (ceilPause || headPause) plausDone = true;      // erste Pause erreicht -> Pruefung unnoetig
    else if (now() - sessionStart >= CFG.PLAUS_MIN * 60000) {
      plausDone = true;
      if (plausT0 === null || c - plausT0 < CFG.PLAUS_RISE) {
        stopSession("Plausibilitaet: Decke steigt nicht"); return;
      }
    }
  }

  // 4. Zweipunktregelung mit Hysterese (Pause ab Grenze, wieder heizen ab Grenze - Hysterese).
  if (c >= CFG.CEIL_MAX) ceilPause = true;
  else if (c <= CFG.CEIL_MAX - CFG.CEIL_HYST) ceilPause = false;
  if (h >= CFG.HEAD_SET) headPause = true;
  else if (h <= CFG.HEAD_SET - CFG.HEAD_HYST) headPause = false;

  // 5. Heizen nur, wenn keine der beiden Pausen aktiv ist.
  setRelay(!(ceilPause || headPause));

  // 6. Meldung "Sauna bereit", einmal pro Sitzung.
  if (!readySent && b !== null && b >= CFG.BENCH_READY) {
    readySent = true;
    print("Sauna bereit: Sitzbank " + b + " C");
    if (CFG.READY_URL !== "") Shelly.call("HTTP.GET", { url: CFG.READY_URL });
  }
}

// Status-Handler: wird bei jeder Zustandsaenderung des Shelly aufgerufen.
// a) Relais wurde geschaltet: vom Skript selbst (ignorieren) oder von aussen
//    (App, Firmware-Timer, Uebertemperatur-Aktion) -> Sitzung starten/beenden.
// b) Analogeingang hat sich geaendert -> Analogtaster auswerten.
Shelly.addStatusHandler(function (ev) {
  if (ev.component === "switch:0" && typeof ev.delta.output === "boolean") {
    let out = ev.delta.output;
    relayOn = out;
    if (expectOut === out && now() < expectUntil) { expectOut = null; return; } // eigene Schaltung
    if (out && !session) startSession("App/extern ein");
    else if (session) stopSession("extern geschaltet (" + ev.delta.source + ")");
    return;
  }
  if (ev.component === "input:100" && typeof ev.delta.percent === "number") {
    let p = ev.delta.percent;
    // Gedrueckt = Wert faellt unter ANALOG_PRESS. Danach erst wieder scharf,
    // wenn er ueber ANALOG_RELEASE steigt (verhindert Mehrfachausloesung).
    if (analogArmed && p < CFG.ANALOG_PRESS) {
      analogArmed = false;
      let t = now();
      if (t - lastBtn >= CFG.BTN_LOCK_MS) { lastBtn = t; stopSession("Taster analog"); }
    } else if (!analogArmed && p > CFG.ANALOG_RELEASE) {
      analogArmed = true;
    }
  }
});

// Event-Handler: Digitaltaster. Jeder Druck schaltet die Sitzung um.
// Druecke innerhalb von BTN_LOCK_MS nach dem letzten werden ignoriert (Entprellung).
Shelly.addEventHandler(function (ev) {
  if (ev.component === "input:101" && ev.info && ev.info.event === "btn_down") {
    let t = now();
    if (t - lastBtn < CFG.BTN_LOCK_MS) return;
    lastBtn = t;
    if (session) stopSession("Taster digital");
    else startSession("Taster digital");
  }
});

// ---------- START ----------
// Relais beim Skriptstart sicher ausschalten, dann Regelung alle 2 s starten.
let sw = Shelly.getComponentStatus("switch", 0);
relayOn = sw ? sw.output : false;
setRelay(false);
Timer.set(CFG.POLL_MS, true, control);
print("Saunasteuerung gestartet");
