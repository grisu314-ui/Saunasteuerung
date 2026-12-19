# Einrichtung

Alle Schritte gehen über die lokale Weboberfläche des Shelly (`http://<IP>`) oder per RPC.
Die Befehle unten setzen voraus:

```sh
SHELLY=192.168.x.x   # IP des Shelly Plus 1
rpc() { curl -s -X POST -d "$2" "http://$SHELLY/rpc/$1"; echo; }
```

> [!IMPORTANT]
> Alle Funktionstests machst du mit **ausgeschaltetem Leitungsschutzschalter des Ofens (F1)**.
> Die Schütze klicken dabei, der Ofen bleibt kalt.

## 1. Shelly ins WLAN bringen

Wie üblich über die Shelly-App oder den Access Point des Shelly. Die Firmware sollte aktuell sein
(getestet mit 1.7.6).

## 2. Add-on aktivieren

Im Auslieferungszustand und nach einem Werksreset ist das Add-on **deaktiviert**.

```sh
rpc Sys.SetConfig '{"config":{"device":{"addon_type":"sensor"}}}'
rpc Shelly.Reboot '{}'
```

In der Weboberfläche heißt das: Settings → Add-on → Sensor Add-on.

## 3. Fühler und Eingänge anlegen

```sh
rpc SensorAddon.OneWireScan '{}'      # listet die Adressen aller DS18B20
# für jeden gefundenen Fühler:
rpc SensorAddon.AddPeripheral '{"type":"ds18b20","attrs":{"addr":"<ADRESSE>"}}'
rpc SensorAddon.AddPeripheral '{"type":"analog_in","attrs":{}}'    # -> input:100
rpc SensorAddon.AddPeripheral '{"type":"digital_in","attrs":{}}'   # -> input:101
rpc Shelly.Reboot '{}'
```

Die Fühler werden als `temperature:100`, `:101` und `:102` angelegt. Welcher Fühler welcher ist,
findest du heraus, indem du einen Fühler mit der Hand anwärmst. Die Zuordnung im Skript steht in
`CEIL_ID`, `HEAD_ID` und `BENCH_ID`.

## 4. Namen und Eingangstypen

```sh
rpc Temperature.SetConfig '{"id":100,"config":{"name":"Sitzbank (unten)"}}'
rpc Temperature.SetConfig '{"id":101,"config":{"name":"Decke Übertemp"}}'
rpc Temperature.SetConfig '{"id":102,"config":{"name":"Kopfhöhe (Mitte)"}}'
rpc Input.SetConfig '{"id":100,"config":{"name":"Taster Aus (analog)"}}'
rpc Input.SetConfig '{"id":101,"config":{"name":"Taster Ein/Aus","type":"button"}}'
```

Der Digitaleingang muss auf `button` stehen. Das Skript wertet das Ereignis `btn_down` aus.

## 5. Relais: Auto-Aus und Startzustand

```sh
rpc Switch.SetConfig '{"id":0,"config":{"name":"Saunaofen","auto_off":true,"auto_off_delay":5400,"auto_on":false,"initial_state":"off","in_mode":"detached"}}'
```

- **`auto_off` 5400 s:** Die Firmware schaltet 90 min nach jedem Einschalten ab, unabhängig vom Skript.
- **`initial_state` off:** Nach einem Stromausfall bleibt der Ofen aus.
- **`in_mode` detached:** Der SW-Eingang des Plus 1 ist nicht beschaltet und liegt auf Netzpotential. So kann er das Relais nicht schalten.

## 6. Übertemperatur-Abschaltung in der Firmware

Zwei lokale Aktionen auf den Deckenfühler. Sie schalten das Relais ab 115 °C ab, auch wenn das Skript nicht läuft.

```sh
rpc Webhook.Create '{"cid":101,"event":"temperature.measurement","enable":true,"name":"Uebertemp 115 measurement","condition":"ev.tC > 115","urls":["http://127.0.0.1/rpc/Switch.Set?id=0&on=false"]}'
rpc Webhook.Create '{"cid":101,"event":"temperature.change","enable":true,"name":"Uebertemp 115 change","condition":"ev.tC > 115","urls":["http://127.0.0.1/rpc/Switch.Set?id=0&on=false"]}'
```

`temperature.measurement` löst bei jeder Messung aus. Damit greift die Aktion auch, wenn jemand bei zu
hoher Temperatur wieder einschaltet. `temperature.change` ist eine redundante Zweitauslösung.

Getestet (Firmware 1.7.6): Mit einer Test-Aktion `ev.tC > 0` fiel das Relais nach 1–6 s ab.
Das gilt auch bei **aktivem Passwortschutz**: Der lokale Aufruf an `127.0.0.1` wird nicht blockiert.

## 7. Optional: Passwortschutz der Weboberfläche

Unter Settings → Authentication. Der Benutzername ist fest `admin`. Die Cloud-Anbindung der App,
das Skript und die Übertemperatur-Aktion funktionieren weiter.

## 8. Skript installieren

Weboberfläche → Scripts → Create script → Name `Sauna` → Inhalt von
[`script/sauna.js`](../script/sauna.js) einfügen → Save → **Start**. Danach „Run on startup“ aktivieren.

Per RPC entspricht das `Script.Create`, `Script.PutCode` (in Stücken von ca. 1 kB mit `append`),
`Script.SetConfig` mit `{"enable":true}` und `Script.Start`.

## 9. Funktionstest (F1 aus!)

| Test | Vorgehen | Erwartung |
|---|---|---|
| Ein/Aus Taster | S1 drücken, nochmal drücken | K1 zieht an, dann fällt es ab |
| Analogtaster | S1 drücken, dann S2 | K1 fällt ab |
| App | Ein, dann Aus | K1 zieht an, dann fällt es ab |
| Firmware-Übertemperatur | Sitzung starten, `Temperature.SetConfig` id 101 mit `offset_C: 100` setzen | K1 fällt ab, danach Offset wieder auf 0 |
| Sensorfehler | Sitzung starten, Datenleitung eines Fühlers abziehen | K1 fällt ab, die Konsole meldet „Sensorfehler“ |
| STB | Leitung des STB-Kreises auftrennen (simuliert Auslösung) | K2 fällt ab |

Beim ersten echten Aufheizen die Skript-Konsole beobachten. Schaltet die Plausibilitätsprüfung
fälschlich ab, setzt du `PLAUS_RISE` herunter oder `PLAUS_MIN` hoch.
