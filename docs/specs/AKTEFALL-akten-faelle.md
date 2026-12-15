# AKTEFALL – Akten als Fälle mit Begründung und „Akte in Klärung“

Stand: 15.12.2026 · Migrationen V099 + V100 · Status: Code implementiert, Typen geprüft (server/client/tests/
tests-client), Vitest grün (tests/laptop-akte.test.ts, tests/prison.test.ts, tests/laptop-email.test.ts,
tests/remaining-events.test.ts, tests/justice.test.ts, tests/laptop-fib.test.ts + betroffene Suiten), AKTE.vue/AKTEAPP.vue
mit dem Vue-2.7-Compiler (vue/compiler-sfc) geprüft, `gen-ui-theme --check` für AKTE aktuell – **nicht ingame getestet**,
UI-Build (`npm --prefix ui run build`) wegen paralleler Arbeit nicht ausgeführt.

## Betreiberwunsch

> „… für einen spieler alle akten auf einem haufen … das möchte ich nochmal kategorisieren das man eine akte erstellt dort
> alle auswählt man eine begründen soll und dann ist diese akte eine unterkategorie und ich möchte das man akten als
> "Fallüberprüfung" markieren kann diese sollen dann nicht abgesessen werden falls die person inhaftiert wird, wichtig ist
> das da steht welche beamte diese akte erstellt hat und muss eine begründung schreib (beispielsweise Raubüberfall
> Juwelier).“

Nachtrag 15.12.2026 (Betreiberentscheidung):

> „statt "Fallüberprüfung" soll es "Akte in klärung" sein und jeder kann diese in klärung setzen, die person soll dennoch
> bei Gesucht angezeigt werden und man soll die akte nur eine gewisse zeit in klärung setzen können.“
>
> „Nur die Bußgelder die nicht zur akte gehören welche in klärung gesetzt ist sollen bezahlbar sein, sprich
> beispielsweise blitzer ist bezahlbar oder strafzettel vom PD.“

## Bestand (vorher)

- `character_crime` (eine Zeile je Delikt: Person, Kategorie, Paragraph, „Vergeben von“, Zeit) – keine Gruppierung.
- Vergabe: `laptop_<prefix>_giveCrime` → `akte.giveCrime` (Katalog aus `crime_paragraph`, Bußgeldmail nur bei reinem
  Bußgeld, `log_lspd_akten`, Dienstprotokoll `akte_crime_add`/`fine_issue`, Zwangsvollstreckung §999 ab 60.000 $).
- Inhaftieren (`fraction/prison.ts`): Summe aller Einträge = Haftzeit + Einsatzkosten, danach alle Einträge ins
  Aktenarchiv (`character_crime_archive`, 1 Monat sichtbar).
- Bußgeld bezahlen: Mail (`laptop/email.ts payFine`, sperrt bei offenen Haft-Einträgen) bzw. Strafzettel-Schalter
  (`world/service-points.ts`). Gesucht-Liste summiert offene Einträge (`laptop/wanted.ts`).
- Löschen über Kategorie/Paragraph (`removeCrime`, online ältester Eintrag, offline alle passenden).
- Justiz-Mandantenakte (`justice/lawyers.ts clientFile`) liest `buildDetail`.

## Neu

### Datenmodell

**V099** (`src/server/migrations/v099-akte-cases.ts`): `character_crime_case`: `id`, `character_id`, `title` (Pflicht,
≤ 80), `legacy`, `creator_character_id`, `creator_name` (Rang + Name bzw. Codename – wie „Vergeben von“),
`creator_service_number` (Dienstnummer; leer im Spezialdienst mit Codename, sonst wäre der Codename zuordenbar),
`fraction_id`, `created_at`, `updated_at/_by`, `review` (Akte in Klärung), `review_by_character_id/_name`,
`review_reason` (≤ 120), `review_at`, `review_cleared_by/_at`, `deleted_at/_by` (weiches Löschen – die Zeile bleibt,
damit archivierte Einträge ihren Fall-Titel behalten). Indizes `(character_id, deleted_at)`, `(review)`.
Zusätzlich `character_crime.case_id` (+ Index `idx_crime_case`) und `character_crime_archive.case_id`.

