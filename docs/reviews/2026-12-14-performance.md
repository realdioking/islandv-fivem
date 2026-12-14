# Performance-Prüfung IslandV-FiveM (Stand 532130f) – nur gelesen

Grundlage: Code unter src/server, src/client, ui/src, Build-Ausgabe resources/[islandv]/islandv/html, Basisschema
C:/Users/dioki/Documents/IslandVFiveM/islandv_rageNEW.sql + Migrationen. Keine Messung, kein Serverstart, keine DB-Abfrage –
Tabellengrößen sind daher nicht belegt, nur die Abfragepläne aus Schema/Index-Sicht.

## Gesamtbewertung

**Für 100–200 Spieler serverseitig grundsätzlich in Ordnung; kein O(Spieler²)-Takt gefunden.** Die 1-s-Takte
(Payday, Tod, Knast, Anti-Cheat, Funk, Sitze 500 ms) sind O(Spieler) mit wenigen Natives je Spieler (geschätzt
5–10 Tsd. Native-Aufrufe/s bei 200 Spielern, unkritisch). Speichern ist schon entschärft (PERF-02: nur Änderungen,
log_activity gebündelt), `every()` verhindert Überlappung, Broadcasts (`emitAll`) sind ereignisgesteuert, Funk/Telefon-
Sync senden nur bei Änderung, Maps werden über `playerLeaving` aufgeräumt, zweimal täglicher Neustart begrenzt Restwachstum,
Log-Löschung läuft in 5000er-Stapeln, Backup mit `--single-transaction`.
**Erste Engpässe erwartbar ab ~100 Spielern bei:** (1) `character_emails` ohne Index (Volltabellen-Scans im 5-min-Takt
je Spieler + sperrende UPDATEs), (2) Leitstellen-Blips mit 10 Hz, (3) Client-Frame-Tick, der jeden Frame für alle
gestreamten Spieler den State Bag liest, (4) NUI-Größe (2,2 MB CSS, große Bilder) beim Laden. Alles behebbar ohne Umbau.

## Funde (nach Schwere)

1. **hoch – `character_emails` hat keinen Index außer PK** (islandv_rageNEW.sql:1160–1173; keine Migration ergänzt einen).
   Abfragen mit `WHERE character_id = ?`: src/server/character/states.ts:67 (alle 5 min **für jeden Spieler nacheinander**,
   states.ts:88–89), laptop/email.ts:72 (`SELECT *` ohne LIMIT beim Öffnen), email.ts:235, akte.ts:577,
   world/service-points.ts:99. Szenario: 200 Spieler → 200 Volltabellen-Scans je 5 min, sequentiell; die Tabelle wächst mit
   jedem Bußgeld/Blitzer (records/index.ts:15). Die UPDATEs mit Zusatzbedingungen (akte.ts:577, service-points.ts:99)
   scannen ohne Index die ganze Tabelle und setzen unter InnoDB/REPEATABLE READ Sperren auf alle gelesenen Zeilen →
   gleichzeitige `insertMail` warten. Behebung: Migration `INDEX (character_id, read)` (ggf. `(character_id, paid)`),
   Ungelesen-Zähler beim Login laden und im Speicher führen statt 5-min-COUNT je Spieler; E-Mail-Liste mit LIMIT/Paging.

2. **mittel – Leitstellen-Blips alle 100 ms** (src/server/fraction/leitstelle.ts:26, :74–76, :49–60, :151).
   Je berechtigtem Spieler (Leitstelle oder Rang ≥ 9 im Dienst) 10×/s: Schleife über **alle** Fahrzeuge (`allVehicles()`),
   `streifen.find` je Fahrzeug, `GetEntityCoords` je Treffer, und Senden der kompletten Liste – auch wenn sich nichts
   geändert hat. Bei 15 Berechtigten und 300 Fahrzeugen ≈ 45 000 Iterationen/s + 150 Netzwerkereignisse/s. Behebung:
   Daten einmal je Fraktion und Takt berechnen (nicht je Betrachter), Takt 1000 ms (Blips brauchen keine 10 Hz),
   nur bei Änderung senden (wie voice/index.ts:411).

3. **mittel – Client: Unsichtbarkeit jeden Frame über State Bags** (src/client/modules/controls.ts:50–57, Tick :60–63).
   Für jeden gestreamten Spieler pro Frame `GetPlayerServerId` + `Player(id).state.invisible` (State-Bag-Lesezugriff
   = Deserialisierung) + `SetEntityAlpha`. Bei 80–120 Spielern im Umkreis und 60 FPS ≈ 5–7 Tsd. Bag-Zugriffe/s je Client
   (spürbare ms/Frame auf schwächeren PCs). Behebung: `AddStateBagChangeHandler('invisible', …)` + beim Einstreamen
   einmal setzen; Tick entfällt. Ähnlich, kleiner: interaction.ts:278 liest `LocalPlayer.state.isCarrying` jeden Frame.

