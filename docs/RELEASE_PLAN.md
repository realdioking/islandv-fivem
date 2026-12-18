# IslandV – Release-Plan (Stand 18.12.2026)

Vorschlag von Claude, vom Betreiber noch nicht beschlossen. Haken setzen, sobald ein Punkt erledigt ist.

## Ausgangslage

- **Code:** Alle Systeme sind migriert. Die Unit-Tests sind grün (3.298), Build und Server-Rauchtest laufen.
  Website, UCP, ACP und Discord-Bot sind im Code fertig.
- **Ingame-Tests:** Kaum etwas ist ingame geprüft. Die Testcheckliste hat 927 offene Punkte in 94 Bereichen, nur 8
  sind bestätigt. Unit-Tests prüfen die Logik, nicht das Zusammenspiel im Spiel (Animationen, Marker, NUI, Sync).
- Die größte Lücke vor dem Release ist deshalb das Testen, nicht weitere Programmierung.

## Phase 0 – Alpha vorbereiten (jetzt)

- [ ] Server in txAdmin neu starten (Migrationen V118–V123), Startlog ohne Fehler
- [ ] secrets.cfg: Discord Client-ID/Secret, `islandv_acp_secret`
- [ ] Discord-Bot-Dienst läuft, Regelwerk-Button vergibt die Rolle
- [ ] Werbung: Alpha-Ankündigung, Team-Bewerbungen, Fraktions-Ausschreibungen (`docs/marketing/`)
- [ ] Erstes Team besetzen: Support für Tickets, Fraktionsleitungen
- [ ] Alpha-Erfassung (`account_alpha`) ist an

## Phase 1 – Closed Alpha (Vorschlag: 3–4 Wochen)

- [ ] Testcheckliste nach Bereichen an Tester verteilen (z. B. ein Abend „Fraktionen“, ein Abend „Wirtschaft“)
- [ ] Fehler per Ticket mit Schritten und Clip melden → Behebung → Auto-Update
- [ ] Wirtschaft beobachten (Payday, Jobs, Preise), Werte in /settings nachstellen
- [ ] Anticheat nur beobachten (Stufenmodell ohne Auto-Bann), `/acstats` auswerten, Schwellen anpassen
- [ ] Leistung: `resmon` bei voller Belegung, Serverlast, Datenbank
- [ ] Neue Ideen sammeln, nicht vor dem Release umsetzen (Feature-Freeze ab Phase 2)

## Phase 2 – Release vorbereiten (1–2 Wochen vorher)

- [ ] Feature-Freeze: nur noch Fehlerbehebungen
- [ ] Domain bestellen (nur Domain, kein Webhosting), A-Eintrag auf den VPS
- [ ] Website auf dem VPS einrichten (`deploy/server/README.md` → „Website (Webhost)“), Discord-Redirect-URI
- [ ] Impressum und Datenschutzerklärung auf der Website (Pflicht für eine öffentliche Seite in Deutschland; die
      Inhalte muss der Betreiber liefern bzw. prüfen lassen – Discord-Login, Cookies, IP-Protokolle)
- [ ] Discord-Regelwerk auf Link zur Website + „Akzeptieren“ umstellen; Feinschliff am Regelwerk
- [ ] Discord-Rollenabgleich: Probelauf-Log prüfen, dann gemeinsam scharf schalten
- [ ] Backups außer Haus einrichten (Notfallplan), Wiederherstellung einmal ausprobieren
- [ ] Wipe-Skript bauen (Geld/Besitz weg, Accounts bleiben) und **Generalprobe auf einer DB-Kopie**
- [ ] Alpha-Belohnung festlegen und einbauen; Startpaket- und Login-Bonus-Werte prüfen
- [ ] Slots/Lizenz prüfen (`sv_maxclients`, Cfx-Lizenz), Serverlisten-Eintrag und Banner
- [ ] Release-Termin festlegen und ankündigen (mind. 1 Woche vorher)

## Phase 3 – Release-Tag

1. Server sperren (Wartungsmodus), vollständiges DB-Backup, Backup außer Haus prüfen.
2. Wipe ausführen, Alpha-Belohnung vergeben, Alpha-Erfassung ausschalten.
3. Neustart, Startlog prüfen, Rauchtest ingame mit dem Team: Login, Charakter erstellen, Startpaket, Payday, Fraktion.
4. Öffnen und Ankündigung in Discord.
5. Team im Schichtplan; Hotfixes laufen über das Auto-Update.

## Phase 4 – Erste zwei Wochen

- Tägliche Fehlerliste und Hotfixes; Wirtschaft und Anticheat nachstellen
- Feedback-Kanal auswerten; danach Verbesserungen planen (GOV-Subdomain, Feinschliff UI, neue Inhalte)
