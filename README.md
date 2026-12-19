# Saunasteuerung mit Shelly Plus 1 + Plus Add-on

Günstige, selbst gebaute Saunasteuerung auf Basis eines **Shelly Plus 1** mit **Shelly Plus Add-on**.
Drei DS18B20-Temperaturfühler, zwei Taster, ein Skript auf dem Shelly – keine Cloud, kein Server nötig.
Bedienung per Taster in der Kabine oder über die Shelly-App.

> [!WARNING]
> **Ein Saunaofen ist ein Starkstromverbraucher mit Brandgefahr.**
> Anschluss und Änderungen am Lastkreis dürfen nur von einer Elektrofachkraft ausgeführt werden
> (Ofen-Herstellerangaben, DIN VDE 0100-703 „Räume mit Saunaheizungen“).
> Ein **hardwareseitiger Sicherheitstemperaturbegrenzer (STB)** ist Pflicht. Die Software-Abschaltungen
> in diesem Projekt sind eine zusätzliche Ebene, **kein Ersatz** für den STB. Nutzung auf eigene Verantwortung.

![Schaltplan](docs/schaltplan.svg)

## Funktionen

- **Schnellstmögliches Aufheizen:** Der Ofen läuft durchgehend, bis eine Grenze erreicht ist.
- **Regelung auf Kopfhöhe:** Pause ab 80 °C, wieder heizen ab 78 °C.
- **Deckenbegrenzung:** Der Fühler 2 cm unter der Decke über dem Ofen erzwingt eine Pause ab 110 °C und gibt ab 108 °C wieder frei.
- **Sitzbank-Fühler:** Er wird nur angezeigt. Ab 60 °C meldet das Skript „Sauna bereit“, optional als Push über eine URL (z. B. ntfy).
- **Bedienung:**
  - **Ein:** Digitaltaster oder Ein-Knopf in der Shelly-App.
  - **Aus:** Digitaltaster (zweiter Druck), Analogtaster oder Aus-Knopf in der App.
- **Entprellung:** 800 ms Sperrzeit nach jedem Tastendruck. Der Analogtaster schaltet erst unter 20 % und wird erst über 80 % wieder scharf.
- **Alle Grenzwerte und Hysteresen** stehen oben im Skript im Block `CFG`.

## Sicherheitskonzept (mehrere Ebenen)

| Ebene | Wo | Auslöser | Wirkung |
|---|---|---|---|
| 1 – STB (Hardware) | Fühlergehäuse an der Decke über dem Ofen | ca. 139 °C (übliche Thermosicherung handelsüblicher Saunasteuerungen) | K2 fällt ab, der Ofen ist allpolig stromlos, auch bei verschweißtem K1 oder abgestürztem Shelly |
| 2 – Firmware-Aktion | Shelly-Webhook, unabhängig vom Skript | Deckenfühler > 115 °C | Relais aus |
| 3 – Firmware-Timer | Relais-Einstellung `auto_off` | 90 min nach jedem Einschalten | Relais aus |
| 4 – Skript | `script/sauna.js` | Decke ≥ 110 °C, Sensorfehler, Plausibilitätsprüfung, 90 min Gesamtdauer | Pause bzw. Sitzung beenden |

Details zum Skript:

- **Sensorfehler:** Liefern Decken- oder Kopfhöhen-Fühler keinen gültigen Wert (außerhalb −20…124 °C), wird sofort ausgeschaltet.
- **Plausibilitätsprüfung:** Heizt der Ofen seit Sitzungsstart 15 min ohne Pause und die Decke ist um weniger als 10 K wärmer geworden, wird ausgeschaltet. So fällt ein abgefallener Fühler auf. Die Prüfung läuft nur einmal in der ersten Aufheizphase. Die Haltephase berührt sie nicht.
- **Gesamtdauer:** Der Firmware-Timer startet bei jedem Wiedereinschalten neu und begrenzt damit nur eine einzelne Heizphase. Die Sitzung als Ganzes begrenzt deshalb das Skript auf 90 min.
- **Externe Abschaltungen beenden die Sitzung:** Firmware-Timer und Übertemperatur-Aktion setzen die Sitzung auf aus. Der Ofen heizt danach nicht von selbst wieder an.
- **Nach Neustart oder Stromausfall** ist der Ofen immer aus.

## Hardware

