# VOICE – Sprachchat auf pma-voice (14.12.2026)

Betreiberfreigabe 14.12.2026: „das beste Voice-System“ → **pma-voice 7.0.1** (MIT, `resources/[islandv]/pma-voice`,
Commit 6c9d96e; siehe `HERKUNFT.txt`). Umsetzung von ADR-005 (`docs/phase2/DECISIONS.md`).
Bis 14.12.2026 unverändert. **VOICESEC 14.12.2026** (Betreiberentscheidung „absichern“): pma-voice ist gepatcht –
Stimme nur noch an Spieler-Sprachziele (kein Mithören über Mumble-Kanäle), Kanalwahl nur durch den Server. Jede
Änderung im Code mit „IslandV-Patch“ kommentiert, Liste in `resources/[islandv]/pma-voice/ISLANDV-PATCHES.md`.
Sonst weiter über Convars, Exporte und State-Bags.

Stand: Code implementiert, Syntax geprüft (tsc), Tests erfolgreich (Vitest mit Export-Mocks; Lua-Patches nur statisch
geprüft – **kein Lua-Interpreter lokal, Lua-Syntax nicht maschinell geprüft**). **Ingame nicht getestet.**

## 1. Aufteilung

| Teil | Wer | Datei |
|---|---|---|
| Mumble-Sprachziele (Nähe, Funk-PTT, Telefon) – seit VOICESEC nur Spieler-Ziele (`refreshVoiceTargets`), Funk-/Telefon-Lautstärke, Submix je Sprecher | pma-voice (gepatcht) | `pma-voice/client/init/proximity.lua` u. a. (ISLANDV-PATCHES.md) |
| Reichweite (Flüstern 3 / Normal 9 / Schreien 27 / Megafon 63 m), Megafon-Recht, Taste Y | IslandV-Server | `server/keypress/*` (unverändert) |
| Reichweite an pma (`overrideProximityRange(range, true)`), Ring, HUD-Stufe | IslandV-Client | `client/modules/voice.ts` |
| Funkkanäle, Kanalrechte (SEC-79), PTT/Dauerfunk-Zustand, Piepton, Funk-HUD | IslandV-Server | `server/voice/index.ts` |
| Kanal → pma (`setPlayerRadio`, `addChannelCheck`), Telefon → pma (`setPlayerCall`), Abgleich, Anti-Cheat bei Client-Kanalwahl, Wiederherstellung nach pma-Neustart | IslandV-Server | `server/voice/pma.ts` |
| PTT auslösen (`+radiotalk`/`-radiotalk`), Dauerfunk (`pma-voice:setTalkingOnRadio`), Lautsprecher; Zusatzziele an pma (`setExtraVoiceTargets`) | IslandV-Client | `client/modules/voice.ts` |
| Stummschalten (/mute, Taste F1; Tod; /spy) | IslandV-Server (Mumble-Mute) | `server/voice/mute.ts` |
| Effekt/Lautstärke Funk & Telefon (Handy) | Server speichert/prüft, Client wendet an | `server/voice/fx.ts`, `client/modules/voice-fx.ts` |

Der frühere eigene 300-ms-Takt (Sprachziele, Lautstärken, `MumbleSetAudioInputDistance`) ist entfallen – keine doppelte
Mumble-Steuerung. Eigene Zusätze nur dort, wo pma nichts anbietet (Dauerfunk, Lautsprecher), Takt 1 s.

## 2. Regeln

- **Nähe:** Reichweite bestimmt der Server (`voiceRange`), der Client setzt sie per `overrideProximityRange` (sperrt pmas
  Durchschalten). pma setzt beim (Wieder-)Verbinden seine Stufe – der Client stellt nach `mumbleConnected` und im
  Sekundentakt (Abweichung von `MumbleGetTalkerProximity`) wieder her. Die Hördistanz
  (`MumbleSetAudioOutputDistance`) setzt IslandV seit 15.12.2026 nicht mehr (VOICEFIX): sie schnitt auch Funk- und
  Telefonpartner jenseits von 63 m ab, und pma-voice verbietet das Überschreiben ausdrücklich (README). Ein Test
  (`tests/client/voice-radio.test.ts`) verhindert, dass ein Client-Modul diesen oder einen der übrigen gesperrten
  Mumble-Natives aufruft.
