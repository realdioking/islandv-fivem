# HOME2 – Umkleide im eigenen Haus, Hausbesichtigung, Berufserfahrung der Routenjobs

Stand 14.12.2026 · Migration V088 · Status: **Code implementiert, Syntax geprüft (tsc), Vitest grün – nicht ingame getestet.**
Betreiberziel: kein Hardcore-RP, Spaß und Langzeitmotivation.

## 1. Umkleide im eigenen Haus

- Befehl `/umkleide` (Gruppe „Allgemein“ in `/befehle`) öffnet das bestehende Umkleide-Fenster (`ClothChange`: eigene
  Kleidung, Outfits 1–8 aus `appearance/clothes.ts`). Gemeinsame Öffnungsfunktion `openClothChange` (auch von den
  Umkleide-Punkten genutzt – kein Duplikat).
- Serverseitige Prüfung (`housing/houses.ts` `wardrobeHouse`/`openHouseWardrobe`):
  - Ort: `inInterior` und `inHouseId` gesetzt **und** Routing-Bucket = `HOUSE_BUCKET_BASE + Haus-ID` (Haus und Keller).
  - Berechtigung nach Bestandsregeln eines Privathauses: Besitzer, Mieter, Schlüsselinhaber.
  - Nicht im Fahrzeug, gefesselt, tot, in Haft.
- Firmensitze: keine Umkleide (dort gibt es weder Mieter noch Schlüssel). **Betreiberentscheidung offen.**
- Unverändert (Bestand, nicht Teil des Auftrags): Die Events `clothChange_*` prüfen keinen Ort, nur den Besitz der
  Kleidung (angezogen werden kann nur Eigenes).

## 2. Hausbesichtigung

- Einstieg: Hausfenster an der Tür eines unverkauften Hauses → Knopf **„Besichtigen“** (`canView`), alternativ
  `/besichtigen` an der Tür (erneut = verlassen).
- Ablauf (`housing/house-viewing.ts`): eigener Routing-Bucket `900000 + Account-ID`, Teleport ins Interior des Hauses,
  IPL, Countdown als Hilfetext (`src/client/modules/house-viewing.ts`, Tick nur während der Besichtigung).
  E öffnet das Hausfenster im Besichtigungsmodus: **Kaufen**, **Finanzieren** (bestehender Ablauf) und **Verlassen**.
- Kauf aus der Besichtigung: `houseForPurchase` erlaubt in `buyHouse` und `economy/loans.ts buyHouseFinanced` das gerade
  besichtigte Haus statt der Tür; danach bleibt der Käufer im nun eigenen Haus (Haus-Bucket, normaler Aufenthalt).
- Gesperrt während der Besichtigung: Lager, Umkleide, Garage, Ausbau, Mieten/Abschließen – der Besichtigende ist nie
  „im Haus“ (`inHouseId = -1`), alle diese Aktionen prüfen Haus-ID bzw. Tür.
- Rückweg an den Startpunkt: Ablauf, „Verlassen“, Tod, Respawn. Verbindungsende: Startpunkt wird als Position
  gespeichert (`lastKnownPosition`), nie das Interior; während der Besichtigung speichert der Speicherlauf keine Position
  (`inInterior`). Hat ein anderes System den Spieler versetzt (anderer Bucket, z. B. Adminjail), wird nur aufgeräumt.
- Missbrauchsschutz: nur an der Tür (3 m), unverkauft, kein MLO-Haus, Interior vorhanden; nicht tot, gefesselt
  (auch Polizeifesseln), in Haft/Adminjail/CP-Jail, im Fahrzeug, in Paintball/Fraktionskampf/Probefahrt/Camper/Interior;
  kein aktiver Haftbefehl (`warrants`, V049). Abklingzeit je Charakter ab Start, übersteht Aus-/Einloggen.
  Event `house_view` mit Ratenlimit-Gewicht 5 (DB-Abfrage).
- Einstellungen (/settings, „Immobilien“): `houses.viewingEnabled` (an), `houses.viewingSeconds` (120, 30–600),
  `houses.viewingCooldownMinutes` (5, 0–240; Schnellmodus 10 s).

## 3. Berufserfahrung Routenjobs

- `economy/route-experience.ts`, Muster `economy/farming-skill.ts`; registriert aus `registerRouteJobs`.
- Gezählt wird je Job getrennt nur eine **vollständige und gültige Tour** – nach allen bestehenden Prüfungen von
  `route-jobs.ts` (Depot, Fahrzeug, Radius, Mindestzeit, Positionsabtastung):
  Trucker = Rundfahrt Hafen → Ziel → Hafen, Lieferfahrer = alle Pakete + Rückkehr zum Depot, Bus = komplette
  Linienrunde. War ein Abschnitt der Tour ungültig (Sprung/Teleport), zählt die ganze Tour nicht. Abbruch zählt nicht.
- Stufen 1–5 ab 0/10/30/75/150 Touren, Lohnbonus 0/2/4/6/8 % auf jeden Lohn des Jobs (zusätzlich zum Kalender-Bonus,
  `roundMoney`). Alles über /settings („Jobs“: `jobs.route.expLevel{2..5}Tours`, `jobs.route.expLevel{2..5}BonusPercent`);
  die Stufe wird nie gespeichert, sondern berechnet – Änderungen wirken sofort (ADR-022/031).
- Anzeige: Info-Zeile im Job-Menü am Depot (Stufe, Fortschritt, Bonus), Meldung je gezählter Tour und beim
  Stufenaufstieg (mit Ton).
- Erfolge: Zustandswert `routeLevel` (höchste Stufe über alle drei Jobs) → `route_exp_2`, `route_exp_3`, `route_exp_5`;
  beim Einloggen über einen Zustands-Lader aus der DB nachgezogen.
- Persistenz: `character_route_experience` (V088, PK `character_id, job_id`), gesammelt alle 60 s und beim Verlassen,
  Upsert mit `GREATEST` (nie Rückschritt).
- Nicht umgesetzt („ggf. bessere Touren ab Stufe X“): **Betreiberentscheidung offen** – Vorschlag siehe Bericht.

## Tests

`tests/home2.test.ts`, `tests/jobs-routes.test.ts` (Block „HOME2“), `tests/client/house-viewing.test.ts`,
`tests/command-help.test.ts` (FREE-Liste).