| Pos. | Teil | Hinweis |
|---|---|---|
| A1 | Shelly Plus 1 | Potentialfreies Relais schaltet nur die Spule von K1 |
| A2 | Shelly Plus Add-on | Galvanisch getrennte Sensorschnittstelle, steckt auf dem Plus 1 |
| B1–B3 | 3 × DS18B20 | 1-Wire, parallel am Add-on. Messbereich bis 125 °C, Leitung hitzebeständig (Silikon) |
| S1 | Taster (Schließer) | Digitaleingang, Ein/Aus |
| S2 | Taster (Schließer) | Analogeingang gegen GND, interner Pull-up über `VREF+R1 OUT` |
| K1 | Schütz 3-polig | Betriebsschütz, AC-1 passend zur Ofenleistung |
| K2 | Schütz 3-polig | Sicherheitsschütz, wird über den STB gehalten |
| STB | Ofenfühler mit Thermosicherung (ca. 139 °C) | Nicht selbstrückstellend, Montage an der Decke über dem Ofen |
| F1, F2, Q1 | LS 3-pol., LS B6 (Steuerkreis), FI | Nach Ofenleistung und Herstellerangaben |
| S0 | Not-Aus (optional) | Öffner in der Sicherheitskette von K2 |

### Fühlerpositionen

| Komponente | Position | Aufgabe |
|---|---|---|
| `temperature:100` | Sitzbank | Anzeige, Meldung „Sauna bereit“ |
| `temperature:102` | Kopfhöhe, Kabinenmitte | Regelung (Solltemperatur) |
| `temperature:101` | 2 cm unter der Decke an der Wand über dem Ofen | Übertemperatur (Skript 110 °C, Firmware 115 °C) |

Die Komponentennummern vergibt der Shelly beim Anlegen. Welcher Fühler welcher ist, findest du heraus, indem du einen Fühler mit der Hand anwärmst.

Verdrahtung siehe [Schaltplan](docs/schaltplan.svg). Die Ofenlast läuft über **zwei Schütze in Reihe**: K1 regelt, K2 hält die Sicherheitskette.
Der **SW-Eingang des Plus 1 liegt auf Netzpotential**. Dort darf kein Taster angeschlossen werden. Die Taster gehören an das galvanisch getrennte Add-on.

## Bedienung

| Aktion | Wirkung |
|---|---|
| Digitaltaster drücken | Sitzung startet, bei erneutem Druck endet sie |
| Analogtaster drücken | Sitzung endet (nur Aus) |
| App: Ein | Sitzung startet |
| App: Aus | Sitzung endet |
| App: Ein während einer Heizpause | Sitzung endet, siehe unten |

**Eigenheit in der App:** In einer Heizpause ist das Relais aus, und die App zeigt „aus“. Ein Tippen auf den Knopf wird dann als Eingriff von außen gewertet und beendet die Sitzung. Das ist absichtlich so, sonst ließe sich eine Sitzung während einer Pause über die App nicht beenden.

Das Skript schreibt Start, Stopp mit Grund und „Sauna bereit“ in die Konsole: Weboberfläche → Scripts → Sauna.

## Einstellungen (Anfang von `script/sauna.js`)

| Parameter | Standard | Bedeutung |
|---|---|---|
| `CEIL_MAX` / `CEIL_HYST` | 110 / 2 | Decke: Pause ab 110 °C, wieder heizen ab 108 °C |
| `HEAD_SET` / `HEAD_HYST` | 80 / 2 | Kopfhöhe: Pause ab 80 °C, wieder heizen ab 78 °C |
| `BENCH_READY` | 60 | Meldung „Sauna bereit“ ab Sitzbank-Temperatur |
| `SESSION_MAX_MIN` | 90 | Maximale Gesamtdauer einer Sitzung |
| `PLAUS_MIN` / `PLAUS_RISE` | 15 / 10 | Nach 15 min Dauerheizen muss die Decke um mindestens 10 K gestiegen sein |
| `TEMP_MIN_VALID` / `TEMP_MAX_VALID` | −20 / 124 | Werte außerhalb gelten als Sensorfehler |
| `BTN_LOCK_MS` | 800 | Sperrzeit nach einem Tastendruck |
| `ANALOG_PRESS` / `ANALOG_RELEASE` | 20 / 80 | Schaltschwellen des Analogtasters in % |
| `READY_URL` | leer | Optional: URL, die bei „Sauna bereit“ aufgerufen wird |

Die Firmware-Grenze von 115 °C muss **über** `CEIL_MAX` liegen und deutlich **unter** 125 °C, dem Messbereichsende des DS18B20.

## Einrichtung

Schritt-für-Schritt-Anleitung mit allen Einstellungen und RPC-Befehlen: [docs/einrichtung.md](docs/einrichtung.md)

Wie das Skript intern arbeitet, für Leute mit Grundkenntnissen in der Programmierung: [docs/skript-erklaerung.md](docs/skript-erklaerung.md)

Getestet mit Firmware 1.7.6 auf einem Shelly Plus 1 (Gen2).

## Lizenz

MIT, siehe [LICENSE](LICENSE). Keine Gewähr. Die Verantwortung für Aufbau und Betrieb liegt bei dir.