- **Diagnose (VOICEDIAG 15.12.2026):** `/voicediag [ID]` (Admin ab Rang 4, `src/server/admin/commands/voicediag.ts`,
  Client `src/client/modules/voice-diag.ts`, pma-Export `islandvDiag` = Patch 10) stellt IslandV-Soll, pma-State-Bags,
  Gesprächs-/Funkteilnehmer im pma-Client, das tatsächlich gesetzte Spieler-Sprachziel und die Convars nebeneinander.
- **Konferenz (CONF 15.12.2026):** Ein 1:1-Gespräch kann weitere Teilnehmer bekommen (`phone/calls.ts addToCall`); alle
  teilen den Call-Channel des Gesprächs (`setCallGroup(pairKey(…), Teilnehmer)`), Lautsprecher dann über `speakerGroup`.
- **Voice-Pflicht (VOICEREQ 15.12.2026):** Das FiveM-Einstellungsmenü ist nicht sperrbar. `src/client/modules/voice-required.ts`
  prüft nach dem Spawn alle 2 s die Profileinstellungen 720 (Voice-Chat aktiviert) und 723 (Mikrofon aktiviert); ist
  eine aus, liegt `hud/VoiceRequired.vue` über dem Spiel und die Steuerung ist gesperrt, bis beides wieder an ist.
- **Funk:** pma-Kanal = Funkkanal + 1 (pma nutzt 0 als „kein Funk“; unser Kanal 0 bleibt gültig). Jeder vergebene Kanal
  bekommt `addChannelCheck`: beitreten darf nur, wem der Server genau diesen Kanal zugewiesen hat.
  - **PTT:** Taste ↓ → Server (`funk_activateFunk`, Funkgerät/Kanal geprüft) → State-Bag `funkPressPushToTalk` → Client
    löst pma-Funk aus. pma öffnet dabei das Mikrofon (wie die pma-Funktaste) – Änderung zum Bestand, dort musste man
    zusätzlich die normale Sprechtaste halten.
  - **Dauerfunk:** kennt pma nicht. Client meldet pma „sendet im Funk“ (bei Wechsel, nach pma-Rücksetzung, sonst alle
    60 s) und gibt die vom Server gemeldeten Kanalmitglieder über den Export `setExtraVoiceTargets` als zusätzliche
    Spieler-Ziele an pma → alles Gesprochene geht in den Funk, ohne das Mikrofon dauerhaft zu öffnen (wie Bestand
    `syncFunk`).
  - Beim Funken (PTT und Dauerfunk) hören Umstehende in Sprechreichweite die Stimme weiterhin als normale Nähe-Stimme
    (gewollt, wie im Bestand). Seit VOICESEC ist diese Nähe-Stimme nicht mehr über Mumble-Kanäle abhörbar.
  - Wechsel PTT ↔ Dauerfunk setzt ein hängendes PTT zurück (sonst würde pma dauerhaft funken).
  - pma-eigene Funktaste und Funk-Animation per Convar aus (eigene Taste ↓, eigene Animation, eigener Piepton;
    pma-Mikrofonklicks im Client per `setVoiceProperty('micClicks', false)` aus).
- **Telefon:** 1:1 und Gruppenanruf: alle Teilnehmer in einem gemeinsamen Call-Channel (Zufallszahl 1 … 2³¹−1).
  `voice_call`/`voice_group` bleiben für den Lautsprecher. Der Call-Channel ist eine pma-Verwaltungsnummer (wer gehört zu
  welchem Gespräch), kein Mumble-Kanal; gesprochen wird per Spieler-Ziel an die Teilnehmer (`callData`).
