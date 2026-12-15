# IslandV-Patches an pma-voice

Grundlage: pma-voice 7.0.1, Commit 6c9d96ed7a02e30912f1a0ce92629bf9afbbca8c (siehe `HERKUNFT.txt`).
Jede Änderung ist im Code mit `IslandV-Patch` kommentiert. Bei einem Update von pma-voice müssen alle Punkte unten neu
eingepflegt und geprüft werden (Tests `tests/voice-pma.test.ts` prüfen die Patch-Stellen statisch).

## VOICESEC (14.12.2026) – kein Mithören über Mumble-Kanäle, Kanäle nur vom Server

Betreiberentscheidung 14.12.2026 („absichern“). Spezifikation: `docs/specs/VOICE-pma.md`, Abschnitt 3.

**Problem im Original:** Der Sprecher sendet per *Kanalziel* (`MumbleAddVoiceTargetChannel`) in seinen eigenen
Mumble-Kanal (`assignedChannel`), in die Kanäle aller Spieler in Reichweite und in die Kanäle seiner Telefonpartner.
Kanal-Audio bekommt jeder Client, der den Kanal per `MumbleAddVoiceChannelListen` mithört. Ein manipulierter Client
konnte so mit `MumbleAddVoiceChannelListen(MumbleGetVoiceChannelFromServerId(id))` jeden Spieler kartenweit abhören
(Nähe, Funk-PTT – die Stimme ging zusätzlich in den eigenen Kanal –, Telefon), ohne ein Server-Event.
Außerdem nahm der pma-Server `pma-voice:setPlayerRadio`/`pma-voice:setPlayerCall` von jedem Client an.

**Lösung:** Sprachziel 1 besteht nur noch aus *Spieler*-Zielen (`MumbleAddVoiceTargetPlayerByServerId`). Ein
Spieler-Ziel erreicht genau diesen Spieler, Kanal-Zuhörer erhalten nichts. Empfänger bleiben dieselben (der pma-Kanal
eines Spielers enthält nur ihn selbst).

| Datei | Stelle | Änderung |
|---|---|---|
| `client/init/proximity.lua` | neu vor `addNearbyPlayers` | `refreshVoiceTargets(force)`: Spieler-Ziel = Nähe ∪ `callData` ∪ `radioData` (nur bei gedrückter Funktaste) ∪ IslandV-Zusätze, ohne sich selbst; nur bei Änderung neu gesetzt (`MumbleClearVoiceTargetPlayers` + `MumbleAddVoiceTargetPlayerByServerId`). `resetAppliedVoiceTargets()`. |
| `client/init/proximity.lua` | neu | Export `setExtraVoiceTargets(ids)` für Dauerfunk-/Lautsprecher-Ziele aus IslandV (`src/client/modules/voice.ts`). |
| `client/init/proximity.lua` | `addNearbyPlayers` | Kein `MumbleAddVoiceChannelListen`/`MumbleAddVoiceTargetChannel` auf den eigenen Kanal, keine Kanalziele für Telefonpartner und Spieler in Reichweite; stattdessen Spieler in Reichweite (gleiche `addProximityCheck`) → `refreshVoiceTargets`. |
| `client/events.lua` | `handleInitialState` | Kein Kanalziel auf `assignedChannel`; `resetAppliedVoiceTargets()` nach `MumbleClearVoiceTarget`. |
| `client/init/main.lua` | `addVoiceTargets` | ruft nur noch `refreshVoiceTargets()` (zentraler Neuaufbau). |
| `client/init/init.lua` | `onClientResourceStart` | Sendet nach Neustart **kein** `setRadioChannel`/`setCallChannel` mehr an den Server; nur lokaler Funkkanal-Merker (`syncRadio`). Wiederherstellung übernimmt der IslandV-Server (`resyncAfterPmaStart`). |
| `client/module/radio.lua` | `syncRadioData`, `addPlayerToRadio`, `removePlayerFromRadio`, `+radiotalk`, `-radiotalk` | `refreshVoiceTargets()` statt `addVoiceTargets`/`MumbleClearVoiceTargetPlayers` (Nähe-Ziele bleiben beim Loslassen erhalten; ausgeschiedene Mitglieder werden entfernt). |
| `client/module/radio.lua` | `setRadioChannel` | kein `pma-voice:setPlayerRadio` an den Server (Warnung im Log, Kanal unverändert). Betrifft auch die Client-Exporte `setRadioChannel`, `SetRadioChannel`, `addPlayerToRadio`, `removePlayerFromRadio` – IslandV nutzt sie nicht. |
| `client/module/phone.lua` | `syncCallData`, `addPlayerToCall`, `removePlayerFromCall` | `refreshVoiceTargets()` (Telefonpartner als Spieler-Ziel, sofort). |
| `client/module/phone.lua` | `setCallChannel` | kein `pma-voice:setPlayerCall` an den Server (Warnung im Log). Betrifft auch `SetCallChannel`, `addPlayerToCall`, `removePlayerFromCall` (Client-Exporte) – IslandV nutzt sie nicht. |
| `server/module/radio.lua` | `RegisterNetEvent('pma-voice:setPlayerRadio')` | lehnt ab (nur Debug-Log). Export `setPlayerRadio` unverändert. |
| `server/module/phone.lua` | `RegisterNetEvent('pma-voice:setPlayerCall')` | lehnt ab (nur Debug-Log). Export `setPlayerCall` unverändert. |

