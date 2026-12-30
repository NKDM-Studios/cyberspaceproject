# Installation

Kein Konto nötig. Dateien: [cyberspaceproject.org](https://cyberspaceproject.org/#download)

## Windows 10/11, 64 Bit

**cyberspace.exe** starten. Die Datei ist noch nicht unterschrieben, Windows zeigt deshalb „Unbekannter Herausgeber“. „Weitere Informationen → Trotzdem ausführen“ nur bei vertrauenswürdiger Herkunft wählen. Für einen USB-Stick die ganze ZIP-Datei darauf entpacken.

## Linux x64

```sh
tar -xzf cyberspace-linux-x64.tar.gz
cd cyberspace-linux-x64
./cyberspace                 # mit Bildschirm
./cyberspace --name "Node"   # ohne Bildschirm, unter diesem Namen sichtbar
./menu.sh add                # Eintrag im Anwendungsmenü
```

Auf einem Server mit `--no-owner` starten, sonst kann jedes Programm auf dem Rechner den Knoten über Port 7300 ändern. Keinen Reverse Proxy vor diesen Port setzen. `N0_ONLY=alone` schaltet das Lauschen im lokalen Netz ab.

## Beenden, erneuern, entfernen

- Beenden: **Einstellungen → Programm → Knoten beenden**. Das Schließen des Fensters beendet den Knoten nicht.
- Erneuern: beenden, Programm ersetzen, Daten behalten.
- Daten: `%LOCALAPPDATA%\Cyberspace Project` oder `~/.local/share/cyberspace-project`. Ohne Sicherung ist nach dem Löschen auch die Adresse weg.
