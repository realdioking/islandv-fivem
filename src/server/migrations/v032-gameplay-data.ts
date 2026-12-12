import type { Migration, MigrationContext } from '../core/migrations';

/**
 * Migrationen V032–V035, V039, V040 (Runde 12.12.2026): Spieldaten, die im Dump fehlen oder unbespielbar sind.
 * Grundsatz wie in allen Migrationen: nur ergänzen bzw. leere/offensichtlich falsche Werte setzen, nichts löschen,
 * mehrfach ausführbar (jede Änderung prüft vorher den Ist-Zustand). Datenänderungen laufen mit `backupFirst`.
 */

/* ---------------------------------------------------------------------------------------------------------------
 * V032 – Weed-Erntemenge speichern (KNOWN_ISSUES OPEN-D3, Betreiber: „mach wie du empfiehlst“ → speichern).
 * Bisher wurde die Menge beim Pflanzen gewürfelt, aber nicht gespeichert und nach jedem Neustart neu (schlechter)
 * gewürfelt. NULL = Pflanze von vor V032 → fraction/weed.ts würfelt beim Laden einmal und speichert.
 * ------------------------------------------------------------------------------------------------------------- */
const v032: Migration = {
  version: 32,
  name: 'weed_plant_yield',
  async up(ctx) {
    if (!(await ctx.tableExists('weed_plant'))) return;
    await ctx.addColumnIfMissing('weed_plant', 'giveAmountMax', "TINYINT UNSIGNED NULL DEFAULT NULL COMMENT 'Erntemenge (nasse Knospen), beim Pflanzen gewürfelt'");
  },
};

/* ---------------------------------------------------------------------------------------------------------------
 * V033 – Fehlende Items 322–376 (KNOWN_ISSUES DB-11).
 * Der Code verwendet diese IDs, die Datenbank endet bei 321 (live geprüft 12.12.2026: alle 322–376 fehlen, auch in
 * allen Dumps/Backups). Ohne Katalogzeile ist ein Item im Inventar unsichtbar (inventory/view.ts).
 * Rekonstruktion aus dem Code:
 * - Zuordnung ID → Waffe/Magazingröße: weapons/pack.ts PACK_STATE (Bestand InventoryEvent.cs „//staat“).
 * - Staatsversionen tragen „Beamten“ im Namen – daran hängt die Dienst-Sperre (weapons/items.ts isOfficerItem,
 *   Bestand ItemWeapon.cs/ItemAmmunation.cs); belegt durch „Beamten Verbandskasten/Reparaturkasten“ (ItemConsumable.cs).
 * - Typ 3 Waffe: value_one = Name aus WEAPON_NAMES (geprüft); Typ 4 Munition: value_one = Waffe, value_two = Schuss je
 *   Packung = Magazingröße aus pack.ts.
 * - Gewicht/Beschreibung vom zivilen Gegenstück (Dump); wo es keins gibt, wie vergleichbare Items (Gewehr 3,0 kg,
 *   Munition 0,15 kg) → GESCHÄTZT. Bilder: vorhandene Dateien der FiveM-UI (ui/public/icons/items/…); fehlt ein
 *   eigenes Bild, das nächstliegende vorhandene → GESCHÄTZT.
 * - Nicht angelegt, weil der Code sie nicht verwendet: 353, 358–361, 364, 367 (nur auskommentiert), 369, 370.
 * - Der Betreiber kennt die Live-Zeilen des alten Servers (DB-11); liegt ein Export vor, kann er die Werte ersetzen –
 *   diese Migration fügt nur ein, was fehlt (INSERT IGNORE), und überschreibt nie vorhandene Zeilen.
 * ------------------------------------------------------------------------------------------------------------- */