- **Sprachziel (VOICESEC):** pma bildet Sprachziel 1 nur bei Änderung neu aus Spielern: Nähe (pma-Reichweitenprüfung,
  unverändert) ∪ Gesprächsteilnehmer ∪ Funkmitglieder bei gedrückter Funktaste ∪ IslandV-Zusätze (Dauerfunk,
  Lautsprecher). Keine Mumble-Kanalziele.
- **Lautsprecher:** eigene Logik wie bisher (pma kennt das nicht): Umstehende (4 m) hören den Partner mit 70 % und sprechen
  zu ihm, der Partner hört die Umstehenden (`voice_speakerListeners`). Lautstärke-Overrides nur für Stimmen, die pma nicht
  führt.
- **Stumm:** Mumble-Mute (`MumbleSetPlayerMuted`) = tot ODER /spy ODER eigener Mute. Der Mumble-Server nimmt dann nichts an
  (Nähe, Funk, Telefon). Ein gewünschter Mute wird im Sekundentakt erneut gesetzt, falls Mumble ihn verloren hat.
  Eigener Mute übersteht Reichweitenwechsel, wird beim Einloggen eines Charakters zurückgesetzt. HUD: durchgestrichenes
  Mikrofon + „Stumm“ statt Reichweite (Alt- und Neu-Design).
- **Effekte (Handy → Einstellungen):** je Funk/Telefon Effekt an/aus, Stärke leicht/normal/stark, Lautstärke 5–100 %.
  Client: eigener Submix je Art (RadioFx, Parameter je Stärke, `FX_PARAMS` in `voice-fx.ts`), an pma über
  `setEffectSubmix`, „aus“ = `-1` (ohne Filter); Lautstärke über `setRadioVolume`/`setCallVolume`. Wirkt beim Hören.

## 3. Sicherheit

### 3.1 Mithören über Mumble-Kanäle (Prüfrunde 2) – geschlossen durch VOICESEC 14.12.2026

Befund (bestätigt im pma-Original): pma sprach per Kanalziel in den eigenen Mumble-Kanal (`assignedChannel`), in die
Kanäle aller Spieler in Reichweite und in die Kanäle der Telefonpartner. Ein manipulierter Client konnte per
`MumbleAddVoiceChannelListen(MumbleGetVoiceChannelFromServerId(id))` jeden Spieler kartenweit mithören – Nähe,
Funk-PTT (die Stimme ging beim Funken zusätzlich in den eigenen Kanal) und Telefon –, ohne Server-Event.

Betreiberentscheidung 14.12.2026: absichern. Umsetzung (IslandV-Patch, `ISLANDV-PATCHES.md`): Sprachziel 1 besteht
nur noch aus **Spieler-Zielen** (`MumbleAddVoiceTargetPlayerByServerId`), wie im früheren IslandV-Ziel-System
(`git show 8c25df9:src/client/modules/voice.ts`). Das gilt für **alle** Arten – auch die Nähe-Stimme:

| Art | Empfänger | bestimmt durch |
|---|---|---|
| Nähe (alle Reichweiten 3/9/27/63 m, Megafon) | Spieler, die pmas Reichweitenprüfung bestätigt | Sprecher-Client (wie vorher) |
| Funk-PTT | Kanalmitglieder (`radioData`) | pma-Server, Kanal nur vom IslandV-Server gesetzt |
| Dauerfunk | Kanalmitglieder laut `voice_radio` | IslandV-Server |
| Telefon 1:1/Gruppe | Gesprächsteilnehmer (`callData`) | pma-Server, Call-Channel nur vom IslandV-Server gesetzt |
| Lautsprecher | Umstehende laut `voice_speakerListeners` bzw. Partner naher Lautsprecher | IslandV-Server / Server-State-Bags |

Die Empfänger sind dieselben wie vorher (der pma-Kanal eines Spielers enthielt nur ihn selbst); weggefallen sind nur
heimliche Kanal-Zuhörer. Auf Empfängerseite ändert sich nichts (3D/natives Audio, Submix-Effekte, Funk-/Telefon-
Lautstärke per `MumbleSetVolumeOverrideByServerId`, Mute per Mumble-Server) – Mumble liefert ein Spieler-Ziel genauso
aus wie vorher das Kanalziel, nur an weniger Empfänger. Nebeneffekt: Das Ziel wird nur bei Änderung neu gesetzt statt
alle 200 ms (weniger Mumble-Verkehr).

