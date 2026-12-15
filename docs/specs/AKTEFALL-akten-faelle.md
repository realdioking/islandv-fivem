# AKTEFALL – Akten als Fälle mit Begründung und „Fallüberprüfung“

Stand: 15.12.2026 · Migration V099 · Status: Code implementiert, Typen geprüft (server/client/tests/tests-client), Vitest
grün (tests/laptop-akte.test.ts, tests/prison.test.ts, tests/laptop-email.test.ts + betroffene Suiten), AKTE.vue mit dem
Vue-2.7-Compiler (vue/compiler-sfc: Vorlage, Skript, Styles) geprüft – **nicht ingame getestet**, UI-Build
(`npm --prefix ui run build`) wegen paralleler Arbeit nicht ausgeführt.

## Betreiberwunsch

> „… für einen spieler alle akten auf einem haufen … das möchte ich nochmal kategorisieren das man eine akte erstellt dort
> alle auswählt man eine begründen soll und dann ist diese akte eine unterkategorie und ich möchte das man akten als
> "Fallüberprüfung" markieren kann diese sollen dann nicht abgesessen werden falls die person inhaftiert wird, wichtig ist
> das da steht welche beamte diese akte erstellt hat und muss eine begründung schreib (beispielsweise Raubüberfall
> Juwelier).“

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

### Datenmodell (V099, `src/server/migrations/v099-akte-cases.ts`)

`character_crime_case`: `id`, `character_id`, `title` (Pflicht, ≤ 80), `legacy`, `creator_character_id`,
`creator_name` (Rang + Name bzw. Codename – wie „Vergeben von“), `creator_service_number` (Dienstnummer; leer im
Spezialdienst mit Codename, sonst wäre der Codename zuordenbar), `fraction_id`, `created_at`, `updated_at/_by`,
`review` (Fallüberprüfung), `review_by_character_id/_name`, `review_reason` (≤ 120), `review_at`,
`review_cleared_by/_at`, `deleted_at/_by` (weiches Löschen – die Zeile bleibt, damit archivierte Einträge ihren
Fall-Titel behalten). Indizes `(character_id, deleted_at)`, `(review)`.
Zusätzlich `character_crime.case_id` (+ Index `idx_crime_case`) und `character_crime_archive.case_id`.

**Altbestand:** Je Person mit Einträgen ohne Fall genau ein Fall „Altbestand (vor Einführung der Fälle)“ (legacy = 1,
Ersteller „System (Übernahme)“); die Einträge werden zugeordnet. Begründung: Es gibt im Bestand keine Gruppenkennung je
Vergabe; eine Rekonstruktion über „Vergeben von“ + Uhrzeit wäre geraten. Nichts wird gelöscht, nur die neue Spalte
gesetzt; trotzdem `backupFirst`. Wiederholbar (nur `case_id IS NULL`, kein zweiter Altbestand-Fall je Person).
Einträge, die später ohne Fall entstehen (Blitzer `speedcam.ts`, Zwangsvollstreckung, alte Schnittstelle giveCrime),
zeigt die Akte in der Gruppe **„Ohne Fall“**.

### Ablauf (`src/server/laptop/akte.ts`, `akte-cases.ts`)

| Aktion | Ereignis (je Prefix lspd/fib/GOVERMENT/army) | Recht |
|---|---|---|
| Fall anlegen (Titel + 1–25 Delikte) | `laptop_<p>_akteCaseCreate(personId, titel, json)` | Behörde des Prefix im Dienst (wie Vergeben) |
| Delikte zu Fall hinzufügen | `laptop_<p>_akteCaseAdd(personId, caseId, json)` | wie oben; Fall muss zur Person gehören |
| Umbenennen | `laptop_<p>_akteCaseRename(personId, caseId, titel)` | Ersteller oder Rang ≥ `akte.caseManageMinRank` |
| Fallüberprüfung an/aus | `laptop_<p>_akteCaseReview(personId, caseId, an, begründung)` | wie Umbenennen; „an“ mit Pflicht-Begründung (3–120) |
| Fall löschen | `laptop_<p>_akteCaseDelete(personId, caseId)` | Rang ≥ 1 und (Ersteller oder Rang ≥ Einstellung) |
| Eintrag gezielt löschen | `laptop_<p>_akteRemoveEntry(personId, crimeId)` | wie bisher removeCrime (Rang ≥ 1) |

- Nie an der eigenen Akte (außer Testserver `allowSelfTarget`) für Umbenennen/Überprüfung/Löschen – sonst könnte man
  eigene Fälle aus der Haft nehmen. Anlegen an sich selbst bleibt wie das bisherige Vergeben erlaubt.
