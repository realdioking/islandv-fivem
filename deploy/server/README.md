# Linux-Server (OVH-VPS, Ubuntu 26.04)

## Aufbau
| Pfad | Inhalt |
|---|---|
| `~/fivem/server` | FXServer-Artefakte (Linux) |
| `~/fivem/repo` | Git-Arbeitskopie dieses Repos (Deploy-Key, nur lesend) + Build |
| `~/fivem/live/[islandv]` | Symlink auf das aktive Release – gebaute Ressourcen, die der Server verwendet |
| `~/fivem/live/releases/` | Releases `<Datum>-<Commit>`: aktiver und direkt vorheriger Stand (Rückfall); `.staging` nur während eines Updates |
| `~/fivem/data` | Server-Daten: `server.cfg`, `secrets.cfg` (nicht im Repo), `resources/` |
| `~/fivem/data/resources/[islandv]` | Symlink auf `~/fivem/live/[islandv]` |
| `~/fivem/txData` | txAdmin-Daten |
| `~/fivem/backups` | Datenbank-Backups (`islandv_backup_dir`) |

Dienste: `fivem.service` (FXServer + txAdmin), `fivem-update.timer` → `fivem-update.service`, `islandv-discord-bot.service` (siehe Discord-Bot).

## Update-Ablauf
1. Push auf `main`.
2. Spätestens nach ~2 Minuten holt der Timer den Stand und prüft ihn in `~/fivem/repo`:
   1. `npm ci` (Server und `ui/`)
   2. `npm run test:deploy` = Typprüfung (`npm run typecheck`) + alle Vitest-Tests (`vitest run --silent=passed-only`: ohne Watch; außerhalb eines Terminals listet der Standard-Reporter nur fehlgeschlagene Dateien/Tests, Konsolenausgaben nur von fehlgeschlagenen Tests)
   3. `npm run build:ui` (Server-/Client-Bundle und UI), danach Prüfung der erwarteten Dateien
   4. `node scripts/smoke-server.cjs` (Server-Bundle startet ohne Datenbank, ohne Absturz)

   Nur wenn **alles** grün ist, wird der Live-Stand ersetzt und `~/fivem/live/.deployed-commit` gesetzt.
3. Der laufende Server wird nicht angefasst. Aktiv wird der neue Stand nach **Neustart in txAdmin**.

### Live-Übernahme (atomar, Gesamtprüfung 13.12.2026)
Bisher kopierte `rsync --delete` direkt in den Live-Ordner; ein Abbruch (Platte voll, Zeitlimit, VPS-Neustart) konnte
einen Mischstand aus alt und neu hinterlassen, den der nächste Neustart geladen hätte. Jetzt:
1. vollständige Kopie nach `~/fivem/live/releases/.staging` (unveränderte Dateien als Hardlink auf den aktuellen Stand –
   kaum zusätzlicher Platz),
2. Umbenennen in `releases/<Datum>-<Commit>`,
3. Umschalten des Symlinks `~/fivem/live/[islandv]` per `mv -T` (ein einziger `rename`-Systemaufruf, atomar): der Pfad
   zeigt zu jedem Zeitpunkt vollständig auf den alten **oder** den neuen Stand.

Der direkt vorherige Stand bleibt bis zum nächsten erfolgreichen Update erhalten, ältere werden gelöscht.
`~/fivem/data/resources/[islandv]` bleibt unverändert der Symlink auf `~/fivem/live/[islandv]` – FXServer folgt der
Symlink-Kette beim Start wie bisher.

Laufender Server: Unter Linux hängen geöffnete Dateien am Inode, nicht am Pfad. Umschalten des Links und Löschen alter
Releases ändern nichts an Dateien, die FXServer bereits geladen hat (Server-Skripte im Speicher, Client-Dateien im
Cache `~/fivem/data/cache`); neu gelesen wird erst beim Neustart. Wie bisher gilt: ein `ensure`/`restart islandv` in
der Konsole ohne Server-Neustart lädt bereits den neuen Stand. (Annahme, auf dem VPS noch nicht beobachtet: FXServer
merkt sich den Ressourcenpfad, nicht das Symlink-Ziel.)

Beim **ersten** Lauf nach dieser Änderung wird der bisherige echte Ordner `~/fivem/live/[islandv]` einmalig zu
`releases/vorher-<Zeit>` umbenannt und durch den Symlink ersetzt. Zwischen diesen zwei Umbenennungen fehlt der Pfad für
Mikrosekunden; bricht das Skript genau dort ab, setzt der nächste Lauf den Link auf das neueste Release zurück.

