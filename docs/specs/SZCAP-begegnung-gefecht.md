# SZCAP – Dynamisches Szenario-Cap nach Begegnung, Gefecht und Lebenden

Stand 14.12.2026 (ergänzt um die Betreiber-Entscheidungen vom selben Tag, V083). Baut auf dem dynamischen Szenario-Cap vom 13.12.2026 auf (`fraction/szenario-cap.ts`, V065 `szenario_result`,
`SzenarioCap.vue`) und auf FRA-03 (`docs/specs/FRA-03-szenarien.md`).

## Betreiberwunsch (wörtlich)

„das mit den dynamischen cap stell ich mir so vor das wenn sie aufeinander treffen des anhand dessen gezählt wird wie viele
frakfahrzeuge und mitglieder der fraktionen in einem gewissen radius sind, ob es zu einem schussgefecht kam und die seite auf
der die meisten spieler noch am leben sind gewinnen quasi und dadurch soll bei einem szenario die anzahl die mitwirken darf
berechnet werden“

## Regeln

Gilt nur für Szenarien mit Cap (Start mit dem Schweißbrenner durch eine Fraktion ≠ 0 mit Startpunkt; nicht Flecca durch
Zivilisten, nicht Tresor-Hack, nicht Asservatenkammer, nicht /rob).

**Seiten** (Betreiber-Entscheidung 14.12.2026: „Nein nur die Specialduty mit dabei sind, nicht die normalen mitglieder.“)
- Staat: LSPD/FIB/Army (2/3/7) **im Dienst** (`duty`); Mitglieder anderer Fraktionen – insbesondere DOJ/GOV (6) – **nur
  im Spezialdienst** (`specialduty`, im Spiel „Spezialdienst“ der Special Units SWAT/HRT/Secret Service/Special Forces,
  setzt Dienst und Unit-Mitgliedschaft `gtf` voraus, `fraction/core.ts` `changeSpecialDuty`). Normale DOJ/GOV-Mitglieder im
  Dienst zählen nicht. Spezialdienst zählt nur zusammen mit `duty` (Absicherung, `isStateOnDuty`). Das war im Code vom
  14.12.2026 bereits so (DOJ/GOV nur über `specialduty`), jetzt mit Test abgesichert.
  Die bisherige Cap-Anzeige/-Grenze (HUD) zählt weiter wie im Bestand (Fraktion 2/3/7 unabhängig vom Dienst, oder
  Spezialdienst) – sie ist eine Personen-Obergrenze am Ort, keine Wertung.
- Angreifer: Mitglieder der Starterfraktion.
- Fraktionsfahrzeuge: `character_vehicles.fractionID` 2/3/7 (Staat) bzw. Starterfraktion (Angreifer), gespawnt.

**Umkreis**: `szenario.capRadius` (Standard 100 m) um den Startpunkt **und** dieselbe Dimension (Routing-Bucket), in der der
Starter das Szenario begonnen hat. Neu auch für die bestehende Cap-Zählung (vorher ohne Dimensionsprüfung).

**Begegnung**: Im Cap-Takt (alle 2 s) werden je Seite anwesende Mitglieder (lebend, verbunden) und Fraktionsfahrzeuge im
Umkreis gezählt; Spitzenwerte werden gemerkt („anwesend max.“, nur Information). Begegnung = beide Seiten gleichzeitig
präsent (Mitglieder oder Fahrzeuge). Ein Gefecht gilt immer auch als Begegnung. Beim Ende wird einmal aktuell nachgezählt.
Fahrzeuge zählen **nur** für die Erkennung der Begegnung, nie für den Sieg.

**Beteiligte** (Betreiber-Entscheidung 14.12.2026: „Es sollen mitglieder nur gezählt werden wenn sie deutlich betroffen
sind und mit machen bei der schießerei!“): Beteiligt ist, wer während des laufenden Szenarios im Umkreis/in der Dimension
einen gültigen Treffer an der Gegenseite gesetzt **oder** von der Gegenseite getroffen wurde – dieselben Bedingungen wie
für das Gefecht (Friendly Fire, Unbeteiligte, Admindienst, Treffer außerhalb machen niemanden beteiligt). Zuschauer im
Umkreis zählen nicht. Standard: einmal beteiligt = beteiligt bis zum Ende. Optional `szenario.capInvolvedMinutes` (0 = aus):
Beteiligung verfällt, wenn der letzte Treffer (gesetzt oder erhalten) länger als N Minuten vor dem Ende war – sinnvoll nur
für lange Szenarien, daher standardmäßig aus. Wechselt ein Beteiligter die Seite (z. B. geht außer Dienst), zählt er nicht.

**Gefecht**: Ein Angehöriger einer Seite fügt einem Angehörigen der anderen Seite Waffenschaden zu (serverseitig geprüfter
Treffer aus `weapons/damage.ts`, d. h. nach Waffenbesitz- und Distanzprüfung), während das Szenario läuft und **beide** im
Umkreis/in der Dimension sind. Nicht: Friendly Fire, Unbeteiligte (Zivilisten, DOJ/GOV ohne Spezialdienst, Staat außer Dienst), Admins im
Admindienst, Treffer außerhalb, verworfene Treffer, Stun Gun, Feuerwerk. Ein tödlicher Treffer ist ebenfalls ein Treffer –
ein eigener Todes-Hook ist dafür nicht nötig (`death/index.ts` unverändert).