export interface ItemRow {
  id: number;
  name: string;
  weight: number;
  type: number;
  image: string;
  usable: 0 | 1;
  v1: string;
  v2: string;
  description: string;
}
const W = (id: number, name: string, weapon: string, weight: number, image: string, v2 = ' '): ItemRow => ({ id, name, weight, type: 3, image, usable: 1, v1: weapon, v2, description: ' ' });
const A = (id: number, name: string, weapon: string, mag: number, image: string, weight = 0.15): ItemRow => ({ id, name, weight, type: 4, image, usable: 1, v1: weapon, v2: String(mag), description: ' ' });
const RIFLE_AMMO = 'ammunation/assaultriflemunition.png';
const SMG_AMMO = 'ammunation/smgmunition.png';
const SHOTGUN_AMMO = 'ammunation/pumpshotgunmunition.png';
export const MISSING_ITEMS: readonly ItemRow[] = [
  // Staatswaffen (Gewicht/Bild/value_two wie die Zivilversion; ohne Zivilversion geschätzt)
  W(322, 'Beamten Carbine Rifle', 'Carbinerifle', 3, 'weapon/carbinerifle.png'),
  W(323, 'Beamten Pumpshotgun', 'Pumpshotgun', 5, 'weapon/pumpshotgun.png', '0'),
  W(324, 'Beamten Heavy Shotgun', 'Heavyshotgun', 3, 'weapon/heavyshotgun.png'), // Gewicht geschätzt
  W(325, 'Beamten Special Carbine MK2', 'Specialcarbine_mk2', 3, 'weapon/specialcarbine.png'), // Gewicht/Bild geschätzt
  W(326, 'Beamten Sniper', 'Sniperrifle', 3.25, 'weapon/sniper.png', '0'),
  W(327, 'Beamten Bullpup Rifle MK2', 'Bullpuprifle_mk2', 3, 'weapon/bullpupriflemk2.png'),
  W(328, 'Beamten Carbine Rifle MK2', 'Carbinerifle_mk2', 3, 'weapon/carbinriflemk2.png'),
  W(329, 'Beamten SMG', 'Smg', 3, 'weapon/smg.png'),
  W(330, 'Beamten Assault SMG', 'Assaultsmg', 3, 'weapon/assaultsmg.png'),
  W(331, 'Beamten Bullpup Rifle', 'Bullpuprifle', 3, 'weapon/bullpuprifle.png'),
  W(332, 'Beamten SMG MK2', 'Smg_mk2', 3, 'weapon/smg.png'), // Gewicht/Bild geschätzt
  W(333, 'Beamten Military Rifle', 'Militaryrifle', 3, 'weapon/assaultrifle.png'), // Gewicht/Bild geschätzt
  W(334, 'Beamten Heavy Rifle', 'Heavyrifle', 3, 'weapon/assaultrifle.png'), // Gewicht/Bild geschätzt
  W(335, 'Beamten Tactical Rifle', 'Tacticalrifle', 3, 'weapon/carbinerifle.png'), // Gewicht/Bild geschätzt
  W(336, 'Beamten Combat MG', 'Combatmg', 3, 'weapon/assaultmk2.png'), // Gewicht/Bild geschätzt (OPEN-W1: nur Beamte im Dienst)
  // 337: zivil, nur Ankauf beim Waffenhändler (drug-dealer.ts nativeUI_sell_marksmanRifle); Gewicht wie Sniper, Bild geschätzt
  W(337, 'Marksman Rifle', 'Marksmanrifle', 3.25, 'weapon/sniper.png'),
  // Staatsmunition (value_two = Magazingröße aus pack.ts)
  A(338, 'Beamten Carbine Rifle Munition', 'Carbinerifle', 30, RIFLE_AMMO),
  A(339, 'Beamten Pumpshotgun Munition', 'Pumpshotgun', 8, SHOTGUN_AMMO),
  A(340, 'Beamten Heavy Shotgun Munition', 'Heavyshotgun', 6, SHOTGUN_AMMO),
  A(341, 'Beamten Special Carbine MK2 Munition', 'Specialcarbine_mk2', 30, RIFLE_AMMO),
  A(342, 'Beamten Sniper Munition', 'Sniperrifle', 10, 'ammunation/snipermunition.png', 0.45),
  A(343, 'Beamten Bullpup Rifle MK2 Munition', 'Bullpuprifle_mk2', 30, RIFLE_AMMO),
  A(344, 'Beamten Carbine Rifle MK2 Munition', 'Carbinerifle_mk2', 30, RIFLE_AMMO),
  A(345, 'Beamten SMG Magazin', 'Smg', 30, SMG_AMMO),
  A(346, 'Beamten Assault SMG Magazin', 'Assaultsmg', 30, SMG_AMMO),
  A(347, 'Beamten Bullpup Rifle Munition', 'Bullpuprifle', 30, RIFLE_AMMO),
  A(348, 'Beamten SMG MK2 Magazin', 'Smg_mk2', 30, SMG_AMMO),
  A(349, 'Beamten Military Rifle Munition', 'Militaryrifle', 30, RIFLE_AMMO),
  A(350, 'Beamten Heavy Rifle Munition', 'Heavyrifle', 30, RIFLE_AMMO),
  A(351, 'Beamten Tactical Rifle Munition', 'Tacticalrifle', 30, RIFLE_AMMO),
  A(352, 'Beamten Combat MG Munition', 'Combatmg', 100, RIFLE_AMMO),
  W(354, 'Beamten Heavy Pistol', 'Heavypistol', 2, 'weapon/heavypistol.png', '0'),
  A(355, 'Beamten Heavy Pistol Munition', 'Heavypistol', 18, 'ammunation/pistolmunition.png', 0.5),
  W(356, 'Beamten Schlagstock', 'Nightstick', 0.5, 'weapon/nightstick.png', '0'), // Gewicht wie Nahkampfwaffen, geschätzt
  W(357, 'Beamten Taschenlampe', 'Flashlight', 0.5, 'weapon/taschenlampe.png', '0'),
  W(362, 'Beamten Battle Rifle', 'Battlerifle', 3, 'weapon/assaultrifle.png'), // Gewicht/Bild geschätzt
  A(363, 'Beamten Battle Rifle Munition', 'Battlerifle', 100, RIFLE_AMMO), // 100: Bestand „Angenommener Wert, bitte prüfen“
  // Verbrauch/Werkzeug (Namen aus ItemConsumable.cs/ItemTools.cs/ItemRessource.cs, Gewicht/Bild vom Gegenstück bzw. geschätzt)
  { id: 365, name: 'Beamten Verbandskasten', weight: 0.25, type: 5, image: 'consumable/medicKit.png', usable: 1, v1: ' ', v2: ' ', description: 'Heilt eine Person auf 100 HP' },
  { id: 366, name: 'Beamten Reparaturkasten', weight: 0.25, type: 5, image: 'consumable/repkit.png', usable: 1, v1: ' ', v2: ' ', description: ' ' },
  { id: 368, name: 'Notizblock', weight: 0.1, type: 6, image: 'consumable/recipeblock.png', usable: 1, v1: ' ', v2: ' ', description: ' ' },
  { id: 371, name: 'Double XP', weight: 0, type: 0, image: 'redeem/voucher.png', usable: 1, v1: ' ', v2: ' ', description: '7 Tage doppelte EXP bei jedem Payday' },
  { id: 372, name: 'Double Farming', weight: 0, type: 0, image: 'redeem/voucher.png', usable: 1, v1: ' ', v2: ' ', description: '7 Tage doppelte Farming-Ausbeute' },
  { id: 373, name: 'Fingerabdruck-Kit', weight: 0.25, type: 6, image: 'consumable/labortest.png', usable: 1, v1: ' ', v2: ' ', description: ' ' },
  { id: 374, name: 'Plastiktüte', weight: 0.05, type: 6, image: 'consumable/bag.png', usable: 1, v1: ' ', v2: ' ', description: ' ' },
  { id: 375, name: 'Munition in Plastiktüte', weight: 0.1, type: 6, image: 'consumable/bag.png', usable: 1, v1: ' ', v2: ' ', description: 'Beweismittel' },
  { id: 376, name: 'Double Payday', weight: 0, type: 0, image: 'redeem/voucher.png', usable: 1, v1: ' ', v2: ' ', description: '7 Tage doppelte Payday-Einnahmen' },
];
export const ITEM_INSERT_SQL =
  'INSERT IGNORE INTO `item_list` (`itemID`, `name`, `weight`, `type_id`, `image`, `usable`, `value_one`, `value_two`, `value_three`, `description`, `price`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)';