**Begründung, warum das schließt** (Mumble-Protokoll, nicht lokal belegt – FiveM-Natives-Doku liegt nicht vor):
Channel-Listening (Mumble ≥ 1.4, FiveM `MumbleAddVoiceChannelListen`) liefert nur Audio, das *an den Kanal* geht (normales
Sprechen im Kanal oder Ziel „Kanal“). Ein Flüstern an Benutzer (Ziel „Spieler“) stellt der Server nur genau diesen
Sitzungen zu. Ein Client kann nur sein *eigenes* Sprachziel setzen, nicht das eines anderen. pma selbst nutzte für den
Funk von Anfang an Spieler-Ziele. **Unsicherheit:** dass FiveMs eigener Mumble-Server Spieler-Ziele nicht an Kanal-Zuhörer
weitergibt, ist aus dem Protokoll abgeleitet, nicht aus FiveM-Quellcode geprüft → ingame mit einem Test-Client prüfen
(Testcheckliste).

### 3.2 Verbleibende Grenzen (ehrlich)

- **Sender-Seite (FiveM-bedingt, unverändert):** Sprachziele setzt der sendende Client. Ein manipulierter Client kann
  *seine eigene* Stimme an beliebige Spieler richten (Belästigung, kein Abhören). Mute wirkt trotzdem (Mumble-Server).
- **Empfänger in erweitertem Umkreis:** pmas Reichweitenprüfung nimmt bei nativem Audio alle Spieler bis zur
  **dreifachen** Reichweite ins Ziel (`proximity * 3`, pma-Original, unverändert; das alte IslandV-System nahm genau die
  Reichweite). Hörbar begrenzt das `voice_useSendingRangeOnly` beim Empfänger – ein manipulierter Empfänger kann das
  ignorieren und z. B. Flüstern bis 9 m statt 3 m hören. Kartenweites Mithören ist nicht mehr möglich. Enger fassen
  (`overrideProximityCheck` auf genau die Reichweite) ginge, verändert aber ggf. die hörbare Reichweite – Entscheidung
  nach Ingame-Messung (offen, Abschnitt 7).
- **Verbindungsaufbau:** Zwischen Mumble-Verbindung und `handleInitialState` (sofort bei `mumbleConnected`) gilt kurz
  Sprachziel 0 (normales Sprechen im aktuellen Kanal). Sehr kurzes Fenster, wie im Original.
- **Nicht von IslandV genutzt, bewusst unverändert:** pma-Export `setVoiceState('channel', …)` (Kanalziel, wäre
  mithörbar) und der pma-Zuschauermodus (`setSpectatorMode`, hört nach dem Patch nichts mehr).
- Fremde Mumble-Programme, die sich direkt mit dem Mumble-Server verbinden, erhielten früher Kanal-Audio; jetzt gibt es
  keins mehr (nicht ingame geprüft).

### 3.3 Kanalwahl nur durch den Server

- Der gepatchte pma-Server lehnt `pma-voice:setPlayerRadio`/`setPlayerCall` von Clients ab; der gepatchte pma-Client
  sendet sie nicht mehr (auch nicht nach einem pma-Neustart). Kanäle setzt nur `server/voice/pma.ts` über lokale Server-Events (Patch 8, 15.12.2026 – Exporte kamen unter node_version 22 nicht an).
- IslandV hört dieselben Net-Events mit **eigenem `onNet` ohne Ratenlimit** (vorher `onClient`: nach 40 Events griff das
  Ratenlimit, der sofortige Abgleich fiel aus und pma führte einen erschlichenen Kanal bis zum nächsten Takt). Je Event:
  Abgleich anstoßen (je Spieler höchstens einmal je Durchlauf); weicht der Wert vom Serverzustand ab → **Anti-Cheat**
  (Prüfung `voice`, Stufe „leicht“, je Account und Art höchstens alle 30 s – `admitClientReport`; Stufenmodell ADR-019,
  kein Auto-Bann). Gleicher Wert wie der Server → keine Meldung.