**Bewusst unverändert (von IslandV nicht genutzt):**
- `setSpectatorMode`/`setListenerOverride` (Zuhören per `MumbleAddVoiceChannelListen` bei Zuschauermodus/Skriptkamera):
  hört nach dem Patch nichts mehr, da niemand mehr in Kanäle spricht. IslandV hat keinen Zuschauermodus mit Ton.
- Export `setVoiceState('channel', n)`: setzt weiterhin ein Kanalziel (wäre mithörbar). IslandV ruft ihn nicht auf.
- `pma-voice:setTalkingOnRadio` (Server): nimmt weiter Client-Meldungen an (Dauerfunk von IslandV braucht es); wirkt
  nur innerhalb des vom Server zugewiesenen Kanals (Lautstärke/Effekt bei den Mitgliedern).

## Patch 7 (14.12.2026): Tastenbelegung abschaltbar
- `client/commands.lua`, `client/module/radio.lua`: `voice_defaultCycle` bzw. `voice_defaultRadio` = `none` registriert keine Tastenbelegung. Grund: `setr … ""` scheitert in der server.cfg („Argument count mismatch“), dann griffen die Standards F11 (bei uns Noclip) und Links-Alt (Funk am Server vorbei).

## Patch 8 (15.12.2026): Brücke über lokale Server-Events statt Exporte
- Befund VPS 14.12.2026: `server/module/radio.lua` und `phone.lua` laden vollständig (Startlog-Zeilen aus Patch-Diagnose), IslandV meldet trotzdem „No such export setPlayerRadio/addChannelCheck/setPlayerCall in resource pma-voice“. IslandV läuft mit `node_version '22'` (c-scripting-node); der Exportzugriff braucht einen Rückruf über die Laufzeitgrenze Node → Lua, der nicht ankommt.
- `server/module/radio.lua`: neue lokale Events `islandv:pma:setPlayerRadio(src, kanal)` und `islandv:pma:addChannelCheck(kanal)` (nur `AddEventHandler`, für Clients nicht erreichbar; Aufrufer nur `islandv` oder Server selbst). Die Kanalprüfung ist eine Lua-Funktion: beitreten darf nur, wem IslandV genau diesen Kanal gesetzt hat. `playerDropped` räumt auf.
- `server/module/phone.lua`: lokales Event `islandv:pma:setPlayerCall(src, kanal)`.
- Ist `GetInvokingResource()` bei lokalen Events leer, sendet die Brücke `pma-voice:clSetPlayerRadio`/`clSetPlayerCall` selbst (sonst tut es pma).
- Die Exporte bleiben unverändert erhalten; IslandV nutzt sie nicht mehr (`src/server/voice/pma.ts` → `pmaApi`).
- Startlog zeigt zusätzlich „pma-voice Brücke aktiv: …“.

## Patch 9 (15.12.2026): onResourceStop mit Brücken-Prüfungen
- `server/module/radio.lua`, Handler `onResourceStop`: Die Kanalprüfungen aus Patch 8 sind Lua-Funktionen ohne `__cfx_functionReference`. Der Handler indizierte sie trotzdem und brach bei jedem Ressourcen-Stopp mit „attempt to index a function value“ ab. Jetzt werden nur Tabellen (Funktionsreferenzen anderer Ressourcen) geprüft; Brücken-Prüfungen bleiben bestehen.

## Patch 10 (15.12.2026): Diagnose-Export islandvDiag
- `client/init/proximity.lua`: neuer Client-Export `islandvDiag()` (nur lesen) – liefert als JSON-Text die Server-IDs aus `callData`, `radioData`, dem tatsächlich gesetzten Spieler-Sprachziel (`appliedTargets`), den Nähe-Zielen, den IslandV-Zusätzen und ob die Funktaste gedrückt ist. Genutzt von `/voicediag` (IslandV `src/client/modules/voice-diag.ts`), um Telefon-/Funkprobleme im Spiel zu messen statt zu raten.

## Patch 11 (15.12.2026): Brücke zusätzlich über serverseitigen GlobalState (VOICEBRIDGE)
- Befund `/voicediag` auf dem VPS: IslandV erwartet ein Gespräch (Call-Channel gesetzt), `Player(src).state.callChannel` von pma bleibt 0 – das lokale Event aus Patch 8 kam nicht an oder wurde verworfen.
- `server/module/phone.lua`: `islandvApplyCall(src, ch, via)` – gemeinsamer Weg für Event und GlobalState; tut nichts, wenn pma den Kanal schon hat. `AddStateBagChangeHandler` auf Schlüssel `islandv:call:<Spieler>` (Wert `<Kanal>:<Zähler>`). Zähler `event`/`bag`/`rejected` (+ letzter abgelehnter Aufrufer) in `GlobalState['islandv:pmaBridge']` (nicht repliziert).
- `server/module/radio.lua`: ebenso `islandvApplyRadio` und Schlüssel `islandv:radio:<Spieler>`; Kanalprüfung wird beim Anwenden registriert. `playerDropped` löscht beide Schlüssel.
- Sicherheit: GlobalState können Clients nicht schreiben; IslandV setzt die Schlüssel mit `replicated = false` (nur Server).
- Ingame bestätigt 15.12.2026: Telefon und Funk funktionieren; `/voicediag` zeigte `event=0 bag=13` – die lokalen Events aus Patch 8 kommen aus der Node-Laufzeit nicht bei Lua an, nur der GlobalState-Weg. Der Event-Weg bleibt als zweiter Weg bestehen (schadet nicht, zählt sichtbar mit).