**Wertung beim Ende** (Tresor aufgebrochen = `done`, Abbruch durch Tod/Fesseln/Abbrechen/Ausloggen = `abort`):
1. Begegnung **und** Gefecht → Sieger = Seite mit mehr **lebenden Beteiligten im Umkreis** zum Ende (nicht tot, nicht
   niedergestreckt `smgKnockdown`, verbunden, im Umkreis und in der Dimension). Gleichstand → Ausgang entscheidet (`done` =
   Angreifer, `abort` = Staat). Grund `fight` / `fight_tie`.

   **Warum nur im Umkreis** (statt „Beteiligte zählen unabhängig vom Radius, solange nicht tot/niedergestreckt“): Gewertet
   wird, wer den Ort am Ende hält. Würde der Radius nicht gelten, könnte eine Seite Beteiligte nach dem ersten Schuss in
   Sicherheit bringen (wegfahren, weit weg verstecken) und sie trotzdem als „lebend“ zählen – Rückzug würde belohnt,
   Durchhalten am Ort nicht. Außerdem wäre „am Leben“ außerhalb nicht mehr vom Gefecht zu trennen (anderer Unfall,
   andere Dimension). Der Umkreis (Standard 100 m) ist groß genug für Deckung und Flankieren. Variante im Radius ist daher
   die fairere.
2. Sonst (`szenario.capCountWithoutFight` aus, Standard): **nicht gewertet** – Grund `no_fight` (Begegnung ohne Gefecht) bzw.
   `no_encounter`.
3. Mit `szenario.capCountWithoutFight` an: bisherige Regel – `done` = Angreifer, `abort` = Staat nur, wenn der Staat während
   des Laufs im Umkreis war (Grund `old_rule`), sonst nicht gewertet (`no_state`).

Die bisherige Regel „Abbruch zählt nur mit Staat im Umkreis“ (Gesamtprüfung 13.12.2026) geht darin auf: Ohne Staat gibt es
weder Begegnung noch Gefecht.

**Cap-Berechnung** (unverändert): aus den letzten `szenario.capHistory` **gewerteten** Ergebnissen gegen diese Fraktion,
saldo = Angreifer-Siege − Staatssiege, Grundwert 10/10, `capStep` 1 je Sieg Überhang, höchstens `capMaxBonus` (+5). Nicht
gewertete Läufe verdrängen keine gewerteten.

**Gewichtung nach Deutlichkeit (optional, Standard aus; Betreiber-Entscheidung 14.12.2026 „Lass es anpassbar ist /settings
rein machen“)**: Gefechtssiege mit lebende Beteiligte Sieger ≥ lebende Beteiligte Verlierer ·
`capClearWinRatioPercent` % (Standard 200 = doppelt so viele) und mindestens einem mehr zählen voll; knappere Gefechtssiege
(inkl. Gleichstand) zählen `capCloseWinPercent` % (Standard 100 = wie bisher alle gleich, z. B. 50 = halber Sieg).
Ergebnisse ohne Gefecht (bisherige Regel, Altbestand vor V082) zählen immer voll – nur bei Gefechten ist die Deutlichkeit
bekannt. Der Saldo wird ganzzahlig in Prozent gerechnet; Zusatzplätze werden **abgerundet** (ein halber Sieg Überhang gibt
noch keinen Platz). Beide Werte stehen in `/settings` → Kategorie „Szenarien“ mit Hinweistext und Grenzen, wirken sofort
(die Bilanz wird bei jedem Start und bei `/szenariocap` neu gerechnet – auch für die schon gespeicherten Ergebnisse); bei
aktiver Gewichtung zeigt die Kopfzeile von `/szenariocap` sie an.

Unverändert: Abbruch-Sperre `szenario.abortCooldownMinutes` (10 min), Kautionssperre (2 min), Überschreitungsmeldung ohne
Strafe (kein Auto-Bann), Cap-HUD (`szenario_cap_update`/`szenario_cap_hide`, Payload unverändert).

## Daten (V082, additiv)

`szenario_result` (V065) neue Spalten: `state_members_peak`, `bad_members_peak`, `state_vehicles_peak`, `bad_vehicles_peak`,
`fight`, `state_alive`, `bad_alive` (alle Standard 0), `outcome` (`done`/`abort`), `reason` (Wertungsgrund) – beide NULL für
Altbestand. Nicht gewertete Läufe werden ab jetzt ebenfalls gespeichert, mit `winner = 'none'` (Spalte VARCHAR(5), keine
Typänderung). Laden der Bilanz: nur `winner IN ('state','bad')` und `ignored = 0`.