- Zusätzlich (greift auch bei ungepatchtem pma): Funk-Kanalprüfung `addChannelCheck`, nicht erratbare Call-Channels,
  Abgleich im Sekundentakt (`radioChannel`/`callChannel` aller Spieler; Abweichungen werden zurückgesetzt und geloggt).
- pma-Neustart: `onServerResourceStart` → nach 1 s stellt der Server Kanalprüfungen, Funk- und Call-Channels aller
  Spieler wieder her (`resyncAfterPmaStart`; früher sendete der pma-Client die Kanäle per Net-Event neu).

### 3.4 Übrige

- Mute ist rein serverseitig; `voiceMuted` ist ein geschützter State-Bag-Schlüssel (`core/statebag-guard.ts`).
- Effekt-Werte: Argument-Schema (bool, Stärke 1–3, Lautstärke 5–100), zusätzlich `normalizeFx`; parametrisiertes SQL.
- `pma-voice:setTalkingOnRadio` nimmt pma weiter vom Client an (Dauerfunk braucht es); wirkt nur im vom Server
  zugewiesenen Kanal (Lautstärke/Effekt bei dessen Mitgliedern).

## 4. Events

| Richtung | Event | Zweck |
|---|---|---|
| C→S | `voice_toggleMute` | Taste F1 (Tastenbelegung „Mikrofon stumm/an“) |
| C→S | `voice_requestFx`, `voice_setFx(bool,int,int,bool,int,int)` | Handy-Einstellungen |
| S→C | `stats_voiceMuted(bool)` | HUD |
| S→C | `voice_fx(json)` | Effekt-Einstellung anwenden + Handy anzeigen |
| C→S (pma) | `pma-voice:setPlayerRadio`, `pma-voice:setPlayerCall` | VOICESEC: pma lehnt ab; IslandV (eigenes `onNet`, ohne Ratenlimit) gleicht ab, Abweichung → Anti-Cheat |
| C→S (pma) | `pma-voice:setTalkingOnRadio` | pma verarbeitet (PTT/Dauerfunk); IslandV nur Plausibilitäts-Log |
| Export (Client, pma, IslandV-Patch) | `setExtraVoiceTargets(ids)` | Dauerfunk-/Lautsprecher-Ziele an pma (ersetzt das Nachtragen nach `pma-voice:removePlayerFromCall`/`-radiotalk`) |

Befehl: `/mute` (Allgemein). Taste: F1 (änderbar). Keine neuen Rechte. Keine Migration (Speicherung in `account_setting`,
Schlüssel `voice.fx`, Wert z. B. `1,2,80,1,1,100`).

## 5. server.cfg (nicht im Repository gesetzt – Betreiber trägt ein)

```
ensure pma-voice
ensure islandv
setr voice_useNativeAudio true
setr voice_use3dAudio false
setr voice_use2dAudio false
setr voice_useSendingRangeOnly true
setr voice_enableUi 0
setr voice_enableProximityCycle 0
setr voice_defaultCycle none
setr voice_defaultRadio none
setr voice_enableRadioAnim 0
setr voice_enableRadios 1
setr voice_enableCalls 1
setr voice_enableSubmix 1
setr voice_defaultRadioVolume 80
setr voice_defaultCallVolume 100
setr voice_disableAutomaticListenerOnCamera 1
```