Auf einen vorherigen Stand zurück (danach in txAdmin neu starten; `.deployed-commit` zeigt dann nicht mehr den aktiven
Stand – der nächste Push baut normal):
```
ls -l ~/fivem/live/releases/
cd ~/fivem/live && ln -s "releases/<Name>" .tmp-link && mv -T .tmp-link "[islandv]"
```

### Zustand für den HUD-Hinweis (UPDATEHUD 16.12.2026)

`update.sh` schreibt bei jedem Lauf mit neuem Commit `live/[islandv]/islandv/update-status.txt` (also in den Ordner der
Ressource `islandv` des aktiven Release; Zeilen `state=…`, `commit=…`, `since=…`,
`step=…`, `subject=…`; atomar per `mv`): `available` beim Finden des Commits bzw. wenn die Installation nach einem
vorübergehenden Fehler verschoben wird, `building` je Prüfschritt, `ready` nach der Live-Übernahme, `failed` bei
Build-/Testfehlern oder Abbruch. Der Testserver (`islandv_testserver true`) liest die Datei alle 15 s und zeigt im HUD
„Update verfügbar / wird installiert / installiert, bitte neustarten / fehlgeschlagen“. Jedes Release enthält
`islandv/release-commit.txt`; daraus kennt der Server beim Start seinen geladenen Stand. Gelesen wird mit
`LoadResourceFile` – die FiveM-Sandbox blockiert Node-Lesezugriffe außerhalb der Ressourcen-Ordner (deshalb nicht mehr
`~/fivem/.update-status`). Ohne `release-commit.txt` (Release von vor diesem Stand) gibt es nur den Hinweis, keinen
automatischen Neustart.

Automatischer Neustart (UPDATERESTART): Bei `ready` startet der Testserver nach der Vorwarnzeit (/settings → Testserver,
Standard 2 min) den normalen Neustart-Ablauf (wie `/restart`); txAdmin startet den beendeten Server wieder. Abbrechen im
Spiel mit `/neustartstopp`; abschalten mit der Einstellung `update.autoRestart`.

**Pflicht in der server.cfg** (gilt für jeden Neustart aus dem Spiel: Update, `/restart`, täglich 12/2 Uhr): die
Ressource darf den Server beenden, sonst kommt „Access denied for command quit“:

```
add_ace resource.islandv command.quit allow
```

Fehlt das Recht (QUITFAIL), meldet der Server nach 15 s „Neustart fehlgeschlagen“ im Log, lässt Verbindungen wieder zu
und plant für denselben Stand keinen weiteren Countdown; das HUD zeigt „Automatischer Neustart fehlgeschlagen – in
txAdmin neu starten“.

### Vorübergehende Fehler (Netz, git) – Wartezeit statt Dauerschleife
`git fetch`, `git reset`, `npm ci` (Server und `ui/`, lädt auch die sharp-Binärpakete) und das Kopieren laufen mit
Protokollauszug (Kurzliste der `npm error code …`-Zeilen und letzte 40 Zeilen). Scheitern sie aus Gründen, für die der
Commit nichts kann (Netz, Registry, Platte voll), wird **kein** `.failed-commit` vermerkt, sondern eine Wartezeit in
`~/fivem/.retry-after` gesetzt (Standard 15 min, `ISLANDV_BACKOFF_S` in Sekunden): bis dahin überspringt der Timer still,
statt alle 2 Minuten erneut alles herunterzuladen. Ein erfolgreicher Lauf löscht die Datei; `--force` übergeht sie.
npm-Fehler, die am Commit liegen (`EUSAGE` – `package.json`/`package-lock.json` passen nicht zusammen, `ERESOLVE`,
`ETARGET`, `E404`, `EJSONPARSE`), werden wie Testfehler als `.failed-commit` vermerkt.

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
und bleiben bei Updates erhalten. Die Originale bleiben unverändert; beim UI-Build (`postbuild` in `ui/package.json`, also
auch bei jedem Update über `build:ui`) verkleinert `scripts/optimize-icons.mjs` die PNG-Symbole nur in der Build-Ausgabe
`html/icons` auf Anzeigegröße (≈ 38 → 3 MB Download je Spieler). Der erste Lauf dauert ca. 30 s, danach liefert der
Zwischenspeicher `$REPO/.tmp/optimize-icons/` (Standard `~/fivem/repo`) (ignoriert, bleibt bei `git reset` erhalten) bytegleiche
Ergebnisse in unter 1 s; Löschen des Ordners ist gefahrlos (wird neu aufgebaut).