const v033: Migration = {
  version: 33,
  name: 'item_list_322_376',
  async up(ctx) {
    if (!(await ctx.tableExists('item_list'))) return;
    let added = 0;
    for (const it of MISSING_ITEMS) {
      const r = await ctx.db.execute(ITEM_INSERT_SQL, [it.id, it.name, it.weight, it.type, it.image, it.usable, it.v1, it.v2, ' ', it.description]);
      added += r.affectedRows;
    }
    ctx.log(`item_list: ${added} fehlende Items (322–376) ergänzt`);
  },
};

/* ---------------------------------------------------------------------------------------------------------------
 * V034 – Szenarien bespielbar machen (KNOWN_ISSUES OPEN-D7, Betreiber: „Mach da aus Item list realistische Beute rein.“)
 * Format: fraction/szenario.ts parseSzenario. Es werden nur leere Felder gefüllt (NULL/''), isBadfrak/isZivi nur,
 * solange beide 0 sind (= nie gepflegt). Lager-Zugang im Code (szenario.ts RULES): Humane Labs Fraktion ≥ 31,
 * Staatsbank 11–30, Flecca nur Zivilisten (≤ 0) → Flecca wird für Zivilisten freigegeben, die anderen für Badfraks.
 * Orte (INGAME PRÜFEN):
 * - Humane Labs: untere Ebene am Aufzug (Jumppoint 13/14 „Humane Labs“ aus der DB), nicht in 2,5 m der Tür 368
 *   (sonst greift der Schweißbrenner zuerst die Tür).
 * - Staatsbank (Pacific Standard): Ausgang von Jumppoint 5 „Staatsbank zum Tresor“ aus der DB.
 * - Fleeca: Tresortüren der GTA-Filialen (Standard-Koordinaten, nicht aus dem Projekt; Filialen per Geldautomaten in
 *   der DB bestätigt). Great Ocean Highway ausgelassen: dort steht im Projekt die Tür „Paciffic Bluffs Zelle“.
 * Beute nur aus vorhandenen item_list-Items (Goldbarren 71 und Wertpapiere 72 kaufen Händler 7/8 an).
 * ------------------------------------------------------------------------------------------------------------- */
