# CMDS – /befehle: Befehlsliste nach Berechtigung

Stand: 14.12.2026 (CMDSUI: Fenster statt Benachrichtigungen) · Status: Code implementiert, Syntax geprüft, Tests erfolgreich; **ingame nicht getestet**.

## Betreiberwunsch

„/befehle, den jeder Spieler verwenden kann; angezeigt werden nur die Befehle, die er ausführen darf – sobald jemand
Adminlevel 1 wird, sieht er auch diese.“

## Regeln

- `/befehle [Suchwort]` – für alle Spieler. Öffnet das Fenster „Befehle“ (siehe unten); ein Suchwort füllt dort den
  Filter vor (`/befehle fahrzeug`). Eine Zahl am Ende (frühere Seitenangabe) wird im Fenstermodus ignoriert, im
  Rückfall-Modus „chat“ ist sie wie bisher die Seite.
- Gelistet werden **nur** Befehle, die `canUse(p, c, name)` im Befehlsregister erlaubt – dieselbe Funktion, die vor
  jeder Ausführung in `chat/chat.ts` läuft. Es gibt keine zweite Rechte-Kopie.
  - Rechte-Panel-Häkchen je Adminrang und Zusatzrollen (Teamverwaltung, Fraktionsverwaltung, Eventverwaltung,
    Gamedesign) wirken sofort, weil `can()` aus `core/rights` verwendet wird.
  - Fraktionsbefehle über Fraktion/Rang (z. B. `/gwd` Army ab Rang 10, `/defcon` Staatsfraktionen ab Rang 11,
    `/dienstnummer` ab Rang 9, `/chief` ab Rang 12, `/codename` nach Codenamen-Recht, `/tuerlog` Leitung oder Team).
  - Testserver-Befehle nur bei `islandv_testserver = true`.
  - Unterbefehle mit eigenem Recht (z. B. `/kalender löschen`, `/turnier start`, `/strecke zeit`,
    `/szenariocap reset`) erscheinen als eigene Zeile nur bei passendem Recht.
- Versteckte Befehle (`hidden`, derzeit nur `/att` – Test-Befehl des Bestands) erscheinen nie, bleiben aber ausführbar.
- Gruppen in dieser Reihenfolge: Allgemein · Firma & Jobs · Fraktion · Events · Team (unterteilt „ab Rang N (Rangname)“,
  N = niedrigster Rang, der das Recht laut Rechte-Panel hat) · Testserver.
- Rückfall-Modus `befehle.mode = chat` (bisherige Ausgabe): je Gruppe auf der Seite eine
  Benachrichtigung „Befehle 1/4 · Team · ab Rang 3 (Supporter)“, Einträge „Syntax – Beschreibung“ mit „ · “ getrennt,
  am Ende „Weiter: /befehle 2“. Kein Treffer → Hinweis.
- Ratenlimit: `/befehle` läuft wie jeder Chatbefehl über `chat_send` (onClient mit gemeinsamem Ereignis-Limit und
  Spieler-Warteschlange).

## Fenster „Befehle“ (CMDSUI, Betreiberwunsch 14.12.2026)

„Blättern und suchen gefällt mir nicht, cooler wäre eine scrollbare Liste oder Seitenauswahl.“

- Standard (`befehle.mode = fenster`): `/befehle` schickt die **bereits gefilterte** Liste (nur `helpEntries`, also nur
  Befehle, die `canUse` erlaubt) per Server→Client-Event `befehle_open` (JSON). Keine Benachrichtigungen mehr.
  Ohne erlaubten Befehl: Hinweis „Für dich sind gerade keine Befehle verfügbar.“ statt leerem Fenster.