**V100** (`src/server/migrations/v100-akte-clarify.ts`, `backupFirst`, nichts gelöscht):
- `character_crime_case.review_until DATETIME NULL` – Ende der Klärung.
- `character_crime_case.review_count TINYINT UNSIGNED NOT NULL DEFAULT 0` – wie oft der Fall in Klärung gesetzt wurde.
- Bestand: laufende Markierungen (`review = 1`) erhalten `review_until = review_at + 72 h` (ohne `review_at`: ab
  Migration); `review_count = 1` für jeden Fall, der schon einmal markiert war (`review = 1` oder `review_at` gesetzt).
- `character_emails.crime_id INT UNSIGNED NULL` – Bußgeldmail ↔ genau ein Akteneintrag (nur wenn die Tabelle existiert).

**Interne Namen bleiben `review*`** (Spalten, Ereignis `laptop_<p>_akteCaseReview`, Dienstprotokoll-Schlüssel
`akte_case_review_on/_off`, SQL-Baustein `notInReviewSql`). Begründung: Umbenennen von Spalten/Ereignissen hätte
fremde Dateien (Fraktions-Laptops, Dienstprotokoll-Bestand) und gespeicherte Protokolldaten gebrochen; sichtbar ist
überall nur „Akte in Klärung“.

**Altbestand:** Je Person mit Einträgen ohne Fall genau ein Fall „Altbestand (vor Einführung der Fälle)“ (legacy = 1,
Ersteller „System (Übernahme)“); die Einträge werden zugeordnet. Begründung: Es gibt im Bestand keine Gruppenkennung je
Vergabe; eine Rekonstruktion über „Vergeben von“ + Uhrzeit wäre geraten. Nichts wird gelöscht, nur die neue Spalte
gesetzt; trotzdem `backupFirst`. Wiederholbar (nur `case_id IS NULL`, kein zweiter Altbestand-Fall je Person).
Einträge, die später ohne Fall entstehen (Blitzer `speedcam.ts`, Zwangsvollstreckung §999), zeigt die Akte in der Gruppe
**„Ohne Fall“**.

### Ablauf (`src/server/laptop/akte.ts`, `akte-cases.ts`)

| Aktion | Ereignis (je Prefix lspd/fib/GOVERMENT/army) | Recht |
|---|---|---|
| Fall anlegen (Titel + 1–25 Delikte) | `laptop_<p>_akteCaseCreate(personId, titel, json)` | Behörde des Prefix im Dienst (wie Vergeben) |
| Delikte zu Fall hinzufügen | `laptop_<p>_akteCaseAdd(personId, caseId, json)` | wie oben; Fall muss zur Person gehören |
| Umbenennen | `laptop_<p>_akteCaseRename(personId, caseId, titel)` | Ersteller oder Rang ≥ `akte.caseManageMinRank` |
| In Klärung setzen / Klärung aufheben | `laptop_<p>_akteCaseReview(personId, caseId, an, begründung)` | **jeder** Beamte der Behörde im Dienst (auch Rang 0); „an“ mit Pflicht-Begründung (3–120) |
| Fall löschen | `laptop_<p>_akteCaseDelete(personId, caseId)` | Rang ≥ 1 und (Ersteller oder Rang ≥ Einstellung) |
| Eintrag gezielt löschen | `laptop_<p>_akteRemoveEntry(personId, crimeId)` | wie bisher removeCrime (Rang ≥ 1) |

- Nie an der eigenen Akte (außer Testserver `allowSelfTarget`) für Umbenennen/Klärung/Löschen – sonst könnte man
  eigene Fälle aus der Haft nehmen. Anlegen an sich selbst bleibt wie das bisherige Vergeben erlaubt.
- Einstellung `akte.caseManageMinRank` (Kategorie „Akten“, Standard **7**, 0–12) gilt seit 15.12.2026 nur noch für
  Umbenennen/Löschen (Betreiberentscheidung „jeder kann diese in klärung setzen“).
- Titel/Begründung serverseitig: Steuerzeichen entfernt, Leerraum zusammengefasst, Länge geprüft. Delikte nur aus dem
  Katalog (Kategorie/Preis/HE nie vom Client). Fall + Einträge in einer Transaktion (ein INSERT je Eintrag, damit jede
  Bußgeldmail ihre Eintrags-ID `crime_id` erhält).
