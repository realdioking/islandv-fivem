# Wirtschafts-Balancing – Verdienst pro Stunde (Stand 12.12.2026)

Status: **Code und Live-DB analysiert, gerechnet.** Kein Wert geändert, nichts ingame gemessen. Alle Zeiten sind
Schätzungen (Annahmen unten) und müssen ingame mit der Stoppuhr bestätigt werden. Farming-Grundlage: ADR-025,
ROADMAP „Wirtschaft“. Werte sind Normalwerte (kein Schnellmodus, `tunedSetting`-Standard).

## 1. Annahmen

| Größe | Wert | Grund |
|---|---|---|
| Laufen | 6 m/s, Ausdauer unbegrenzt (Welt-Regel), Wegfaktor 1,3 auf Luftlinie | Sprint ≈ 7 m/s (farming.ts:125) |
| Fahren Stadt | 15 m/s effektiv (54 km/h), Wegfaktor 1,3 | Ampeln, Kurven |
| Farming-Ernte | Takt 4 s (`farmCountdown` bei farmingTime 5) + 1 s zum nächsten Punkt = **5 s → 720 Ernten/h** | farming.ts:94–99, :128. ROADMAP rechnete 4 s (900/h) |
| Taschen | 10 kg + Großer Rucksack 15 kg + Militärtasche 25 kg = **50 kg** | character-inventory.ts:10–14 |
| Händlerpreis | abends (≥ 16 Uhr) 100 %, sonst 80 %; Verkäufer bekommt 94 % | drug-dealer.ts:70, :283 |
| Heat | 0, wenn nicht anders genannt (+0,4 % Preis je Punkt, max. +40 %) | heat.ts:85–87 |
| Mittelwerte | Zufallsbereiche als Erwartungswert | – |
| Zielband | legal 2.000–4.000 $/h, illegal höher je Risiko | Betreiber |

## 2. Legale Einnahmen (aktiv)

**Gärtner (Job 1)** – jobs/job_position (DB): 95 $/Punkt, 6 s Arbeit, zu Fuß, 12 Punkte, Ø-Abstand 151 m Luftlinie.
Zufallspunkt (jobs.ts `nextPoint`, auch derselbe Punkt möglich). Durchgang ≈ 33 s Weg + 6 s + 2 s = 41 s → 88/h.
**≈ 8.360 $/h**, keine Kosten (Caddy gestellt). Auszahlung zum Payday (Doppel-Payday ×2, payday.ts:96).

**Müllmann (Job 2)** – 136 $/Punkt, 8 s, 41 Punkte über die ganze Stadt (Ø 1.490 m Luftlinie). Durchgang ≈ 129 s Fahrt
+ 13 s = 142 s → 25/h. Zusatz-Fund jobs.ts:189–198: 5/99 Kleines Portemonnaie (1.500–2.500 $), 2/99 Portemonnaie
(2.500–4.000 $; Werte events/seasonal.ts:221) → **EV 167 $ je Punkt, mehr als der Lohn**. Lohn 3.400 + Fund 4.170 =
**≈ 7.570 $/h**, keine Kosten.

**Angeln Ufer** – fishing.ts:20, :153: Biss alle 21–40 s, E beendet das Angeln (neu starten). ≈ 33 s/Fang → 109/h.
EV je Fang 67,4 $ (80 % Fisch Ø 80 $ inkl. Größenfaktor 0,8/1,0/1,2, itemseller.ts:148; 20 % Müll Ø 17 $) − Köder 6 $.
Brutto 6.690 $/h; 50 kg ≈ 52 Fänge ≈ 29 min, dann Fahrt Pier Del Perro → Fischhändler Hafen (≈ 2,3 km, 7 min) →
**≈ 5.400 $/h**. Kosten: Angel 1.400 $ einmalig.