- Nutzlast (`src/shared/command-help.ts`, `helpPayload` in `chat/command-help.ts`):
  `{ filter, sections: [{ group, title, entries: [{ u: Syntax, d: Beschreibung, duty?: 'dienst'|'admindienst' }] }], total, truncated }`.
  Überschriften wie bisher (Team unterteilt „ab Rang N (Rangname)“), zusammenhängend in Gruppenreihenfolge.
  Grenzen: Syntax ≤ 120, Beschreibung ≤ 200, Überschrift ≤ 80, Filter ≤ 40 Zeichen, höchstens 600 Einträge und
  60 000 Zeichen JSON – darüber fehlen die letzten Einträge (`truncated`, das Fenster zeigt „Liste gekürzt“).
  Gemessen 14.12.2026 (Rang 8, Testserver): 189 Einträge, rund 15 000 Zeichen – deutlich unter der Grenze.
- Dienst-Hinweis: aus der Beschreibung abgeleitet („im Dienst“, „(Taxidienst)“ → Abzeichen „im Dienst“; „im
  Admindienst“ → „im Admindienst“). Der Dienst wird weiter erst beim Ausführen geprüft.
- Client (`src/client/modules/command-help.ts`): `befehle_open` öffnet `CommandHelp` über `window_show`, wenn kein
  Fenster offen ist; ist CommandHelp schon offen, bekommt es die neue Liste (`setData`); ein anderes Fenster bleibt
  unberührt. Nicht-Text und Daten über 60 000 Zeichen werden verworfen.
- Oberfläche (`ui/src/components/window/CommandHelp.vue`): links Sprungmarken je Gruppe (Allgemein, Firma & Jobs,
  Fraktion, Events, Team, Testserver) mit Anzahl, aktive Gruppe folgt dem Scrollen; rechts eine scrollbare Liste mit
  feststehenden Gruppenköpfen und Rang-Überschriften; je Eintrag Syntax (Monospace), Beschreibung und ggf. Abzeichen.
  Filterfeld oben: Live-Filter nur über die gelieferte Liste (alle Wörter müssen in Syntax, Beschreibung, Überschrift
  oder Dienst-Hinweis vorkommen) – kein Blättern, keine Serveranfrage. Schließen per X, ESC (Window.vue → `close`).
  Maus über `mouse_set` wie die übrigen Fenster; der Spieler steht still (kein Lauf-Fenster).
- Klick auf einen Eintrag: `befehle_use` (nur lokal, nicht an den Server) – der Client schließt das Fenster und öffnet
  den Chat (HUD `Chat`) mit dem Befehl samt festen Unterbefehlen, **ohne Platzhalter** (`/kick <Vorname> …` → `/kick `,
  `/kalender löschen <ID>` → `/kalender löschen `; `chatPrefix`). Ausgeführt wird erst mit Enter wie jeder Chatbefehl.
  Kein Zugriff auf die Zwischenablage. `hud/Chat.vue` übernimmt dazu den übergebenen Text als Eingabe.
- Design: „Alt“ in der Bestandspalette (inline in der Komponente, Generator erzeugt
  `style/theme/gen/components/window/CommandHelp.css`), „Neu“ handgestaltet als `body.theme-new`-Block in der Komponente
  (Theme-Variablen aus `style/theme/tokens.css`).

## Zugangsprüfung vor der Ausführung (neu)

`handleChat` prüft vor jedem Handler `canUse`. Verweigert → die bisherige Ablehnungsmeldung des Handlers
(`denied` im Katalog, wörtlich übernommen) oder – wo der Handler bisher schwieg – nichts (wie unbekannte Befehle).
Die Bedingung ist die erste Hürde des Handlers bzw. eine schwächere notwendige Bedingung; die Handler prüfen
unverändert weiter (Admindienst, Dienst, Ziel, Ort). Folge: Nicht-Berechtigte bekommen bei manchen Adminbefehlen keinen
„Verwendung: …“-Hinweis mehr (vorher kam die Syntax-Meldung teils vor der Rechteprüfung) – verrät keine Teambefehle mehr.

## Daten / Dateien

- `src/server/chat/registry.ts` – `CommandMeta` (group, usage, desc, right, allow, testServerOnly, hidden, denied,
  variants), `command(name, handler, meta?)`, `describeCommand`, `commandMeta`, `canUse`, `canSeeVariant`, `deniedNotice`.
