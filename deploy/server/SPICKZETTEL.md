# IslandV – Spickzettel für den Betrieb

Stand 18.12.2026. `<VPS-IP>` durch die IP des VPS ersetzen (steht bewusst nicht im Repository).
Befehle mit `~/…` laufen in der SSH-Konsole auf dem VPS, PowerShell-Befehle auf deinem PC im Projektordner.

## 1. Verbinden

| Wofür | Befehl / Weg | Kurz |
|---|---|---|
| Server-Konsole | `ssh ubuntu@<VPS-IP>` | Kommandozeile auf dem VPS |
| Tunnel für DB + txAdmin | `ssh -N -L 3307:127.0.0.1:3306 -L 40120:127.0.0.1:40120 ubuntu@<VPS-IP>` | Fenster offen lassen, solange du HeidiSQL/txAdmin nutzt |
| Datenbank ansehen | HeidiSQL → `127.0.0.1`, Port `3307` | nur mit laufendem Tunnel; Live-DB `islandv_fivem`, Test-DB `islandv_test` |
| txAdmin | Browser → `http://localhost:40120` | offizieller Server: Start/Stopp/Neustart, Konsole, Spieler |
| Testserver betreten | F8 → `connect <VPS-IP>:30130` | nicht in der Serverliste |

## 2. Updates und Freigabe

| Befehl | Kurz |
|---|---|
| `bash ~/fivem/repo/deploy/server/promote.sh --status` | welcher Stand läuft auf Test- und offiziellem Server |
| `bash ~/fivem/repo/deploy/server/promote.sh` | Teststand für den offiziellen Server freigeben (Bot startet selbst neu), danach Neustart in txAdmin |
| `bash ~/fivem/repo/deploy/server/promote.sh --rollback` | zurück auf den vorherigen freigegebenen Stand |
| txAdmin → Live Console: `freigabe` | dasselbe wie `promote.sh`, ohne SSH; am Ende steht „FERTIG … neu starten“ oder „FEHLGESCHLAGEN“ |
| txAdmin → Live Console: `freigabe status` / `freigabe zurueck` | Stand anzeigen / zurück auf den vorherigen Stand |
| `sudo systemctl start fivem-update` | Testserver holt den neuesten Push sofort statt in ≤ 2 min |
| `sudo journalctl -u fivem-update -n 30 --no-pager` | Protokoll des letzten Updates (Tests, Build) |
| `cat ~/fivem/.failed-commit` | Stand, der an Tests/Build gescheitert ist (falls vorhanden) |
| `bash ~/fivem/repo/deploy/server/update.sh --force` | aktuellen Stand neu bauen (auch einen gescheiterten) |

Code geht immer **Testserver → offizieller Server** (Freigabe). Daten gehen umgekehrt: Die Test-DB wird jede Nacht 06:30
mit einer Kopie der Live-DB überschrieben – was du auf dem Testserver machst, ist am nächsten Morgen weg.

## 3. Testserver

| Befehl | Kurz |
|---|---|
| `sudo systemctl restart fivem-test` | Testserver neu starten |
| `journalctl -u fivem-test -f` | Live-Konsole des Testservers (Strg + C beendet nur die Anzeige) |
| `sudo systemctl start islandv-test-restore` | Test-DB sofort mit der neuesten Live-Sicherung überschreiben |

## 4. Discord-Bot

| Befehl / Weg | Kurz |
|---|---|
| `sudo journalctl -u islandv-discord-bot -n 50 --no-pager` | was der Bot zuletzt getan hat (Rollen, Einladungen, Fehler) |
| `sudo systemctl restart islandv-discord-bot` | Bot neu starten |
| ingame `/settings` → Discord | Rollen-Abgleich scharf/Probelauf, Abstand, Einladungs-Tage |
| `cd ~/fivem/data && node "../stable/[islandv]/islandv/dist/discord-bot.js" post-rules` | Regelwerk komplett neu posten (mit Knopf) |
| `… discord-bot.js post-button` | nur die Knopf-Nachricht des Regelwerks neu posten |

## 5. Sicherungen

| Befehl | Kurz |
|---|---|
| `ls -lt ~/fivem/backups \| head` | neueste Datenbank-Sicherungen (alle 4 Std. und vor Migrationen, auf dem VPS) |
| `cat ~/fivem/.offsite-status` | Backup außer Haus (erst nach Einrichtung des OVH-Containers) |

Zurückspielen einer Sicherung nur gemeinsam – das überschreibt die Live-Datenbank.

## 6. Assets (Maps, Fahrzeuge, Kleidung)

| Schritt | Kurz |
|---|---|
| Ordner mit `fxmanifest.lua` nach `deploy\assets-template\[assets]\[maps]` (bzw. `[cars]`, `[clothes]`) | lokal ablegen |
| `powershell -ExecutionPolicy Bypass -File .\deploy\assets-upload.ps1 -Server ubuntu@<VPS-IP> -List` | nur vergleichen, ändert nichts |
| `powershell -ExecutionPolicy Bypass -File .\deploy\assets-upload.ps1 -Server ubuntu@<VPS-IP>` | hochladen; lokal fehlende Packs werden nach Rückfrage (j/n) auf dem VPS gelöscht |

## 7. Ingame (Admin)

| Befehl | Kurz |
|---|---|
| `/befehle` | alle Befehle, die du mit deinem Rang benutzen darfst, mit Beschreibung |
| `/settings` | alle Einstellungen (Preise, Limits, Discord, Alpha, Datenschutz) – wirken ohne Neustart |
| `/sa`, `/settv`, `/setfv` | Adminrang, Team-Verwaltung, Fraktions-Verwaltung setzen |
| `/voicediag` | Sprachfunk prüfen |
| `/checkliste` | Testcheckliste (nur mit `islandv_testserver true`) |

## 8. Wichtige Dateien auf dem VPS

| Datei | Kurz |
|---|---|
| `~/fivem/data/server.cfg` | Einstellungen des offiziellen Servers (Name, Tags, Testschalter) |
| `~/fivem/data/secrets.cfg` | Passwörter und Schlüssel – nie in den Chat, nie ins Repository |
| `~/fivem-test/data/server.cfg` | Einstellungen des Testservers |
| `~/fivem/repo/deploy/server/README.md` | ausführliche Anleitung zu allem oben |
| `~/fivem/repo/deploy/server/NOTFALLPLAN.md` | was tun, wenn der PC ausfällt |