**Angeln Boot, „illegale“ Zone** (x ≤ 106 oder ≥ 2058, fishing.ts:124) – EV 89 $/Fang (Hai/Delfin/Schildkröte bis 212 $),
≈ 111 Fänge/h → brutto 9.200, mit Verkaufsfahrt (Händler 6 auf Cayo für die Top-Fische) **≈ 7.400 $/h**. Kosten: Schlepper
„Tug“ 394.000 $ (≈ 53 h Amortisation). Keine Polizei-Mechanik → faktisch legal (Graubereich).

**Farming** (Verarbeitung läuft nur online, je Verarbeiter parallel, farming.ts:412–436):

| Route | Mechanik | $/h Stufe 1 / 3 | Ernteaufwand je Verarbeiter-Stunde | Werkzeug |
|---|---|---|---|---|
| Dreck (Direktverkauf 3,60 $) | 2–4/Ernte, 720 Ernten/h = 7.776 brutto; 50 kg = 1.000 Stück ≈ 28 min + 6 min Fahrt | **≈ 6.400 / 7.700** (ROADMAP ohne Weg: 9.720) | aktiv | – |
| Wein | 14 Trauben → 2 Wein alle 120 s, 75,99 $ | 4.560 / 5.470 (ROADMAP) | 420 Trauben ≈ 84 Ernten ≈ 7 min | – |
| Orangensaft | 12 → 2 alle 135 s, 63,99 $ | 3.410 / 4.100 (ROADMAP) | 320 Orangen ≈ 91 Ernten ≈ 8 min | – |
| Glas | 60 Sand → 4 Glas alle 315 s, 85,99 $ (Rohstoff Ankauf) | 3.930 / 4.720 | 686 Sand ≈ 229 Ernten ≈ 19 min | Schaufel 350 |
| Eisen → Stahl | 50 Nuggets → 2 Eisen /315 s; 5 Eisen → 2 Stahl /395 s (321,99 $) | Eisen 2.290; Kette 2.940 | 571 Nuggets ≈ 143 Ernten ≈ 12 min | Spitzhacke 450 |
| Schwarzpulver | 25 → 5 alle 475 s, 55,90 $ (Munitionskäufer) | 2.120 / 2.540 | 189 ≈ 42 Ernten ≈ 4 min | – |
| Plastik | 20 Öl → 2 alle 315 s, 40 $ | 910 / 1.090 | 229 ≈ 51 Ernten ≈ 4 min | Eimer 300 |

**Stapeln der Verarbeiter:** Ein Charakter kann alle sechs Verarbeiter gleichzeitig füllen (je 400 kg, Wein reicht ≈ 6 h).
Summe **≈ 17.900 $/h, solange er online ist**, bei ≈ 53 min Ernte je Stunde Verarbeitung. Effektiv (Ernten + Fahrten +
Verkauf) **≈ 12.000 $/h**; wer die Verarbeiter einmal für 6 h füllt, verdient danach beim Rumstehen/anderen Tätigkeiten
weiter (AFK-Kick nur clientseitig, client/core/player-state.ts:97).

**Geplante Routenjobs** (anderer Helfer baut `economy/route-jobs.ts`, noch nicht vorhanden): Trucker 3.000–4.000,
Lieferfahrer 2.500–3.000, Busfahrer ≈ 2.500 $/h (Plan, nicht gerechnet).

## 3. Payday-/Gehaltseinkommen (passiv, je Stunde online, payday.ts)

| Posten | Betrag/h | Beleg |
|---|---|---|
| Arbeitslosengeld | **existiert nicht** – ohne Haus 0 $ | payday.ts:92 |
| Sozialer Zuschuss (nur Hauseigentümer) | Level × 40 + 250 (verh. ×60): L1 290, L17 930, L30 1.450, L54 2.410 | payday.ts:92 |
| Haussteuer | −100 bis −350 (Ø 144) | payday.ts:101, DB house.housePay |
| Krankenversicherung | −250 (freiwillig; ohne KV bei Tod 100 % statt 50 % Bargeld weg) | payday.ts:97, death/index.ts:313–315 |
| SAMD (1) im Dienst | 9.250 (R1) … 10.750 (R9) … 15.500 (R12) | fraction_payday |
| SAPD/FIB/DOJ/Army (2/3/6/7) | 11.500 (R1) … 15.500 (R9) … 19.500 (R12) | fraction_payday |
| DMV (4) | 6.750 … 11.000 | fraction_payday |
| Nachtzuschlag öff. Dienst | +10 % von **23:00 bis 16:59** (18 h/Tag) | payday.ts:126 |
| Gangs/Business (> 10) | 0 (keine Zeilen) | payday.ts:127–130 |
| Team-Zuschuss | 1.500–2.500 (Admin ≥ 1) – nicht Spielerwirtschaft | payday.ts:45 |