- `src/server/chat/command-catalog.ts` – Beschreibung und Bedingung aller Befehle an einer Stelle
  (Begründung: Befehle liegen in ~60 Modulen, an denen parallel gearbeitet wird). Beschreibung ohne Angabe = Text nach
  „–“ im Label des ersten Rechts.
- `src/server/admin/commands/build.ts` – die dynamisch erzeugten Testserver-Baubefehle (`dev()`) und
  `/buildlist|remove|move` beschreiben sich selbst (gleiche Bedingung wie im Handler).
- `src/server/chat/command-help.ts` – `/befehle`, `helpEntries`, `helpPage`, `parseHelpArgs`, `helpPayload`, `dutyOf`, Einstellungen.
- `src/shared/command-help.ts` – Fenstername, Grenzen, Nutzlast-Typen, `chatPrefix`.
- `src/client/modules/command-help.ts` – `befehle_open`/`befehle_use`; eingehängt in `src/client/main.ts`.
- `ui/src/components/window/CommandHelp.vue` (eingetragen in `Window.vue`), `ui/src/components/hud/Chat.vue` (Vorbelegung).
- `src/server/admin/commands/fraction-ranks.ts` – `CHIEFS`/`CHIEF_RANK` exportiert (für `/chief`).
- Keine Migration. Events: `befehle_open` (Server → Client), `befehle_use` (Oberfläche → Client, lokal).

## Einstellungen (live, Kategorie „Chat“)

| Schlüssel | Standard | Bereich | Wirkung |
|---|---|---|---|
| `befehle.mode` | fenster | fenster / chat | Anzeige: Fenster (scrollbare Liste) oder Benachrichtigungen (Rückfall) |
| `befehle.pageSize` | 8 | 3–20 | nur Modus „chat“: Einträge je Seite |
| `befehle.showSeconds` | 30 | 5–120 | nur Modus „chat“: Anzeigedauer der Liste |

Begründung `befehle.mode`: Die Benachrichtigungsausgabe ist fertig und getestet; als umschaltbarer Rückfall bleibt sie
erhalten (keine Funktion verloren, falls das Fenster ingame Probleme macht), statt pageSize/showSeconds zu löschen.

## Rechte

Keine neuen Rechte; verwendet die vorhandenen Rechte der Befehle.

## Pflege (für neue Befehle)

`tests/command-help.test.ts` schlägt fehl, wenn ein registrierter Befehl keinen Katalogeintrag hat, ein Rechte-Schlüssel
nicht existiert, ein Handler mit Rechte-/Fraktions-/Testserverprüfung keine deklarative Bedingung hat oder sich die Liste
der frei sichtbaren Befehle ändert.

## Offene Fragen an den Betreiber

1. Fraktionsbefehle werden auch **außer Dienst** gelistet (Hinweis „im Dienst“ in der Beschreibung); der Dienst wird
   weiterhin beim Ausführen geprüft. Soll die Liste stattdessen nur im Dienst zeigen?
2. Adminbefehle, die nur im Admindienst wirken (`/goto`, `/gethere`, `/spy` …), werden auch außerhalb des Admindienstes
   gelistet. So gewollt?
3. `/firmenverleih` und `/taxameter` stehen bei allen Spielern (Inhaber-/Taxidienst-Prüfung erst beim Ausführen, die
   Inhaberprüfung ist eine DB-Abfrage). Ausreichend?
4. `/att` (Test-Befehl des Bestands ohne Rechteprüfung) ist versteckt, aber weiter für alle ausführbar – entfernen oder
   auf Testserver/Team beschränken? (Nicht eigenmächtig geändert.)
5. ~~Eigenes NUI-Fenster statt Benachrichtigungen?~~ Umgesetzt (CMDSUI); Benachrichtigungen bleiben als Modus „chat“.
6. CMDSUI: Klick übernimmt den Befehl ohne Platzhalter in den Chat und schließt das Fenster. Lieber die volle Syntax
   (mit `<…>`) oder ein Klick nur zum Markieren und Doppelklick/Knopf zum Übernehmen?
7. CMDSUI: Soll `befehle.mode` später entfallen, wenn das Fenster ingame abgenommen ist?
