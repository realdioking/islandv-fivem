# VOICE – Sprachchat auf pma-voice (14.12.2026)

Betreiberfreigabe 14.12.2026: „das beste Voice-System“ → **pma-voice 7.0.1** (MIT, `resources/[islandv]/pma-voice`,
Commit 6c9d96e, unverändert; siehe `HERKUNFT.txt`). Umsetzung von ADR-005 (`docs/phase2/DECISIONS.md`).
pma-voice wird **nicht** verändert – alles über Convars, Exporte und State-Bags.

Stand: Code implementiert, Syntax geprüft (tsc), Tests erfolgreich (Vitest mit Export-Mocks). **Ingame nicht getestet.**

## 1. Aufteilung

| Teil | Wer | Datei |
|---|---|---|
| Mumble-Sprachziele (Nähe, Funk-PTT, Telefon), Funk-/Telefon-Lautstärke, Submix je Sprecher | pma-voice | – |
| Reichweite (Flüstern 3 / Normal 9 / Schreien 27 / Megafon 63 m), Megafon-Recht, Taste Y | IslandV-Server | `server/keypress/*` (unverändert) |
| Reichweite an pma (`overrideProximityRange(range, true)`), Ring, HUD-Stufe | IslandV-Client | `client/modules/voice.ts` |
| Funkkanäle, Kanalrechte (SEC-79), PTT/Dauerfunk-Zustand, Piepton, Funk-HUD | IslandV-Server | `server/voice/index.ts` |
| Kanal → pma (`setPlayerRadio`, `addChannelCheck`), Telefon → pma (`setPlayerCall`), Abgleich | IslandV-Server | `server/voice/pma.ts` |
| PTT auslösen (`+radiotalk`/`-radiotalk`), Dauerfunk (`pma-voice:setTalkingOnRadio`), Lautsprecher | IslandV-Client | `client/modules/voice.ts` |
| Stummschalten (/mute, Taste F1; Tod; /spy) | IslandV-Server (Mumble-Mute) | `server/voice/mute.ts` |
| Effekt/Lautstärke Funk & Telefon (Handy) | Server speichert/prüft, Client wendet an | `server/voice/fx.ts`, `client/modules/voice-fx.ts` |

Der frühere eigene 300-ms-Takt (Sprachziele, Lautstärken, `MumbleSetAudioInputDistance`) ist entfallen – keine doppelte
Mumble-Steuerung. Eigene Zusätze nur dort, wo pma nichts anbietet (Dauerfunk, Lautsprecher), Takt 1 s.

## 2. Regeln

- **Nähe:** Reichweite bestimmt der Server (`voiceRange`), der Client setzt sie per `overrideProximityRange` (sperrt pmas
  Durchschalten). pma setzt beim (Wieder-)Verbinden seine Stufe – der Client stellt nach `mumbleConnected` und im
  Sekundentakt (Abweichung von `MumbleGetTalkerProximity`) wieder her. Hördistanz 63 m (`MumbleSetAudioOutputDistance`)
  wie bisher, nur beim Anwenden gesetzt.
- **Funk:** pma-Kanal = Funkkanal + 1 (pma nutzt 0 als „kein Funk“; unser Kanal 0 bleibt gültig). Jeder vergebene Kanal
  bekommt `addChannelCheck`: beitreten darf nur, wem der Server genau diesen Kanal zugewiesen hat.
  - **PTT:** Taste ↓ → Server (`funk_activateFunk`, Funkgerät/Kanal geprüft) → State-Bag `funkPressPushToTalk` → Client
    löst pma-Funk aus. pma öffnet dabei das Mikrofon (wie die pma-Funktaste) – Änderung zum Bestand, dort musste man
    zusätzlich die normale Sprechtaste halten.
  - **Dauerfunk:** kennt pma nicht. Client meldet pma „sendet im Funk“ (alle 5 s erneuert) und hält die Kanalmitglieder als
    Sprachziel → alles Gesprochene geht in den Funk, ohne das Mikrofon dauerhaft zu öffnen (wie Bestand `syncFunk`).
  - Wechsel PTT ↔ Dauerfunk setzt ein hängendes PTT zurück (sonst würde pma dauerhaft funken).
  - pma-eigene Funktaste und Funk-Animation per Convar aus (eigene Taste ↓, eigene Animation, eigener Piepton;
    pma-Mikrofonklicks im Client per `setVoiceProperty('micClicks', false)` aus).