Begründung je Zeile:
- `ensure pma-voice` vor `islandv` (zusätzlich `dependency 'pma-voice'` im fxmanifest von islandv).
- Erwartete Startwarnung (pma 7.0.1, `server/main.lua`): „recommended to have voice_useSendingRangeOnly set to false“. Bewusst ignoriert: `true` begrenzt die hörbare Reichweite beim Empfänger auf die Reichweite des Senders (Abschnitt 3.2); mit `false` würde pmas dreifacher Zielumkreis hörbar. Gesehen auf dem VPS am 14.12.2026.
- `voice_useNativeAudio true` – wie bisher; Spielaudio (3D, Hall). Pflicht für Submix-Effekte (pma-README).
- `voice_use3dAudio false`, `voice_use2dAudio false` – pma-README: nur **eine** Audio-Option; bisher stand zusätzlich
  `voice_use3dAudio true` → abschalten.
- `voice_useSendingRangeOnly true` – wie bisher; nur innerhalb der Sendereichweite hörbar (pma empfiehlt es ebenfalls).
- `voice_enableUi 0` – pma-UI aus, IslandV-HUD bleibt.
- `voice_enableProximityCycle 0`, `voice_defaultCycle none` – pma-Stufen/F11 aus (eigene Taste Y); ohne Standardtaste (IslandV-Patch 7: `none` = keine Tastenbelegung; `""` scheitert in der server.cfg)
  belegt pma F11 nicht (F11 = Noclip Team).
- `voice_defaultRadio none` – pma-Funktaste ohne Standardtaste: Funk nur über die eigene Taste ↓ (Server prüft Funkgerät,
  HUD/Piepton). Mit Standard LMENU würde Links-Alt am Server vorbei funken.
- `voice_enableRadioAnim 0` – eigene Funk-Animation (Server).
- `voice_enableRadios 1`, `voice_enableCalls 1`, `voice_enableSubmix 1` – Standard, ausdrücklich gesetzt.
- `voice_defaultRadioVolume 80`, `voice_defaultCallVolume 100` – gleich den Handy-Standards (Client setzt nach dem Laden
  ohnehin die gespeicherte Einstellung).
- `voice_disableAutomaticListenerOnCamera 1` – pma hört sonst bei jeder Skriptkamera (Helicam, Charaktererstellung,
  Shops) allen Spielern zu.

## 6. Festlegungen (Betreiber bitte bestätigen)

- Mute-Taste **F1**; Mute endet beim Relog.
- Standard Effekte: Funk an/„normal“/80 %, Telefon an/„leicht“/100 %; Lautstärke mindestens 5 %.
- PTT öffnet das Mikrofon (pma-Verhalten) – vorher musste man zusätzlich die Sprechtaste halten.
- Team-Mute durch Admins: **nicht gebaut** – pma bietet nur `/muteply` über ACE (`command.muteply`), es gibt kein
  passendes IslandV-Recht. Ein von `/muteply` gesetzter Mute wird bei der nächsten Änderung unserer Gründe (Tod, /spy,
  /mute) überschrieben; ACE `command.muteply` daher nicht vergeben.

## 7. Offen / ingame prüfen

- Ob `globalThis.exports` auf FXServer/Client die pma-Exporte liefert (Fehlstart: Log „pma-voice: … fehlgeschlagen“).
- `setr voice_defaultRadio none`/`voice_defaultCycle ""`: Taste ohne Vorbelegung (sonst ein ungenutztes Tastenkürzel wählen).
- Stärke-Parameter der Submixe (`FX_PARAMS`) nach Gehör nachstellen; ob `default = 1` eigene Float-Parameter zulässt.
- Dauerfunk: Kanalmitglieder hören den Sprecher mit Funk-Effekt, auch PTT-Mitglieder; Telefonat parallel zum Dauerfunk.
- ~~`NetworkIsInSpectatorMode` (Admin-Zuschauen) lässt pma weiterhin allen zuhören~~ – seit VOICESEC hört pmas
  Zuschauermodus nichts mehr (kein Kanal-Audio); IslandV nutzte ihn nicht.
- VOICESEC (Lua-Patches, Syntax nicht maschinell geprüft – kein Lua-Interpreter lokal): Start ohne Lua-Fehler in der
  F8-Konsole/Serverkonsole; Nähe in allen Reichweiten inkl. Megafon, 3D-Richtung/Hall unverändert; Funk-PTT, Dauerfunk,
  Telefon 1:1/Gruppe, Lautsprecher, Mute, Effekte.
