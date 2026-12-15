# CRASH – Militärflugzeug-Absturz (MAZ), Helikopterabsturz, Asservaten-Transport

Stand 15.12.2026 · Betreiberauftrag · Code: `src/server/crime/crash-events.ts`, `src/server/crime/evidence-transport.ts`,
`src/server/inventory/loot-sources.ts`, `src/client/modules/crash-wrecks.ts`, Migration V103 (`v103-crash-evidence.ts`).
Status: implementiert, Tests grün (`tests/crash-events.test.ts`), **ingame nicht getestet**.

## Betreiber-Entscheidungen (15.12.2026)
- Primetime 18–23 Uhr Serverzeit (Einstellung).
- MAZ mindestens 1× je Primetime (bis 2), Heli mindestens 2× (bis 3) – alles in /settings → Absturz.
- Beweismittel-LKW fährt zu einem Vernichtungsort; unterwegs können Badfraks ihn überfallen und Boxen mit der Brechstange öffnen.

## Ablauf
1. **Plan:** Beim ersten Takt in der Primetime werden die Zeitpunkte für den restlichen Abend gewürfelt (bis 15 min vor Ende).
2. **Absturz:** Zufälliger aktiver Ort aus `crash_site` (Art passend, nicht zweimal am Tag, wenn möglich). Server-Objekte:
   MAZ = `apa_mp_apa_crashed_usaf_01a` + Transportkiste `prop_mil_crate_01` (9 m daneben), Heli = `prop_crashed_heli`.
   State-Bag `ivCrash` → der Besitzer-Client setzt das Objekt einmal auf den Boden (`PlaceObjectOnGroundProperly`).
3. **Meldung:** MAZ an Staat im Dienst und Badfraks, Heli an alle; Gebietskreis (`heat_hint`, Radius/Verschiebung einstellbar).
4. **Aufschweißen:** Schweißbrenner (66) benutzen, 2D-Abstand MAZ 3 m (Kiste) / Heli 7 m (Wrack). MAZ nur Staat im Dienst
   oder Badfrak, Heli jeder. Dauer einstellbar, Brenner wird mit Wahrscheinlichkeit verbraucht.
5. **Beute:** Inventar öffnet sich, Beute-Bereich „Militärflugzeug-Absturz“/„Helikopterabsturz“ (allgemeiner Beute-Bereich,
   `registerLootSource`; vorher nur Labor). MAZ: 2–6 Militärkisten (730). Heli: 1–4 Langwaffen (gewichtet:
   Pumpshotgun, Compact Rifle, SMG, Assault Rifle, Gusenberg, Bullpup, Sniper).
6. **Militärkiste (730):** Badfrak benutzt sie mit Brechstange (77) im Inventar → 1–3 Teile Militärware (Gewehre, Munition,
   Westen). Staat im Dienst bekommt den Hinweis „Asservatenkammer“.
7. **Ende:** Wrack verschwindet nach Lebensdauer (Standard 60 min) oder 2 min nach dem Ausräumen.

## Asservatenkammer / LKW
- Asservatenkammer = LSPD-Fraktionslager (Fraktion 2), Platz = `storageSize`.
- LKW-Punkt: Bestands-Datenpunkt „LSPD Transport“ (413.6 / −1024.1). Vernichtungsort: Fort Zancudo (−2388.6 / 3305.9).
- Nur Fahrer eines Staats-LKW (Fraktionsfahrzeug SAPD/FIB/DOJ/Army, `vehicleType` 1) im Dienst; E → Bestätigungsfenster (YesNo).
  - Kofferraum leer → Kammer leeren: Inhalt → `evidence_pool`, je `crash.evidenceBoxKg` (25 kg) eine Beweismittelbox (731),
    höchstens so viele Boxen, wie in den Kofferraum passen (Rest bleibt in der Kammer). Wegpunkt zum Vernichtungsort.
  - Kofferraum mit Waren ohne Boxen → in die Kammer einlagern bis `storageSize`, Rest bleibt im LKW.
  - Boxen im LKW am LKW-Punkt → Hinweis, erst vernichten.
- Vernichtungsort: E → Bestätigung → Boxen und ihr Anteil am Bestand werden gelöscht.
- Überfall: Badfrak benutzt eine Beweismittelbox mit Brechstange → Anteil = Bestand / Boxen unterwegs (Rest zufällig),
  die letzte Box nimmt alles Übrige. Bestand und Boxenzahl überleben Neustarts (`evidence_pool`, `evidence_state`).

## Datenbank (V103, additiv)
`item_list` 730 Militärkiste, 731 Beweismittelbox (INSERT IGNORE) · `crash_site` (11 vorbelegte Orte, ungefähre Höhe) ·
`evidence_pool` · `evidence_state`.

## Admin
`/absturzadmin ort add <maz|heli|both> <Name>` (eigene Position) · `ort remove <ID>` · `ort list` · `start maz|heli` · `plan`.
Recht `crash.manage` (ab Rang 6).

## Sicherheit
Position, Fraktion, Dienst, Fahrzeug, Sitz, Mengen und Beute nur serverseitig. Die Bestätigung kommt über
`expectCallback('yesNo_evidence')` und wird beim Ausführen vollständig neu geprüft.

## Offen / ingame prüfen
- Vorbelegte Absturzorte sind ungefähr gewählt (offenes Gelände) – ingame prüfen, ggf. mit /absturzadmin verschieben.
- Bodenplatzierung großer Wrack-Props an Hängen.
- Ob alle Staats-LKW in der DB `vehicleType` 1 haben.