## Befehle
```
sudo journalctl -u fivem-update -n 30 --no-pager    # letztes Update ansehen
sudo systemctl start fivem-update                    # sofort prüfen statt auf den Timer zu warten
bash ~/fivem/repo/deploy/server/update.sh --force    # aktuellen Stand neu bauen (auch einen fehlgeschlagenen)
cat ~/fivem/live/.deployed-commit                    # welcher Commit ist live
cat ~/fivem/.failed-commit                           # zuletzt an Build/Tests gescheiterter Commit (falls vorhanden)
cat ~/fivem/.retry-after                             # Wartezeit nach Netz-/git-Fehler: "<Unix-Zeit> <Schritt>" (falls vorhanden)
ls -l ~/fivem/live/[islandv] ~/fivem/live/releases/  # aktives Release und Rückfall
```

## Discord-Bot (DISCORDBOT 17.12.2026)

Der Discord-Bot (Regelwerk-Button „Akzeptieren“ → Regelwerk-Rolle) läuft als eigener Dienst `islandv-discord-bot`,
dauerhaft und unabhängig vom Spielserver. Er nutzt das gebaute `live/[islandv]/islandv/dist/discord-bot.js` und liest
die Convars aus `~/fivem/data/server.cfg` samt `exec secrets.cfg` (Bot-Token, Guild-ID, Regelwerk-IDs, `islandv_mysql`).
Nach jedem erfolgreichen Update startet `islandv-discord-bot-reload.path` ihn mit dem neuen Stand neu (wenige Sekunden).

Einrichtung (einmalig, nach dem ersten Update mit diesem Stand):
```
node --version                                       # muss 22 oder neuer sein
sudo cp ~/fivem/repo/deploy/server/islandv-discord-bot.service ~/fivem/repo/deploy/server/islandv-discord-bot-reload.path ~/fivem/repo/deploy/server/islandv-discord-bot-reload.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now islandv-discord-bot.service islandv-discord-bot-reload.path
journalctl -u islandv-discord-bot -n 20 --no-pager    # „Discord-Gateway verbunden – Regelwerk-Button aktiv“
```
Komplettes Regelwerk (Text in `src/server/auth/rules-text.ts`) als Embeds posten, Button unter der letzten Nachricht:
```
cd ~/fivem/data && node "../live/[islandv]/islandv/dist/discord-bot.js" post-rules
```
Nur die Button-Nachricht (letzter Abschnitt + Button; alternativ txAdmin-Konsole `islandv_regelwerk_button`):
```
cd ~/fivem/data && node "../live/[islandv]/islandv/dist/discord-bot.js" post-button
```
Danach `islandv_discord_rules_message` auf die erste Regelwerk-Nachricht setzen (Link in der Abweisungsmeldung).
Knopf „Einladungen abholen“ (INVITEBUTTON 18.12.2026) für alle, die Einladungen in Team-/Fraktions-Discord nicht per DM
bekommen: einmal posten, Kanal per Convar `islandv_discord_invite_channel` (Standard: Regelwerk-Channel):
```
cd ~/fivem/data && node "../stable/[islandv]/islandv/dist/discord-bot.js" post-invite-button
```
**Rollen-Abgleich (DISCORDSYNC, ADR-045):** Der Bot gleicht Haupt-, Team- und Fraktions-Discord mit der Datenbank ab
(Ränge, Zusatzrollen, Leader, Ehrenmitglied, Fraktionsrollen, Einladungen per DM, Kicks). Standard ist der Probelauf –
im Journal steht „PROBELAUF … würde ändern“. Scharf schalten: ingame /settings → Discord. Team- und Fraktions-Discord per
Convar `islandv_discord_team_guild` / `islandv_discord_fraction_guild` (Bot muss dort mit Administrator-Recht Mitglied
sein).

Befehle: `sudo systemctl restart islandv-discord-bot`, `systemctl status islandv-discord-bot`. Beendet sich der Bot mit
Code 78 (Token ungültig, IDs fehlen), startet systemd ihn nicht neu – Ursache steht im Journal. Der Dienst darf nur
einmal laufen (nicht zusätzlich auf einem zweiten Server mit demselben Token).

## Offizieller Server und Testserver (STABLE/TESTSERVER 18.12.2026)