type Loot = { item_id: number; min: number; max: number };
type Loc = { x: number; y: number; z: number; radius: number; type: 'trigger' | 'storage'; storage_index: number };
const both = (x: number, y: number, z: number, idx: number, trigger = 2.5, storage = 5): Loc[] => [
  { x, y, z, radius: trigger, type: 'trigger', storage_index: idx },
  { x, y, z, radius: storage, type: 'storage', storage_index: idx },
];
export interface SzenarioData {
  id: number;
  name: string;
  isBadfrak: 0 | 1;
  isZivi: 0 | 1;
  minOnline: { fraction_ids: number[]; min: number };
  loot: Loot[][];
  notifyFractions: string;
  notifyMessage: string;
  locations: Loc[];
  /** erwartete description der Bestandszeile (nur diese Zeile wird befüllt) */
  description: string;
}
const HUMANE_LOOT: Loot[] = [
  { item_id: 128, min: 1, max: 2 }, // Labor Equipment
  { item_id: 129, min: 2, max: 4 }, // Gaskartusche
  { item_id: 228, min: 1, max: 2 }, // Luftfilter
  { item_id: 208, min: 15, max: 30 }, // Ephedrin
  { item_id: 315, min: 3, max: 8 }, // Medizinisches Marihuana
  { item_id: 1, min: 2, max: 5 }, // Erste Hilfe Kasten
  { item_id: 7, min: 0, max: 1 }, // Defibrilator
];
const STATEBANK_LOOT: Loot[] = [
  { item_id: 71, min: 4, max: 8 }, // Goldbarren
  { item_id: 72, min: 3, max: 6 }, // Wertpapiere
  { item_id: 233, min: 10, max: 20 }, // Schmuck
];
const FLEECA_LOOT: Loot[] = [
  { item_id: 119, min: 1, max: 3 }, // Portemonnaie (Schließfächer)
  { item_id: 120, min: 2, max: 5 }, // Kleines Portemonnaie
  { item_id: 233, min: 3, max: 10 }, // Schmuck
  { item_id: 72, min: 0, max: 2 }, // Wertpapiere
  { item_id: 71, min: 0, max: 1 }, // Goldbarren
];
const FLEECA_VAULTS: readonly [x: number, y: number, z: number][] = [
  [148.0257, -1044.364, 29.50693], // Legion Square
  [312.358, -282.7301, 54.30365], // Hawick Ave / Alta
  [-352.7365, -53.57247, 49.17543], // Hawick Ave / Burton
  [-1211.261, -334.5596, 37.91989], // Del Perro Blvd
  [1175.542, 2710.861, 38.22689], // Route 68 / Harmony
];
export const SZENARIO_DATA: readonly SzenarioData[] = [
  {
    id: 1,
    description: 'Humane',
    name: 'Humane Labs',
    isBadfrak: 1,
    isZivi: 0,
    minOnline: { fraction_ids: [2, 3, 7], min: 6 },
    loot: [HUMANE_LOOT],
    notifyFractions: '2,3,7',
    notifyMessage: 'Humane Labs',
    locations: both(3540.6501, 3675.6963, 20.99178, 0, 3, 6),
  },
  {
    id: 2,
    description: 'Staatsbank',
    name: 'Staatsbank (Pacific Standard)',
    isBadfrak: 1,
    isZivi: 0,
    minOnline: { fraction_ids: [2, 3], min: 6 },
    loot: [STATEBANK_LOOT],
    notifyFractions: '2,3',
    notifyMessage: 'Pacific Standard',
    locations: both(253.79964, 225.21886, 101.87568, 0, 3, 6),
  },
  {
    id: 3,
    description: 'Pacific',
    name: 'Fleeca Bank',
    isBadfrak: 0,
    isZivi: 1,
    minOnline: { fraction_ids: [2, 3], min: 3 },
    loot: FLEECA_VAULTS.map(() => FLEECA_LOOT),
    notifyFractions: '2,3',
    notifyMessage: 'Fleeca Bank',
    locations: FLEECA_VAULTS.flatMap(([x, y, z], i) => both(x, y, z, i, 2.5, 4)),
  },
];
/** Nur leere Felder füllen: COALESCE(NULLIF(TRIM(col), ''), ?) behält vorhandene Werte */
const fill = (col: string) => `\`${col}\` = COALESCE(NULLIF(TRIM(\`${col}\`), ''), ?)`;
export const SZENARIO_UPDATE_SQL =
  `UPDATE \`szenario\` SET ${['name', 'min_online_json', 'storage_items_json', 'notify_fraction_ids', 'notify_message', 'locations_json'].map(fill).join(', ')} WHERE \`id\` = ? AND TRIM(\`description\`) = ?`;