4. **mittel – NUI-Bundle: 2,16 MB CSS, davon ~1,36 MB „scoped“ Duplikate** (html/css/app.8b1b592d.css; ui/src).
   Dieselben Stylesheets sind in vielen Komponenten als `<style scoped src>` eingebunden und werden je Komponente
   kopiert: smartphone.css (+ theme/gen + theme/windows) 22×, scrollbar_laptop.css 21×, laptop_lspd.css 16×,
   ClothShop.css/laptop_support.css je 10× (354 `<style src>` insgesamt); dazu ~0,58 MB `body.theme-new`-Regeln aus
   scripts/gen-ui-theme.mjs. JS: app 1,29 MB + chunk-vendors. Zusätzlich lädt index.html Font Awesome 6.5.1 vom CDN
   (cdnjs) **und** das Bundle enthält fontawesome.css/fa-*.svg (je ~0,7–0,8 MB). Folge: längeres NUI-Laden/Parsen,
   mehr CEF-Speicher; Laden hängt am externen CDN. Behebung: gemeinsame Styles einmal global (unscoped, eigener
   Präfix) bzw. in die Elternkomponente; ein Font-Awesome-Weg.

5. **mittel – große Bilder in der NUI** (html/img, html/icons; über `files { 'html/**/*' }` an jeden Client).
   img/bg.e95610bf.png 5,1 MB, bg.jpg 1,3 MB, background_3 1,0 MB, bg5.png 0,9 MB; 45 Icons > 200 KB (z. B.
   icons/laptop/velo.png 479 KB, items/ressources/poppyseed.png 465 KB) bei 593 Icons (39 MB). Erst-Download und
   Inventar-/Laptop-Öffnen (Dekodieren) leiden. Behebung: Icons auf Anzeigegröße (≤128 px, WebP/PNG-optimiert),
   Hintergründe als JPG/WebP ~200–400 KB.

6. **mittel – lokale Build-Ausgabe sammelt alte Bundles: html/ = 309 MB** (88 app-*.js, 87 app-*.css).
   `ui` baut mit `--no-clean` + Hash; scripts/prune-ui-bundles.mjs räumt nur `js/`/`css/` und nur über `npm run build:ui`.
   Auf dem VPS läuft build:ui (deploy/server/update.sh:53) → dort js/css sauber, aber `img/` und `fonts/` werden nie
   geräumt (lokal schon je 2 Versionen von fa-solid/fa-brands/bg). Wer lokal nur `npm --prefix ui run build` ausführt und
   den Ordner startet, liefert 300 MB an Clients aus. Behebung: Prune auch für img/fonts; Prune in den ui-build einhängen.

7. **mittel – 1-s-Takte warten Spieler nacheinander mit `await` ab** (payday.ts:214–216, jail.ts:300–302,
   death/index.ts:519–527, anticheat/index.ts:153–162, character/daily-bonus.ts:34–36, states.ts:88–93).
   Läuft für einen Spieler eine DB-lastige Aktion (Payday-Abrechnung, Respawn, AC-Erkennung), verzögert sie den Takt aller
   anderen; da je Takt fest 1 s abgezogen wird (payday.ts:192–193, death.ts:280/303), driften Zeiten bei Last (Payday,
   Koma, Knast laufen langsamer als Echtzeit). CPU-seitig unkritisch, aber bei 200 Spielern und DB-Latenz sichtbar.
   Behebung: lange Teile entkoppeln (`void job` + Laufend-Map wie payday.ts:196–198 schon für die Doppelausführung),
   Restzeiten aus Zeitstempeln statt Taktzählung.

8. **niedrig – Tagesbonus schreibt jede Minute je Spieler ein eigenes UPDATE** (character/daily-bonus.ts:30, :34–36).
   200 Spieler → 200 sequentielle UPDATEs/min zusätzlich zum 10-s-Speicherlauf. Behebung: Felder in
   `statsUpdate()` (character.ts:421ff.) aufnehmen – werden dann mit „nur Änderungen“ gebündelt.

9. **niedrig – Waffen-Speichern als DELETE + n×INSERT in Transaktion** (weapons/character-weapons.ts:193–212), ausgelöst
   durch jede Munitionsänderung (Client meldet bis 2×/s, client/modules/weapons.ts:41–62 → server weapons/index.ts:287ff.).
   Bei Schießereien schreibt jeder Beteiligte alle 10 s seinen ganzen Waffensatz neu. Behebung: `INSERT … ON DUPLICATE KEY
   UPDATE` je geänderter Waffe (UNIQUE (character_id, weaponHash) existiert), DELETE nur für entfernte.

10. **niedrig – Tachowert an die NUI bis zu jedem Frame** (client/modules/vehicles.ts:215–220): bei Beschleunigung ändert
    sich der gerundete Wert fast jeden Frame → bis 60 `SendNUIMessage`/s. Behebung: auf 10–15 Hz drosseln.

