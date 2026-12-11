# STATUS – Migrationsfortschritt je System

> Wird nach jedem migrierten System aktualisiert. Statuswerte: Analysiert · Migration geplant · In Bearbeitung · Implementiert · Getestet · Abgeschlossen.
> „Getestet“ wird erst gesetzt, wenn die Tests auf einem laufenden FiveM-Server bzw. gegen MySQL tatsächlich ausgeführt wurden.

Stand: 11.12.2026 (Phase 3, Welle 1 – Teil 2: AUTH-03)

| ID | System | Welle | Status | Anmerkung |
|---|---|---|---|---|
| UI-01 | NUI-/CEF-Brücke & Fenstermanager | Welle 1 | In Bearbeitung | Vue-App als NUI eingebunden (`ui/`, Build erfolgreich). Absolute Asset-Pfade (`/icons/…`) auf relative umgestellt, da sie unter NUI auf das Ressourcen-Stammverzeichnis zeigen würden. `icons/` (577 Dateien) und `sounds/` (12 Dateien) gehören nach `ui/public/` (aus `client_packages/browser`). Offen: NativeUI; Darstellung im Spiel nicht ausgeführt. |
| WRL-07 | Rathaus (Cityhall) | Welle 4 | Migration geplant |  |
| CORE-01 | Serverstart & Initialisierung | Welle 1 | In Bearbeitung | Einstieg `src/server/main.ts` (Konfiguration, DB, Migrationen, Spielerregister, Verbindungen erst nach Start). Erweiterungspunkte `core/hooks.ts`, globaler Zustand `core/world.ts`. Lader folgen je System. |
| CORE-02 | Datenbankschicht | Welle 1 | Implementiert | DB-Schicht `src/server/core/db.ts` ersetzt MySQLHandler; Integrationstest gegen MySQL steht aus. LSPD-Sync folgt mit LspdDienstblattSync. |
| CORE-03 | Timer / Hintergrundprozesse | Welle 1 | In Bearbeitung | Timer-Infrastruktur `src/server/core/timers.ts` fertig; die 39 SaveThreads-Methoden folgen mit ihren Systemen. |
| CORE-04 | Datenbank-Backup | Welle 8 | Migration geplant |  |
| AUTH-01 | Verbindung, Bann- & Social-Club-Prüfung | Welle 1 | Implementiert | `src/server/auth/connect.ts`: Deferrals, Neustart-Sperre, Lizenz statt Social Club, Bann/Zeitbann. Bann-Logik getestet; Live-Test auf FXServer nicht ausgeführt. |
| AUTH-02 | Login & Charakterauswahl | Welle 1 | Implementiert | `src/server/auth/login.ts`, Client `modules/login.ts`, `charselect.ts`, `cam.ts`, `bootstrap.ts`; Login.vue mit Benutzernamenfeld. Ablauf mit nachgebildeter Laufzeit getestet; gegen MySQL und FXServer nicht ausgeführt. |
| AUTH-03 | Charaktererstellung & Aussehen | Welle 1 | Implementiert | Server `character/creator.ts` (alle 13 Creator-Events, Intro, Schönheitsklinik `openSurgery`), `character/skin.ts` (Laden/Speichern in Transaktion, `applySkin`), `shared/appearance.ts`; Client `modules/creator.ts`, `modules/skin.ts` (Anwenden inkl. Modellwechsel, Gesichtszug-/Tattoo-Sync per State Bag statt `beautify_player`). Neu: Aussehen nur in einer vom Server geöffneten Bearbeitung änderbar (SEC-16). Offen: Klinik-Einstieg `yesNo_enterClinical` ruft `openSurgery` mit PLY-08/Krankenhaus auf; Friseur (WRL-05) muss `beginAppearanceEdit(p, 'barber')` aufrufen; Fraktionsanteil bucht bis FRA-01 direkt in `fraction.money`. Ablauf mit nachgebildeter Laufzeit getestet; im Spiel nicht ausgeführt. |
| PLY-01 | Charakter-Kern (CharacterHandler) | Welle 1 | In Bearbeitung | Felder, Laden, saveStats (ohne Waffen), Geldbuchungen, 10-s-Speichern, Disconnect fertig (`src/server/character/`). Inventar, Waffen, Kontakte, Kleidung, Crimes, Animationen usw. folgen mit ihren Systemen. |
| PLY-02 | Tod, Respawn & Krankenhaus | Welle 2 | Migration geplant |  |
| PLY-03 | Schaden, Waffen & Nahkampf | Welle 2 | Migration geplant |  |
| PLY-04 | Animationen, Laufstile, Zeigen, Tragen | Welle 2 | Migration geplant |  |
| PLY-05 | Interaktionsmenü (X-Menü) & Spielermenüs | Welle 2 | Migration geplant |  |
| PLY-06 | Tastenbelegung (Keypress-Events) | Welle 1 | Migration geplant |  |
| PLY-07 | Chat & Befehle | Welle 1 | Teilweise migriert | Chat-Kern (`chat_send`, Support-Chat, `player_chatOpen`, `client_log`, `client_zoneBlipRemove(Result)`), T-Taste + Verlauf (Client `modules/chat.ts`), 46 von 96 Befehlen (dazu `/close` im Support-Chat). Die übrigen 50 hängen an noch nicht migrierten Systemen und werden mit diesen portiert (Tabelle „PLY-07 Befehle“). Im Spiel noch nicht getestet. |
| PLY-08 | Benachrichtigungen, HUD & Ansagen | Welle 1 | In Bearbeitung | Server `core/notify.ts` (Notification/Announce); Client `modules/hud.ts` (alle hud/*-Module außer vehicleGui) und `core/player-state.ts` (player.js ohne Menüdaten). Anzeige im Spiel nicht ausgeführt. Serverseitige Gegenstücke (afk_kick, player_chatOpen, giveMoney, Lizenzen, yesno) folgen mit ihren Systemen. |
| PLY-09 | Sprachchat & Funk | Welle 5 | Migration geplant |  |
| PLY-10 | Smartphone | Welle 5 | Migration geplant |  |
| PLY-11 | Laptop (Fraktions- & Verwaltungs-Apps) | Welle 5 | Migration geplant |  |
| ECO-01 | Bank, ATM & Geldübergabe | Welle 2 | Migration geplant |  |
| ECO-02 | Zahlungsauswahl & Payment | Welle 2 | Migration geplant |  |
| ECO-03 | Inventar & Items | Welle 2 | Migration geplant |  |
| ECO-04 | Shops, Händler & Ankauf | Welle 2 | Migration geplant |  |
| ECO-05 | Business-System | Welle 7 | Migration geplant |  |
| ECO-06 | Jobs, Farming & Fischen | Welle 7 | Migration geplant |  |
| ECO-07 | Ölpumpen & Tankstellen | Welle 3 | Migration geplant |  |
| ECO-08 | Casino | Welle 7 | Migration geplant |  |
| ECO-09 | Redeem-Codes & Geschenke | Welle 7 | Migration geplant |  |
| VEH-01 | Fahrzeugkern | Welle 3 | Migration geplant |  |
| VEH-02 | Garagen & Abschleppen | Welle 3 | Migration geplant |  |
| VEH-03 | Autohaus & Export | Welle 3 | Migration geplant |  |
| VEH-04 | Tuning, Lackierung, Neon, Scheinwerfer, Kennzeichen, Waschanlage | Welle 3 | Migration geplant |  |
| VEH-05 | Fahrzeugschlüssel | Welle 3 | Migration geplant |  |
| VEH-06 | Blitzer | Welle 3 | Migration geplant |  |
| VEH-07 | Aus Fahrzeug werfen (Eject) | Welle 3 | Migration geplant |  |
| WRL-01 | Häuser, Interiors & Mieter | Welle 4 | Migration geplant |  |
| WRL-02 | Lager (Storage) & Spinde | Welle 4 | Migration geplant |  |
| WRL-03 | Türen, Jumppoints, IPLs, Map-Objekte, Blips, Peds | Welle 4 | Migration geplant |  |
| WRL-04 | Wetter, Zeit & DEFCON | Welle 4 | Migration geplant |  |
| WRL-05 | Kleidungsgeschäfte, Umkleiden, Friseur, Tattoo | Welle 4 | Migration geplant |  |
| WRL-06 | Boombox, Lifeinvader, Hochzeit, Taxi | Welle 7 | Migration geplant |  |
| FRA-01 | Fraktionen (Kern) | Welle 6 | Migration geplant |  |
| FRA-02 | Gangwar, Schutzgeld, Labor, Drogen | Welle 6 | Migration geplant |  |
| FRA-03 | Szenarien (Raubüberfälle) | Welle 6 | Migration geplant |  |
| FRA-04 | Justiz: Strafen, Zellen, Checkpoint-Gefängnis | Welle 6 | Migration geplant |  |
| FRA-05 | Polizei-/Heli-Kamera, Leitstelle, Civil Duty | Welle 6 | Migration geplant |  |
| EVT-01 | Paintball | Welle 7 | Migration geplant |  |
| EVT-02 | Saison-/Event-Objekte & Training | Welle 7 | Migration geplant |  |
| ADM-01 | Admin- & Teamwerkzeuge | Welle 1 | Migration geplant |  |
| ADM-02 | Anticheat & Logging | Welle 8 | Migration geplant |  |

## PLY-07 Befehle

Rechte werden nur serverseitig geprüft (`core/permissions.ts`, Wert aus `player.data`, nicht aus dem State Bag).

| Status | Befehle |
|---|---|
| Portiert (Team) | /sa, /settv, /setfv, /setfs, /remfs, /aduty, /dienst, /specialdienst, /unsuspend, /a, /t, /togglechat, /ai, /back, /announce, /kick, /ban, /unban, /gethere, /goto, /gotopos, /stp, /setdim, /w, /weather, /nuke, /kill, /heal, /healall, /armor, /showmsg, /loc, /restart, /setped, /spy, /cc, /cp, /fixdb |
| Portiert (Spieler) | /changepw, /jailtime, /refreshped, /dropmoney, /support, /ooc, /gwd, /defcon, /close (Support-Chat) |
| Offen – FRA (Fraktionen/Polizei) | /sf, /dienstnummer, /chief, /codename, /leitstelle, /uncuff |
| Offen – ADM-01 (Admin-Gefängnis, Freeze) | /ajail, /uajail, /cpjail, /ucpjail, /afreeze (braucht Steuerungssperre aus player/index.js) |
| Offen – VEH (Fahrzeuge) | /aveh, /fixveh, /getveh, /tune, /gotoveh, /mveh, /dvm, /dv, /dvr, /veh, /sfv, /refreshveh, /mod, /note |
| Offen – Tod/Revive | /revive, /reviveall |
| Offen – Inventar/Waffen | /giveitem, /giveall, /rocket, /rocketall |
| Offen – Häuser/Lager | /sethousegarage, /sethousegarageamount, /gotohouse, /gotostorage |
| Offen – weitere Systeme | /checkweed, /remweed (Drogen), /event, /infect (Events), /givepayday (Payday), /remnews (News), /remobj, /remped (Objekte/Peds), /addfishingspot, /addjobspot (Jobs), /findhint (Schatzsuche), /redeem (Gutscheine), /rob (Raub), /quitarena (Paintball), /att (Attachments, Client) |

Hinweise: Die Wirkung von `/spy` (unsichtbar) und `/afreeze` hängt am Sync/Tick aus `player/index.js` und `player/sync.js` (noch nicht portiert). `switch_weapon_duty` setzt im Client nur den Zustand; die Waffenlogik folgt mit WEAPON. Für `/support` wird der Discord-Webhook `islandv_webhook_support` aus secrets.cfg verwendet (nicht gesetzt = kein Versand).

## Event-Abdeckung

`node scripts/event-coverage.mjs` → Server-Events migriert: 24/716 (Stand PLY-07; zählt `onClient` und `onEdit`).

## Testprotokoll

| Datum | Prüfung | Ergebnis |
|---|---|---|
| 11.12.2026 | Typprüfung Server/Client/Shared/UI-Brücke gegen `@citizenfx`-Typen | bestanden |
| 11.12.2026 | Unit-Tests (Validierung, Ratenlimit, Identifier, Passwort, Migrationen, NUI-Protokoll) | 34/34 bestanden |
| 11.12.2026 | Build (esbuild) Server/Client/Shim | bestanden |
| 11.12.2026 | Rauchtest Server-Bundle ohne DB (erwarteter, sauberer Abbruch) | bestanden |
| 11.12.2026 | AUTH-03: Typprüfung, Build, Rauchtest | bestanden |
| 11.12.2026 | AUTH-03: Unit-Tests `appearance.test.ts` (7) und Ablauftest `creator-flow.test.ts` (12); Gesamtlauf | 82/82 bestanden (lokal Node 20.19; Projektvorgabe Node 22) |
| 11.12.2026 | Erster Start auf lokalem FXServer (Kopie-DB islandv_fivem): Migrationen, Login, Charakterauswahl, Creator, Spawn | bestanden (manuell im Spiel) |
| 11.12.2026 | Intro-Kamerafahrt im Spiel | **Fehler** – Spielkamera statt Intro-Kamera; behoben in cam.ts (Kamera aktiv vor RenderScriptCams), Nachtest offen |
| 11.12.2026 | PLY-07: Typprüfung, Build, Rauchtest, Ablauftest `chat.test.ts` (14); Gesamtlauf | 96/96 bestanden |
| 11.12.2026 | PLY-07: FXServer-Neustart ohne Standard-`chat` (`resources_useSystemChat false`) | gestartet, keine Fehler im Log |
| – | PLY-07: Chat und Befehle im Spiel (T-Taste, Verlauf, /aduty, /goto, /heal, /t) | **nicht ausgeführt** |
| – | Schönheitsklinik und Gesichtszug-Sync mit zweitem Spieler | **nicht ausgeführt** |
| – | Migrationen gegen echte MySQL-Kopie | **nicht ausgeführt** |
| – | Start auf FXServer | **nicht ausgeführt** |
