# Linux-Server (OVH-VPS, Ubuntu 26.04)

## Aufbau
| Pfad | Inhalt |
|---|---|
| `~/fivem/server` | FXServer-Artefakte (Linux) |
| `~/fivem/repo` | Git-Arbeitskopie dieses Repos (Deploy-Key, nur lesend) + Build |
| `~/fivem/live/[islandv]` | gebaute Ressourcen, die der Server verwendet |
| `~/fivem/data` | Server-Daten: `server.cfg`, `secrets.cfg` (nicht im Repo), `resources/` |
| `~/fivem/data/resources/[islandv]` | Symlink auf `~/fivem/live/[islandv]` |
| `~/fivem/txData` | txAdmin-Daten |
| `~/fivem/backups` | Datenbank-Backups (`islandv_backup_dir`) |

Dienste: `fivem.service` (FXServer + txAdmin), `fivem-update.timer` → `fivem-update.service`.

## Update-Ablauf
1. Push auf `main`.
2. Spätestens nach ~2 Minuten holt der Timer den Stand und prüft ihn in `~/fivem/repo`:
   1. `npm ci` (Server und `ui/`)
   2. `npm run test:deploy` = Typprüfung (`npm run typecheck`) + alle Vitest-Tests (`vitest run --silent=passed-only`: ohne Watch; außerhalb eines Terminals listet der Standard-Reporter nur fehlgeschlagene Dateien/Tests, Konsolenausgaben nur von fehlgeschlagenen Tests)
   3. `npm run build:ui` (Server-/Client-Bundle und UI), danach Prüfung der erwarteten Dateien
   4. `node scripts/smoke-server.cjs` (Server-Bundle startet ohne Datenbank, ohne Absturz)

   Nur wenn **alles** grün ist, wird nach `~/fivem/live` kopiert und `~/fivem/live/.deployed-commit` gesetzt.
3. Der laufende Server wird nicht angefasst. Aktiv wird der neue Stand nach **Neustart in txAdmin**.

Zeitbedarf (Gesamtprüfung 13.12.2026, lokal gemessen auf dem Entwickler-PC): Vitest ~14 s (178 Dateien, 2225 Tests),
Typprüfung einige 10 s; auf dem VPS grob 1–3 Minuten zusätzlich zum Build. Das Zeitlimit des Dienstes (15 min) reicht.

### Wenn eine Prüfung fehlschlägt
Im Protokoll steht `FEHLER: Tests fehlgeschlagen – Live-Stand bleibt unverändert` (bzw. `Build fehlgeschlagen`)
mit dem Schritt und den **letzten 40 Zeilen** der Ausgabe. Der Live-Stand bleibt der alte, `.deployed-commit` wird nicht
geändert, der Dienst endet mit Fehler (`systemctl status fivem-update` zeigt `failed`).

Der fehlgeschlagene Commit steht in `~/fivem/.failed-commit`. Der Timer baut ihn **nicht** alle 2 Minuten neu,
sondern erst wieder, wenn ein neuer Commit auf `main` kommt (Korrektur pushen). Ein Erfolg löscht die Datei.
- Denselben Stand erneut versuchen (z. B. nach vorübergehendem Fehler): `bash ~/fivem/repo/deploy/server/update.sh --force`
  oder `rm ~/fivem/.failed-commit` (dann beim nächsten Timer-Lauf).
- Die vollständige Ausgabe lokal oder auf dem VPS nachvollziehen: `cd ~/fivem/repo && npm run test:deploy`.

### Notschalter: Tests überspringen
Nur im Notfall (z. B. ein Test ist falsch, ein dringender Fix muss live): Typprüfung, Vitest und Rauchtest entfallen,
Build und Dateiprüfung laufen weiter. Im Protokoll steht dann deutlich `WARNUNG: TESTS ÜBERSPRUNGEN`.
```
ISLANDV_SKIP_TESTS=1 bash ~/fivem/repo/deploy/server/update.sh --force   # einmalig
touch ~/fivem/.skip-tests                                                 # dauerhaft, bis die Datei gelöscht ist
rm ~/fivem/.skip-tests                                                    # danach unbedingt wieder entfernen
```
Ist der Commit schon als fehlgeschlagen vermerkt, zusätzlich `--force` oder `rm ~/fivem/.failed-commit`.

### Logformat (optional)
`set islandv_log_format "json"` (in `secrets.cfg` oder einer eigenen cfg, **nicht** im Repo-`server.cfg`) schreibt jede
Server-Logzeile als eine Zeile JSON (`time`, `level`, `module`, `msg`, Felder wie `event`, `player`, `characterId`, `ms`,
bei Fehlern `err` mit Stack) – auswertbar z. B. mit `jq`. Standard ist `text` (lesbar wie bisher, Felder in Klammern
angehängt). `set islandv_log_slow_ms 200` setzt die Schwelle, ab der Client-Event-Handler als „Langsamer Handler“
gewarnt werden (Standard 200 ms, `0` = aus). Geheimnisse (Token, Passwörter, Webhook-URLs, Zugangsdaten in URLs)
werden in Logzeilen geschwärzt.

`ui/public/icons` und `ui/public/sounds` liegen nur auf dem Server (aus RageMP kopiert, nicht im Repo)
und bleiben bei Updates erhalten.

## Befehle
```
sudo journalctl -u fivem-update -n 30 --no-pager    # letztes Update ansehen
sudo systemctl start fivem-update                    # sofort prüfen statt auf den Timer zu warten
bash ~/fivem/repo/deploy/server/update.sh --force    # aktuellen Stand neu bauen (auch einen fehlgeschlagenen)
cat ~/fivem/live/.deployed-commit                    # welcher Commit ist live
cat ~/fivem/.failed-commit                           # zuletzt an Build/Tests gescheiterter Commit (falls vorhanden)
```

## Einrichtung (einmalig)
```
sudo apt install -y rsync
sudo cp ~/fivem/repo/deploy/server/fivem-update.service ~/fivem/repo/deploy/server/fivem-update.timer /etc/systemd/system/
sudo systemctl daemon-reload
bash ~/fivem/repo/deploy/server/update.sh --force
rm ~/fivem/data/resources/\[islandv\] && ln -s ~/fivem/live/\[islandv\] ~/fivem/data/resources/\[islandv\]
sudo systemctl enable --now fivem-update.timer
```