**V083 (additiv, 14.12.2026)**: `state_involved`, `bad_involved` (SMALLINT, Standard 0) = Zahl der Gefechtsbeteiligten je
Seite im Lauf (ohne Zeitfenster). **Umdeutung**: Ab V083 bedeuten `state_alive`/`bad_alive` „lebende **Beteiligte** im
Umkreis am Ende“ (vorher: alle Lebenden der Seite im Umkreis). Ältere Zeilen behalten ihre Werte (dort `*_involved` = 0);
für die Gewichtung wird `*_alive` wie gespeichert verwendet. `state_members_peak`/`bad_members_peak` bleiben Anwesende
(nur Information, sie flossen nie in die Wertung ein).

## Events / Hooks

- Neu `hooks.playerHit(attacker, victim, weaponHash)` in `core/hooks.ts`, ausgelöst an genau einer Stelle:
  `weapons/damage.ts` `handleWeaponDamage` direkt nach dem Merken des letzten Treffers (`lastHits.set`). Abnehmer:
  `fraction/szenario.ts` `onSzenarioHit` (bricht sofort ab, wenn kein Szenario mit Cap läuft oder das Gefecht schon erkannt ist).
- Keine neuen Netz-Events; `szenario_cap_update` unverändert.

## Einstellungen (Kategorie „Szenarien“)

| Schlüssel | Standard | Bedeutung |
|---|---|---|
| `szenario.capCountWithoutFight` | aus | Szenarien ohne Gefecht nach bisheriger Regel werten |
| `szenario.capCloseWinPercent` | 100 (0–100) | Cap-Bilanz: Gewicht eines knappen Gefechtssiegs in % (100 = aus) |
| `szenario.capClearWinRatioPercent` | 200 (100–1000) | Cap-Bilanz: ab diesem Verhältnis lebende Beteiligte Sieger/Verlierer gilt ein Sieg als deutlich |
| `szenario.capInvolvedMinutes` | 0 (0–60) | Cap-Wertung: Beteiligung verfällt nach N Minuten ohne Treffer vor dem Ende (0 = nie) |

Bestehend: `szenario.capRadius`, `capDynamic`, `capBaseState`, `capBaseBad`, `capHistory`, `capStep`, `capMaxBonus`,
`capOverGraceSeconds`, `capShowFractionName`, `abortCooldownMinutes`.

## Rechte / Befehle

Unverändert `szenarien.capInfo` (Rang 3) und `szenarien.capReset` (Rang 8). `/szenariocap` zeigt zusätzlich die letzten
5 Szenarien (auch nicht gewertete, ohne zurückgesetzte) mit Zeit, Sieger, Wertungsgrund, Ausgang, **Beteiligten je Seite**,
lebenden Beteiligten am Ende, Gefecht ja/nein, Spitzen Anwesende/Fahrzeuge (jeweils Staat/Angreifer). `/szenariocap reset`
entfernt die Fraktion auch aus dieser Liste.

## Festlegungen (zur Bestätigung durch den Betreiber)

1. Staat zählt für Begegnung/Gefecht/Lebende nur **im Dienst** (Cap-Grenze selbst zählt weiter wie im Bestand auch außer Dienst);
   andere Fraktionen (DOJ/GOV) nur im Spezialdienst – vom Betreiber am 14.12.2026 bestätigt.
2. Gefecht = jeder serverseitig gültige Waffentreffer (auch Nahkampf); Stun Gun (Taser) zählt **nicht** als Gefecht.
3. „Lebend“ = nicht tot und nicht niedergestreckt (SMG-Knockdown); gefesselte Spieler zählen als lebend.
4. Nicht gewertete Läufe werden mit `winner = 'none'` gespeichert (Nachvollziehbarkeit).
5. Gewichtung standardmäßig aus (100 %); Zusatzplätze werden bei gebrochenem Saldo abgerundet.
6. Zum Ende wird noch einmal aktuell gezählt (Staat, der kurz vor dem Abbruch ankommt, zählt nur, wenn er bereits beteiligt ist).
7. (14.12.2026) Beteiligt = Treffer an der Gegenseite gesetzt oder erhalten; Schütze und Opfer müssen im Umkreis sein (wie
   beim Gefecht). Ein Schütze von außerhalb macht niemanden beteiligt.
8. (14.12.2026) Lebend am Ende zählt nur im Umkreis (Begründung oben); Zeitfenster standardmäßig aus.
9. (14.12.2026) Ohne Gefecht gibt es keine Beteiligten; bei `capCountWithoutFight` (bisherige Regel) werden daher 0/0
   Lebende gespeichert – die alte Regel nutzt die Lebenden nicht.

## Offene Fragen

- ~~Sollen weitere Staatsfraktionen (z. B. DOJ/GOV) als Staat-Seite zählen?~~ Entschieden 14.12.2026: nur im Spezialdienst.
- ~~Soll ein deutlicher Sieg mehr zählen?~~ Entschieden 14.12.2026: einstellbar in `/settings`, Standard aus.
- ~~Was wird gezählt?~~ Entschieden 14.12.2026: nur Gefechtsbeteiligte; Fahrzeuge nur für die Begegnung.

- Soll die Cap-Anzeige (HUD) Begegnung/Gefecht anzeigen? Derzeit nur im Ergebnis und in `/szenariocap`.
