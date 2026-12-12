# FRA-03 Szenarien/Überfälle – Spezifikation aus dem Bestand (Analyse 12.12.2026)

IT = Objects/Items/ItemTools.cs, IE = RemoteEvent/Inventory/InventoryEvent.cs, INV = Objects/Inventory.cs, SH = Handler/Szenario/SzenarioHandler.cs, SCU = SzenarioCapUpdate.cs, LS = Load/LoadSzenario.cs.

**Wichtig:** Im Dump sind alle 3 `szenario`-Zeilen (1 Humane, 2 Staatsbank, 3 „Pacific “ = im Code Flecca) unbespielbar: isBadfrak=0, isZivi=0, locations_json NULL → niemand kann starten. Inhalte müssen vom Betreiber gepflegt werden.

## A. Generisches Szenario (Tabelle `szenario`)
Spalten/Defaults: lastDone, cooldown_hours 8, cooldown_reset_minutes 90, trigger_item_id 66, isBadfrak, isZivi, min_online_json `{fraction_ids,min}`, storage_items_json `[[{item_id,min,max}],…]`, progress_phase_seconds (≤0 → phase1 90 + phase2), notify_fraction_ids CSV, notify_message, storage_open_minutes 30, has_safe, safe_position_json `{x,y,z}`, safe_trigger_item_id, safe_progress_seconds 180, safe_open_minutes 180, locations_json `[{x,y,z,radius,type:"trigger"|"storage",storage_index}]`, grid_config_json `[{hash,x,y,z,rx,ry,rz}]` (Objekte beim Laden), safe_teleport_positions_json `[{a},{b}]`.
- Beute: je Lager/Item `rand(min..max)`, nur beim Laden, nur Speicher.
- CheckLastDone: raw > now → Ende=raw; raw+cooldown > now → Ende=raw+cooldown; Cooldown wenn now < Ende. SetLastDone: `UPDATE szenario SET lastDone = now+cooldown_hours`.
- FractionAllowed: beide Flags → fid 0 oder ≥11; Badfrak → ≥11; Zivi → 0; keins → false. MeetsMinOnline: Summe onlineOnDuty(fraction_ids) ≥ min.
- Trigger: Item == trigger_item_id, Ort type trigger, dist ≤ radius → storage_index. Zentrum = erster Trigger. Lager: type storage, dist ≤ radius. Safe: dist ≤ 1,5. Teleport A↔B ≤ 1,3.

### Start mit Schweißbrenner (66): Reihenfolge Labor → Tür (door.itemID 66, ≤2,5) → Szenario. Rot, „Szenario“, 10 s:
1. „Deine Fraktion darf dieses Szenario nicht starten.“
2. „Dieses Szenario kann erst wieder angegriffen werden (Cooldown bis {X}).“ (X „HH:mm Uhr“ heute sonst „dd.MM. HH:mm Uhr“)
3. global gesperrt → „Ein anderes Szenario wurde gerade abgeschlossen. Weitere Szenarien erst ab {X} startbar.“
4. anderes läuft → „Ein anderes Szenario läuft gerade.“
5. MinOnline → Titel „Scenario“ „Du kannst derzeit kein weiteres Scenario machen!“ 15 s
– kein Trigger: „Du bist nicht an einer Szenario-Position oder der Trigger-Bereich wurde nicht getroffen.“
Start: log_itemuse; globale Werte (läuft, id, Starterfraktion, Zentrum); Cap-HUD; Meldung an notify-Fraktionen rot Titel msg 30 s „Es wurde ein Überfall auf das {msg} Tresor gemeldet!“ bei 0/30/60 s; Kniende Animation `amb@medic@standing@kneel@base`/`base` Flag 49 Freeze; Fortschritt progress_phase_seconds; Abbruch über E.
Erfolg: 80 % ein Item 66 weg; Lager öffnen (mehrere: getriggertes, nach storage_open_minutes alle zu; eins: Index 0); SetLastDone; globale Sperre cooldown_reset_minutes; Starter grün „Das {msg} Tresor wurde aufgebrochen!“ 30 s, gleiche Meldung an notify-Fraktionen.

