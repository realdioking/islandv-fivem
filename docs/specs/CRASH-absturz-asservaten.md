# CRASH – Militärflugzeug-Absturz (MAZ), Helikopterabsturz, Asservaten-Transport

Stand 15.12.2026 · Betreiberauftrag · Code: `src/server/crime/crash-events.ts`, `src/server/crime/evidence-transport.ts`,
`src/server/inventory/loot-sources.ts`, `src/client/modules/crash-wrecks.ts`, Migration V103 (`v103-crash-evidence.ts`).
Status: implementiert, Tests grün (`tests/crash-events.test.ts`), **ingame nicht getestet**.

## Betreiber-Entscheidungen (15.12.2026)
- Primetime 18–23 Uhr Serverzeit (Einstellung).
- Je Primetime 1× MAZ und 1× Heli (seit 16.12.2026; vorher 1–2 bzw. 2–3) – alles in /settings → Absturz. Mindestabstand MAZ 2 h, Heli 1,5 h, zwischen zwei Abstürzen 25 min.
- Beweismittel-LKW fährt ins Humane-Labs-Lager (vorher Vernichtungsort Fort Zancudo – ersetzt); unterwegs können Badfraks ihn überfallen und Boxen mit der Brechstange öffnen.
- (2. Runde) Meldung nur als Announce an alle, ohne Ort. Abstürze manuell auslösbar und abschaltbar in /settings.
- (2. Runde) Jede Behörde (SAPD, FIB, Army) hat ihre Asservatenkammer = ihr Fraktionslager; die drei Behörden dürfen ihre LKW gegenseitig nutzen; der LKW nimmt nur so viel, wie in den Kofferraum passt. Staats-LKW = Fraktion + vehicleType.
- (2. Runde) /absturzadmin, /schmuggeladmin, /hehleradmin (und /asservatenadmin) zusätzlich als Werkzeuge in /settings.

## Ablauf
1. **Plan** (nur mit crash.enabled): Beim ersten Takt in der Primetime werden die Zeitpunkte für den restlichen Abend gewürfelt (bis 15 min vor Ende).
2. **Absturz:** Zufälliger aktiver Ort aus `crash_site` (Art passend, nicht zweimal am Tag, wenn möglich). Server-Objekte:
   MAZ = `apa_mp_apa_crashed_usaf_01a` + Transportkiste `prop_mil_crate_01` (9 m daneben), Heli = Einstellung `crash.heliModel` (Standard seit 16.12.2026 `apa_mp_apa_crashed_usaf_01a` ohne Kiste, Schweiß-/Beuteradius 12 m; Auswahl `prop_wrecked_buzzard`, `prop_crashed_heli`).
   State-Bag `ivCrash` → der Besitzer-Client setzt das Objekt einmal auf den Boden (`PlaceObjectOnGroundProperly`).
3. **Meldung:** nur Announce an alle Spieler (keine Karte, kein Blip, kein Wegpunkt) – „Ein Militärflugzeug ist abgestürzt!“ bzw. „Ein Helikopter ist abgestürzt!“, ohne Ort oder Gebiet.
4. **Aufschweißen:** Schweißbrenner (66) benutzen, 2D-Abstand MAZ 3 m (Kiste) / Heli 7 m (Wrack). MAZ nur Staat im Dienst
   oder Badfrak, Heli jeder. Dauer einstellbar, Brenner wird mit Wahrscheinlichkeit verbraucht.
5. **Beute:** Inventar öffnet sich, Beute-Bereich „Militärflugzeug-Absturz“/„Helikopterabsturz“ (allgemeiner Beute-Bereich,
   `registerLootSource`; vorher nur Labor). MAZ: 2–6 Militärkisten (730). Heli: 1–4 Langwaffen (gewichtet:
   Pumpshotgun, Compact Rifle, SMG, Assault Rifle, Gusenberg, Bullpup, Sniper).
6. **Militärkiste (730):** Badfrak benutzt sie mit Brechstange (77) im Inventar → 1–3 Teile Militärware (Gewehre, Munition,
   Westen). Staat im Dienst bekommt den Hinweis „Asservatenkammer“.
7. **Ende:** Wrack verschwindet nach Lebensdauer (Standard 60 min) oder 2 min nach dem Ausräumen.