11. **niedrig – Startzeit: ~60 Ladefunktionen strikt nacheinander** (server/main.ts:331–409); Fahrzeuge je Fahrzeug
    1 + 3 Abfragen sequentiell (vehicles/loading.ts:50–56, vehicle.ts:135–137); Kleidungsladen baut Listen mit
    Array-Spread in der Schleife = O(n²) über 12 862 Kleidungsstücke (appearance/clothes.ts:143) und kopiert die
    allgemeine Ware (-1) in jeden Laden (:166). Behebung: unabhängige Loader mit `Promise.all` gruppieren (Pool hat 10
    Verbindungen, core/db.ts:64), Fahrzeugdetails gesammelt per `IN (…)`, `push` statt Spread. Erwartung: Startzeit
    eher Sekunden als Minuten – messen statt raten.

12. **niedrig – Restart/Login sequentiell über alle Spieler** (admin/restart.ts:47: `await leavePlayer` je Spieler mit 59
    playerLeaving-Hooks; core/hooks.ts:23–31 führt Hooks nacheinander aus; 25 characterLoaded-Hooks mit DB beim Login).
    Bei 200 Spielern dauert der Neustart-Speicherlauf entsprechend; nach dem Neustart treffen viele Logins gleichzeitig ein.
    Behebung: Verlassen beim Restart in kleinen Gruppen parallel (z. B. 10 gleichzeitig = Poolgröße).

13. **niedrig – `log_keypresss`: ein INSERT je Tastendruck** (core/gamelog.ts:31–34, 19 Aufrufer) – fire-and-forget,
    Index auf characterID vorhanden, Aufbewahrung in core/log-retention.ts. Bei 200 Spielern viele Kleinst-INSERTs in
    den 10er-Pool. Behebung: Puffer + Sammel-INSERT alle paar Sekunden (wie ops/client-errors.ts Flush).

Kleinkram ohne eigenen Fund: ClothChange.vue:52/65 `v-for` mit `v-if` auf demselben Element (Vue 2 iteriert alle);
weitere `v-for` ohne `:key` in Mitgliederlisten (Laptop-Apps) – kleine Listen, unkritisch.

## Top-5-Maßnahmen (erwarteter Nutzen)

1. **Index `character_emails(character_id, read)` + Ungelesen-Zähler im Speicher** – entfernt 200 Volltabellen-Scans/5 min
   und Sperrkonflikte bei Bußgeld-Mails; größter DB-Hebel, kleines Risiko (Migration, rein additiv).
2. **Leitstellen-Blips: 1 Hz, je Fraktion einmal berechnen, nur bei Änderung senden** – ~10–100× weniger Server-CPU und
   Netzverkehr für diesen Takt, keine sichtbare Einbuße.
3. **Client: Unsichtbarkeit per State-Bag-Handler statt Frame-Tick, Tacho drosseln** – spürbar weniger Frame-Zeit bei
   vollen Plätzen (betrifft jeden Spieler permanent).
4. **NUI verschlanken: doppelte scoped-Styles zusammenführen, ein Font Awesome (lokal), Bilder komprimieren, Prune auch
   für img/fonts** – CSS von 2,2 MB auf geschätzt < 0,8 MB, Erst-Download deutlich kleiner, schnelleres UI-Laden, kein
   CDN-Abhängigkeit.
5. **1-s-Takte entkoppeln und Zeiten aus Zeitstempeln rechnen; Tagesbonus/Waffen in den gebündelten Speicherlauf** –
   verhindert Zeitdrift und Takt-Stau unter DB-Last, weniger Einzel-UPDATEs.

Vor/nach jeder Maßnahme messen: vorhandenes `/monitor` (core/monitoring.ts, Event-Loop-Verzögerung je Sekunde) und
txAdmin-Ressourcenmonitor; ein Lasttest mit vielen Spielern fehlt bisher.

## Abdeckung

Geprüft: alle `every()`/`setInterval` im Server (Takt, Arbeit je Takt: Speichern, Payday, Tod, Knast, Anti-Cheat,
Funk, Telefon-Lautsprecher, Boombox, Sitze/Fahren, Leitstelle, Farming, Gangwar, Szenario, Weed, Tagesbonus, E-Mail,
Waffen, Rennen), Broadcasts (`emitAll`), Hook-Ausführung, DB-Pool, Indizes der heißen Tabellen gegen Basisschema und
Migrationen, Start-Ladefolge (main.ts) inkl. Häuser/Lager/Kleidung/Fahrzeuge, Backup/Log-Löschung, Client-Ticks
(alle 17 `setTick`, Intervalle), NUI-Build-Ausgabe (Größen, CSS-Zusammensetzung, Bilder), `v-for`-Stichprobe.
Nicht geprüft/nicht möglich: echte Tabellengrößen und EXPLAIN (keine DB-Zugriffe), Laufzeitmessung/Lasttest,
jede einzelne der 59 Leave- und 25 Login-Hooks im Detail, alle Vue-Watcher/Computed einzeln, Netzwerk-Last durch
OneSync/Entity-Streaming (außerhalb des Codes), Speicherwachstum nur heuristisch (Maps mit Aufräumen stichprobenartig).