- VOICESEC Mithören: Test-Client mit `MumbleAddVoiceChannelListen(MumbleGetVoiceChannelFromServerId(id))` darf nichts
  mehr hören (Nähe, Funk, Telefon) – belegt, dass FiveMs Mumble-Server Spieler-Ziele nicht an Kanal-Zuhörer gibt.
- VOICESEC Reichweite: pma nimmt bei nativem Audio Spieler bis 3 × Reichweite ins Ziel – messen, bis wohin Flüstern/
  Normal/Schreien tatsächlich hörbar ist; danach ggf. `overrideProximityCheck` auf genau die Reichweite (Betreiber).
- VOICESEC pma-Neustart (`restart pma-voice` bei laufendem Funk/Telefonat): Funk und Telefon gehen nach ~1 s wieder.

## 8. FUNKWECHSEL 15.12.2026 – Standard P2T, Kanalwechsel ohne „Off“

Betreiberwunsch (wörtlich): „Beim funk ist immer D als standard änder das mal auf P2T, wenn ich in einem funk kanal bin
muss ich erst off machen dann kanal wechseln und On drücken mach das wenn ich beispielsweise 100 bin und dann 101
eintrage und direkt On drücke auch schon gewechselt wird.“

Stand: Code implementiert, tsc (server/client/tests/tests-client) fehlerfrei, Vitest erfolgreich. **Ingame nicht getestet.**

**Standardmodus (Ursache/Bestand):** Der Modus im Funk-Fenster kommt aus dem Client-Merker `hasPushToTalk`
(`funk_setdata` → `Funk.setData(kanal, hasPushToTalk)`; `Funk.vue` hat zwar `pushToTalk: true`, `mounted` holt aber
sofort die Daten und überschreibt ihn). Bestand: `player.hasPushToTalk` war nie initialisiert (`undefined` → „D“),
Port: `false`. Er wird nicht gespeichert (keine DB, kein KVP), gilt je Sitzung; der Server hat keinen eigenen
Standard (Modus kommt mit `funk_setFunkKanal`, beim Ausschalten setzt er nur „aus“). Jetzt: Standard `true` (P2T) in
`client/core/player-state.ts`; die letzte Wahl gilt weiter bis Sitzungsende (wie Bestand). Pfeil rechts aus „aus“
betrat schon immer mit P2T (unverändert).

**Kanalwechsel:** Bestand (`FunkEvent.cs`: nur bei `funkKanal == -1`) und Port ignorierten „On“ im Kanal (Client und
Server). Jetzt (`server/voice/index.ts` `joinChannel`):
- gleicher Kanal → nichts ändern (kein `log_funk`, keine Meldung, kein Moduswechsel), nur `funk_setdata` neu;
- anderer Kanal → Rechte für den neuen Kanal unverändert (Funkgerät, Admin-Recht 1337, `channelAllowed`/SEC-79);
  abgelehnt → im alten Kanal bleiben, rote Meldung, Fenster zeigt wieder den alten Kanal; erlaubt → direkt: hängendes
  PTT (`funkPressPushToTalk`) zurück, Sprechzeit (Funk-HUD) neu, `applyRadio` (pma `setPlayerRadio` über
  `islandv:pma:setPlayerRadio`, nimmt den Spieler aus dem alten pma-Kanal; `addChannelCheck` für den neuen), Modus
  laut Fenster, Funk-HUD alter und neuer Kanal sofort (`pushChannel`), `log_funk`, Meldung „Du hast in Funkkanal N
  gewechselt!“. Admin-Kanal wie bisher ohne Meldung/Log. Kein pma-Patch nötig.
- `funk_setdata(kanal, ptt)`: im Kanal sendet der Server jetzt den Modus mit (zweites Argument, abwärtskompatibel);
  der Client übernimmt ihn (`funkWindowPtt`), damit Fenster/Pfeiltaste nach abgelehntem Wechsel nicht abweichen.