Beispiel Hauseigentümer L17, günstigstes Haus: +930 − 100 − 250 = **+580 $/h** nur fürs Online-Sein.

## 4. Illegale Einnahmen

**Gold aus der Eisenmine** (nur Gangs 11–30 verkaufen, drug-dealer.ts:148, :278): Jede Ernte in die Tasche gibt mit
13/99 zwei Gold-Nuggets (farming.ts:341) → 0,263/Ernte → 189 Nuggets/h → 3,8 Goldbarren (100 → 2 alle 945 s) ×
8.000 × 0,94 = **≈ 28.500 $/h abends, 22.800 tagsüber, 39.900 bei Heat 100**, zusätzlich Eisen. Risiko: Mine ist ein
legales, markiertes Feld; Verkauf an neutralen Händler 7 erzeugt nur mit 5 % einen FIB-Hinweis, Heat 0,1/Barren.
→ **nahezu risikolos, ≈ 8× Zielband.**

**Kokain im Camper** (camper.ts:118, :190–194; COOK_MS 138 s): 26 Kochvorgänge/h × 1,14 = 29,8 Kokain/h × 373 × 0,94 =
**≈ 10.450 $/h je Camper** (tagsüber 8.360). Kosten: Baggys 358 $/h, Paste aus 520 Kokablättern (≈ 10 min Ernte,
0,8 Verarbeiter-Stunden), Camper 85.000–120.000 $, Equipment/Gaskartusche (1:1000 Verschleiß). Kocht **ohne dass
jemand online oder in der Nähe ist** (Schleife über alle Fahrzeuge), mehrere Camper stapelbar. Heat 0,5/Kochen = 13/h
liegt unter dem Abbau 18/h (heat.ts) → ein Camper löst nie einen Tipp aus. Risiko nur: FIB/GTF in 10 m riecht es.

**Fraktionslabore**: `fraction_laboratory` ist in der Live-DB **leer** → keine Produktion, nicht bewertbar.

**Weed/Joints** (weed.ts:46, :110, :191): 50 Pflanzen (Gang) × Ø 1,33 Knospen = 66 Joints je 8-h-Zyklus × 242 $
(Händler 5, abends) = 16.000 $, Kosten ≈ 1.400 (Samen, Papes). Aktiv ≈ 40 min (pflanzen 15 s/Stück, ernten,
grinden/rollen, verkaufen) → **≈ 22.000 $/aktive Stunde**, max. 3 Zyklen/Tag (≈ 44.000/Tag); Trocknen 160 s/Knospe →
2,4 h online. Risiko hoch: Heat 1 je Pflanze → 50 je Ernte → Tipp ab 40. Hinweis: Zivilisten dürfen 40 Pflanzen setzen
und Händler 5 öffnen (canUseDealer), der Verkauf lehnt sie aber ab (drug-dealer.ts:278) – prüfen.

**Waffenhandel** (Fraktion 31–40, weapon-crafting.ts, Händler 6): Marge je Waffe = Verkauf × 0,94 − Auftragspreis −
1 Waffenteil (≈ 560 $ Material, farming.ts:510–517). Abends Heat 0: Mini SMG +4.000, PDW +4.100, AR +4.300,
Gusenberg +4.300, Advanced Rifle +5.000. Tagsüber (×0,8) **−10.000 Verlust**. Bei Heat 100 (×1,4): AR **+34.500**.
Grenze 15 Waffen/Tag mit Aktivität (weapon-crafting.ts:154–157) → 60.000 bis ≈ 500.000 $/Tag je Charakter.

