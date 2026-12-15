# ADMINTAG – Unsichtbarer Spawn, Admin-Nametags, NUI-scrollHeight (15.12.2026)

Anlass: Betreibermeldungen vom VPS (Build 3751, ingame).

Stand: Code implementiert, Syntax geprüft (tsc server/client/tests/tests-client), Vitest erfolgreich.
**Ingame nicht getestet.** Die Client-Einbindung der Nametags (`initAdminNametags()` in `src/client/main.ts`) erfolgt
durch den Hauptstrang; bis dahin meldet `tests/client/server-client-events.test.ts` „ohne Empfänger: iv:admintag:set“.

## 1. Neuer Charakter unsichtbar, nicht schlag-/anvisierbar

### Ursache (belegt im Code)

1. `server/auth/login.ts` (`showLoginScreen`) schickt am Login-Bildschirm `iv:login:pedVisible false`; der Client
   (`client/modules/charselect.ts`) ruft `SetEntityVisible(PlayerPedId(), false, false)`. Die Sichtbarkeit eines
   Spieler-Peds wird von FiveM an alle Clients synchronisiert; unsichtbare Peds sind weder anvisierbar noch im Nahkampf
   treffbar.
2. Wieder eingeblendet wurde der Ped nur
   - durch die Charakterauswahl-Vorschau (`charselect_preview` → `iv:login:pedVisible true`) und
   - clientseitig im Handler `login_select` (`client/modules/login.ts`).
3. Ein neu angelegter Charakter läuft über `charselect_create` → `enterCharacter` → `selectCharacter` – ohne
   Vorschau (der Account hat noch keinen Charakter) und ohne `login_select`. Nichts setzte die Sichtbarkeit zurück.
4. Ein Modellwechsel erzeugt einen neuen (sichtbaren) Ped – aber `client/modules/skin.ts` `ensureModel` wechselt nicht,
   wenn das Modell schon stimmt. Der Client startet mit dem männlichen Freemode-Modell (`bootstrap.ts`), daher blieb
   **jeder neue männliche Charakter dauerhaft unsichtbar**; weibliche wurden zufällig durch den Modellwechsel sichtbar.

Routing-Buckets sind nicht die Ursache: Creator-Raum `100 + Account-ID`, danach `dimension = 1` → `0`
(`character/creator.ts`), wie im Bestand. `SetEntityInvincible` folgt `aduty` (player_loadData), ebenfalls nicht beteiligt.
Bestand (RageMP): `PlayerConnected.cs:60` setzte nur SharedData `invisible = true` (Alpha für andere), `LoginEvent.cs:210`
wieder `false`; ein lokales `SetEntityVisible` gab es dort nicht – die Lücke entstand mit dem Fix 12.12.2026.

### Behebung

`server/character/lifecycle.ts` `selectCharacter`: nach erfolgreichem Laden immer `iv:login:pedVisible true` –
für jeden Ladeweg (Auswahl, Neuanlage, künftige Wege). Der clientseitige Aufruf in `login_select` bleibt (harmlos).

Tests: `tests/character-create.test.ts` (Neuanlage ohne Vorschau → genau ein `pedVisible true`),
`tests/login-flow.test.ts` (bestehender Charakter: Laden sendet `pedVisible true`).

## 2. Admin-Nametags im Admindienst

### Bestand

`IslandV-Client/module/player/index.js` Zeilen 432–499 (render-Handler, `mp.nametags.enabled = false`):

- Betrachter im Admindienst **oder** mit `aShowName` (F7 / Admindienst ab Level 4): über jedem anderen Spieler mit
  `adminRank ≤ eigenem adminRank` der Text `Name (Spielername) [Charakter-ID]` (Schrift 4, Größe 0,4, weiß, Umriss),
  darunter Lebensbalken grün, bei Rüstung > 0 Leben links und Rüstung (blau 48/108/135) rechts.
- Über Admins im Dienst rot „Admindienst“ für Betrachter **ohne** Admindienst mit `adminRank ≤ Ziel-adminRank`,
  nicht bei `/spy`.
- Nicht während des X-Menüs, Abstand ≤ 1500.