export const SZENARIO_FLAGS_SQL = 'UPDATE `szenario` SET `isBadfrak` = ?, `isZivi` = ? WHERE `id` = ? AND TRIM(`description`) = ? AND `isBadfrak` = 0 AND `isZivi` = 0';
const v034: Migration = {
  version: 34,
  name: 'szenario_playable',
  backupFirst: true,
  async up(ctx) {
    if (!(await ctx.tableExists('szenario'))) return;
    for (const s of SZENARIO_DATA) {
      const a = await ctx.db.execute(SZENARIO_UPDATE_SQL, [
        s.name,
        JSON.stringify(s.minOnline),
        JSON.stringify(s.loot),
        s.notifyFractions,
        s.notifyMessage,
        JSON.stringify(s.locations),
        s.id,
        s.description,
      ]);
      const b = await ctx.db.execute(SZENARIO_FLAGS_SQL, [s.isBadfrak, s.isZivi, s.id, s.description]);
      ctx.log(`szenario ${s.id} (${s.name}): Daten ${a.affectedRows ? 'ergänzt' : 'unverändert'}, Freigabe ${b.affectedRows ? 'gesetzt' : 'unverändert'}`);
    }
  },
};

/* ---------------------------------------------------------------------------------------------------------------
 * V035 – Händler-Daten (KNOWN_ISSUES OPEN-D5, Betreiber: „Kümmere dich um ein Fix“).
 * - Besitzer, die es als Fraktion nicht gibt (Dealer 1 → Fraktion 24): niemand konnte ihn angreifen (gangwar.ts prüft
 *   Verteidiger der Besitzerfraktion). → 0 = neutral; neutrale Händler übernimmt eine Gang per F10 (Phase 3,
 *   gangwar.ts extortNeutral) – dafür ist keine Codeänderung mehr nötig.
 * - Zwei Händler auf identischen Koordinaten (Dump: 3/6 und 1/7): der mit der höheren ID kommt auf die erste freie
 *   Position aus `dealer_position` (dieselbe Liste, die die Rotation in drug-dealer.ts nutzt – echte Händler-Plätze).
 *   Live 12.12.2026 bereits durch die Rotation getrennt → dort keine Änderung. INGAME PRÜFEN, falls verschoben wurde.
 * ------------------------------------------------------------------------------------------------------------- */