**Ladenraub** (shoprob.ts:32–37, :139): 41 × Ø 300 $ = 12.280 $ bar in 13,7 min; ≥ 6 SAPD online; Laden 2 h,
serverweit 20 min gesperrt. Bei angenommen 50 % Erfolg und 2 Versuchen/h ≈ **12.000 $/h**; Tod = 50–100 % Bargeld weg.

**Szenarien** (V034 – in der Live-DB noch nicht eingespielt, Stand V031; v032-gameplay-data.ts:165–219, szenario.ts:130):
Fleeca (Zivilisten, ≥ 3 Polizei) ≈ 39.000 $ je Aufbruch (2 Portemonnaies 6.500, 3,5 kleine 7.000, 6,5 Schmuck 25.700),
Staatsbank (Gangs, ≥ 6) ≈ 143.000 $ (6 Gold, 4,5 Wertpapiere, 15 Schmuck). Cooldown 8 h je Szenario + 90 min global.
Schmuck (3.950 $) kauft der **legale** Schmuckkäufer ohne Fraktionsprüfung (farming_sell id 6).

**Schutzgeld/Gangwar**: 15 % Ladenumsatz (shop.ts:29), 5 % Händlerumsatz an die Besitzer-Gang – Umverteilung, keine
Geldschöpfung. **Business**: Kiste = 5 × Listenpreis für 10 Stück (business/index.ts:453, :506), Laden erhält 85 % →
Marge 35 % vom Umsatz; Live-DB: 0 Businesses → nicht stündlich bewertbar.

## 5. Vergleich (Netto, 1 Spieler, abends)

| Quelle | Art | $/h | Bewertung |
|---|---|---|---|
| Fraktionsgehalt Staat R1–R12 | Payday | 11.500–19.500 | **> 2× Median** |
| SAMD / DMV | Payday | 9.250–15.500 / 6.750–11.000 | **> 2× Median** |
| Farming-Stapel (6 Verarbeiter) | legal | ≈ 12.000 (17.900 passiv) | **> 2× Median, Exploit** |
| Gärtner | legal | ≈ 8.360 | **> 2× Median** |
| Müllmann | legal | ≈ 7.570 | knapp unter 2× Median, weit über Band |
| Angeln Boot (Graubereich) | legal | ≈ 7.400 | knapp unter 2× Median |
| Dreck | legal | ≈ 6.400 (9.720 theor.) | über Band |
| Angeln Ufer | legal | ≈ 5.400 | über Band |
| Wein / Glas / Orangen | legal | 4.560 / 3.930 / 3.410 | Band |
| Trucker / Liefer / Bus (Plan) | legal | 3.500 / 2.750 / 2.500 | Band |
| Stahl-Kette / Pulver / Plastik | legal | 2.940 / 2.120 / 910 | Band bzw. darunter |
| **Median legal (15 Quellen, ohne Gehälter)** | | **≈ 3.900** | 2× = 7.800 |
| Gold (Gang) | illegal | 22.800–39.900 | **risikoarm, Ausreißer** |
| Weed (aktiv) | illegal | ≈ 22.000 | hohes Risiko, gedeckelt |
| Ladenraub | illegal | ≈ 12.000 | Risiko angemessen |
| Kokain-Camper | illegal | ≈ 10.450 je Camper, passiv | **stapelbar, Exploit** |
| Waffen | illegal | 4.000–34.500 je Stück | Heat-Hebel |
| Szenarien | illegal | 39.000 / 143.000 je 8 h | Event |
| **Median illegal** | | **≈ 12.000–22.000** | |

## 6. Auffälligkeiten und Exploits

