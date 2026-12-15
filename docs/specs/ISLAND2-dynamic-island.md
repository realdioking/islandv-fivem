# ISLAND2 – Dynamic Island und Handy-Startbildschirm (15.12.2026)

Status: **Code implementiert, Syntax geprüft, Tests erfolgreich, Vorschau (Vite, `?design=1&w=Smartphone`) in beiden
Designs bei 1920×1080 gemessen. Nicht ingame getestet.** Das Herausfahren beim Wegstecken im Design „Alt“ braucht
noch die Einfügung in `Window.vue` (Abschnitt 4).

## 1. Betreiberwunsch (wörtlich)

> „die Dynamic island ist etwas zu breit du kann etwas schmaler und wenn ein text nicht rein passt soll sie durch den
> island durch sliden von rechts nach links. wenn man das handy rausholt soll die dynamic island wenn sie aktiv ist
> weiterhin aktiv sein und anklickbar um das anruf fenster öffnen zu können oder man geht während eines aktiven anrufes
> in die anruf app und öffnet das anrufs fenster also nicht ziffernblatt. … Beim handy überschneiden sich die apps
> bisschen mit dem home button. die Dynamic Island soll immer schwarz sein. wenn dynamic island aufploppt am
> bildschirmrand so wie es gewollt es und ich dann handy öffne dann öffnet sich das handy hinter der dynamic island aber
> ich wollte ja das die dynamic island was aufploppt schon das handy ist und es beim rausholen halt komplett anzeigt statt
> nur quasi nur dieses obere stück.“

## 2. Umsetzung

| Wunsch | Umsetzung | Datei |
|---|---|---|
| schmaler | aktive Island 14vh statt 22,5vh (Neu) bzw. 21vh (Alt) | `hud/PhoneIsland.vue`, `style/theme/alt/phone-island.css` |
| immer schwarz | `#000` in beiden Designs, auch beim Klingeln (vorher grün bzw. im Design „Alt“ durchsichtig); Klingeln erkennbar am grünen, wackelnden Hörer und „J / N“ | dto. |
| Lauftext rechts → links nur bei Überlänge | neue gemeinsame Komponente `hud/IslandContent.vue`: misst Text gegen Island-Breite (bei Textwechsel und per `ResizeObserver` bei Breitenänderung, jeweils 0,45 s nach dem Aufklappen), CSS-Animation mit längenabhängiger Dauer; kein Tick. Vorher Lauftext nach Zeichenzahl (> 18/22) | `hud/IslandContent.vue` |
| Island im offenen Handy aktiv und anklickbar | `Smartphone.vue` zeigt bei Anruf/Klingeln/Nachricht dieselbe Island (`IslandContent`) an derselben Stelle wie im eingesteckten Handy (Alt 1,9vh, Neu 1,2vh unter der Oberkante, Mitte des 25vh-Gehäuses); die Kamera-Island des neuen Designs entfällt dann (keine Doppelung). Klick: 1:1-Anruf/Klingeln → Telefon-App, Gruppenanruf → Gruppen-App (Anrufleiste); Nachricht → keine Aktion | `window/Smartphone.vue` |
| Anruf-App während eines Anrufs → Anruffenster | `phoneCall.vue` wählt beim Öffnen sofort „Aktiver Anruf“ (aktiv/ausgehend) bzw. „Eingehender Anruf“ (klingelt) aus dem Zustand der Island; vorher stand bis zur ersten Client-Antwort das Ziffernblatt da. Zeit/Name/Knöpfe danach wie bisher vom Client | `smartphoneApps/phoneCall.vue` |
| aufgepoppte Island = Handy, beim Rausholen komplett | Das Handy meldet Öffnen/Wegstecken sofort an die Island (`setOpen`; der Client prüft nur alle 300 ms – in dieser Zeit lag die Island über dem herausfahrenden Handy). Island verschwindet ohne Wegrutschen (0,08 s), das Handy fährt aus genau ihrer Lage hoch – jetzt auch im Design „Alt“ (vorher nur „Neu“). Beim Wegstecken erscheint die Island erst, wenn das Handy in ihrer Lage angekommen ist (beide Designs). Alt-Island 0,5vh nach links an die Mitte des Handys gerückt | `Smartphone.vue`, `PhoneIsland.vue`, `phone-island.css` |
| Apps nicht unter dem Home-Balken | Startbildschirm-Bereich 43vh statt 44,6vh – endet 1,2vh über dem Balken (gemessen: Alt Balken ab 47,2vh, Bereich bis 46vh) | `Smartphone.vue` |