export const DEALER_ORPHAN_SQL = 'UPDATE `dealer` d SET d.`owningFractionID` = 0 WHERE d.`owningFractionID` > 0 AND NOT EXISTS (SELECT 1 FROM `fraction` f WHERE f.`id` = d.`owningFractionID`)';
const sameSpot = (a: { x: unknown; y: unknown; z: unknown }, b: { x: unknown; y: unknown; z: unknown }) =>
  Math.abs(Number(a.x) - Number(b.x)) < 0.01 && Math.abs(Number(a.y) - Number(b.y)) < 0.01 && Math.abs(Number(a.z) - Number(b.z)) < 0.01;
export async function separateDealers(ctx: MigrationContext): Promise<number> {
  if (!(await ctx.tableExists('dealer_position'))) return 0;
  const dealers = await ctx.db.query<{ id: number; x: number; y: number; z: number }>('SELECT `id`, `x`, `y`, `z` FROM `dealer` ORDER BY `id`');
  const spots = await ctx.db.query<{ x: number; y: number; z: number; r: number }>('SELECT `x`, `y`, `z`, `r` FROM `dealer_position` ORDER BY `x`, `y`, `z`');
  let moved = 0;
  const placed: { id: number; x: number; y: number; z: number }[] = [];
  for (const d of dealers) {
    if (placed.some((p) => sameSpot(p, d))) {
      const free = spots.find((s) => !dealers.some((o) => sameSpot(o, s)) && !placed.some((p) => sameSpot(p, s)));
      if (!free) {
        ctx.log(`dealer ${d.id}: steht auf demselben Platz wie ein anderer Händler, aber keine freie dealer_position – bitte ingame versetzen`);
      } else {
        await ctx.db.execute('UPDATE `dealer` SET `x` = ?, `y` = ?, `z` = ?, `r` = ? WHERE `id` = ?', [free.x, free.y, free.z, free.r, d.id]);
        ctx.log(`dealer ${d.id}: doppelte Koordinaten → dealer_position ${free.x}/${free.y}/${free.z} (ingame prüfen)`);
        d.x = free.x;
        d.y = free.y;
        d.z = free.z;
        moved++;
      }
    }
    placed.push(d);
  }
  return moved;
}
const v035: Migration = {
  version: 35,
  name: 'dealer_data',
  backupFirst: true,
  async up(ctx) {
    if (!(await ctx.tableExists('dealer'))) return;
    const r = await ctx.db.execute(DEALER_ORPHAN_SQL);
    if (r.affectedRows) ctx.log(`dealer: ${r.affectedRows} Händler mit nicht vorhandener Besitzerfraktion auf neutral gesetzt`);
    await separateDealers(ctx);
  },
};