- Einstellung `akte.caseManageMinRank` (Kategorie „Akten“, Standard **7**, 0–12). Begründung: Ersteller kennt den
  Vorgang; fremde Fälle (auch Altbestand) nur durch erfahrene Ränge.
- Titel/Begründung serverseitig: Steuerzeichen entfernt, Leerraum zusammengefasst, Länge geprüft. Delikte nur aus dem
  Katalog (Kategorie/Preis/HE nie vom Client). Fall + Einträge in einer Transaktion (ein mehrzeiliges INSERT).
- Überprüfung atomar (`WHERE review = 0/1`), Löschen erst beanspruchen (`deleted_at IS NULL`), dann archivieren.
- Ratenlimit über `core/events` (onClient), Antwort = neue Detailansicht (bei „anlegen“/„hinzufügen“ nur bei Erfolg).
- Nebenwirkungen wie bisher je Delikt: `log_lspd_akten`, Dienstprotokoll `akte_crime_add`/`fine_issue` (mit „Fall #id“),
  Bußgeldmail bei reinem Bußgeld, Zwangsvollstreckung. Meldung an die Behörden gesammelt je Fall.

### Fallüberprüfung – Wirkung

Einträge eines Falls mit `review = 1` (SQL-Baustein `notInReviewSql`, eine Quelle):

- **Inhaftieren:** zählen weder zur Haftzeit noch zu den Einsatzkosten (`sentenceOf`) und werden **nicht** archiviert –
  sie bleiben offen und markiert in der Akte. Gibt es nur solche Einträge, wird nicht eingesperrt (Hinweis).
  Begründung Bußgeld/Einsatzkosten: Der Fall ist nicht bestätigt – Haft und Kosten gehören zusammen.
- **Bußgeld per Mail:** nicht zahlbar (Mail bleibt offen, Hinweis), sperren aber auch keine anderen Zahlungen.
- **Strafzettel-Schalter, Gesucht-Liste, Zwangsvollstreckung:** zählen nicht.
- Anzeige: Gruppe mit Status „Fallüberprüfung“, wer/wann/warum markiert; aufgehoben von/wann; Summe „In
  Fallüberprüfung (zählt nicht)“ getrennt von „Insgesamt (zählt bei Inhaftierung)“.

### Oberfläche (`ui/src/components/window/laptopApps/AKTE.vue`)

- Personenansicht: Fälle als aufklappbare Gruppen (Titel, Status Offen/Fallüberprüfung/Erledigt, Altbestand,
  „Angelegt von … (DN …) · Fraktion · Datum“, Anzahl/HE/$), Aktionen je Betrachter (`canManage`/`canDelete` vom
  Server), Inline-Eingaben für Umbenennen/Begründung, Löschen mit Rückfrage. Erledigte Fälle (alle Einträge archiviert)
  bleiben bis einen Monat nach ihrer Anlage sichtbar; das Archiv zeigt den Fall-Titel.
- „Fall anlegen“: Pflichtfeld Begründung/Titel (Zähler, 80), Knopf erst mit Titel und Delikt aktiv; „Delikte
  hinzufügen“ aus einem Fall. Die Auswahl bleibt bei Fehlern stehen, bis der Server bestätigt.
- Eigenständig einbindbar: nur Props `fractionId`, `eventPrefix`, `activeTab` und die bisherigen Events; Fallaktionen
  gehen direkt an `laptop_<eventPrefix>_…` (wie Sperre verhängen). `give-crimes` wird nicht mehr ausgelöst (bleibt
  deklariert).
- Altes Design: Bestandsfarben der Akte; neues Design: `body.theme-new`-Regeln mit Theme-Variablen im Scoped-Block.

### Dienstprotokoll

Neue Aktionen (Kategorie „akte“): `akte_case_create`, `akte_case_edit`, `akte_case_delete`, `akte_case_review_on`,
`akte_case_review_off` – Eintrag in `fraction/service-log.ts` (SERVICE_ACTIONS) steht noch aus; bis dahin verwirft
`logService` diese Schlüssel stillschweigend.

## Offen / Entscheidungen

- `akte.caseManageMinRank` Standard 7 bestätigen.
- Alte Schnittstelle `laptop_<p>_giveCrime` (Einträge ohne Fall/Begründung) bleibt bestehen (keine UI nutzt sie mehr);
  abschalten nur mit Freigabe.
- Bußgeld eines Falls in Überprüfung: derzeit nicht zahlbar – alternativ zahlbar lassen.
- Justiz-Mandantenakte zeigt Fälle/Überprüfung noch nicht (justice/lawyers.ts, fremder Bereich).
- Strafzettel-Schalter setzt Bußgeldmails weiter je Kategorie/Paragraph auf bezahlt (Bestand) – bei gleichem Paragraphen
  in einem Fall in Überprüfung kann dessen Mail mit erledigt werden (Randfall).
