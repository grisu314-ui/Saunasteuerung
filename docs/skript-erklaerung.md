# So funktioniert das Skript

Diese Erklärung richtet sich an Leute mit Grundkenntnissen in der Programmierung.
Das Skript selbst steht in [`script/sauna.js`](../script/sauna.js).

## Grundidee

Das Skript kennt zwei Zustände:

- **Sitzung aus:** Der Ofen ist aus. Das Skript wartet auf „Ein“ (Taster oder App).
- **Sitzung an:** Das Skript regelt. Alle 2 s liest es die Fühler und entscheidet, ob der Ofen heizt
  oder eine Pause macht.

Wichtig ist die Unterscheidung zwischen **Sitzung** und **Relais**: Während einer Sitzung ist das Relais
mal an (heizen) und mal aus (Pause). Die Sitzung läuft trotzdem weiter.

```
             Taster / App „Ein“
   ┌──────────────┐ ─────────────────► ┌──────────────────────────┐
   │ Sitzung AUS  │                     │ Sitzung AN               │
   │ Relais aus   │ ◄───────────────── │ heizen ⇄ Pause (Regelung) │
   └──────────────┘  Taster / App „Aus“,└──────────────────────────┘
                     90 min, Sensorfehler,
                     Plausibilität, Firmware-Abschaltung
```

## Aufbau des Skripts

### 1. Einstellungen (`CFG`)

Alle Grenzwerte stehen ganz oben in einem Objekt. Ändern kannst du sie in der Weboberfläche des
Shelly: Scripts → Sauna. Danach speichern und das Skript neu starten.

### 2. Zustandsvariablen

| Variable | Bedeutung |
|---|---|
| `session`, `sessionStart` | Läuft eine Sitzung, und seit wann (ms seit Shelly-Start) |
| `ceilPause`, `headPause` | Ist eine Heizpause wegen Decke bzw. Kopfhöhe aktiv |
| `relayOn` | Letzter bekannter Zustand des Relais |
| `expectOut`, `expectUntil` | Merker „das Skript hat selbst geschaltet“ (siehe unten) |
| `lastBtn`, `analogArmed` | Entprellung der Taster |
| `readySent` | „Sauna bereit“ schon gemeldet |
| `plausT0`, `plausDone` | Plausibilitätsprüfung: Deckentemperatur beim Start, Prüfung erledigt |

### 3. Hilfsfunktionen

- **`now()`** gibt die Zeit seit dem Start des Shelly in ms zurück. Damit misst das Skript alle Zeiten.
  Die Uhrzeit wäre ungeeignet, weil sie Internet für die Zeitsynchronisation braucht und springen kann.
- **`readT(id)`** liest einen Fühler. Sie gibt `null` zurück, wenn der Fühler fehlt oder einen Wert außerhalb
  von −20…124 °C liefert. `null` heißt im ganzen Skript „Sensorfehler“.
- **`setRelay(on)`** schaltet das Relais. Ist es schon im gewünschten Zustand, passiert nichts. Vor dem
  Schalten setzt sie den Merker `expectOut`/`expectUntil`.
- **`startSession(reason)`** und **`stopSession(reason)`** starten bzw. beenden eine Sitzung und schreiben
  den Grund in die Konsole.

### 4. Die Regelung: `control()`

Ein Timer ruft `control()` alle 2 s auf. Die Funktion arbeitet folgende Schritte ab. Endet ein Schritt mit „aus“,
werden die folgenden Schritte nicht mehr ausgeführt.

1. **Keine Sitzung?** Dann muss das Relais aus sein. Fertig.
2. **Fühler lesen.** Liefert Decke oder Kopfhöhe `null`, wird ausgeschaltet.
3. **Maximaldauer** (90 min) erreicht: aus.
4. **Plausibilität:** Nach 15 min durchgehendem Heizen muss die Decke um mindestens 10 K wärmer sein.
   Sonst wird ausgeschaltet, weil der Fühler vermutlich abgefallen ist. Diese Prüfung läuft nur einmal, und sobald
   die erste Pause kommt, entfällt sie ganz.
5. **Zweipunktregelung mit Hysterese**, getrennt für Decke und Kopfhöhe:

   ```
   Temperatur ≥ Grenze              → Pause an
   Temperatur ≤ Grenze − Hysterese  → Pause aus
   dazwischen                       → Zustand bleibt wie er ist
   ```

   Die Hysterese verhindert, dass das Schütz um den Grenzwert herum ständig klappert.
6. **Heizen**, wenn keine der beiden Pausen aktiv ist: `setRelay(!(ceilPause || headPause))`.
7. **„Sauna bereit“**, wenn die Sitzbank `BENCH_READY` erreicht. Das wird einmal pro Sitzung gemeldet.

### 5. Wer hat geschaltet? Der Status-Handler

Der Shelly meldet **jede** Änderung des Relais, egal wer geschaltet hat. Das Skript muss deshalb
unterscheiden:

- **Das Skript selbst**, zum Beispiel bei einer Heizpause. `setRelay()` hat vorher notiert: „Ich erwarte in den
  nächsten 3 s den Zustand X.“ Stimmt die Meldung damit überein, wird sie ignoriert.
- **Von außen**, also App, Firmware-Timer oder Übertemperatur-Aktion der Firmware:
  - Das Relais geht an, und es läuft keine Sitzung → Sitzung starten (App „Ein“).
  - Das Relais ändert sich, während eine Sitzung läuft → Sitzung beenden.

Ohne diesen Merker würde das Skript jede eigene Heizpause für ein „Aus“ aus der App halten.

Daraus folgt eine Eigenheit: In einer Heizpause zeigt die App „aus“. Tippt man dort auf „Ein“, ist das ein
Eingriff von außen und beendet die Sitzung. Das ist gewollt, denn sonst könnte man die Sitzung in der Pause per App nicht
beenden.

### 6. Taster und Entprellung

Mechanische Taster „prellen“: Ein Druck erzeugt für einige Millisekunden mehrere Ein/Aus-Wechsel.

- **Digitaltaster (`input:101`)**: Der Eingang steht in der Firmware auf `button`. Das Skript reagiert auf das
  Ereignis `btn_down` und schaltet die Sitzung um. Weitere Drücke innerhalb von 800 ms (`BTN_LOCK_MS`) werden
  ignoriert.
- **Analogtaster (`input:100`)**: Der Eingang meldet 0–100 %. Unbetätigt sind es durch den Pull-up ≈ 100 %,
  gedrückt ≈ 0 %. Als „gedrückt“ zählt ein Wert unter 20 %. Danach ist der Taster gesperrt, bis der Wert wieder über
  80 % steigt. Diese zwei getrennten Schwellen verhindern Mehrfachauslösungen. Der Analogtaster schaltet nur
  aus.

### 7. Start

Beim Start schaltet das Skript das Relais aus und startet den 2-s-Timer für `control()`. Nach einem
Neustart oder Stromausfall ist der Ofen also immer aus.

## Was das Skript nicht abdeckt

Hängt das Skript oder stürzt es ab, regelt es nicht mehr. Dafür gibt es die unabhängigen Ebenen
(siehe [README](../README.md#sicherheitskonzept-mehrere-ebenen)):

- Die Firmware-Aktion schaltet aus, sobald die Decke 115 °C überschreitet.
- Der Firmware-Timer schaltet nach 90 min ununterbrochenem Heizen ab.
- Der **STB in Hardware** trennt den Ofen über K2 vom Netz. Er ist die einzige Ebene, die auch bei einem
  verschweißten Schütz oder einem defekten Shelly wirkt.