1. **Gold-Schleife**: Legale Mine + neutraler Händler → ≈ 28.500 $/h fast ohne Risiko (farming.ts:341).
2. **Parallele Verarbeiter**: Je Charakter alle Verarbeiter gleichzeitig, kein Anwesenheitszwang → ≈ 18.000 $/h passiv.
3. **Camper ohne Spieler**: kocht weiter, wenn niemand online ist, mehrere Camper stapelbar, Heat unter dem Abbau.
4. **Staatsgehälter** liegen 3–5× über allen legalen Jobs; Nachtzuschlag gilt 18 h am Tag (23–16 Uhr, vermutlich 23–6 gemeint).
5. **Müllmann**: Fund-EV (167 $) über dem Lohn (136 $). **Gärtner**: Punkte nur ≈ 150 m auseinander.
6. **Heat-Bonus × Waffen**: +40 % auf Preise von 50.000–90.000 $ macht aus 4.000 $ Marge 34.000 $; der Bonus belohnt
   gerade die teuerste Ware am stärksten.
7. **Casino** (casino.ts:47, :182): Slots-Auszahlungsquote **18,5 %** (Mindesteinsatz 5.000 → ≈ 4.070 $ Verlust je Spin);
   Roulette „Zahl“ zahlt 5× statt 36× (Quote 13,5 %), „0“ 7× (18,9 %); nur Dutzend/Spalte/einfache Chancen 97,3 %.
   Kein Exploit, aber eine unfaire Falle.
8. **Kfz-Steuer** ist mit 0,01 % des Preises je Stunde wirkungslos (Median-Auto 10,75 $/h, Supersportwagen 250 $/h).
9. **Schmuck-Wäsche**: Szenario-Beute (Schmuck) geht risikolos an einen legalen Händler.
10. **Zivilisten-Weed**: Anbau erlaubt, Verkauf nicht möglich (drug-dealer.ts:148 vs. :278).

## 7. Vorschläge (nicht umgesetzt – Entscheidung Betreiber)

| # | Stelle | Heute | Vorschlag | Wirkung |
|---|---|---|---|---|
| V1 | jobs.money Gärtner | 95 $ | **40 $** | ≈ 3.500 $/h |
| V2 | jobs.money Müllmann; Fund jobs.ts:191/195 | 136 $; 5/99 + 2/99 | **110 $**; Fund nur bei 97 (klein) bzw. 99 (groß) | ≈ 2.750 + 1.330 = 4.080 $/h. Portemonnaie-Beträge bleiben (auch Fleeca-Beute) |
| V3 | fishing.ts:153/:209 Bissintervall | Ufer 21–40 s, Boot 15–44 s | Ufer **35–60 s**, Boot **30–55 s** | Ufer ≈ 3.500, Boot ≈ 4.900 $/h |
| V4 | farming_sell Dreck (Migration + Backup) | 3,60 $ | **2,00 $** | ≈ 3.550 / 4.300 $/h |
| V5 | tickProcessing (farming.ts:412) | alle Verarbeiter parallel | **höchstens 2 gleichzeitig** je Charakter | Stapel ≤ ≈ 8.500 $/h passiv. **Umgesetzt 13.12.2026**: Einstellung `farming.maxParallelProcessors` (Standard 2); ein dritter Verarbeiter lässt sich nicht befüllen (Meldung), Altbestände warten ohne Verlust (laufende zuerst) |
| V6 | Gold-Drop farming.ts:341/:337 | 13/99 × 2, Rucksack 5/249 | **3/99 × 1**, Rucksack 1/249 | Gold ≈ +3.300 $/h für Gangs statt 28.500. **Umgesetzt 13.12.2026**: Einstellungen `farming.goldPocketChance` (3), `farming.goldPocketAmount` (1), `farming.goldBackpackChance` (1) |
| V7 | camper.ts:190 | kocht immer | nur wenn ein Mitglied/Besitzer online ist; **1 kochender Camper je Gang bzw. Zivilist**; Heat je Kochen 0,5 → **1,5** | ≈ 10.000 $/h bleibt, Tipp nach ≈ 2 h. **Umgesetzt 13.12.2026** (camper.ts `cookTick`); Heat mit Luftfilter im selben Verhältnis 0,2 → 0,6 |
| V8 | heatPriceFactor für Waffen | +0,4 %/Heat | Heat-Bonus **nur Drogen/Gold**; Waffen fest | Waffenmarge 4.000–5.000 $. **Umgesetzt 13.12.2026**: Aufschlag nur für Kokain 27, Joints 57, Gold 71 (heat.ts `HEAT_BONUS_ITEMS`); Waffen und Papiere 72 fest |
| V9 | fraction_payday (Migration + Backup) | Staat 11.500–19.500 | Staat **5.000–8.500**, SAMD **4.500–7.500**, DMV **3.500–5.500** (Abstufung beibehalten) | Dienst knapp über Jobs, inkl. Wartezeit |
| V10 | payday.ts:126 Nachtzuschlag | 23–16 Uhr | **23–6 Uhr** | 7 statt 18 h/Tag |
| V11 | casino.ts:182 + Roulette :47 | Slots 18,5 %, Zahl 5×/0 7× | Slots alle Faktoren **×5** (TRIPLE 15/250/200/150/100/75/50, Paar-Diamant 10, End-Diamant 5 → 92,7 %); Zahl und 0 **36×** (97,3 %) | Casino bleibt Senke (3–7 %), aber fair |
| V12 | vehicles.vehiclePayment | Preis/10.000 | **Preis/2.000** (0,05 %/h) | Median-Auto 54 $/h, Supersportler 1.275 $/h |
| V13 | Sozialer Zuschuss | Level unbegrenzt | Level **höchstens 25** (1.250 $/h) | begrenzt Passiveinkommen |
| V14 | Zivilisten-Weed | Anbau ja, Verkauf nein | Betreiber entscheidet: Verkauf an Händler 5 erlauben **oder** Anbau sperren | Konsistenz |

