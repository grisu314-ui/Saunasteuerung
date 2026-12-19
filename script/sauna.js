// ===== Saunasteuerung Shelly Plus1 + Sensor-Add-on =====
// Relais switch:0 = Saunaofen
// input:101 = Taster digital (Ein/Aus), input:100 = Taster analog (nur Aus)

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

let session = false, sessionStart = 0;
let ceilPause = false, headPause = false;
let relayOn = false, expectOut = null, expectUntil = 0;
let lastBtn = 0, analogArmed = true, readySent = false;
let plausT0 = null, plausDone = false;

function now() { return Shelly.getUptimeMs(); }

function readT(id) {
  let s = Shelly.getComponentStatus("temperature", id);
  if (!s || typeof s.tC !== "number") return null;
  if (s.tC < CFG.TEMP_MIN_VALID || s.tC > CFG.TEMP_MAX_VALID) return null;
  return s.tC;
}

function setRelay(on) {
  if (relayOn === on) return;
  expectOut = on;
  expectUntil = now() + 3000;
  relayOn = on;
  Shelly.call("Switch.Set", { id: 0, on: on });
}

function startSession(reason) {
  session = true;
  sessionStart = now();
  ceilPause = false; headPause = false;
  readySent = false;
  plausT0 = readT(CFG.CEIL_ID);
  plausDone = false;
  print("Sauna START: " + reason);
  control();
}

function stopSession(reason) {
  if (session) print("Sauna STOP: " + reason);
  session = false;
  setRelay(false);
}

function control() {
  if (!session) {
    if (relayOn && now() > expectUntil) setRelay(false); // Relais ohne Sitzung -> aus
    return;
  }
  let c = readT(CFG.CEIL_ID), h = readT(CFG.HEAD_ID), b = readT(CFG.BENCH_ID);
  if (c === null) { stopSession("Sensorfehler Decke"); return; }
  if (h === null) { stopSession("Sensorfehler Kopfhoehe"); return; }
  if (now() - sessionStart >= CFG.SESSION_MAX_MIN * 60000) { stopSession("Maximaldauer erreicht"); return; }

  // Plausibilitaet: heizt der Ofen, muss es oben waermer werden (Sensor abgefallen?)
  if (!plausDone) {
    if (ceilPause || headPause) plausDone = true;
    else if (now() - sessionStart >= CFG.PLAUS_MIN * 60000) {
      plausDone = true;
      if (plausT0 === null || c - plausT0 < CFG.PLAUS_RISE) {
        stopSession("Plausibilitaet: Decke steigt nicht"); return;
      }
    }
  }

  if (c >= CFG.CEIL_MAX) ceilPause = true;
  else if (c <= CFG.CEIL_MAX - CFG.CEIL_HYST) ceilPause = false;
  if (h >= CFG.HEAD_SET) headPause = true;
  else if (h <= CFG.HEAD_SET - CFG.HEAD_HYST) headPause = false;

  setRelay(!(ceilPause || headPause));

  if (!readySent && b !== null && b >= CFG.BENCH_READY) {
    readySent = true;
    print("Sauna bereit: Sitzbank " + b + " C");
    if (CFG.READY_URL !== "") Shelly.call("HTTP.GET", { url: CFG.READY_URL });
  }
}

// Relais extern geschaltet (App, Firmware-Timer, Uebertemp-Aktion)
// und Analogtaster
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
    if (analogArmed && p < CFG.ANALOG_PRESS) {
      analogArmed = false;
      let t = now();
      if (t - lastBtn >= CFG.BTN_LOCK_MS) { lastBtn = t; stopSession("Taster analog"); }
    } else if (!analogArmed && p > CFG.ANALOG_RELEASE) {
      analogArmed = true;
    }
  }
});

// Digitaltaster: Ein/Aus umschalten
Shelly.addEventHandler(function (ev) {
  if (ev.component === "input:101" && ev.info && ev.info.event === "btn_down") {
    let t = now();
    if (t - lastBtn < CFG.BTN_LOCK_MS) return;
    lastBtn = t;
    if (session) stopSession("Taster digital");
    else startSession("Taster digital");
  }
});

// Start: Relais sicher aus
let sw = Shelly.getComponentStatus("switch", 0);
relayOn = sw ? sw.output : false;
setRelay(false);
Timer.set(CFG.POLL_MS, true, control);
print("Saunasteuerung gestartet");