Im Port fehlte der Zeichen-Teil komplett (nur `aShowName`/`player_aShow` waren übernommen).

### Umsetzung

| Teil | Datei |
|---|---|
| Liste Server-ID → Name, Charakter-ID nur für Betrachter (aduty oder showName), nach Rang gefiltert; Aktualisierung beim Umschalten, Charakter geladen, Spieler geht | `src/server/admin/nametags.ts` (registriert in `admin/index.ts`; Aufrufe in `admin/aduty.ts`, `keypress/index.ts` F7) |
| Zeichnen (natives DrawText/DrawRect, keine NUI → unabhängig vom UI-Design alt/neu) | `src/client/modules/admin-nametags.ts` |

Datenschutz: Die Zuordnung Name/Charakter-ID geht über `iv:admintag:set` nur an berechtigte Admins; alle anderen
erhalten eine leere Liste. Leben/Rüstung liest der Client aus dem synchronisierten Ped. Der Spielername ist
`GetPlayerName` (ohnehin für alle sichtbar). Hinweis: Die State Bags `name`/`charID` setzt `lifecycle.ts` weiterhin
öffentlich (Bestand: SharedData); kein Client liest sie bislang – Entfernen wäre eine separate Entscheidung.

Effizienz: 250-ms-Intervall baut die Zielliste aus den gestreamten Spielern (`aduty` per State-Bag-Handler
zwischengespeichert, einmaliges Lesen beim ersten Auftauchen; `spy`/`adminRank` nur für Admins im Dienst). Der
Frame-Tick (`setTick`) läuft nur, solange es Ziele gibt, sonst `clearTick`.

Abweichungen (technisch bedingt): Ankerpunkt = Kopfknochen + 0,5 m (RAGE lieferte die Position über `mp.nametags`);
Leben = (Ped-Health − 100) / 100 wie `IvPlayer.health` (RAGE-Skala 0–100).

Tests: `tests/admin-nametags.test.ts` (Freigabe/Filter/Hooks), `tests/chat.test.ts` (/aduty sendet Liste),
`tests/client/admin-nametags.test.ts` (Text, Skala, Hinweislogik, Tick nur bei Bedarf, keine Bag-Lesungen je Lauf).

## 3. NUI-Fehler „Cannot read properties of null (reading 'scrollHeight')“

Ursache: `ui/src/components/window/smartphoneApps/messages.vue` – `scrollBottom()` und `updated()` lasen
`document.querySelector('#sp_phone_msgChats')` ohne Null-Prüfung. Das Element existiert nur in der Chat-Ansicht
(`window == 'sms'`). Beim Öffnen der Nachrichten-App fordert `mounted` die Chatliste an; `setSmsMenuData` löst im Menü
`updated()` aus → `null.scrollHeight`. Ebenso `setSmsData` vor dem Neuzeichnen. Neue Charaktere bekommen seit
13.12.2026 ein Smartphone als Startitem – das erklärt plausibel das Auftreten beim neuen Charakter (welche Aktion die
App öffnete, geht aus dem Fehlerlog nicht hervor; andere ungeprüfte `scrollHeight`-Zugriffe gibt es in `ui/src` nicht).

Behebung: Null-Prüfung in `scrollBottom()`, `updated()` nutzt `scrollBottom()`. Alle übrigen `scrollHeight`-Zugriffe in
`ui/src` (SUPPORT.vue, groups.vue) waren bereits abgesichert; ein statischer Test prüft das für alle Dateien.

## Nachtrag 15.12.2026: Admindienst-Schriftzug entfernt

Betreiberentscheidung („admindienst über admins soll weg“): Der rote Schriftzug „Admindienst“ über Admins im Dienst wird nicht mehr gezeichnet. Entfernt: `dutyLabelVisible`, `setDuty`, der aduty-State-Bag-Handler und das Zwischenspeichern in `src/client/modules/admin-nametags.ts`. Die Admin-Nametags (Name, Accountname, Charakter-ID, Fraktion, Leben/Rüstung) für Admins im Dienst bzw. mit F7 bleiben unverändert. Der Frame-Tick läuft jetzt nur noch, wenn die Serverliste Spieler in Reichweite enthält.