/* ---------------------------------------------------------------------------------------------------------------
 * V039 – Fort Zancudo gehört zur Army (Betreiber 12.12.2026). Im Dump sind die Zancudo-Garagen der DOJ (6)
 * zugeordnet und die Army hat als Standardgarage (fraction.fractionGarage, dort landen gekaufte Fraktionsfahrzeuge –
 * vehicles/dealer.ts) den Würfelpark (6). Garagen auf Fraktion 7; Standardgarage der Army = „Fort Zancudo Garage
 * Fraktion“, nur wenn sie noch auf dem Standard (NULL/6) steht. DOJ-Fahrzeuge, die in diesen Garagen stehen, werden
 * NICHT umgebucht (würden in der Army-Garage unsichtbar) – nur gemeldet, Entscheidung Betreiber.
 * ------------------------------------------------------------------------------------------------------------- */
export const ZANCUDO_LIKE = '%Zancudo%';
export const ZANCUDO_MAIN = 'Fort Zancudo Garage Fraktion';
const v039: Migration = {
  version: 39,
  name: 'zancudo_army_garages',
  backupFirst: true,
  async up(ctx) {
    if (!(await ctx.tableExists('garages')) || !(await ctx.tableExists('fraction'))) return;
    const army = await ctx.db.query('SELECT 1 FROM `fraction` WHERE `id` = 7 LIMIT 1');
    if (army.length === 0) return;
    if (await ctx.tableExists('character_vehicles')) {
      const doj = await ctx.db.query<{ n: number }>(
        'SELECT COUNT(*) AS n FROM `character_vehicles` WHERE `fractionID` = 6 AND `garageID` IN (SELECT `id` FROM `garages` WHERE `garageName` LIKE ?)',
        [ZANCUDO_LIKE],
      );
      const n = Number(doj[0]?.n ?? 0);
      if (n > 0) ctx.log(`ACHTUNG: ${n} DOJ-Fahrzeuge stehen in Fort-Zancudo-Garagen – nicht umgebucht, Entscheidung Betreiber`);
    }
    const g = await ctx.db.execute('UPDATE `garages` SET `fractionID` = 7 WHERE `garageName` LIKE ? AND `fractionID` = 6', [ZANCUDO_LIKE]);
    if (g.affectedRows) ctx.log(`garages: ${g.affectedRows} Fort-Zancudo-Garagen der Army (7) zugeordnet`);
    const f = await ctx.db.execute(
      'UPDATE `fraction` f JOIN `garages` g ON g.`garageName` = ? AND g.`fractionID` = 7 SET f.`fractionGarage` = g.`id` WHERE f.`id` = 7 AND (f.`fractionGarage` IS NULL OR f.`fractionGarage` = 6)',
      [ZANCUDO_MAIN],
    );
    if (f.affectedRows) ctx.log('fraction 7: Standardgarage = Fort Zancudo Garage Fraktion');
  },
};

/* ---------------------------------------------------------------------------------------------------------------
 * V040 – Index für das Tageslimit beim Abheben aus der Fraktionskasse (log_fraction_money: WHERE characterID = ? AND
 * fractionID = ? AND date >= CURDATE() …). Nur ein neuer Index, keine Daten.
 * ------------------------------------------------------------------------------------------------------------- */
const v040: Migration = {
  version: 40,
  name: 'log_fraction_money_index',
  async up(ctx) {
    if (!(await ctx.tableExists('log_fraction_money'))) return;
    for (const c of ['characterID', 'fractionID', 'date']) if (!(await ctx.columnExists('log_fraction_money', c))) return;
    await ctx.db.execute('CREATE INDEX IF NOT EXISTS `idx_lfm_char_frac_date` ON `log_fraction_money` (`characterID`, `fractionID`, `date`)');
  },
};

export const GAMEPLAY_DATA_MIGRATIONS: readonly Migration[] = [v032, v033, v034, v035, v039, v040];
