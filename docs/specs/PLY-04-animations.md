# PLY-04 – Animationen, Laufstile, Zeigen, Tragen – Portierungs-Spezifikation

Quelle (read-only): `IslandV-Backend` (C#/RageMP), `IslandV-Client` (Client-JS), `IslandV-Frontend` (Vue), Live-DB `islandv_fivem` (nur SELECT/SHOW).
Stand der Analyse: 12.12.2026. Status: **Code analysiert** – nichts implementiert, nichts getestet.

Abkürzungen Server (`IslandV-Backend/src/…`):
**AE** = `RemoteEvent/AnimationList/AnimationEvent.cs`, **FPE** = `RemoteEvent/AnimationList/FingerPointEvent.cs`, **PN** = `RemoteEvent/Keypress/PressNumpad.cs`, **CH** = `Handler/Characters/CharacterHandler.cs`, **LA** = `Load/LoadAnimation.cs`, **AN** = `Objects/Animations.cs`, **AH** = `Handler/Anim/AnimationHandler.cs`, **MPE** = `RemoteEvent/Menu/MenuPlayerEvent.cs`, **ME** = `RemoteEvent/Menu/MenuEvent.cs`, **MA** = `RemoteEvent/Menu/MenuAnimation.cs`, **PE** = `RemoteEvent/Keypress/PressEEvent.cs`, **PF5** = `RemoteEvent/Keypress/PressF5Event.cs`, **PD** = `ServerEvent/PlayerDeath.cs`, **PC** = `ServerEvent/PlayerConnected.cs`, **SA** = `Command/Admin/SetAnim.cs`, **VAR** = `Bridge/Var.cs`, **ST** = `Load/SaveThreads.cs`, **IDR** = `Objects/Items/ItemDrink.cs`, **IT** = `Objects/Items/ItemTools.cs`, **MAIN** = `IslandV-Backend/Main.cs`.
Client (`IslandV-Client/module/…`): **KB** = `keybind/index.js`, **WA** = `window/animation/index.js`, **PJ** = `player/player.js`, **PI** = `player/index.js`, **CA** = `player/carry.js`, **PEV** = `events/playerEnterVehicle.js`, **XM** = `window/x-menu/index.js`.
UI: **AV** = `IslandV-Frontend/src/components/window/Animation.vue` (im Port byte-gleich unter `IslandV-FiveM/ui/src/components/window/Animation.vue`, geprüft mit `diff --strip-trailing-cr`).
Port (`IslandV-FiveM/src/…`): **P-AS** = `server/character/animation.ts`, **P-AC** = `client/modules/animation.ts`, **P-CS** = `server/interaction/carry.ts`, **P-IS** = `server/interaction/index.ts`, **P-IC** = `client/modules/interaction.ts`, **P-KS** = `server/keypress/index.ts`, **P-KC** = `client/modules/keybinds.ts`, **P-PS** = `client/core/player-state.ts`, **P-CH** = `server/character/character.ts`, **P-LC** = `server/character/lifecycle.ts`, **P-SG** = `server/core/statebag-guard.ts`.

`Notification.send(player, color, header, text)` – Dauer Default (siehe EVT-01). RageMP `RemoteEvent`-Parameter werden typisiert gebunden; ob überzählige Argumente toleriert werden, ist **unklar** (relevant für §3.3).

---

## 0. Überblick

PLY-04 besteht aus fünf Teilsystemen, die sich den Animationskern aus CH teilen:

| Teil | Einstieg (Bestand) | Status im Bestand |
|---|---|---|
| **Animationskern** `playAnimation`/`stopAnimation`/… | CH:2781-2922 | aktiv; im Port bereits vorgezogen (P-AS, P-AC) |
| **Animationsfenster** (Liste, Slot-Belegung, Gehstile) | F5 → `press_f5` (PF5:13-24) → `window_show "Animation"` → AV | aktiv |
| **Schnell-Animationen (9 Slots)** | (a) N-Radialmenü → `menu_Anim_Play1–9`, `menu_Anim_StopAnim` (PN); (b) Nummernblock → `press_n0–9` | (a) aktiv, aber nur nach vorheriger X-Interaktion (Bug A-02); (b) **wirkungslos** – kein Server-Handler (KNOWN_ISSUES BUG-02; im Port-Dokument als BUG-23 geführt) |
| **Laufstile** | AV-Tab „Gehstile“ → `player_animclip_set` | aktiv, nicht persistiert |
| **Zeigen** (Finger-Pointing) | Taste B (KB:12-36) → `fpsync.update`, `pointingStop` | aktiv; im Port bereits vorgezogen |
| **Tragen** | X-Menü Slot 10 „Tragen“ → `menu_ped_carry` (MPE:730-833) | aktiv; im Port bereits vorhanden (P-CS, P-IS, P-IC) |

`MA` (`RemoteEvent/Menu/MenuAnimation.cs:14-16`) ist eine **leere** Klasse `XMenuAnimation` – keine Funktion (FEATURE_INVENTORY nennt sie als PLY-04-Datei).

Laden beim Serverstart: MAIN:175 `LoadAnimation.start()`, MAIN:176 `LoadAnimation.startWalkingStyle()`.

Admin-Testbefehle (nur `Var.testServer` und Adminlevel ≥ 8): `/setAnim <dict> <name> <flag>` → `player.PlayAnimation` (SA:9-19); `/fx <name>` → `player_startEffect` (SA:20-30). Ob diese im Port gebraucht werden, ist eine Betreiberfrage (§11).

---

## 1. Daten

### 1.1 DB (live, read-only geprüft)

| Tabelle | Schema | Zeilen |
|---|---|---|
| `animation_list` | `id int(10) unsigned AI PK`, `displayName varchar(128) NOT NULL`, `animType int(11) NOT NULL`, `animDict varchar(128) NOT NULL`, `animName varchar(128) NOT NULL`, `animFlag int(11) NOT NULL`, `isPlayerAnim tinyint(1) NOT NULL DEFAULT 1`; utf8mb3; AUTO_INCREMENT=287; **kein FK/Index auf animType** | **269** (max id 285): 264 `isPlayerAnim=1`, 5 `isPlayerAnim=0` (ids 281–285, Hunde-Animationen „Hund - Mops - …“/„Hund - Labrador - …“, Flag 47, Typ 15). 5 Zeilen `displayName='Platzhalter'` (ids 80, 98, 99, 100, 180; `animDict='dasdad'`, `animName='qweqwe'`) → **259 Spieler-Animationen** sichtbar. Keine verwaisten `animType`-Werte. |
| `animation_type` | `id int(10) unsigned AI PK`, `typeName varchar(64) NOT NULL`; utf8mb4 | **16**: 1 Geste, 2 Stehen, 3 Knien, 4 Gehstil, 5 Angst, 6 Sport, 7 Sitzen, 8 Liegen, 9 Medic, 10 Handwerk, 11 Tanzen, 12 Kampf, 13 Erotic, 14 Police, 15 Sonstige, 16 Haltung |
| `walkingstylelist` | `id int(11) AI PK`, `displayName varchar(128) NOT NULL`, `movementClipset varchar(256) NOT NULL`; utf8mb4; AUTO_INCREMENT=39 | **37** (ids 1–36, 38; keine id 37). Sonderzeile id 38 `Normal` → `movementClipset='remove'`. Doppelter Clipset: id 4 `Business` und id 35 `Aufpassen` = `move_m@business@a`. Keine `Platzhalter`-Zeile. |
| `characters.anim1` … `anim9` | je `int(11) NOT NULL DEFAULT -1` | 4 Charaktere in der Live-DB; belegt nur 1 Slot (Charakter 1: `anim3=2`). Keine Slot-ID verweist auf eine fehlende `animation_list`-Zeile. |

Verteilung `animation_list.animType`: Geste 86, Tanzen 76, Sitzen 23, Haltung 15, Erotic 15, Stehen 13, Sport 10, Liegen 10, Sonstige 8, Knien 6, Gehstil 5, Handwerk 2; Medic/Kampf/Police/Angst ohne Einträge.
Verteilung `animFlag`: 1 (128×), 49 (70×), 9 (62×), 47 (5×), 2/10/31/50 (je 1×: ids 72 „Knien Ergeben“, 79 „Liegen“, 124 „Angeln“, 109 „Stehend Ergeben“).
Typ 4 „Gehstil“ in `animation_list` (ids 136–140) sind **Steh-Animationen** mit Flag 49 (z. B. `move_injured_generic`/`idle`), keine Laufstile.

Beispielzeilen `animation_list`:

| id | displayName | animType | animDict | animName | animFlag | isPlayerAnim |
|---|---|---|---|---|---|---|
| 1 | Umarmung | 1 | mp_ped_interaction | hugs_guy_a | 49 | 1 |
| 2 | Küssen weiblich | 1 | mp_ped_interaction | kisses_guy_b | 1 | 1 |
| 281 | Hund - Mops - Sitzen und Kratzen | 15 | creatures@pug@amb@world_dog_sitting@idle_a | idle_a | 47 | 0 |

Beispielzeilen `walkingstylelist`: `1 Verletzt move_injured_generic`, `22 Gangster 1 move_m@gangster@generic`, `38 Normal remove`.

**Kein** DB-Feld für den gewählten Laufstil – der Laufstil ist nicht persistiert (§6).

DB-Zugriffe des Systems:

| Ort | Abfrage |
|---|---|
| LA:26 | `SELECT animation_list.id, isPlayerAnim, displayName, animFlag, animDict, animName, animation_type.typeName FROM animation_list INNER JOIN animation_type ON animation_type.id = animation_list.animType` |
| LA:76 | `SELECT * FROM walkingstylelist` |
| AN:24 | `SELECT * FROM animation_list WHERE id = ` + animID (String-Verkettung, int) – pro Slot beim Login (CH:698-706, 9 Abfragen, synchron über `.Result`) |
| CH:3080 | `SELECT anim1 … anim9 FROM characters WHERE id = @charId` (parametrisiert) |
| CH:3110 | `SELECT id, displayName FROM animation_list WHERE id IN (…)` (String-Join aus int) |
| CH:2839 | `UPDATE characters SET anim<key> = <animID> WHERE id = <characterID>` (**einziger Schreibzugriff**; Spaltenname aus Client-`key` zusammengesetzt) |

### 1.2 Laufzeit-Zustand

| Ort | Feld | Bedeutung |
|---|---|---|
| VAR:92 | `AnimationList` (String, JSON) | Spieler-Animationen ohne Platzhalter (LA:42-46, 59) |
| VAR:93 | `PedAnimationList` (String, JSON) | Tier-Animationen (`isPlayerAnim=0`) (LA:47-50, 60) |
| VAR:94 | `WalkingStyleList` (String, JSON) | Laufstile ohne Platzhalter (LA:88-96) |
| VAR:195 | `carryPlayers` `Dictionary<int,int>` | Träger-AccountID → getragene AccountID |
| CH:272-273 | `currentAnimDict`, `currentAnimName` | zuletzt gestartete Animation (für `Client:StopAnim`) |
| CH:284 | `animationKeys` `Dictionary<int, AnimationHandler>` | Slots 1–9; Wert `null` = leer |
| AH:9-12 | `AnimationHandler { animDict, animName, animFlag, displayName }` | |
| CH | `animation`, `itemUse`, `animationLoop`, `isFishing`, `dead`, `cuffed`, `policeCuffed`, `respawn`, `smgKnockdown`, `pedID` | Prüfgrößen (Felder bereits im Port in P-CH vorhanden; `pedID` → `pedId` P-CH:36) |

JSON-Formate an den Client:
- Animationsliste (LA:100-114): `[{id, displayName, animDict, animName, animFlag, typeName}]`
- Laufstile (LA:116-124): `[{id, displayName, movementClipset}]`
- Slots (AE:50-56, CH:817-857): `[{displayName, keybind}]`, leerer Slot → `displayName = " "` (ein Leerzeichen, CH:828/850)

---

## 2. Remote-Events

### 2.1 Client → Server

| Event | Argumente | Handler | Auslöser im Client |
|---|---|---|---|
| `press_f5` | – | PF5:13-24 | KB F5 (Fenster öffnen) |
| `animation_playAnim` | `string dict, string name, int flag` | AE:14-27 | AV `playAnim` → `mp.trigger` → WA:11-13 |
| `animation_bindkey` | `int key, int animID` | AE:29-37 → CH:2821-2848 | AV `bindKey` → WA:15-17 |
| `player_animclip_set` | `string val` | AE:39-47 | AV `playAnimclipset` → PJ:149-155 (nur wenn nicht betrunken) |
| `menu_Anim_StopAnim` | – (Client hängt evtl. `interactionID` an, §3.3) | PN:14-27 | N-Radialmenü Eintrag 1 |
| `menu_Anim_Play1` … `menu_Anim_Play9` | – (dito) | PN:29-194 (Methode für 8 heißt `menu_Anim_Pla8`, PN:163) | N-Radialmenü Einträge 2–10 |
| `press_n0` … `press_n9` | – | **kein Handler** (BUG-02) | KB:587-753 (Nummernblock 0x60–0x69), KB:787-800 (Minus → `press_n0`) |
| `fpsync.update` | `float camPitch, float camHeading` (beide 0…1 normiert, KB:1020, 1032) | FPE:16-25 | KB:1042-1045, alle >100 ms solange B gehalten |
| `pointingStop` | – | FPE:27-38 | KB:28-35 (B losgelassen) |
| `menu_ped_carry` | `object interactionAccID` (AccountID) | MPE:730-833 | X-Menü Slot 10 (PJ:235; Server-Variante ME:163-168) |
| `menu_ped_stop_carry_key` | – | MPE:835-877 | **kein Client-Aufrufer** (nur intern über `carry_forceStop`) |
| `carry_forceStop` | – | MPE:880-884 → `menu_ped_stop_carry_key` | PEV:4-10 (beim Einsteigen, wenn `isCarrying`) |
| `menu_ped_stop_carry` | `int interactionAccID` | MPE:886-926 | **kein Client-Aufrufer** |
| `press_e` | – | PE:78-105 (Tragen-Zweig vor allen E-Aktionen) | KB E |

### 2.2 Server → Client

| Event | Argumente | Sender | Empfänger |
|---|---|---|---|
| `animation_sendData` | `string animList, string slotList, string walkList` | CH:837 (Login, CH:763) | WA:23-27 speichert Strings |
| `animation_updateKeybinds` | `string slotList` | CH:856 (nach Belegung) | WA:19-21 |
| `window_show` | `"Animation"` | PF5:21 | Fenstersystem |
| `mouse_set` | `true` | PF5:22 | |
| `Client:StopAnim` | `dict, name` | CH:2873 | PI:82-88 `stopAnimTask(dict,name,3.0)` |
| `Client:StopAnimInstant` | – | CH:2886, 2916 | PI:90-92 `clearTasksImmediately` |
| `Client:SyncStopAnim` | `Player` | CH:2878 an **alle** | PI:94-98 `clearTasks` (nicht lokal) |
| `Client:SyncStopAnimInstant` | `Player` | CH:2893, 2917 an alle | PI:100-104 |
| `player_freeze`, `player_itemUse`, `progress_visible`, `progress_value` | bool / Sekunden | CH:2781-2922 | |
| `fpsync.update` | `int finger_id, camPitch, camHeading` | FPE:21-23 an **alle anderen Spieler** (ohne Reichweitenfilter) | KB:1058-1100 |
| `player_carry_start` | `int carriedRemoteId` | MPE:829 | **kein Client-Handler** (KNOWN_ISSUES BUG-09) |
| `player_carried_start` | `int carrierAccID` | MPE:830 | CA:105-107 (Argument ignoriert) |
| `player_carry_stop` | – | MPE:872/921, PE:99, PD:329/381 | **kein Client-Handler** im Bestand |
| `player_carried_stop` | – | MPE:873/922, PE:100, PD:330/382 | CA:108-110 |
| `player_drunk` / `player_undrunk` | – | CH:721/732, IDR:80, IT:1000, ST:646 | PJ (setzt/entfernt Drunk-Clipset, `this.drunk`) |

### 2.3 Client-interne Events (NUI ↔ Client, `mp.trigger`)

| Event | Von | Wirkung |
|---|---|---|
| `animation_request` | AV `mounted` (AV:289-294) | WA:7-9: `components.Animation.setAnimationList(animStr, slotStr, walkStr)` |
| `animation_playAnim`, `animation_bindkey`, `player_animclip_set` | AV | Weiterleitung an Server (WA, PJ) |
| `player_animclip_remove` | AV (Laufstil „Normal“) | PJ:157-161 `resetMovementClipset(0.0)` (nicht betrunken) |
| `mouse_set` (false) | AV `close` | |
| `menu_sendCMD` | XMenu.vue (Hover) | XM:3-5 setzt `player.menuCommand` |

---

## 3. Abläufe (Prüfreihenfolge, Texte wörtlich)

### 3.1 Animationsfenster öffnen (F5)

1. Client KB F5 (0x74): abbrechen wenn `dead || cuffed || working || keycooldown || chat` oder Chat-Eingabe; wenn kein Fenster offen → `press_f5`; wenn `"Animation"` offen → `components.Animation.dismiss()`, Cursor aus (KB:491-503).
2. Server PF5:16-23: nur wenn Charakter geladen → Log `F5`, `window_show "Animation"`, `mouse_set true`. **Keine weiteren Prüfungen.**
3. AV `mounted` → `animation_request` → WA:8 übergibt die beim Login empfangenen JSON-Strings.
4. Datenquelle: Login → `sendAnimationList()` (CH:817-838): ist `pedID != 0` (Tier-Ped), wird `PedAnimationList` statt `AnimationList` gesendet (CH:821, 837).

### 3.2 Animation aus der Liste abspielen (`animation_playAnim`, AE:14-27)

Prüfreihenfolge:
1. `player.CurrentWeapon != Unarmed` → still return (AE:17).
2. Charakter nicht geladen → still return (AE:19).
3. Im Fahrzeug → nichts (AE:21).
4. `stopAnimation()` (nur wirksam wenn `animation && !itemUse`, CH:2869), dann `playAnimation(dict, name, flag, -1)` (Dauer endlos, Waffe → Unarmed, `SetSharedData("anim", true)`).

**Keine Prüfung** von `dead`, `cuffed`, `itemUse`, `isFishing`, keine Prüfung, ob `dict/name/flag` in `animation_list` stehen (Exploit A-01).

### 3.3 Schnell-Animation über N-Radialmenü (`menu_Anim_*`)

Client:
1. N gedrückt (KB:365-388): abbrechen wenn im Fahrzeug oder `dead || cuffed || working || training || keycooldown || chat` / Chat-Eingabe. Baut `getAnimItems()` (PJ:275-289): Eintrag `{id:1, "Animation Abbrechen", close.png, menu_Anim_StopAnim}`, danach je Slot i=1…9 `{id:i+1, title: SharedData "anim{i}DisplayName", image: "dot.png" wenn Titel == "Keine Animation gespeichert" sonst "anim.png", command: "menu_Anim_Play{i}"}`. Öffnet `XMenu`.
2. N losgelassen (KB:391-410): wenn `menuCommand != ""`: im Fahrzeug → `callRemote(cmd)`; sonst **nur wenn `player.interactionID > 0`** → `callRemote(cmd, interactionID)`. `interactionID` startet mit −1 (PJ:46) und wird nur beim X-Menü auf eine Entität gesetzt (KB:317) → Bug A-02.

Server `menu_Anim_PlayN` (PN:29-194), Prüfreihenfolge für N = 1, 2, 3, 7, 8, 9:
1. Waffe ≠ Unarmed → return.
2. Charakter fehlt → return.
3. `isFishing` → return. 4. `itemUse` → return. 5. im Fahrzeug → return. 6. `animationKeys[N] == null` → return.
7. `stopAnimation()`; `playAnimation(slot.animDict, slot.animName, slot.animFlag, -1)`.

Abweichungen:
- N = 4, 6 (PN:82-100, 124-141): Waffenprüfung `CurrentWeapon != Unarmed && Vehicle == null` (wirkt wie oben, da im Fahrzeug später ohnehin return).
- N = 5 (PN:102-122): Abspielen steht **innerhalb** `if (IsInVehicle)` und direkt danach `if (IsInVehicle) return` → **Slot 5 spielt nie** (Bug A-03).
- `animationKeys[N]` mit fehlendem Schlüssel würde `KeyNotFoundException` werfen; beim Login werden alle 9 Schlüssel angelegt (CH:698-706), daher praktisch nicht erreichbar.

`menu_Anim_StopAnim` (PN:14-27): Charakter fehlt → return; `isFishing` → return; nur wenn `!dead && !cuffed && Vehicle == null` → `stopAnimation()` und `SetSharedData("player_freeze", false)`.

Keine Meldungstexte in PN.

### 3.4 Nummernblock (`press_n0` … `press_n9`)

Client KB:587-753: abbrechen wenn `dead || cuffed || working || keycooldown || chat`, ein Fenster offen ist oder Chat-Eingabe. n1–n3, n7–n9: nur zu Fuß und nicht im Wasser/Fallen/Klettern/Springen/Luft. n0, n4, n5, n6 und Minus (0xBD → `press_n0`, KB:787-800): **auch im Fahrzeug** (`isInAnyVehicle(false) || …`). Cooldown je Taste (KB:862-881).
Server: **kein Handler** → die Events verpuffen (BUG-02). Die Bedeutung (Slot 1–9 abspielen, 0 = abbrechen?) ist im Bestand **nirgends festgelegt**; die Fahrzeug-Freigabe für 0/4/5/6 passt zu den abweichenden Waffenprüfungen in `menu_Anim_Play4–6` (PN:86, 106, 128), ist aber nur ein Indiz → Betreiberfrage §11.

### 3.5 Slot belegen (`animation_bindkey`, AE:29-37 → CH:2821-2848)

UI: In der Liste „Taste“-Button → `showKey(anim)` merkt `bindKeyData = anim`, wechselt zu Tab „Slot Belegung“ mit `setKey = true` (AV:263-267); Klick auf Slot → `bindKey(anim.keybind)` → `animation_bindkey(numKey, bindKeyData.id)`, danach Fenster schließen (AV:268-273).

Server:
1. Charakter fehlt → return.
2. Bestehenden Eintrag `key` aus `animationKeys` entfernen, neu `Animations.getAnimation(animID).Result` eintragen (CH:2823-2828) – `animID == -1` → `null`; unbekannte ID → `null`.
3. `UPDATE characters SET anim{key} = {animID} WHERE id = {characterID}` (CH:2839-2840).
4. `Notification.send(player, "green", "Animation", "Du hast den Keybind geändert!")` (CH:2844).
5. `sendNewKeybinds()` → `animation_updateKeybinds` (CH:2846); `LoadPlayerSavedAnims()` → SharedData `anim1DisplayName…anim9DisplayName` (CH:2847, 3071-3138).

**Keine** Prüfung von `key ∈ 1…9` und `animID` (Existenz, Platzhalter, `isPlayerAnim`) – Bug A-04/A-05.

### 3.6 Laden beim Login

- CH:329 `LoadPlayerSavedAnims()` (2 DB-Abfragen; Default-Text `"Keine Animation gespeichert"` CH:3097; setzt SharedData `anim{i}DisplayName` CH:3133-3137).
- CH:698-706: 9× `Animations.getAnimation(anim{i}).Result` → `animationKeys`.
- CH:763: `sendAnimationList()` → `animation_sendData`.

### 3.7 Animationskern (bereits portiert, P-AS/P-AC)

| Methode | Bestand | Port |
|---|---|---|
| `playAnimation(dict,name,flag=49,duration=3000,freeze,progressbar,ignoreitemuse,keepWeapon)` | CH:2781-2819 | P-AS:19-47 (Client spielt über `iv:anim:play`, P-AC:14-20) |
| `playAnimationLoop` | CH:2850-2865 | P-AS:50-58 |
| `stopAnimation` | CH:2867-2880 | P-AS:60-71 |
| `stopAnimationInstant` | CH:2882-2895 | P-AS:73-84 |
| `mustStopAnimation` | CH:2897-2905 | P-AS:86-94 |
| `cancelCurrentAction` | CH:2911-2922 | **nicht in P-AS** (Verwendung gehört zu anderen Systemen; vor PLY-04-Abschluss prüfen, ob es woanders portiert ist) |

---

## 4. Laufstile

Bestand:
1. AV Tab „Gehstile“ listet `walkingstylelist` (20 je Seite, 2 Seitenknöpfe hart codiert AV:154-162).
2. Klick: `movementClipset == "remove"` → `player_animclip_set("none")` und `player_animclip_remove`; sonst `player_animclip_set(clipset)` (AV:280-287).
3. Client PJ:149-155: nur wenn `!this.drunk`: `requestAnimSet(val)`, `setMovementClipset(val, 1)`, dann `callRemote("player_animclip_set", val)`. Bei `"none"` wird also auch `requestAnimSet("none")` aufgerufen.
4. Server AE:39-47: Charakter geladen → `SetSharedData("walkingStyle", val)` – **ohne jede Prüfung** (Exploit A-06).
5. Anwendung auf alle Spieler: PI:840 `render`-Loop (jedes Frame) → PI:870-889 für **jeden** Spieler: `walkingStyle != "none"` → `requestAnimSet` + `setMovementClipset(…, 1)`; `"none"` → `resetMovementClipset(0.0)`.

Wechselwirkung Trunkenheit (gehört zu Konsum/ECO, hier nur Abhängigkeit):
- Login: `drunkLevel >= 0.51` → `walkingStyle = "move_m@drunk@verydrunk"`, sonst `"none"` (CH:718-733) → gewählter Laufstil geht beim Relog verloren.
- `IDR:76-86` setzt Drunk-Clipset; `IT:1002` (Kochsalzlösung, Item 125) und `ST:643-651` setzen `walkingStyle = "none"` → gewählter Laufstil wird überschrieben.
- Der Server prüft bei `player_animclip_set` **nicht** `drunk`; ein manipulierter Client kann den Drunk-Gang überschreiben.

---

## 5. Zeigen (Finger-Pointing, Taste B)

Client KB:12-36 (B gedrückt): abbrechen wenn `dead || cuffed || working || keycooldown || chat`, Fenster offen, Chat-Eingabe; nur zu Fuß/nicht im Wasser/Fallen/Klettern/Springen/Luft, nicht im Fahrzeug → `pointing.start()`.
`pointing.start` (KB:962-978): `anim@mp_point` laden (Busy-Wait `mp.game.wait(0)`), Waffe ausblenden, ConfigFlag 36, `taskMoveNetwork("task_mp_pointing", …)`, `setInterval(process, 0)`.
`process` (KB:1009-1048): Pitch auf −70…42 → 0…1, Heading −180…180 → 0…1, Kollisions-Raycast, MoveNetwork-Signale; alle >100 ms `callRemote("fpsync.update", camPitch, camHeading)`.
B losgelassen (KB:28-35): wenn zu Fuß-Bedingungen erfüllt → `pointingStop`; immer `pointing.stop()`.

Server:
- `fpsync.update` (FPE:16-25): `SetSharedData("fingerpoint", true)` bei **jedem** Update; sendet `fpsync.update(finger_id, pitch, heading)` an **alle** anderen Spieler (`NAPI.Pools.GetAllPlayers()`), keine Prüfung (Charakter, tot, gefesselt, Fahrzeug, Rate).
- `pointingStop` (FPE:27-38): nur wenn nicht im Fahrzeug → `fingerpoint = false`, `stopAnimation()`.
- `finger_id` = `player.Id` (PC:31).

Fremde Clients (KB:1058-1100): nur wenn `getVariable("fingerpoint")`; startet MoveNetwork, beendet nach 250 ms ohne Update (125-ms-Intervall).

---

## 6. Tragen

### 6.1 Start `menu_ped_carry` (MPE:730-833)

Menü: Client PJ:235 Slot 10 „Tragen“ immer im Personen-X-Menü; Server-Menü ME:163-168 nur als Fallback, wenn Slot 10 frei.

Prüfreihenfolge und Texte (alle `"red", "Tragen"`):
1. Argument `null` → `"Ungültiger Spieler!"` (MPE:735-738).
2. `Convert.ToInt32` scheitert → `"Ungültiger Spieler!"` (MPE:741-749).
3. `targetAccID <= 0` → `"Ungültiger Spieler!"` (MPE:752-755).
4. Eigener Charakter fehlt → still return (MPE:758).
5. Ziel nicht online → `"Spieler nicht gefunden!"` (MPE:759-762).
6. Ziel `dead && respawn` (Koma) → `"Du kannst keine Person im Koma tragen!"` (MPE:767-770).
7. Ziel weder `dead && !respawn` noch `cuffed || policeCuffed` noch `smgKnockdown` → `"Du kannst nur Personen tragen die liegen (tot) oder gefesselt sind!"` (MPE:773-780).
8. Träger trägt schon → `"Du trägst bereits jemanden!"` (MPE:783-787).
9. Ziel wird schon getragen → `"Diese Person wird bereits getragen!"` (MPE:790-794).
10. Abstand > 2 m → `"Du bist zu weit weg!"` (MPE:797-801).
11. Träger oder Ziel im Fahrzeug → `"Du kannst im Fahrzeug niemanden tragen!"` (MPE:804-808).

Erfolg: `carryPlayers[carrier] = target` (MPE:813); SharedData Träger `carry = target.player.Id`, `isCarrying = true`, Ziel `beingCarried = true` (MPE:820-822); Animationen Träger `missfinale_c2mcs_1/fin_c2_mcs_1_camman` Flag 49, Ziel `nm/firemans_carry` Flag 33 (beide endlos, MPE:825-826); Events `player_carry_start(remoteId)`, `player_carried_start(carrierAccID)` (MPE:829-830); `"green","Tragen","Du trägst jetzt die Person! Drücke E um loszulassen."` (MPE:832).

Fehlende Prüfungen: Träger selbst tot/gefesselt (serverseitig nicht geprüft; Client sperrt X nur lokal), Ziel = Träger selbst (nicht geprüft).

### 6.2 Absetzen

| Pfad | Ort | Verhalten | Texte (`"yellow","Tragen"`) |
|---|---|---|---|
| E | PE:78-105 (nach `chatOpen`- und Paintball/FracFight-Sperre PE:68-74) | Eintrag entfernen, `carry=-1`, `isCarrying=false`, Ziel an Trägerposition, beide `stopAnimation`, Events | Träger `"Du hast aufgehört zu tragen!"`, Ziel `"Du wurdest abgesetzt!"` (PE:102-103). **Setzt `beingCarried` nicht zurück, keine Fessel-Animation.** |
| `menu_ped_stop_carry_key` / `carry_forceStop` | MPE:835-884 | wie E, zusätzlich `beingCarried=false` und bei gefesseltem Ziel `mp_arresting/idle` Flag 1 freeze | dieselben Texte (MPE:875-876). Ist das Ziel offline → return **ohne** Eintrag zu löschen (MPE:845). |
| `menu_ped_stop_carry` (gezielt) | MPE:886-926 | Prüfung `"red","Tragen","Du trägst diese Person nicht!"` (MPE:897); setzt **nur** `carry=-1` (MPE:905), nicht `isCarrying`/`beingCarried` | dieselben Texte (MPE:924-925) |
| Tod/Koma Träger | PD:295-333 | wie `stop_carry_key` | Ziel: `"Du wurdest abgesetzt, da der Träger ins Koma gefallen ist!"` (PD:332) |
| Tod/Koma Getragener | PD:335-385 | dito | Träger: `"Du hast aufgehört zu tragen, da die Person ins Koma gefallen ist!"` (PD:384) |

PD-Aufrufe in allen fünf Todespfaden: Halloween (PD:92-94), FracFight (120-122), SMG-Knockdown (147-148), Paintball (178-180), Standard (235-237).
**Kein** Aufräumen beim Disconnect (`ServerEvent/PlayerDisconnect.cs` enthält kein `carry`) → Bug A-09.

### 6.3 Client (CA)

- DataHandler `carry` (CA:18-34) und StreamIn/Out (CA:37-61) pflegen eine Liste Träger→Getragener (Remote-IDs).
- 1500-ms-Intervall (CA:64-102): spielt fehlende Animationen bei Träger und Getragenem nach, `attachTo(carrier, 0, 0.15, 0.27, 0.63, 0.5, 0.5, 0.0, …, 2, false)` wenn nicht angehängt.
- `render` (CA:113-126): `isCarrying` → Springen (22) und Einsteigen (23) gesperrt; lokal getragen → alle Controls aus außer 1, 2, 200.
- PEV:7-9: beim Einsteigen mit `isCarrying` → `carry_forceStop`.
- F2/F3/F4 gesperrt während `isCarrying || beingCarried` (KB:426, 448, 471).

---

## 7. UI – `Animation.vue` (AV)

| Element | Zeilen | Verhalten |
|---|---|---|
| Tabs | AV:19-23 | `Animationen`, `Slot Belegung`, `Gehstile` → `showWindow(w)`; Wechsel auf „Slot Belegung“ ohne gewählte Animation setzt `setKey=false` (AV:274-279) |
| Slot-Liste | AV:24-45 | `v-for anim in keybinds :key="anim.id"` (Slots haben **kein** `id`), Text `Slot {{keybind}}`, Belegungsknopf nur bei `setKey` |
| Animationsliste | AV:47-121 | Filterfeld (Enter → `search`), Tabelle Name/Kategorie (`typeName`)/Abspielen/Taste, 13 Seitenknöpfe hart codiert (AV:86-120) |
| Gehstile | AV:125-163 | Tabelle, Kategorie fest „Gehstil“, 2 Seitenknöpfe |
| `setAnimationList(d1,d2,d3)` | AV:215-222 | übernimmt Listen, Seite 0 |
| `showAnimPage(p)` | AV:223-237 | 20 je Seite; **Suchergebnisse nur 19 je Seite** (`< (page+1)*20 - 1`, AV:227) |
| `search()` | AV:247-259 | nur **Präfix**-Vergleich, case-insensitive |
| `playAnim(a)` | AV:260-262 | `mp.trigger('animation_playAnim', animDict, animName, animFlag)` |
| `showKey(a)` / `bindKey(n)` | AV:263-273 | siehe §3.5; schließt danach das Fenster |
| `playAnimclipset(v)` | AV:280-287 | siehe §4 |
| `close()` | AV:211-214 | `mouse_set false`, `dismiss()` |
| `mounted` | AV:289-294 | leert Listen, `animation_request` |

Kapazität: 13 × 20 = 260 Einträge – reicht knapp für 259 Spieler-Animationen; jede weitere Animation ist ohne Suche nicht erreichbar (Bug A-12). `page` wird zwischen beiden Tabs geteilt.

---

## 8. SharedData / State Bags

| Schlüssel | Setzer | Leser | Port |
|---|---|---|---|
| `anim` (bool) | CH:2789/2876/…, P-AS | andere Systeme | vorhanden, geschützt (P-SG:15) |
| `anim1DisplayName` … `anim9DisplayName` | CH:3136 | PJ:281 (nur eigener Client) | **fehlt**; Empfehlung: privates Event statt global replizierter State Bag |
| `walkingStyle` (`none` / Clipset) | AE:45, CH:720/731, IDR:82, IT:1002, ST:648 | PI:879-886 (alle Spieler, jedes Frame) | Server-Setzer nur in P-LC:56/63 und `server/inventory/use/food.ts:61`; **kein Client-Anwender** für fremde Spieler, **kein** Server-Handler `player_animclip_set` |
| `fingerpoint` (bool) | FPE:18/32 | KB:1061 | vorhanden (P-KS:159-168, P-KC:530) |
| `finger_id` (int) | PC:31 | FPE:22 | vorhanden (`server/auth/login.ts:51`); im Port nicht nötig (Server-ID wird direkt gesendet, P-KS:162) |
| `carry` (RemoteId / −1) | MPE:820 u. a. | CA:18-61 | vorhanden (P-CS:58, 71) |
| `isCarrying`, `beingCarried` (bool) | MPE:821-822 u. a. | CA:114, KB:426/448/471 | vorhanden (P-CS, P-IC:182/218, P-KC:44), geschützt (P-SG:15-17) |
| `player_freeze` (bool) | PN:24, CH:2920 | – | Teil anderer Systeme |

---

## 9. Port-Abgleich (`IslandV-FiveM/src`)

| Funktion | Bestand | Port | Status |
|---|---|---|---|
| Animationskern play/loop/stop/stopInstant/mustStop | CH:2781-2905 | P-AS:19-94, P-AC:14-36 | **vorhanden** |
| `cancelCurrentAction` | CH:2911-2922 | nicht in P-AS | **prüfen** (evtl. in anderem Modul) |
| Listen laden (`animation_list`+`animation_type`, `walkingstylelist`) | LA, MAIN:175-176 | – | **fehlt** |
| Slots laden `anim1–9` | CH:698-706 | P-CH:342 lädt IDs in `animationSlots` (Default 0 statt −1) | **teilweise** (keine Auflösung zu Animationen) |
| `animation_sendData` / `animation_updateKeybinds` | CH:817-857 | – | **fehlt** |
| `anim{i}DisplayName` | CH:3071-3138 | – | **fehlt** |
| `press_f5` → Fenster | PF5 | P-KS:52-56, P-KC:340-348 | **vorhanden** |
| Client-Brücke `animation_request` / `animation_playAnim` / `animation_bindkey` | WA | – | **fehlt** (STATUS.md:219: „3 gehören zum Animationsmenü“) |
| Server `animation_playAnim` | AE:14-27 | – | **fehlt** |
| Server `animation_bindkey` | AE:29-37, CH:2821-2848 | – | **fehlt** |
| Server `player_animclip_set` | AE:39-47 | – (Client sendet es, P-PS:128-133) | **fehlt** |
| Client `player_animclip_set`/`_remove`, Drunk-Clipset | PJ:149-161 | P-PS:120-136 | **vorhanden** |
| Laufstil fremder Spieler anwenden | PI:879-886 | – | **fehlt** (Empfehlung: `AddStateBagChangeHandler('walkingStyle')` statt Render-Loop) |
| `menu_Anim_StopAnim`, `menu_Anim_Play1–9` | PN | – | **fehlt** |
| N-Radialmenü (`getAnimItems`, Taste N) | KB:363-411, PJ:275-289 | – (P-PS:12 verweist auf PLY-05) | **fehlt** |
| Nummernblock `press_n0–9` (Client) | KB:587-800 | P-KC:53-66, 412-415 | **vorhanden** (Kommentar nennt BUG-23) |
| Nummernblock Server-Handler | – (BUG-02) | – | **fehlt** (Entscheidung §11) |
| Zeigen Client | KB:958-1100 | P-KC:100-118, 449-563 | **vorhanden** |
| Zeigen Server | FPE | P-KS:158-168 (Argumentprüfung `num(-1000,1000)`, Charakterprüfung) | **vorhanden**, Broadcast an alle unverändert |
| Tragen Server | MPE:730-926, PE:78-105, PD:295-385 | P-CS:26-153, P-IS:212-268 | **vorhanden**, inkl. Disconnect-Aufräumen (P-CS:129-153, P-IS:265-268) und vereinheitlichtem Absetzen (P-CS:69-80) |
| Tragen Client | CA | P-IC:172-228 | **vorhanden** (Getragener hängt sich selbst an; `player_carried_start` liefert jetzt Server-ID P-CS:64) |
| `carry_forceStop` beim Einsteigen (Client) | PEV:7-9 | Server-Handler P-IS:228-231 vorhanden, **Client-Aufrufer fehlt** | **teilweise** (Einsteigen ist über Control 23 gesperrt, P-IC:220) |
| `/setAnim`, `/fx` | SA | nicht geprüft | **unklar** |

---

## 10. Bugs / Exploits (mit Port-Empfehlung)

| ID | Schwere | Befund | Beleg | Port-Empfehlung |
|---|---|---|---|---|
| A-01 | **Hoch (Exploit)** | `animation_playAnim` übernimmt beliebige `dict/name/flag` vom Client; keine Prüfung von `dead`, `cuffed`, `itemUse`, `isFishing`. Gefesselte/verletzte Spieler können eigene Animationen starten, beliebige (auch nicht freigegebene) Animationen/Flags sind möglich. | AE:14-27 | Server prüft gegen geladene Liste (Tupel dict+name+flag oder besser ID) und `isPlayerAnim` passend zu `pedId`; Sperren wie PN (Waffe, Fahrzeug, `itemUse`, `isFishing`) **plus** `dead`, `cuffed`, `policeCuffed`, getragen/tragend. Eventname/Signatur bleibt, solange die UI unverändert ist. |
| A-02 | Hoch | N-Radialmenü sendet zu Fuß nur, wenn `player.interactionID > 0` – ohne vorherige X-Interaktion passiert nichts; danach wird eine veraltete AccountID mitgeschickt. | KB:398-403, PJ:46, KB:317 | Eigener Pfad für das Animationsmenü: Befehl ohne Ziel senden (wie im Fahrzeug). |
| A-03 | Mittel | `menu_Anim_Play5` kann nie abspielen (Abspielen nur im Fahrzeug, dort sofort return). | PN:112-119 | Wie Slots 1–3/7–9 implementieren. |
| A-04 | Mittel | `animation_bindkey` ohne Bereichsprüfung: `key` ∉ 1…9 erzeugt `anim{key}` → SQL-Fehler nach bereits geändertem Dictionary; Slot-Dictionary wächst. | CH:2821-2840 | `key` 1…9 erzwingen, Spaltenname aus Whitelist, parametrisierte Abfrage. |
| A-05 | Mittel | `animID` ungeprüft: Platzhalter, Tier-Animationen oder unbekannte IDs werden gespeichert. | CH:2828, 2839 | Gegen Cache prüfen; `-1` = Slot leeren erlauben (wird im Bestand von der UI nicht angeboten → Betreiberfrage). |
| A-06 | **Hoch (Exploit/Stabilität)** | `player_animclip_set` setzt beliebigen String als `walkingStyle`, den **jeder** Client jedes Frame mit `requestAnimSet` lädt; überschreibt auch den Drunk-Gang. | AE:39-47, PI:879-886 | Wert gegen `walkingstylelist` (+ `none`) prüfen, bei `drunk` ablehnen. |
| A-07 | Mittel (Performance) | Laufstil aller Spieler wird in jedem Frame neu gesetzt. | PI:840, 870-889 | State-Bag-Änderungshandler + Anwendung beim Einstreamen. |
| A-08 | Mittel (Performance/Missbrauch) | `fpsync.update` ohne Ratenbegrenzung, Broadcast an alle Spieler unabhängig von Entfernung, `SetSharedData` bei jedem Update (~10/s). | FPE:16-25 | Rate-Limit (~10/s), nur Spieler im Umkreis/Scope, `fingerpoint` nur bei Zustandswechsel setzen; tot/gefesselt/Fahrzeug serverseitig ablehnen. |
| A-09 | Hoch | Tragen: Disconnect räumt `carryPlayers` nicht auf; `stop_carry_key` bricht bei offline-Ziel ohne Aufräumen ab → Träger bleibt dauerhaft „tragend“ (Springen/Einsteigen/F2–F4 gesperrt, kann niemanden mehr tragen). | MPE:843-845, `ServerEvent/PlayerDisconnect.cs` | Im Port **behoben** (P-CS:83-92, 129-153). |
| A-10 | Mittel | E-Absetzen setzt `beingCarried` nicht zurück und spielt keine Fessel-Animation; `menu_ped_stop_carry` setzt `isCarrying`/`beingCarried` nicht zurück. | PE:83-103, MPE:905 | Im Port **behoben** (gemeinsames `release`, P-CS:69-80). |
| A-11 | Niedrig | Tragen prüft serverseitig nicht, ob der Träger selbst tot/gefesselt ist; im Port ebenfalls nicht. | MPE:758, P-CS:26-66 | Prüfung `c.dead || c.cuffed || c.policeCuffed` ergänzen (Meldungstext → Betreiberfrage, da im Bestand keiner existiert). |
| A-12 | Niedrig | UI: Suchseiten 19 statt 20 Einträge, 13/2 Seitenknöpfe hart codiert, geteilte `page`, `:key="anim.id"` auf Slots ohne `id`, nur Präfixsuche. | AV:227, 86-120, 154-162, 28 | UI unverändert lassen (Pflicht: Funktionsumfang erhalten); Korrekturen nur nach Freigabe. |
| A-13 | Niedrig | Doppelte Slot-Animation: `LoadPlayerSavedAnims` bricht nach dem ersten Treffer ab → zweiter Slot mit derselben ID zeigt „Keine Animation gespeichert“. | CH:3119-3126 | Namen je Slot aus Cache auflösen. |
| A-14 | Niedrig (Performance) | Login: 9 synchrone DB-Abfragen (`.Result`) + 2 weitere für dieselben Daten; Listen als volle JSON-Strings an jeden Spieler. | CH:698-706, 3071-3138 | Listen beim Start cachen, Slots aus Cache auflösen, eine Abfrage. |
| A-15 | Niedrig | `player_carry_start`/`player_carry_stop` ohne Client-Handler im Bestand (BUG-09); `player_carried_start` sendet AccountID statt Remote-ID. | MPE:829-830 | Im Port gelöst (P-IC:197-210). |
| A-16 | Info | Laufstil nicht persistiert; Drunk-Ende und Kochsalz setzen ihn auf `none`. | CH:718-733, IT:1002, ST:648 | Verhalten 1:1 übernehmen, sofern Betreiber nichts anderes entscheidet (§11). |
| A-17 | Info | E-Absetzen ist in Paintball/FracFight und bei offenem Chat gesperrt (Sperre vor dem Tragen-Zweig). | PE:68-80 | Im Port Reihenfolge prüfen (`onPressE('carry', …, true)` P-IS:260). |

---

## 11. Offene Betreiberfragen

1. **Nummernblock:** Sollen `press_n1–9` die Slots 1–9 abspielen und `press_n0`/Minus die Animation abbrechen? Sollen n0/n4–n6 im Fahrzeug funktionieren (Client erlaubt es, `menu_Anim_Play4–6` lehnen im Fahrzeug ab)? (BUG-02)
2. **N-Radialmenü:** Wird es in PLY-04 oder mit PLY-05 (X-Menü) portiert? Soll es zu Fuß ohne vorherige X-Interaktion funktionieren (Fix A-02)?
3. **`animation_playAnim`:** Darf die Signatur auf Animations-ID umgestellt werden (erfordert UI-Änderung `playAnim`), oder Prüfung über das Tupel dict+name+flag?
4. **Gesperrte Zustände:** Welche Zustände sollen Listen-Animationen sperren (tot, gefesselt, getragen, Item-Nutzung, Angeln)? Im Bestand nur Waffe und Fahrzeug.
5. **Slot leeren:** Soll ein Slot gelöscht werden können (UI bietet es nicht an)?
6. **Laufstil persistieren?** (neue Spalte → DB-Migration) oder wie im Bestand nur bis Relog/Drunk-Ende.
7. **Tier-Animationen** (`isPlayerAnim=0`, 5 Hunde-Animationen) – weiterhin nur für Spieler mit Ped-Modell (`pedId != 0`)?
8. **Platzhalter-Zeilen** (ids 80, 98–100, 180) und doppelter Laufstil (ids 4/35): bereinigen oder belassen?
9. **`/setAnim`, `/fx`** (nur Testserver, Admin ≥ 8): portieren?
10. **Zeigen:** Reichweite für den `fpsync.update`-Broadcast (z. B. Streaming-Distanz)?

---

## 12. Umfang der Port-Arbeit (Schätzung)

- Server: Listen-Cache und Ladevorgang, Slot-Auflösung/Belegung (parametrisiert), `animation_playAnim` mit Validierung, `player_animclip_set` mit Whitelist, `menu_Anim_StopAnim`/`Play1–9`, Numpad-Handler (nach Entscheidung), Login-Versand – ca. 250–350 Zeilen TypeScript.
- Client: Brücke `animation_request/_playAnim/_bindkey`, N-Radialmenü, Laufstil-Anwendung über State-Bag-Handler, `carry_forceStop` beim Einsteigen – ca. 100–150 Zeilen.
- UI: keine Änderung nötig (AV identisch).
- Tests: Validierung (Whitelist, Slot-Bereich, Sperrzustände), Slot-Persistenz, Laufstil-Whitelist; Ingame-Test von Animationen/Laufstil-Sync nur mit Serverumgebung möglich.