Nach V1–V13: legal ≈ 2.500–4.500 $/h, Gangs mit Risiko ≈ 8.000–22.000 $/h.

## 8. Ausgaben-Senken (Stunden Arbeit bei 3.000 $/h)

| Ausgabe | Preis | Stunden |
|---|---|---|
| Fahrrad / Roller | 300–1.000 | < 0,5 |
| Günstigstes Auto (Declasse Asea) | 5.000 | 1,7 |
| Median Auto (Autohaus, 98 Modelle) | ≈ 107.500 | 36 |
| Karin Sultan 3 | 730.000 | 243 |
| Progen T20 | 2.550.000 | 850 |
| Boote / Hubschrauber / Flugzeuge | 15.000–394.000 / 945.000–1,35 Mio / 0,89–1,8 Mio | 5–131 / 315–450 / 297–600 |
| Haus günstigst / Ø / teuerstes (994 Häuser) | 50.400 / 380.900 / 7,5 Mio | 17 / 127 / 2.500 |
| Miete Ø / max (je Stunde online) | 633 / 5.000 | 21 % / 167 % eines Stundenlohns |
| Lagerhalle | 500.000 + 175 $/h | 167 |
| Business-Gründung + Laden / Tankstelle | 100.000 + 1,95 Mio / 2,1 Mio | 683 / 733 |
| Laufend | KV 250/h, Sprit ≈ 14 $/km (18,9 $/L × 0,75 L/km), Verwahrstelle 5.000, Tod 50/100 % Bargeld | – |
| Werkzeuge | Schaufel 350, Eimer 300, Spitzhacke 450, Säge 850, Angel 1.400, Taschen 850/1.350 | < 0,5 |

Mit den heutigen Gärtner-/Gehaltswerten halbieren sich diese Zeiten bzw. fallen auf ein Viertel (Staatsdienst).

## 9. Offen

- Alle Zeiten ingame messen (Gärtner-/Müllrunde, Angeln, Ernte-Takt mit Laufweg, Verkaufsfahrten).
- Kokain-Labor: Rezepte fehlen in `fraction_laboratory`; Szenario-Daten erst mit V034.
- Routenjobs nach Fertigstellung nachrechnen und in Abschnitt 5 eintragen.
- Vorschläge V4, V9, V12 ändern DB-Werte → Migration mit Backup (`backupFirst`), ADR anlegen.