| | Offizieller Server | Testserver |
|---|---|---|
| Daten | `~/fivem/data`, txAdmin (`fivem.service`), Port 30120 | `~/fivem-test/data`, `fivem-test.service` (ohne txAdmin), Port 30130 |
| Stand | `~/fivem/stable` – nur nach Freigabe (`promote.sh`) | `~/fivem/live` – jeder Push automatisch, mit Auto-Neustart |
| Datenbank | `islandv_fivem` | `islandv_test`, jede Nacht 06:30 aus dem neuesten Live-Backup |
| Discord-Bot, Website | laufen aus `~/fivem/stable` | – |

Ablauf einer Änderung: Push → Testserver baut und startet neu → dort prüfen → freigeben:
```
bash ~/fivem/repo/deploy/server/promote.sh            # Testserver-Stand freigeben (Bot/Website starten selbst neu)
bash ~/fivem/repo/deploy/server/promote.sh --status   # was läuft wo
bash ~/fivem/repo/deploy/server/promote.sh --rollback # zurück auf den vorherigen freigegebenen Stand
```
Danach den offiziellen Server in txAdmin neu starten. Neue Migrationen laufen so zuerst auf der Test-DB mit echten Daten.

Testserver einrichten (einmalig): `bash ~/fivem/repo/deploy/server/test/setup.sh`. Befehle:
`sudo systemctl restart fivem-test`, `journalctl -u fivem-test -f`, Datenbank sofort neu laden:
`sudo systemctl start islandv-test-restore`. Der Testserver ist nicht in der Serverliste (Verbinden per F8:
`connect <IP>:30130`) und bekommt keine Webhooks. Er hat weniger CPU-Gewicht und höchstens 1,6 GB RAM, damit der
offizielle Server Vorrang hat. Sagt der Testserver „Lizenzschlüssel ungültig“, im Cfx-Portal einen zweiten Schlüssel
anlegen und in `~/fivem-test/data/secrets.cfg` als `sv_licenseKey` eintragen.

Für den offiziellen Server in `~/fivem/data/server.cfg` (Betreiber): `islandv_testserver false`,
`islandv_quicktest false`, `islandv_debug false`, `voice_debugMode 0` – Testwerkzeuge (/checkliste, Update-Hinweis,
Auto-Neustart) gibt es dann nur noch auf dem Testserver.

## Serverliste (öffentliche Angaben, SERVERLIST 18.12.2026)

In `~/fivem/data/server.cfg` des offiziellen Servers (Betreiber), Texte wie docs/marketing/04-serverliste-und-reichweite.md.
Das Icon (96 × 96, aus web/public/logo-v.png) liegt als `deploy/server/islandv_icon.png` im Repo und muss in `~/fivem/data`:
```
sv_hostname "^4IslandV ^7| ^0Deutsches Roleplay ^7| ^4Closed Alpha ^7| ^0Startpaket · Fraktionen · Team gesucht"
sets sv_projectName "IslandV Roleplay"
sets sv_projectDesc "Deutsches Roleplay · Closed Alpha · Startpaket für alle · Fraktionen & Team gesucht"
sets tags "roleplay,deutsch,german,rp,economy,police,gangs,jobs,custom,alpha"
sets locale "de-DE"
sets Discord "<Einladungslink wie islandv_discord_invite>"
load_server_icon islandv_icon.png
```
Zum Release „Closed Alpha“ in Name, Beschreibung und Tags ersetzen. Banner (`sets banner_detail`/`banner_connecting`)
erst mit der Domain (brauchen eine öffentliche Bild-URL).

## Wipe vor dem Release (WIPE 18.12.2026)

`deploy/server/wipe/wipe.sh` löscht alle Charaktere und ihren Besitz (Geld, Inventare, Fahrzeuge, Häuser- und
Lagerbesitz, Firmen, Fraktionsmitgliedschaften, Fraktionskasse/-lager, Gebiete, Handy/Social, Spieler-Logs). Accounts,
Teamränge, Bans, Verwarnungen, Werbe-Codes und die Alpha-Teilnahme bleiben, ebenso Welt und Einstellungen.
Fraktionsfahrzeuge bleiben als Fuhrpark. Startpaket und Login-Bonus gibt es danach erneut.
```
bash ~/fivem/repo/deploy/server/wipe/wipe.sh islandv_test             # Probelauf (zählt nur)
bash ~/fivem/repo/deploy/server/wipe/wipe.sh islandv_test --execute   # auf der Test-DB ausprobieren
```
Auf `islandv_fivem` nur am Release-Tag mit ausdrücklichem OK: Wartungsmodus, Server stoppen, frisches Backup
(höchstens 30 min alt), `--execute` mit Eingabe des Datenbanknamens. Alles läuft in einer Transaktion.