## Asservatenkammer / LKW
- Asservatenkammer je Behörde = deren Fraktionslager (Platz = `storageSize`): SAPD = LSPD-Lager, FIB = FIB-Lager, Army = Army-Lager.
- LKW-Punkte (`evidence_point`, in /settings verschiebbar): SAPD „LSPD Transport“ (413.6 / −1024.1), FIB „FIB Garage“
  (135.3 / −718.8), Army „Fort Zancudo Garage Fraktion“ (−2388.6 / 3305.9), Abgabe Humane Labs (3540.5 / 3675.2, Jumppoint oben).
- Nur Fahrer eines Behörden-LKW (Fraktionsfahrzeug SAPD/FIB/Army + `vehicleType` 1; gegenseitig nutzbar) im Dienst einer der
  drei Behörden; E → Bestätigungsfenster (YesNo). Welche Kammer: die des Punkts.
  - Kofferraum leer → Kammer leeren, **nur so viel, wie in den Kofferraum passt** (Inhalt + Boxengewicht ≤ freie Ladung):
    Inhalt → `evidence_pool`, je `crash.evidenceBoxKg` (25 kg) eine Beweismittelbox (731). Wegpunkt Humane Labs.
  - Kofferraum mit Waren ohne Boxen → in die Kammer einlagern bis `storageSize`, Rest bleibt im LKW.
  - Boxen im LKW an einem Kammer-Punkt → Hinweis + Wegpunkt Humane Labs.
- Humane Labs: E → Bestätigung → Inhalt der Boxen → `evidence_humane`. Beim nächsten erfolgreichen Humane-Labs-Szenario
  (Badfraks ab Fraktion 31) liegt er zusätzlich zur normalen Beute im geöffneten Lager (`registerSzenarioBonus`); was dort
  nicht entnommen wird, verfällt mit dem Lager (wie die normale Szenario-Beute).
- Überfall: Badfrak benutzt eine Beweismittelbox mit Brechstange → Anteil = Bestand / Boxen unterwegs (Rest zufällig),
  die letzte Box nimmt alles Übrige. Alle Bestände überleben Neustarts.

## Datenbank (V103, additiv)
`item_list` 730 Militärkiste, 731 Beweismittelbox (INSERT IGNORE) · `crash_site` (11 vorbelegte Orte, ungefähre Höhe) ·
`evidence_pool` · `evidence_state`. V104: `evidence_point` (4 Punkte) · `evidence_humane`.

## Admin
`/absturzadmin ort add <maz|heli|both> <Name>` (eigene Position) · `ort remove <ID>` · `ort list` · `start maz|heli` · `plan`
(Recht `crash.manage`, ab Rang 6). `/asservatenadmin punkt <sapd|fib|army|humane>` · `list` · `bestand` (Recht `evidence.manage`).

**/settings-Werkzeuge (SETTOOLS, `admin/settings-tools.ts`):** In den Kategorien Absturz, Schmuggel und Hehler stehen Buttons,
Listen mit Zeilen-Aktionen und Formulare (Absturz auslösen, Orte/Routen/Radarzonen/Hehler anlegen und entfernen, Ziel setzen,
Route öffnen/schließen, LKW-Punkte verschieben, Bestände ansehen). Jede Aktion ist eine Vorlage des Admin-Befehls und läuft über
`handleChat` – gleiche Rechte, Prüfungen und Admin-Logs wie getippt. Der Client schickt nur Werkzeug, Aktions-ID und Werte
(`settings_tool`); der Server sucht die Aktion, prüft Auswahl/Ganzzahl/Text und baut den Befehl. Löschen/Auslösen mit Rückfrage.

## Sicherheit
Position, Fraktion, Dienst, Fahrzeug, Sitz, Mengen und Beute nur serverseitig. Die Bestätigung kommt über
`expectCallback('yesNo_evidence')` und wird beim Ausführen vollständig neu geprüft.

## Offen / ingame prüfen
- Vorbelegte Absturzorte sind ungefähr gewählt (offenes Gelände) – ingame prüfen, ggf. mit /absturzadmin verschieben.
- Bodenplatzierung großer Wrack-Props an Hängen.
- Ob alle Behörden-LKW in der DB `vehicleType` 1 haben; FIB-Punkt liegt in der Tiefgarage (ggf. verschieben).