- **Telefon:** 1:1 und Gruppenanruf: alle Teilnehmer in einem gemeinsamen Call-Channel (Zufallszahl 1 … 2³¹−1).
  `voice_call`/`voice_group` bleiben für den Lautsprecher.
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

- pma nimmt `pma-voice:setPlayerRadio`/`setPlayerCall` von jedem Client an. Funk: Kanalprüfung + Abgleich. Telefon (pma
  prüft gar nicht): nicht erratbare Kanalnummern + Abgleich – der Server hört dieselben Net-Events (`onClient`, Abgleich im
  nächsten Durchlauf) und prüft jede Sekunde `radioChannel`/`callChannel` aller Spieler; Abweichungen werden zurückgesetzt
  und geloggt.
- Mute ist rein serverseitig; `voiceMuted` ist ein geschützter State-Bag-Schlüssel (`core/statebag-guard.ts`).
- Effekt-Werte: Argument-Schema (bool, Stärke 1–3, Lautstärke 5–100), zusätzlich `normalizeFx`; parametrisiertes SQL.
- Grenze (wie bisher, FiveM-bedingt): Sprachziele setzt der Client; ein manipulierter Client kann sich selbst weitere
  Zuhörer ins Ziel setzen. **Korrektur 14.12.2026 (Prüfrunde 2):** Kanalprüfung und Abgleich verhindern nur den
  *Beitritt* per pma-Event. pma-voice spricht in den eigenen Mumble-Kanal (`assignedChannel`) und in die Kanäle der
  Telefonpartner; ein manipulierter Client kann per `MumbleAddVoiceChannelListen` den Kanal eines beliebigen Spielers
  mithören (Nähe, Funk-PTT, Telefon), ohne dass ein Server-Event fällt. Das alte Ziel-System (Spieler-Sprachziele)
  hatte diese Lücke nicht. Entscheidung des Betreibers offen (Funk/Telefon wieder auf Spieler-Sprachziele oder als
  bekannte pma-Grenze akzeptieren).

## 4. Events

| Richtung | Event | Zweck |
|---|---|---|
| C→S | `voice_toggleMute` | Taste F1 (Tastenbelegung „Mikrofon stumm/an“) |
| C→S | `voice_requestFx`, `voice_setFx(bool,int,int,bool,int,int)` | Handy-Einstellungen |
| S→C | `stats_voiceMuted(bool)` | HUD |
| S→C | `voice_fx(json)` | Effekt-Einstellung anwenden + Handy anzeigen |
| C→S (pma) | `pma-voice:setPlayerRadio`, `pma-voice:setPlayerCall`, `pma-voice:setTalkingOnRadio` | pma verarbeitet; IslandV gleicht ab |
| S→C (pma) | `pma-voice:removePlayerFromCall` | Client trägt danach Dauerfunk-/Lautsprecher-Ziele neu ein |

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
setr voice_defaultCycle ""
setr voice_defaultRadio ""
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
- `voice_useNativeAudio true` – wie bisher; Spielaudio (3D, Hall). Pflicht für Submix-Effekte (pma-README).
- `voice_use3dAudio false`, `voice_use2dAudio false` – pma-README: nur **eine** Audio-Option; bisher stand zusätzlich
  `voice_use3dAudio true` → abschalten.
- `voice_useSendingRangeOnly true` – wie bisher; nur innerhalb der Sendereichweite hörbar (pma empfiehlt es ebenfalls).
- `voice_enableUi 0` – pma-UI aus, IslandV-HUD bleibt.
- `voice_enableProximityCycle 0`, `voice_defaultCycle ""` – pma-Stufen/F11 aus (eigene Taste Y); ohne Standardtaste
  belegt pma F11 nicht (F11 = Noclip Team).
- `voice_defaultRadio ""` – pma-Funktaste ohne Standardtaste: Funk nur über die eigene Taste ↓ (Server prüft Funkgerät,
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
- `setr voice_defaultRadio ""`/`voice_defaultCycle ""`: Taste ohne Vorbelegung (sonst ein ungenutztes Tastenkürzel wählen).
- Stärke-Parameter der Submixe (`FX_PARAMS`) nach Gehör nachstellen; ob `default = 1` eigene Float-Parameter zulässt.
- Dauerfunk: Kanalmitglieder hören den Sprecher mit Funk-Effekt, auch PTT-Mitglieder; Telefonat parallel zum Dauerfunk.
- `NetworkIsInSpectatorMode` (Admin-Zuschauen) lässt pma weiterhin allen zuhören (nicht per Convar abschaltbar).
