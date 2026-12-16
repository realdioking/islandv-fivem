# Notfallplan – Zugriff ohne den eigenen PC

Stand 13.12.2026. Ziel: Fällt der eigene PC aus (defekt, gestohlen, Festplatte tot), bleiben Server, Datenbank,
txAdmin und Code erreichbar, und es geht nichts verloren. Der Server selbst läuft auf dem OVH-VPS und ist vom PC
unabhängig. Gefährdet sind nur **Zugänge**, die ausschließlich auf dem PC liegen, und **Daten**, die nur an einem Ort
liegen.

Legende: ☐ = einmalig einrichten, ✅ = schon so.

## 1. Was wo liegt (Abhängigkeiten)

| Was | Wo | Risiko bei PC-Ausfall |
|---|---|---|
| Spielserver, txAdmin, MariaDB | OVH-VPS | keins – läuft weiter |
| Code | GitHub `realdioking/islandv-fivem` | keins – von jedem Gerät klonbar |
| Deploy (Build nach Push) | VPS holt selbst von GitHub | keins |
| SSH-Schlüssel für den VPS | nur auf dem PC? | **Zugang weg** |
| txAdmin-Login | Browser-Passwortspeicher des PCs? | **Zugang weg** |
| `secrets.cfg` (DB-Passwort, Lizenzschlüssel, Bot-Token, Webhooks) | nur auf dem VPS | bei VPS-Verlust weg |
| Datenbank-Backups | `~/fivem/backups` auf dem VPS | bei VPS-Verlust **mit** weg |
| `ui/public/icons`, `ui/public/sounds` | nur auf dem VPS (aus RageMP kopiert) | bei VPS-Verlust nur noch auf dem PC |
| Eigene Inhalte `~/fivem/data/resources/[assets]` (Fahrzeuge, Kleidung, Maps – docs/ASSETS.md) | nur auf dem VPS (+ Original-Downloads auf dem PC) | bei VPS-Verlust weg, Kleidungs-Reihenfolge muss exakt gleich wiederhergestellt werden |
| RageMP-Original (Referenz) | nur auf dem PC | bei PC-Verlust weg |
| OVH-Konto, GitHub-Konto, Discord-Entwicklerportal | Passwörter im Kopf/PC? | **alles hängt daran** |

## 2. Zugänge absichern (wichtigster Teil)

1. ☐ **Passwortmanager** (z. B. Bitwarden, 1Password, KeePassXC mit Sync), erreichbar vom Handy. Dort ablegen:
   - OVH-Konto, GitHub-Konto, Discord-Konto, txAdmin-Login
   - Inhalt der `secrets.cfg` als sichere Notiz (DB-Passwort, `sv_licenseKey`, Bot-Token, Webhooks)
   - die IP des VPS und den SSH-Benutzer `ubuntu`
2. ☐ **Zwei-Faktor-Wiederherstellungscodes** von OVH, GitHub und Discord ausdrucken bzw. im Passwortmanager speichern.
   Liegt die Authenticator-App nur auf einem Handy, ist das der nächste Ausfallpunkt.
3. ☐ **Zweiter SSH-Schlüssel** auf einem zweiten Gerät (Laptop oder Handy-App wie Termius/JuiceSSH):
   ```
   ssh-keygen -t ed25519 -C "notfall-geraet"          # auf dem zweiten Gerät
   ```
   Den öffentlichen Teil (`.pub`) auf dem VPS anhängen:
   ```
   nano ~/.ssh/authorized_keys                         # neue Zeile einfügen, speichern
   ```
   Danach vom zweiten Gerät testen: `ssh ubuntu@<VPS-IP>`. Den privaten Schlüssel nie per Chat/Mail verschicken.
4. ✅ **Letzter Ausweg ohne SSH-Schlüssel:** OVH-Kundencenter → VPS → „KVM“ (Konsole im Browser) bzw. „Rescue-Modus“.
   Funktioniert nur mit Zugang zum OVH-Konto (Punkt 1 + 2).

## 3. txAdmin von überall

txAdmin ist eine Webseite. Von jedem Gerät mit Browser: `http://<VPS-IP>:40120` (bzw. die eingerichtete Adresse).
- ☐ Login im Passwortmanager (Punkt 1).
- ☐ In txAdmin unter „Admin Manager“ einen **zweiten Admin** (z. B. vertrauenswürdiger Teamleiter) mit eigenem Login
  anlegen – nicht das eigene Passwort weitergeben.
- ☐ txAdmin-Recovery: Ist der Login verloren, über SSH `~/fivem/txData/admins.json` sichern und im txAdmin-Master-Modus
  neu einrichten (txAdmin zeigt dann einen PIN im Konsolen-Log: `sudo journalctl -u fivem -n 100`).