## Backups außer Haus (OFFSITE 18.12.2026)

Jede Nacht 04:30 verschlüsselt (rclone crypt) zu OVH Object Storage in einem anderen Rechenzentrum: neuester Dump
(30 Tage, Monatskopie 400 Tage), Konfiguration samt secrets.cfg und txAdmin (90 Tage), sonntags die Assets.
1. OVH-Kundencenter → Public Cloud → Object Storage: Bucket anlegen (andere Region als der VPS), S3-Benutzer mit
   Access/Secret Key anlegen.
2. Im SSH-Terminal selbst ausführen (Zugangsdaten nur dort eintippen):
   `bash ~/fivem/repo/deploy/server/offsite-backup-setup.sh` – zeigt einmal die beiden Crypt-Passwörter:
   **in den Passwortmanager**, ohne sie lässt sich nichts wiederherstellen.
3. Prüfen: `cat ~/fivem/.offsite-status`, `journalctl -u islandv-offsite-backup -n 30 --no-pager`.
Wiederherstellen (z. B. neuer VPS): rclone mit derselben rclone.conf einrichten, dann
`rclone copy islandv-crypt:db/daily/<datei> .` bzw. `config/`, `assets/`.

## Website (Webhost, WEBHOST 18.12.2026)

Die Website (Startseite, Regelwerk, Team, UCP, ACP) läuft als eigener Dienst `islandv-web` auf 127.0.0.1:8090 und wird
beim Auto-Update mitgebaut (`live/[islandv]/islandv/web` + `dist/web.js`). Nach außen geht nur Caddy (Port 80/443): Caddy holt
das HTTPS-Zertifikat bei Let's Encrypt, erneuert es selbst und leitet an die Website weiter. ACP-Aktionen laufen über den
Spielserver (`islandv_acp_secret`), die Website schreibt nichts selbst in die Datenbank.

Voraussetzungen:
- Domain mit **A-Eintrag** (und optional `www`) auf die IP des VPS. Prüfen: `getent hosts DOMAIN` zeigt die VPS-IP.
- Ports 80 und 443 offen. `sudo ufw status` – falls aktiv: `sudo ufw allow 80,443/tcp`. Bei einer OVH-Netzwerk-Firewall
  dort ebenfalls 80/443 erlauben.

1) Convars in `~/fivem/data/server.cfg` (keine Geheimnisse):
```
set islandv_web_public_url "https://DOMAIN"
set islandv_web_discord_invite "https://discord.gg/…"
set islandv_web_connect "fivem://connect/…"
set islandv_discord_client_id "…"
```
In `~/fivem/data/secrets.cfg` (nie ins Repository, nie in den Chat): `islandv_discord_client_secret` und `islandv_acp_secret`.
Im Discord Developer Portal → OAuth2 → Redirects: `https://DOMAIN/auth/callback` eintragen.

2) Dienst einrichten (nach dem ersten Update mit diesem Stand):
```
sudo cp ~/fivem/repo/deploy/server/islandv-web.service ~/fivem/repo/deploy/server/islandv-web-reload.path ~/fivem/repo/deploy/server/islandv-web-reload.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now islandv-web.service islandv-web-reload.path
curl -s http://127.0.0.1:8090/api/site     # antwortet mit JSON
```

3) Caddy installieren (offizielles Paket-Repository von Caddy) und Konfiguration übernehmen:
```
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy
sed 's/DOMAIN/meine-domain.de/g' ~/fivem/repo/deploy/server/Caddyfile | sudo tee /etc/caddy/Caddyfile >/dev/null
sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy
journalctl -u caddy -n 30 --no-pager      # „certificate obtained successfully“
```

Befehle: `sudo systemctl restart islandv-web`, `journalctl -u islandv-web -n 50 --no-pager`, `sudo systemctl reload caddy`.
Die Website erkennt hinter Caddy die echte Besucher-IP (X-Forwarded-For nur von 127.0.0.1) für das Ratenlimit.

## Einrichtung (einmalig)
```
sudo apt install -y rsync
sudo cp ~/fivem/repo/deploy/server/fivem-update.service ~/fivem/repo/deploy/server/fivem-update.timer /etc/systemd/system/
sudo systemctl daemon-reload
bash ~/fivem/repo/deploy/server/update.sh --force
rm ~/fivem/data/resources/\[islandv\] && ln -s ~/fivem/live/\[islandv\] ~/fivem/data/resources/\[islandv\]
sudo systemctl enable --now fivem-update.timer
```