### Cap-HUD (alle 2 s, Radius 100): stateCap = Fraktion 2/3/7 oder specialduty, badCap = Starterfraktion; in Reichweite `szenario_cap_update('{"stateCap":n,"badCap":m}')`, sonst `szenario_cap_hide`. Stop wenn kein Szenario / Starter 0.

### Lager im Inventar: Human Labs (id 1, fid ≥31, Slot 5), Staatsbank (id 2, fid 11–30, Slot 6), Flecca (id 3, fid ≤0, Slot 11 – kollidiert mit Labor). Container-Schlüssel humanLab/stateBank/flecca existieren im Port ohne Anbieter. Herausnehmen nur; Hineinlegen in 5/6 verboten.

## B. Tresor-Hack (Item 232): has_safe, safe_trigger_item_id 232, ≤1,5 m, FractionAllowed. Szenario läuft → rot „Bank“ „Du kannst den Tresor derzeit nicht aufbrechen!“. Animation safe_progress_seconds, danach 70 % Item weg, grün „Inventar“ „Schloss gehackt!“, OpenSafe für safe_open_minutes. Teleport über E bei offenem Tresor.

## C. Ladenraub `/rob` (ChatEvent.cs:4118)
Cooldown → „Diebstahl“ „Du kannst den Laden derzeit nicht ausrauben!“ 20 s. Shop ≤ 5 m:
- FIB (fid 3, Rang ≥10) und memberAmount(2) ≥ 4: Fraktion 3 „Es wird ein Laden Szenario gestartet. Laden: {desc}“, Fraktion 2 „Es wird ein Laden ausgeraubt. Laden: {desc}“, LSPD-Ruf.
- fid 0 oder ≥10: Waffe ≠ Unarmed, shoprobAllowed, !Gunstore, !Club, !robbed, memberAmount(2) ≥ 6. Fraktionen 2/3/6/7 „Es wird ein Laden ausgeraubt. Laden: {desc}“ 20 s; LSPD-Ruf („Ladenbesitzer“, „Hilfe mein Laden wird überfallen!“); Fortschritt 600; alle 20 s bis 41×: 200–399 $ bar („Laden ausgeraubt“) grün „Du hast den Laden um $ {n} erleichtert!“, außerhalb 5 m rot „Du hast aufgehört den Laden auszurauben!“, Ende rot „Der Laden hat kein Geld mehr!“. robbed 2 h; globaler Cooldown nach 15 min (nie zurückgesetzt – Fehler).

## D. Asservatenkammer (Brecheisen 77, nicht FIB, fid ≥11, ≤1 m an 473.83472,-992.61743,26.27342)
Szenario läuft → rot „Lager“ „Das Lager lässt sich derzeit nicht aufbrechen!“. onlineOnDuty(2)+(3)+(6) ≥ 16: Fraktionen 2/3/6/7 rot „Die Asservatenkammer wird aufgebrochen!“ 30 s; Spieler grün „Du knackst das Schloss auf!“; 60 s Animation, dann „Ihr braucht noch ca 3 Minuten bis das Schloss offen ist!“, Brecheisen weg; +3 min → lspdStorageOpen, „Du hast das Schloss aufgebrochen!“, Türen ≤30 m verriegelt; sonst „Die Kammer kann nicht aufgebrochen werden!“. Offen: Nicht-Mitglieder von 2/3/7 sehen LSPD-Lager ≤3 m; Entnahme Rang ≥10 und online(2)+(3) ≥ 10.

## Fehler im Bestand (Auswahl)
1 Slot 11 Doppelbelegung Labor/Flecca → Itemverlust. 2 Flecca ohne Offen-Prüfung. 3 Human Labs/Staatsbank ohne Ort/Offen-Prüfung. 6 Beute nur beim Start. 7/10 Safe-Hack und Asservatenkammer setzen „Szenario läuft“ nie zurück. 8 Safe-Hack itemUse hängt. 11 lspdStorageOpen bleibt offen. 13 /rob ohne return nach Szenario-Prüfung. 14 /rob-Cooldown nie zurückgesetzt. 15 FIB-Zweig spambar. 17 Zähler nicht zurückgesetzt. 18 Meldungen nach Abbruch. 20–22 parallele Läufe/Cap-Schleifen. 24 Dauer-Sperre bei cooldown_hours ≤ 0. 27 DB-Zeilen unbespielbar. 28 Teleport ohne Zugangsprüfung.