## 4. Datenbank ohne PC

- **Empfohlen: SSH-Tunnel**, keine offene Datenbank-Port 3306 im Internet. Von jedem Gerät mit SSH-Schlüssel:
  ```
  ssh -L 3307:127.0.0.1:3306 ubuntu@<VPS-IP>
  ```
  Dann im DB-Programm (HeidiSQL, DBeaver, TablePlus) verbinden mit `127.0.0.1:3307`, Benutzer/Passwort aus der
  `secrets.cfg`. HeidiSQL und DBeaver können den SSH-Tunnel auch selbst aufbauen (Reiter „SSH-Tunnel“).
- Direkt auf dem VPS: `mariadb -u <benutzer> -p islandv_fivem`.
- Nur lesen, wenn man sich nicht sicher ist; vor Änderungen ein Backup ziehen (Abschnitt 5).

## 5. Backups außer Haus (Datenverlust verhindern)

Die automatischen Sicherungen (beim Start und alle 4 h) liegen **auf demselben VPS**. Fällt der VPS aus oder wird
er kompromittiert, sind Server und Sicherungen gleichzeitig weg. Deshalb zusätzlich eine Kopie an einem zweiten Ort:

| Option | Aufwand | Kosten | Bemerkung |
|---|---|---|---|
| **OVH „Automated Backup“ / Snapshot des VPS** | Klick im OVH-Kundencenter | gering, monatlich | sichert den ganzen VPS inkl. `secrets.cfg`, icons/sounds, txData; Wiederherstellung per Klick |
| **Nächtliche Kopie mit `rclone`** auf Cloud-Speicher (Google Drive, OneDrive, OVH Object Storage, Backblaze B2) | einmal einrichten (rclone-Installation + Ziel) | Speicher meist gratis/gering | nur die DB-Sicherungen; über `cron`/systemd-Timer |
| **Herunterladen per `scp`** auf ein zweites Gerät | manuell | keine | `scp ubuntu@<VPS-IP>:~/fivem/backups/<datei>.sql.gz .` – gut als gelegentliche Zusatzkopie |

**Empfehlung:** OVH-Snapshot/Automated Backup **und** eine nächtliche rclone-Kopie der DB-Sicherungen. Das Skript
für den rclone-Timer wird nach Wahl des Ziels ergänzt (neues Programm auf dem VPS → erst nach Freigabe).

Einmal je Monat prüfen: neueste Sicherung herunterladen und in eine lokale Test-DB einspielen (`gunzip -c datei.sql.gz | mariadb -u … testdb`). Eine nie getestete Sicherung ist keine Sicherung.

## 6. Weiterentwickeln auf einem neuen PC

1. Git, Node.js (Version wie in `package.json`/`.nvmrc`), Claude Code installieren.
2. `git clone https://github.com/realdioking/islandv-fivem.git` – alles Wichtige ist im Repo (Code, Doku, Migrationen).
3. Lokale Testumgebung ist optional; gearbeitet werden kann direkt gegen den Testserver (Push → Build → Neustart in txAdmin).
   Der VPS übernimmt einen Push nur, wenn Typprüfung, Tests, Build und Rauchtest grün sind (Gesamtprüfung 13.12.2026);
   bei Fehlern bleibt der alte Stand live. Notschalter und Neuversuch: `deploy/server/README.md`, Abschnitt Update-Ablauf.
   Netz-/GitHub-Störungen versucht der VPS nach 15 min selbst erneut (`~/fivem/.retry-after`). Der Live-Stand wird
   atomar per Symlink umgeschaltet; der vorherige Stand liegt unter `~/fivem/live/releases/` und ist per Symlink-Tausch
   wiederherstellbar (README, Abschnitt „Live-Übernahme“) – auch vom Zweitgerät per SSH.
4. RageMP-Original (Referenz): ☐ einmal als ZIP in den Cloud-Speicher oder ein privates Repo legen – es liegt sonst nur auf diesem PC.
5. ☐ `ui/public/icons` und `ui/public/sounds` liegen nicht im Repo: einmalig mitsichern (ZIP im Cloud-Speicher), sie stecken auch im OVH-Snapshot.

## 7. Kurzanleitung „PC ist kaputt“

1. Handy/Laptop: Passwortmanager öffnen.
2. txAdmin im Browser öffnen → Server läuft weiter, Neustarts wie gewohnt.
3. SSH vom Zweitgerät (oder OVH-KVM) für Logs/DB.
4. Neuer PC: Repo klonen, weiterarbeiten. Nichts auf dem VPS neu einrichten – der läuft unabhängig.
