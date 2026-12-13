# IslandV-FiveM

FiveM-Portierung des IslandV-Roleplay-Servers (RageMP). Das RageMP-Projekt bleibt unverändert und dient als Referenz.

## Voraussetzungen
- Node.js 22 (Entwicklung/Build)
- FXServer mit `node_version '22'`-Unterstützung, OneSync
- MySQL 8/9 mit der bestehenden Datenbank `islandv_gameserver`
- Ressource `pma-voice`

## Befehle
```
npm install
npm run verify     # Typprüfung, Tests, Build, Rauchtest, Event-Abdeckung
npm run build      # Bundles nach resources/[islandv]/islandv/dist
```

## Einrichtung des Servers
1. `resources/[islandv]` in den Ressourcenordner des Servers kopieren (nach `npm run build`).
2. `server.cfg.example` und `secrets.cfg.example` übernehmen, Zugangsdaten nur in `secrets.cfg`.
3. **Vor dem ersten Start ein vollständiges Datenbank-Backup erstellen.** Die Migrationen sind additiv; das Umbenennen der leeren Alt-Tabelle `fraction_laboratory` läuft nur mit `set islandv_migrate_structural true`.

## Dokumentation
- `docs/phase1` – Analyse des RageMP-Projekts (Funktionsinventar, Events, Datenbank, bekannte Probleme)
- `docs/phase2/DECISIONS.md` – Architekturentscheidungen
- `docs/phase2/ARCHITECTURE.md` – Zielarchitektur
- `docs/STATUS.md` – Fortschritt je System und Testprotokoll

## Laufzeit-Assets der Oberfläche
Die Ordner `icons/` und `sounds/` aus `RAGEMP\server-files\client_packages\browser` nach `ui/public/` kopieren
(ergibt `ui/public/icons/…` und `ui/public/sounds/…`). Der UI-Build übernimmt sie nach `html/`.

## Linux-Server
Betrieb und automatische Updates auf dem VPS: siehe `deploy/server/README.md`.