App-Symbole unverändert (anderer Helfer).

## 3. Verhalten ohne Island

Ohne Anruf/Nachricht bleibt alles wie bisher: Design „Alt“ öffnet das Handy sofort (Bestand), „Neu“ fährt es ganz von
unten herein (`spn_full`).

## 4. Offene Einfügung (gemeinsame Datei, nicht von mir geändert)

`ui/src/components/window/Window.vue`, Methode `leave` – damit das Handy im Design „Alt“ beim Wegstecken zur Island
zurückfährt (Hinfahrt funktioniert ohne diese Zeile):

```js
// vorher:
const slide = document.body.classList.contains("theme-new") && el.querySelector && el.querySelector("[data-slide]")
// nachher (ISLAND2 15.12.2026: Design „Alt“ nur das Handy und nur, wenn die Island danach übernimmt):
const isNew = document.body.classList.contains("theme-new")
const slide = el.querySelector && (isNew ? el.querySelector("[data-slide]") : (phoneIslandPeek() ? el.querySelector("[data-slide=phone]") : null))
```

## 5. Tests

`tests/ui-island.test.ts` (Lauftext-Logik mit Zeitgeber, Breite/Farbe, Übergänge, Island im Handy, Klickziel, sofortige
Meldung, Anruf-App-Ansicht, Startbildschirm); `tests/ui-theme.test.ts`, `tests/client/ui-components.test.ts` grün;
`gen-ui-theme --check` grün.

## ISLAND3 / ICONS-v2 (15.12.2026, Folgeauftrag)

**Island bei Nachrichten anklickbar** (beide Designs, Island im geöffneten Handy):
- Server `phone/apps.ts` `deliver`: `smartphone_insertNewText` erhält als 4. Wert die Absendernummer
  (`name, text, chatId, number`; Standort-SMS weiter ohne Chat-ID → `null`, damit die offene Chatansicht sie wie bisher
  nicht einfügt). Systemnachrichten (Bank, Lotto, Saison, Wettbewerbe: Chat-ID `-1`) bleiben unverändert.
- Client `modules/phone-island.ts`: `PhoneIsland.message(title, text, kind, target)` mit `kind` `sms`/`group` und
  `target` = Absendernummer bzw. Gruppen-ID (`messageTarget`, sonst 0).
- `Smartphone.vue` `openLive`: SMS → Nachrichten-App + `smartphone_getChat(nummer)` (gleicher Weg wie „Nachricht“ in
  den Kontakten; ohne Nummer nur die Chatliste). Gruppe → Gruppen-App + `groups_open(id)`.
- Offen: Die **erste** SMS eines neuen Chats (`sendNewSms`) löst beim Empfänger wie bisher kein `insertNewText` aus –
  also auch keine Island (Bestandsverhalten, nicht geändert).

**Handy-App-Bilder v2** (Betreiberfreigabe, beide Designs): `appImage(img)` → `icons/v2/smartphone/<basisname>.svg`
(`home_button.png` weiter über `path()`). Die SVG bringt Kachel/Rundung mit → `border-radius:0`, kein Kasten-Schatten,
im Design „Neu“ `drop-shadow` entlang der Form. Fehlt ein Bild (`@error`): Design „Neu“ die bisherige Symbol-Kachel
(`APP_ICONS`), sonst eine leere Kachel. `messages.vue` Navigation-Symbol → `icons/v2/smartphone/navigation.svg`.
Nicht umgestellt: `hud/Smartphone.vue` (alte, nicht eingebundene HUD-Variante mit `icons/smartphone/`).