- Löschen erst beanspruchen (`deleted_at IS NULL`), dann archivieren.
- Ratenlimit über `core/events` (onClient), Antwort = neue Detailansicht (bei „anlegen“/„hinzufügen“ nur bei Erfolg).
- Nebenwirkungen wie bisher je Delikt: `log_lspd_akten`, Dienstprotokoll `akte_crime_add`/`fine_issue` (mit „Fall #id“),
  Bußgeldmail bei reinem Bußgeld (mit `crime_id`), Zwangsvollstreckung. Meldung an die Behörden gesammelt je Fall.

**Alte Schnittstelle `laptop_<p>_giveCrime` abgeschaltet (15.12.2026, Betreiberfreigabe):** Sie vergab Einträge ohne
Fall und ohne Pflicht-Begründung und umging damit die Fall-Regeln; keine Oberfläche nutzt sie mehr. `akte.giveCrime`
lehnt jeden Aufruf ab (Warnung im Log, rote Meldung „Akteneinträge werden nur noch über „Fall anlegen“ mit Begründung
vergeben.“), schreibt nichts. Die Client-Weiterleitung (`src/client/modules/laptop.ts`) und `give-crimes` in
AKTE.vue/AKTEAPP.vue sind entfernt. Die Server-Registrierungen in `lspd.ts`, `fib.ts`, `state-app.ts` (fremde Dateien)
zeigen noch auf die abgeschaltete Funktion – Entfernen dort empfohlen. Interne Wege bleiben: Blitzer (`speedcam.ts`)
und Zwangsvollstreckung §999 (`checkAndAddZwangsvollstreckung`).

### Akte in Klärung – Regeln

- **Aktiv** nur solange `review = 1 AND review_until > NOW()` (SQL-Baustein `clarifyActiveSql`, eine Quelle; auch in
  `notInReviewSql`). Der Ablauf wird **beim Lesen** geprüft – kein Tick, kein Aufräumlauf. Nach Ablauf zählt der Fall
  wieder normal (Haft, Bußgeld, Zwangsvollstreckung); die Anzeige zeigt „Klärung abgelaufen am …“.
- **Dauer:** Einstellung `akte.clarifyHours` (Kategorie „Akten“, Standard **72**, 1–720). Gilt für neu gesetzte
  Klärungen; laufende behalten ihr `review_until`.
- **Nicht verlängerbar:** Solange eine Klärung läuft, ist erneutes Setzen abgelehnt („… kann nicht verlängert werden.“).
- **Wiederholung begrenzt:** `akte.clarifyMaxTimes` (Standard **1**, 1–10) – je Fall insgesamt. Begründung: Ohne
  Grenze könnte man einen Fall durch wiederholtes Setzen dauerhaft aus der Haft halten; der Betreiber wollte „nur eine
  gewisse zeit“. Aufheben gibt keine Klärung zurück.
- **Nur mit offenen Delikten** (sonst „nicht nötig“ – verbraucht keine Klärung).
- Atomar: `UPDATE … WHERE deleted_at IS NULL AND NOT (review = 1 AND review_until > NOW()) AND review_count < ?`;
  zwei Beamte gleichzeitig → der zweite bekommt eine Meldung, der Zähler steigt nur einmal.
- **Aufheben** nur, solange die Klärung läuft (`… AND review = 1 AND review_until > NOW()`); abgelaufen → Hinweis.
- Meldung an die Behörden: „X hat die Akte „Titel“ von Name bis TT.MM.JJJJ HH:MM in Klärung gesetzt – sie zählt bei einer
  Inhaftierung nicht, ihre Bußgelder sind nicht zahlbar.“ bzw. „… hat die Klärung der Akte … aufgehoben.“

### Akte in Klärung – Wirkung

- **Inhaftieren:** Einträge zählen weder zur Haftzeit noch zu den Einsatzkosten (`sentenceOf`) und werden **nicht**
  archiviert – sie bleiben offen und markiert. Gibt es nur solche Einträge, wird nicht eingesperrt („Akten in Klärung
  zählen nicht“).
- **Bußgeld per Mail** (`laptop/email.ts payFine`): Nur Bußgelder, die **nicht** zu einer Akte in Klärung gehören, sind
  zahlbar (Blitzer, Strafzettel, andere Fälle schon). Die Mail trägt seit V100 ihre Eintrags-ID (`crime_id`) →
  bezahlt wird **genau dieser** Eintrag. Alte Mails ohne `crime_id`: zahlbarer Eintrag gleicher Kategorie/Paragraph
  zuerst, dann einer ohne eigene offene Mail, dann ohne Fall, dann der älteste. Gehört der Eintrag zu einer Akte in
  Klärung: Mail bleibt offen, Hinweis „Dieses Bußgeld gehört zu einer Akte in Klärung …“. Wird die Akte zwischen
  Prüfung und Buchung in Klärung gesetzt, wird der Betrag erstattet und die Mail wieder geöffnet; ist der Eintrag weg,
  erstattet und die Mail erledigt. Einträge in Klärung sperren die Zahlung anderer Bußgelder nicht.
- **Strafzettel-Schalter** (`world/service-points.ts`): bietet Einträge in Klärung nicht an; beim Bezahlen wird jeder
  Eintrag einzeln geprüft und **archiviert** („Strafzettel bezahlt“, vorher direkt gelöscht). Je Eintrag wird genau eine
  Mail erledigt (verknüpft per `crime_id`, sonst eine unverknüpfte gleichen Paragraphs) – nie die Mail einer Akte in
  Klärung. Nicht mehr tilgbare Beträge werden über den gewählten Weg (bar/Karte) erstattet; Fraktionsanteile nur vom
  tatsächlich getilgten Betrag.
- **Gesucht-Liste** (`laptop/wanted.ts`): Die Person **bleibt gelistet** (Betreiberentscheidung); Summen enthalten die
  Einträge in Klärung, zusätzlich `clarify` / `clarifyTime` / `clarifyMoney` zur Kennzeichnung „in Klärung“. Die
  Anzeige in den Fraktions-Laptops (z. B. `FIB.vue`, fremde Datei) nutzt die Felder noch nicht – Empfehlung an den
  Eigentümer.
- **Zwangsvollstreckung:** zählt Akten in Klärung nicht.
- Anzeige: Gruppe mit Status „In Klärung bis …“, wer/wann/warum; „Klärung abgelaufen am …“ bzw. „Klärung aufgehoben
  von …“; Summe „In Klärung (zählt nicht, Bußgeld nicht zahlbar)“ getrennt von „Insgesamt (zählt bei Inhaftierung)“.

### Oberfläche (`ui/src/components/window/laptopApps/AKTE.vue`)

- Personenansicht: Fälle als aufklappbare Gruppen (Titel, Status Offen/In Klärung/Erledigt, Altbestand,
  „Angelegt von … (DN …) · Fraktion · Datum“, Anzahl/HE/$), Aktionen je Betrachter vom Server: `canManage`
  (Umbenennen), `canClarify` („In Klärung setzen“/„Klärung aufheben“), `canDelete`. Inline-Eingaben für
  Umbenennen/Begründung mit Hinweis auf Dauer und Höchstzahl (`clarifyHours`, `clarifyMaxTimes` aus der Detailansicht),
  Löschen mit Rückfrage. Erledigte Fälle bleiben bis einen Monat nach ihrer Anlage sichtbar; das Archiv zeigt den
  Fall-Titel.
- „Fall anlegen“: Pflichtfeld Begründung/Titel (Zähler, 80), Knopf erst mit Titel und Delikt aktiv; „Delikte
  hinzufügen“ aus einem Fall. Die Auswahl bleibt bei Fehlern stehen, bis der Server bestätigt.
- Eigenständig einbindbar: nur Props `fractionId`, `eventPrefix`, `activeTab`; Fallaktionen gehen direkt an
  `laptop_<eventPrefix>_…`. `give-crimes` ist entfernt (15.12.2026).
- Altes Design: Bestandsfarben der Akte; neues Design: `body.theme-new`-Regeln mit Theme-Variablen (keine neuen Klassen
  für die Klärung, `gen-ui-theme --check` aktuell).

### Dienstprotokoll

Aktionen (Kategorie „akte“): `akte_case_create`, `akte_case_edit`, `akte_case_delete`, `akte_case_review_on`
(„Akte in Klärung gesetzt“), `akte_case_review_off` („Akte in Klärung aufgehoben“) – Beschriftungen in
`fraction/service-log.ts`.

## Offen / Entscheidungen

- Festgelegt 15.12.2026 (Helfer, Betreiber bitte bestätigen): Dauer 72 h, je Fall 1×, nicht verlängerbar, jeder
  Beamte im Dienst inkl. Rang 0, eigene Akte ausgeschlossen, nur mit offenen Delikten.
- `akte.caseManageMinRank` Standard 7 (Umbenennen/Löschen) bestätigen.
- Server-Registrierungen von `giveCrime` in `lspd.ts`/`fib.ts`/`state-app.ts` entfernen (fremde Dateien; wirkungslos).
- Kennzeichnung „in Klärung“ in der Gesucht-Anzeige der Fraktions-Laptops (fremde Dateien).
- Justiz-Mandantenakte zeigt Fälle/Klärung noch nicht (justice/lawyers.ts `clientFile` liest `buildDetail`).
