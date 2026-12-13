import { characterOf, characters, type Character } from '../../character/character';
import { applySkin } from '../../character/skin';
import { isConnected } from '../../core/player';
import { loadConfig } from '../../core/config';
import { db } from '../../core/db';
import { createLogger } from '../../core/logger';
import { notify } from '../../core/notify';
import { adminLevel } from '../../core/permissions';
import type { IvPlayer } from '../../core/player';
import { addBlip, addMarker, createWorldObject, createWorldPed, playWorldPedAnimation } from '../../core/world-entities';
import { ADMIN_JAIL_POS } from '../../character/lifecycle';
import { loadCells } from '../../fraction/prison';
import { command, tryInt, tryNum } from '../../chat/registry';
import { rpLabel } from '../../character/lookup';
import { allDealers, refreshDealerOffers } from '../../vehicles/dealer';
import { logAdmin } from '../log';
import { multiVehicleModel } from './vehicles';
import { can, defineRights } from '../../core/rights';
import { hooks } from '../../core/hooks';

/** Rechte der Bau-Befehle (Rechte-Panel). Standard = bisheriges Level; Gamedesign-Rolle für alles, was ingame angelegt wird. */
const R = defineRights('Bauen', {
  island: { label: '/island – zur Admin-Insel teleportieren (Testserver)', minRank: 7 },
  tattoo: { label: '/tattoo – Tattoo-Vorschau (Testserver)', minRank: 7 },
  ci: { label: '/ci – Gefängniszelle anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  co: { label: '/co – Ausgang einer Gefängniszelle setzen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  cl: { label: '/cl – Gefängnis-Entlassungspunkt anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  createcc: { label: '/createcc – Umkleide anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  creategarage: { label: '/creategarage – Garage anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  creategsp: { label: '/creategsp – Garagen-Ausparkpunkt anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  hi: { label: '/hi – OP-Raum im Krankenhaus anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  hs: { label: '/hs – Respawnpunkt anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  createfarming: { label: '/createfarming – Farmspot anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  createspeedcam: { label: '/createspeedcam – Blitzer anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  createcam: { label: '/createcam – Blitzer-Objekt platzieren (Testserver)', minRank: 7, roles: ['gamedesign'] },
  createfarmingprocess: { label: '/createfarmingprocess – Verarbeiter anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  createfarmingsell: { label: '/createfarmingsell – Farm-Händler anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  createfuel: { label: '/createfuel – Tankstelle anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  createpump: { label: '/createpump – Zapfsäule anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  createoil: { label: '/createoil – Ölpumpe anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  createstorage: { label: '/createstorage – Lagerhalle anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  createjob: { label: '/createjob – Job anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  addjobpoint: { label: '/addjobpoint – Job-Punkt anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  addfishingspot: { label: '/addfishingspot – Angelspot anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  createnavi: { label: '/createnavi – Navi-Ziel anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  createped: { label: '/createped – Ped dauerhaft anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  spawnped: { label: '/spawnped – Test-Ped erzeugen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  animped: { label: '/animped – Animation am Test-Ped abspielen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  createshop: { label: '/createshop – Shop anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  createdv: { label: '/createdv – Ausstellungsfahrzeug im Autohaus anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  refreshvehicles: { label: '/refreshvehicles – Autohaus-Rotation ausführen (Testserver)', minRank: 7 },
  cvs: { label: '/cvs – Fahrzeughändler anlegen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  cvsc: { label: '/cvsc – Kamera eines Fahrzeughändlers setzen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  cvsv: { label: '/cvsv – Fahrzeugzone eines Fahrzeughändlers setzen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  cvsvs: { label: '/cvsvs – Kaufzone eines Fahrzeughändlers setzen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  setanim: { label: '/setanim – Animation an sich abspielen (Testserver)', minRank: 8 },
  fx: { label: '/fx – Bildschirmeffekt an sich abspielen (Testserver)', minRank: 8 },
  sfs: { label: '/sfs – Fraktionslager setzen (Testserver)', minRank: 7, roles: ['gamedesign'] },
  sfi: { label: '/sfi – Fraktions-Interaktionspunkt anlegen (Testserver)', minRank: 8, roles: ['gamedesign'] },
  spawnhos: { label: '/spawnhos – Krankenhaus-Respawn anlegen (Testserver)', minRank: 8, roles: ['gamedesign'] },
  sfm: { label: '/sfm – Fraktionsbank anlegen (Testserver)', minRank: 8, roles: ['gamedesign'] },
  sfe: { label: '/sfe – Fraktionseingang anlegen (Testserver)', minRank: 8, roles: ['gamedesign'] },
});

/**
 * ADM-01 – Bau- und Testserver-Befehle aus src/Command/Admin/*.cs ([Command]-Attribute).
 *
 * Im Bestand waren diese Befehle nicht erreichbar: der eingebaute RAGE-Chat war ausgeblendet und deaktiviert
 * (playerJoinEvent.js: mp.gui.chat.show(false)), Eingaben liefen nur über den eigenen Chat (chat_send).
 * Hier sind sie über den eigenen Chat nutzbar (KNOWN_ISSUES BUG-32). Alle bleiben auf den Testserver
 * (islandv_testserver) und ihr Admin-Level beschränkt. Namensgleiche Chatbefehle haben Vorrang:
 * /loc (zeigt Koordinaten, ist Obermenge) und /sf (FRA, setzt auch offline).
 *
 * Werte werden als Parameter übergeben; der Bestand baute Namen ungeprüft in das SQL ein (SEC-26).
 */

type Arg = 'int' | 'num' | 'str' | 'bool';
type Parsed<T extends readonly Arg[]> = { [K in keyof T]: T[K] extends 'int' | 'num' ? number : T[K] extends 'bool' ? boolean : string };

interface DevCommand<T extends readonly Arg[]> {
  /**
   * Recht aus R (Rechte-Panel). Ausnahme `{ exactLevel }`: Bestand prüfte `== 7` statt `>= 7` (/getteam, /addjobspot) – schließt
   * Rang 8 aus und ist deshalb kein Recht (Rang 8 hätte immer alle Rechte), sondern bleibt eine exakte Rangprüfung.
   */
  right: string | { exactLevel: number };
  args: T;
  /** Anzahl Pflichtargumente (Rest optional, z. B. createGarage type = 0) */
  required?: number;
  usage: string;
  run: (p: IvPlayer, c: Character, args: Parsed<T>) => void | Promise<void>;
}

function parseArg(type: Arg, raw: string | undefined): number | string | boolean | null {
  if (raw === undefined) return null;
  switch (type) {
    case 'int':
      return tryInt(raw);
    case 'num':
      return tryNum(raw);
    case 'bool':
      return /^(true|1)$/i.test(raw) ? true : /^(false|0)$/i.test(raw) ? false : null;
    default:
      return raw;
  }
}

/** Registriert einen Testserver-Befehl: Testserver, Level, Argumente; Fehler → Syntax-Hinweis. */
function dev<const T extends readonly Arg[]>(name: string, def: DevCommand<T>): void {
  command(name, async ({ p, c, words }) => {
    if (!loadConfig().testServer) return;
    if (typeof def.right === 'string' ? !can(p, def.right) : adminLevel(p) !== def.right.exactLevel) return;
    const required = def.required ?? def.args.length;
    const values: unknown[] = [];
    for (let i = 0; i < def.args.length; i++) {
      const raw = words[i + 1];
      if (raw === undefined && i >= required) break;
      const v = parseArg(def.args[i]!, raw);
      if (v === null) return notify(p, 'red', 'Syntax', `Benutzung: ${name} ${def.usage}`);
      values.push(v);
    }
    try {
      await def.run(p, c, values as Parsed<T>);
    } catch (e) {
      // Bestand: Fehler gingen still verloren (z. B. Name länger als VARCHAR(64)) – hier sieht der Admin den Grund
      log.warn(`${name} von ${p.accountName ?? p.displayName}: ${(e as Error).message}`);
      if (isConnected(p)) notify(p, 'red', 'Fehler', `Nicht gespeichert: ${(e as Error).message}`);
    }
  });
}

const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
const r5 = (n: number) => Math.round(n * 1e5) / 1e5;
const heading = (p: IvPlayer) => GetEntityHeading(p.ped);
const pos4 = (p: IvPlayer) => {
  const v = p.position;
  return [r4(v.x), r4(v.y), r4(v.z)] as const;
};
const pos5 = (p: IvPlayer) => {
  const v = p.position;
  return [r5(v.x), r5(v.y), r5(v.z)] as const;
};
const insert = (sql: string, params: (string | number)[]) => db().execute(sql, params);
/** Rückmeldung für Befehle, die im Bestand still blieben – mit der neuen ID zur Weiterarbeit. */
const saved = (p: IvPlayer, header: string, id: number) => notify(p, 'green', header, `Gespeichert (ID ${id}).`);
/**
 * UPDATE per ID (13.12.2026): Bestand und bisheriger Port meldeten Erfolg auch ohne Treffer (falsche ID). affectedRows zählt
 * bei mysql2 die gefundenen Zeilen (Standard-Flag FOUND_ROWS) – 0 heißt: die ID existiert nicht. Dann Hinweis und `false`.
 */
const updateById = async (p: IvPlayer, header: string, sql: string, params: (string | number)[]): Promise<boolean> => {
  if ((await insert(sql, params)).affectedRows > 0) return true;
  notify(p, 'red', header, 'ID nicht gefunden.');
  return false;
};

const log = createLogger('build');

/**
 * CreatePed.myPed – im Bestand ein gemeinsames Feld für alle Admins: jeder /spawnped überschrieb den Verweis, der alte Ped
 * blieb verwaist in der Welt (SetEntityOrphanMode 2) und /animped bewegte den Ped eines anderen Admins.
 * 13.12.2026: ein Test-Ped je Admin (Server-ID); ein neuer /spawnped löscht den vorherigen, beim Verlassen wird er entfernt.
 */
const testPeds = new Map<number, number>();
function deleteTestPed(src: number): void {
  const ped = testPeds.get(src);
  testPeds.delete(src);
  if (ped && DoesEntityExist(ped)) DeleteEntity(ped);
}

export function registerBuildCommands(): void {
  hooks.playerLeaving.add('build-testPed', (p) => deleteTestPed(p.id));

  /* ---------- Teleport.cs ---------- */
  dev('/getteam', {
    right: { exactLevel: 7 },
    args: [],
    usage: '',
    run: (p) => {
      for (const t of characters.values()) if (adminLevel(t.player) >= 1) t.player.position = p.position;
    },
  });
  dev('/island', { right: R.island, args: [], usage: '', run: (p) => void (p.position = ADMIN_JAIL_POS) });
  dev('/tattoo', {
    right: R.tattoo,
    args: ['str', 'str'],
    usage: '[Collection] [Overlay]',
    run: (p, c, [collection, overlay]) => {
      // Vorschau eines einzelnen Tattoos (nicht gespeichert, wie im Bestand)
      const deco = [{ collection: GetHashKey(collection), overlay: GetHashKey(overlay) }];
      setTimeout(() => {
        if (isConnected(p) && characterOf(p) === c) applySkin(p, { ...c, skin: { ...c.skin, deco } } as Character);
      }, 150);
    },
  });

  /* ---------- CreateCell.cs ---------- */
  dev('/ci', {
    right: R.ci,
    args: [],
    usage: '',
    run: async (p) => saved(p, 'Zelle', (await insert('INSERT INTO `prison_cell` (`inX`, `inY`, `inZ`) VALUES (?, ?, ?)', [...pos4(p)])).insertId),
  });
  dev('/co', {
    right: R.co,
    args: ['int'],
    usage: '[Zellen-ID]',
    run: async (p, _c, [cellId]) => {
      if (!(await updateById(p, 'Zelle', 'UPDATE `prison_cell` SET `outX` = ?, `outY` = ?, `outZ` = ? WHERE `cell_ID` = ?', [...pos4(p), cellId]))) return;
      notify(p, 'green', 'Zelle', `Ausgang für Zelle ${cellId} gesetzt.`);
      await loadCells(db()); // Port: sofort nutzbar (Bestand erst nach Neustart)
    },
  });
  dev('/cl', {
    right: R.cl,
    args: [],
    usage: '',
    run: async (p) => {
      saved(p, 'Gefängnis', (await insert('INSERT INTO `prison_leave` (`x`, `y`, `z`) VALUES (?, ?, ?)', [...pos4(p)])).insertId);
      await loadCells(db());
    },
  });

  /* ---------- CreateClothShop.cs ---------- */
  dev('/createcc', {
    right: R.createcc,
    args: ['str'],
    usage: '[Name]',
    run: async (p, _c, [name]) => saved(p, 'Umkleide', (await insert('INSERT INTO `cloth_change` (`x`, `y`, `z`, `name`) VALUES (?, ?, ?, ?)', [...pos4(p), name])).insertId),
  });

  /* ---------- CreateGarage.cs ---------- */
  dev('/creategarage', {
    right: R.creategarage,
    args: ['str', 'int'],
    required: 1,
    usage: '[Name] [Typ=0]',
    run: async (p, _c, [name, type]) => {
      await insert('INSERT INTO `garages` (`x`, `y`, `z`, `r`, `garageName`, `garageType`) VALUES (?, ?, ?, ?, ?, ?)', [...pos4(p), r4(heading(p)), name, type ?? 0]);
      notify(p, 'green', 'Garage', 'Das hast eine Garage angelegt!');
    },
  });
  dev('/creategsp', {
    right: R.creategsp,
    args: ['int'],
    usage: '[Garagen-ID]',
    run: async (p, _c, [garageId]) => {
      await insert('INSERT INTO `garages_spawnpoint` (`garageID`, `x`, `y`, `z`, `r`) VALUES (?, ?, ?, ?, ?)', [garageId, ...pos4(p), r4(heading(p))]);
      notify(p, 'green', 'Garage', 'Das hast einen Garage Ausparkpunkt angelegt!');
    },
  });

  /* ---------- CreateHospital.cs ---------- */
  dev('/hi', {
    right: R.hi,
    args: ['str'],
    usage: '[OP-Raum-Name]',
    run: async (p, _c, [name]) => saved(p, 'Krankenhaus', (await insert('INSERT INTO `hospital_operating_room` (`x`, `y`, `z`, `name`) VALUES (?, ?, ?, ?)', [...pos4(p), name])).insertId),
  });
  dev('/hs', {
    right: R.hs,
    args: [],
    usage: '',
    run: async (p) => saved(p, 'Respawn', (await insert('INSERT INTO `respawn_point` (`x`, `y`, `z`, `r`) VALUES (?, ?, ?, ?)', [...pos4(p), r4(heading(p))])).insertId),
  });

  /* ---------- CreateFarm.cs ---------- */
  dev('/createfarming', {
    right: R.createfarming,
    args: ['str', 'int', 'int', 'int'],
    usage: '[Name] [Item-ID] [Min] [Max]',
    run: async (p, _c, [name, itemId, min, max]) => {
      await insert('INSERT INTO `farming_field` (`x`, `y`, `z`, `name`, `itemID`, `minAmount`, `maxAmount`) VALUES (?, ?, ?, ?, ?, ?, ?)', [...pos4(p), name, itemId, min, max]);
      notify(p, 'green', 'Farmen', 'Das hast einen Farmspot angelegt!');
    },
  });
  dev('/createspeedcam', {
    right: R.createspeedcam,
    args: ['int'],
    usage: '[km/h]',
    run: async (p, _c, [speed]) => {
      await insert('INSERT INTO `speed_camera` (`x`, `y`, `z`, `kmh`) VALUES (?, ?, ?, ?)', [...pos4(p), speed]);
      notify(p, 'green', 'Blitzer', 'Das hast einen Blitzer angelegt!');
      addMarker(1, p.position, 40, { r: 206, g: 73, b: 45, a: 255 });
      addBlip(3, p.position, 1, 3, `Blitzer ${speed}KM/h`);
    },
  });
  dev('/createcam', {
    right: R.createcam,
    args: [],
    usage: '',
    run: async (p) => {
      const v = p.position;
      const h = heading(p);
      await insert('INSERT INTO `map_objects` (`x`, `y`, `z`, `r`, `object`) VALUES (?, ?, ?, ?, ?)', [r4(v.x), r4(v.y), r4(v.z - 1.2), r4(h), 299608302]);
      createWorldObject(299608302, { x: v.x, y: v.y, z: v.z - 1.2 }, h);
      notify(p, 'green', 'Blitzer', 'Object erstellt!');
    },
  });
  dev('/createfarmingprocess', {
    right: R.createfarmingprocess,
    args: ['str', 'int', 'int', 'int', 'int', 'int'],
    usage: '[Name] [Item-ID] [Menge] [Neue Item-ID] [Neue Menge] [Zeit]',
    run: async (p, _c, [name, itemId, amount, newItemId, newAmount, time]) => {
      await insert(
        'INSERT INTO `farming_processor` (`x`, `y`, `z`, `name`, `itemID`, `Amount`, `outgoingItemID`, `outgoingAmount`, `time`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [...pos4(p), name, itemId, amount, newItemId, newAmount, time],
      );
      notify(p, 'green', 'Farmen', 'Das hast einen Verarbeiter angelegt!');
    },
  });
  dev('/createfarmingsell', {
    right: R.createfarmingsell,
    args: ['str', 'int', 'int', 'num'],
    usage: '[Name] [Item-ID] [Menge] [Preis]',
    run: async (p, _c, [name, itemId, amount, price]) => {
      await insert('INSERT INTO `farming_sell` (`x`, `y`, `z`, `r`, `name`, `itemID`, `amount`, `price`) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
        ...pos4(p),
        r4(heading(p)),
        name.replace(/_/g, ' '),
        itemId,
        amount,
        price,
      ]);
      notify(p, 'green', 'Farmen', 'Das hast einen Händler angelegt!');
    },
  });

  /* ---------- CreateFuelstation.cs ---------- */
  dev('/createfuel', {
    right: R.createfuel,
    args: ['str'],
    usage: '[Name]',
    run: async (p, _c, [name]) => {
      await insert('INSERT INTO `fuelstation` (`x`, `y`, `z`, `fuelname`) VALUES (?, ?, ?, ?)', [...pos4(p), name]);
      notify(p, 'green', 'Tankstelle', 'Das hast eine Tankstelle angelegt!');
    },
  });
  dev('/createpump', {
    right: R.createpump,
    args: ['int'],
    usage: '[Tankstellen-ID]',
    run: async (p, _c, [stationId]) => {
      await insert('INSERT INTO `fuelstation_fuelpumps` (`x`, `y`, `z`, `fuelstationID`) VALUES (?, ?, ?, ?)', [...pos4(p), stationId]);
      notify(p, 'green', 'Tankstelle', 'Das hast eine Tankstellen Säule angelegt!');
    },
  });
  dev('/createoil', {
    right: R.createoil,
    args: [],
    usage: '',
    run: async (p) => {
      await insert('INSERT INTO `oilstation` (`x`, `y`, `z`) VALUES (?, ?, ?)', [...pos4(p)]);
      notify(p, 'green', 'Pumpe', 'Du hast eine Ölpumpe hergestellt!');
      addBlip(415, p.position, 1.0, 3, 'Ölpumpe', 255, true, 'farming');
    },
  });

  /* ---------- CreateHouse.cs ---------- */
  dev('/createstorage', {
    right: R.createstorage,
    args: [],
    usage: '',
    run: async (p) => {
      await insert('INSERT INTO `storage` (`x`, `y`, `z`) VALUES (?, ?, ?)', [...pos5(p)]);
      notify(p, 'green', 'Lagerhalle', 'Lagerhalle angelegt!');
      addBlip(50, p.position, 1.0, 10, 'Lager NEU', 255, true);
    },
  });
  // /tphouse folgt mit dem HOUSE-System (braucht Var.house).

  /* ---------- CreateJob.cs ---------- */
  dev('/createjob', {
    right: R.createjob,
    args: ['str'],
    usage: '[Name]',
    run: async (p, _c, [name]) => {
      await insert('INSERT INTO `jobs` (`x`, `y`, `z`, `r`, `name`) VALUES (?, ?, ?, ?, ?)', [...pos4(p), r4(heading(p)), name]);
      notify(p, 'green', 'Jobs', 'Du hast den Job angelegt!');
    },
  });
  dev('/addjobpoint', {
    right: R.addjobpoint,
    args: ['int'],
    usage: '[Job-ID]',
    run: async (p, _c, [jobId]) => {
      await insert('INSERT INTO `job_position` (`x`, `y`, `z`, `jobID`) VALUES (?, ?, ?, ?)', [...pos4(p), jobId]);
      notify(p, 'green', 'JobPoint', 'Du hast den JobPoint angelegt!');
    },
  });

  /* ---------- ChatEvent /addfishingspot, /addjobspot (Testserver; Bestand: Admin 7+ bzw. genau 7) ---------- */
  dev('/addfishingspot', {
    right: R.addfishingspot,
    args: [],
    usage: '',
    run: async (p) => {
      await insert('INSERT INTO `fishing_position` (`x`, `y`, `z`) VALUES (?, ?, ?)', [...pos5(p)]);
      notify(p, 'green', 'Admin', 'Du hast einen Spot zum Fischen hinzugefügt!');
    },
  });
  dev('/addjobspot', {
    right: { exactLevel: 7 },
    args: [],
    usage: '',
    run: async (p) => {
      await insert('INSERT INTO `job_position` (`x`, `y`, `z`, `jobID`) VALUES (?, ?, ?, 2)', [...pos5(p)]);
      notify(p, 'green', 'Admin', 'Du hast einen Spot für den Müllmann hinzugefügt!');
    },
  });

  /* ---------- CreateNavi.cs ---------- */
  dev('/createnavi', {
    right: R.createnavi,
    args: ['str', 'int'],
    usage: '[Name] [Typ]',
    run: async (p, _c, [name, type]) => {
      const [x, y] = pos5(p);
      await insert('INSERT INTO `navigation` (`name`, `x`, `y`, `type`) VALUES (?, ?, ?, ?)', [name.replace(/_/g, ' '), x, y, type]);
      notify(p, 'green', 'Navi', 'Angelegt!');
    },
  });

  /* ---------- CreatePed.cs ---------- */
  dev('/createped', {
    right: R.createped,
    args: ['str'],
    usage: '[Ped-Name]',
    run: async (p, _c, [pedName]) => saved(p, 'Ped', (await insert('INSERT INTO `ped` (`x`, `y`, `z`, `r`, `pedName`) VALUES (?, ?, ?, ?, ?)', [...pos4(p), r4(heading(p)), pedName])).insertId),
  });
  dev('/spawnped', {
    right: R.spawnped,
    args: ['str'],
    usage: '[Ped-Name]',
    run: (p, _c, [pedName]) => {
      deleteTestPed(p.id);
      testPeds.set(p.id, createWorldPed(GetHashKey(pedName), p.position, 0));
    },
  });
  dev('/animped', {
    right: R.animped,
    args: ['str', 'str'],
    usage: '[Dict] [Anim]',
    run: (p, _c, [dict, anim]) => {
      const ped = testPeds.get(p.id);
      if (ped && DoesEntityExist(ped)) playWorldPedAnimation(ped, true, dict, anim);
    },
  });

  /* ---------- CreateShop.cs ---------- */
  // Bestand schrieb keine `description` (NOT NULL ohne Standardwert) → INSERT scheiterte immer (BUG-33).
  // Die Beschreibung ist der Ortsname des Shops (LoadShop.cs); optional, sonst wie der Name.
  dev('/createshop', {
    right: R.createshop,
    args: ['str', 'str'],
    required: 1,
    usage: '[Name] [Ort_mit_Unterstrichen]',
    run: async (p, _c, [name, place]) => {
      const description = (place ?? name).replace(/_/g, ' ');
      const res = await insert('INSERT INTO `shop` (`x`, `y`, `z`, `r`, `name`, `description`) VALUES (?, ?, ?, ?, ?, ?)', [...pos4(p), r4(heading(p)), name, description]);
      saved(p, 'Shop', res.insertId);
    },
  });

  /* ---------- CreateVehicleShop.cs ---------- */
  // /createdv – Ausstellungsfahrzeug aus dem Multi-Fahrzeug (/mveh) anlegen, in dem der Admin sitzt.
  // Bestand: player.Vehicle mit Data "mVeh", Modell aus "vehName", Position/Rotation.Z/Farben des Fahrzeugs.
  // Wie im Bestand nur in der Datenbank – das Fahrzeug erscheint nach dem nächsten Laden der Autohäuser (Neustart);
  // das Multi-Fahrzeug selbst steht bis dahin an derselben Stelle.
  dev('/createdv', {
    right: R.createdv,
    args: [],
    usage: '',
    run: async (p, c) => {
      const ent = GetVehiclePedIsIn(p.ped, false);
      if (ent === 0) return;
      const model = multiVehicleModel(ent);
      if (model === undefined) return; // kein Multi-Fahrzeug (Bestand: HasData("mVeh"))
      const [x = 0, y = 0, z = 0] = GetEntityCoords(ent);
      const [primary, secondary] = GetVehicleColours(ent);
      const res = await insert(
        'INSERT INTO `vehicleshop_displayvehicle` (`model`, `x`, `y`, `z`, `r`, `primaryColor`, `secondaryColor`) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [model, r5(x), r5(y), r5(z), r4(GetEntityHeading(ent)), primary, secondary],
      );
      notify(p, 'green', 'Vehicle Shop', 'Du hast ein Fahrzeug angelegt!');
      logAdmin(p, 'Vehicle Shop', `${rpLabel(c)} hat ein Ausstellungsfahrzeug (${model}) angelegt! (ID ${res.insertId})`, true);
    },
  });
  // /refreshvehicles – Rotation aller Autohäuser (Bestand: foreach Var.vehicleShop → changeVehicles()).
  // Unterschied zu /refreshveh (Chat, nur genau Level 7, überall): hier Testserver und Level 7+.
  // Ausstellungsfahrzeuge (vehicleshop_displayvehicle) hängen nicht an der Rotation und bleiben – wie im Bestand – stehen.
  dev('/refreshvehicles', {
    right: R.refreshvehicles,
    args: [],
    usage: '',
    run: async (p, c) => {
      let count = 0;
      for (const d of [...allDealers()]) {
        try {
          await refreshDealerOffers(db(), d);
          count++;
        } catch (e) {
          // Bestand: Fehler je Händler nur in der Konsole, die übrigen Händler laufen weiter
          log.error(`Fehler beim Laden der Fahrzeuge für Vehicleshop ID ${d.id}`, e);
        }
      }
      // Port: Rückmeldung (Bestand blieb still)
      notify(p, 'green', 'Vehicle Shop', `Angebot von ${count} Autohäusern neu geladen.`);
      logAdmin(p, 'Rotation', `${rpLabel(c)} hat die Rotation der Fahrzeuge ausgeführt!`, true);
    },
  });
  dev('/cvs', {
    right: R.cvs,
    args: ['str'],
    usage: '[Name]',
    run: async (p, _c, [name]) => {
      await insert('INSERT INTO `vehicleshop` (`name`, `x`, `y`, `z`, `r`) VALUES (?, ?, ?, ?, ?)', [name.replace(/_/g, ' '), ...pos5(p), r5(heading(p))]);
      notify(p, 'green', 'Vehicle Shop', 'Du hast den Fahrzeughändler gesetzt!');
    },
  });
  dev('/cvsc', {
    right: R.cvsc,
    args: ['int'],
    usage: '[Autohaus-ID]',
    run: async (p, _c, [shopId]) => {
      const v = p.position;
      if (!(await updateById(p, 'Vehicle Shop', 'UPDATE `vehicleshop` SET `camX` = ?, `camY` = ?, `camZ` = ? WHERE `id` = ?', [r5(v.x), r5(v.y), r5(v.z + 0.9), shopId]))) return;
      notify(p, 'green', 'Vehicle Shop', 'Du hast die Kamera gesetzt!');
    },
  });
  dev('/cvsv', {
    right: R.cvsv,
    args: ['int'],
    usage: '[Autohaus-ID]',
    run: async (p, _c, [shopId]) => {
      if (!(await updateById(p, 'Vehicle Shop', 'UPDATE `vehicleshop` SET `vehX` = ?, `vehY` = ?, `vehZ` = ?, `vehR` = ? WHERE `id` = ?', [...pos5(p), r5(heading(p)), shopId]))) return;
      notify(p, 'green', 'Vehicle Shop', 'Du hast die Vehiclezone gesetzt!');
    },
  });
  dev('/cvsvs', {
    right: R.cvsvs,
    args: ['int'],
    usage: '[Autohaus-ID]',
    run: async (p, _c, [shopId]) => {
      if (!(await updateById(p, 'Vehicle Shop', 'UPDATE `vehicleshop` SET `vehBuyX` = ?, `vehBuyY` = ?, `vehBuyZ` = ?, `vehBuyR` = ? WHERE `id` = ?', [...pos5(p), r5(heading(p)), shopId]))) return;
      notify(p, 'green', 'Vehicle Shop', 'Du hast die Kaufzone gesetzt!');
    },
  });

  /* ---------- SetAnim.cs ---------- */
  dev('/setanim', {
    right: R.setanim,
    args: ['str', 'str', 'int'],
    usage: '[Dict] [Anim] [Flag]',
    run: (p, _c, [dict, anim, flag]) => p.triggerEvent('iv:anim:play', dict, anim, flag, false),
  });
  dev('/fx', { right: R.fx, args: ['str'], usage: '[Effekt]', run: (p, _c, [name]) => p.triggerEvent('player_startEffect', name) });

  /* ---------- SetFraction.cs (Fraktion muss existieren: Bestand prüfte Var.fraction) ---------- */
  const fractionExists = async (id: number) => (await db().query('SELECT 1 FROM `fraction` WHERE `id` = ? LIMIT 1', [id])).length > 0;
  dev('/sfs', {
    right: R.sfs,
    args: ['int'],
    usage: '[Fraktions-ID]',
    run: async (p, _c, [fid]) => {
      if (!(await fractionExists(fid))) return;
      if (!(await updateById(p, 'Fraktion', 'UPDATE `fraction` SET `storageX` = ?, `storageY` = ?, `storageZ` = ? WHERE `id` = ?', [...pos4(p), fid]))) return;
      notify(p, 'green', 'Fraktion', `Lager für Fraktion ${fid} gesetzt.`);
    },
  });
  dev('/sfi', {
    right: R.sfi,
    args: ['str', 'int'],
    usage: '[Name] [Fraktions-ID]',
    run: async (p, _c, [name, fid]) => {
      if (!(await fractionExists(fid))) return;
      saved(p, 'Fraktion', (await insert('INSERT INTO `fraction_interaction` (`name`, `x`, `y`, `z`, `fractionID`) VALUES (?, ?, ?, ?, ?)', [name, ...pos4(p), fid])).insertId);
    },
  });
  dev('/spawnhos', {
    right: R.spawnhos,
    args: ['bool'],
    usage: '[Versicherung true/false]',
    run: async (p, _c, [insurance]) =>
      saved(p, 'Respawn', (await insert('INSERT INTO `respawn_point` (`x`, `y`, `z`, `r`, `insurance`) VALUES (?, ?, ?, ?, ?)', [...pos4(p), r4(heading(p)), insurance ? 1 : 0])).insertId),
  });
  dev('/sfm', {
    right: R.sfm,
    args: ['int'],
    usage: '[Fraktions-ID]',
    run: async (p, _c, [fid]) => {
      if (!(await fractionExists(fid))) return;
      saved(p, 'Fraktion', (await insert('INSERT INTO `fraction_bank` (`x`, `y`, `z`, `fractionID`) VALUES (?, ?, ?, ?)', [...pos4(p), fid])).insertId);
    },
  });
  dev('/sfe', {
    right: R.sfe,
    args: ['str', 'int', 'int'],
    usage: '[Name] [Fraktions-ID] [Interior-ID]',
    run: async (p, _c, [name, fid, interiorId]) => {
      if (!(await fractionExists(fid))) return;
      saved(p, 'Fraktion', (await insert('INSERT INTO `fraction_enter` (`name`, `x`, `y`, `z`, `fractionID`, `interiorID`) VALUES (?, ?, ?, ?, ?, ?)', [name, ...pos4(p), fid, interiorId])).insertId);
    },
  });
}

/** Für Tests */
export const _internal = { parseArg };
