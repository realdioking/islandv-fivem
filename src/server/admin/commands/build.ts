import { characterOf, characters, type Character } from '../../character/character';
import { applySkin } from '../../character/skin';
import { isConnected } from '../../core/player';
import { loadConfig } from '../../core/config';
import { db } from '../../core/db';
import { createLogger } from '../../core/logger';
import { notify } from '../../core/notify';
import { adminLevel } from '../../core/permissions';
import type { IvPlayer } from '../../core/player';
import { createWorldPed, playWorldPedAnimation } from '../../core/world-entities';
import { ADMIN_JAIL_POS } from '../../character/lifecycle';
import { loadCells } from '../../fraction/prison';
import { loadFractionPoints, setFractionStoragePosition } from '../../fraction/core';
import { reloadGarage } from '../../vehicles/garage';
import { command, describeCommand, tryInt, tryNum } from '../../chat/registry';
import { rpLabel } from '../../character/lookup';
import { allDealers, refreshDealerOffers, reloadDealer } from '../../vehicles/dealer';
import { logAdmin } from '../log';
import { multiVehicleModel, removeMultiVehicle } from './vehicles';
import {
  BUILD_TYPES,
  buildListMenu,
  buildType,
  clearExtras,
  CONFIRM_MS,
  confirmRemoval,
  dropPendingRemoval,
  fetchBuildRow,
  hasExtras,
  LIST_RADIUS,
  listNear,
  MAX_LIST_ENTRIES,
  MAX_LIST_RADIUS,
  placeExtras,
  type BuildEntry,
  type BuildType,
} from './build-registry';
import type { Row } from '../../core/db';
import { can, defineRights } from '../../core/rights';
import { hooks } from '../../core/hooks';

/**
 * Rechte der Bau-Befehle (Rechte-Panel). Standard = bisheriges Level; Gamedesign-Rolle für alles, was ingame angelegt wird.
 * /buildlist, /buildremove und /buildmove prüfen je Typ das Recht des zugehörigen /create…-Befehls (build-registry.ts).
 */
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
  /** Kurzbeschreibung für /befehle (CMDS); ohne Angabe aus dem Label des Rechts */
  desc?: string;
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
  // CMDS 14.12.2026: dieselbe Bedingung wie unten (Testserver + Recht bzw. exakter Rang) für Register-Prüfung und /befehle
  const exact = typeof def.right === 'string' ? null : def.right.exactLevel;
  describeCommand(name, {
    group: 'Testserver',
    usage: def.usage ? `${name} ${def.usage}` : name,
    desc: def.desc,
    testServerOnly: true,
    right: typeof def.right === 'string' ? def.right : undefined,
    allow: exact === null ? undefined : (p) => adminLevel(p) === exact,
  });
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
 * 13.12.2026 (Betreiberwunsch): Änderung sofort wirksam machen (gezieltes Nachladen im zuständigen Modul). Scheitert
 * das Nachladen, ist der Datenbankeintrag trotzdem gespeichert – der Admin erfährt, dass es erst nach Neustart wirkt.
 */
async function applyLive(p: IvPlayer, what: string, fn: () => Promise<void>): Promise<boolean> {
  try {
    await fn();
    return true;
  } catch (e) {
    log.warn(`Nachladen nach ${what} fehlgeschlagen: ${(e as Error).message}`);
    if (isConnected(p)) notify(p, 'yellow', 'Bauen', `Gespeichert, wirkt aber erst nach einem Neustart (${(e as Error).message}).`);
    return false;
  }
}

/** Angelegtes Ding (Register-Typ) sofort wirksam machen und im Admin-Log festhalten */
async function built(p: IvPlayer, c: Character, key: string, id: number, extraRow: Row = {}, log = true): Promise<void> {
  const t = buildType(key);
  if (!t) throw new Error(`Unbekannter Bau-Typ ${key}`);
  const q = db();
  const row = await fetchBuildRow(q, t, id);
  const pos = p.position;
  await applyLive(p, `Anlegen ${t.label} ${id}`, async () => {
    await t.apply(q, id, row);
    if (t.extraWorld) placeExtras(t, id, pos, { ...extraRow, ...(row ?? {}) });
  });
  // /createdv protokolliert schon selbst (Bestand)
  if (log) logAdmin(p, 'Bauen', `${rpLabel(c)} hat ${t.label} ${id} angelegt (/buildremove ${t.key} ${id}).`, false, { after: row ?? null });
}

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
  hooks.playerLeaving.add('build-pendingRemoval', (p) => {
    if (p.accountId !== null) dropPendingRemoval(p.accountId);
  });

  /* ---------- Teleport.cs ---------- */
  dev('/getteam', {
    right: { exactLevel: 7 },
    desc: 'alle Teammitglieder zu dir holen (nur Rang 7)',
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
    run: async (p, c) => {
      const id = (await insert('INSERT INTO `prison_cell` (`inX`, `inY`, `inZ`) VALUES (?, ?, ?)', [...pos4(p)])).insertId;
      saved(p, 'Zelle', id);
      await built(p, c, 'zelle', id);
    },
  });
  dev('/co', {
    right: R.co,
    args: ['int'],
    usage: '[Zellen-ID]',
    run: async (p, c, [cellId]) => {
      if (!(await updateById(p, 'Zelle', 'UPDATE `prison_cell` SET `outX` = ?, `outY` = ?, `outZ` = ? WHERE `cell_ID` = ?', [...pos4(p), cellId]))) return;
      notify(p, 'green', 'Zelle', `Ausgang für Zelle ${cellId} gesetzt.`);
      await applyLive(p, '/co', () => loadCells(db())); // Port: sofort nutzbar (Bestand erst nach Neustart)
      logAdmin(p, 'Bauen', `${rpLabel(c)} hat den Ausgang der Gefängniszelle ${cellId} gesetzt.`, false, { after: pos4(p) });
    },
  });
  dev('/cl', {
    right: R.cl,
    args: [],
    usage: '',
    run: async (p, c) => {
      const id = (await insert('INSERT INTO `prison_leave` (`x`, `y`, `z`) VALUES (?, ?, ?)', [...pos4(p)])).insertId;
      saved(p, 'Gefängnis', id);
      await built(p, c, 'entlassung', id);
    },
  });

  /* ---------- CreateClothShop.cs ---------- */
  dev('/createcc', {
    right: R.createcc,
    args: ['str'],
    usage: '[Name]',
    run: async (p, c, [name]) => {
      const id = (await insert('INSERT INTO `cloth_change` (`x`, `y`, `z`, `name`) VALUES (?, ?, ?, ?)', [...pos4(p), name])).insertId;
      saved(p, 'Umkleide', id);
      await built(p, c, 'umkleide', id);
    },
  });

  /* ---------- CreateGarage.cs ---------- */
  dev('/creategarage', {
    right: R.creategarage,
    args: ['str', 'int'],
    required: 1,
    usage: '[Name] [Typ=0]',
    run: async (p, c, [name, type]) => {
      const res = await insert('INSERT INTO `garages` (`x`, `y`, `z`, `r`, `garageName`, `garageType`) VALUES (?, ?, ?, ?, ?, ?)', [...pos4(p), r4(heading(p)), name, type ?? 0]);
      notify(p, 'green', 'Garage', 'Das hast eine Garage angelegt!');
      await built(p, c, 'garage', res.insertId);
    },
  });
  dev('/creategsp', {
    right: R.creategsp,
    args: ['int'],
    usage: '[Garagen-ID]',
    run: async (p, c, [garageId]) => {
      await insert('INSERT INTO `garages_spawnpoint` (`garageID`, `x`, `y`, `z`, `r`) VALUES (?, ?, ?, ?, ?)', [garageId, ...pos4(p), r4(heading(p))]);
      notify(p, 'green', 'Garage', 'Das hast einen Garage Ausparkpunkt angelegt!');
      await applyLive(p, '/creategsp', () => reloadGarage(db(), garageId));
      logAdmin(p, 'Bauen', `${rpLabel(c)} hat einen Ausparkpunkt für Garage ${garageId} angelegt.`, false, { after: [...pos4(p), r4(heading(p))] });
    },
  });

  /* ---------- CreateHospital.cs ---------- */
  dev('/hi', {
    right: R.hi,
    args: ['str'],
    usage: '[OP-Raum-Name]',
    run: async (p, c, [name]) => {
      const id = (await insert('INSERT INTO `hospital_operating_room` (`x`, `y`, `z`, `name`) VALUES (?, ?, ?, ?)', [...pos4(p), name])).insertId;
      saved(p, 'Krankenhaus', id);
      await built(p, c, 'opraum', id);
    },
  });
  dev('/hs', {
    right: R.hs,
    args: [],
    usage: '',
    run: async (p, c) => {
      const id = (await insert('INSERT INTO `respawn_point` (`x`, `y`, `z`, `r`) VALUES (?, ?, ?, ?)', [...pos4(p), r4(heading(p))])).insertId;
      saved(p, 'Respawn', id);
      await built(p, c, 'respawn', id);
    },
  });

  /* ---------- CreateFarm.cs ---------- */
  dev('/createfarming', {
    right: R.createfarming,
    args: ['str', 'int', 'int', 'int'],
    usage: '[Name] [Item-ID] [Min] [Max]',
    run: async (p, c, [name, itemId, min, max]) => {
      const res = await insert('INSERT INTO `farming_field` (`x`, `y`, `z`, `name`, `itemID`, `minAmount`, `maxAmount`) VALUES (?, ?, ?, ?, ?, ?, ?)', [...pos4(p), name, itemId, min, max]);
      notify(p, 'green', 'Farmen', 'Das hast einen Farmspot angelegt!');
      await built(p, c, 'farmfeld', res.insertId);
    },
  });
  dev('/createspeedcam', {
    right: R.createspeedcam,
    args: ['int'],
    usage: '[km/h]',
    run: async (p, c, [speed]) => {
      const res = await insert('INSERT INTO `speed_camera` (`x`, `y`, `z`, `kmh`) VALUES (?, ?, ?, ?)', [...pos4(p), speed]);
      notify(p, 'green', 'Blitzer', 'Das hast einen Blitzer angelegt!');
      // Marker und Blip wie im Bestand (build-registry extraWorld), dazu sofort aktiv (loadSpeedCameras)
      await built(p, c, 'blitzer', res.insertId, { kmh: speed });
    },
  });
  dev('/createcam', {
    right: R.createcam,
    args: [],
    usage: '',
    run: async (p, c) => {
      const v = p.position;
      const h = heading(p);
      const res = await insert('INSERT INTO `map_objects` (`x`, `y`, `z`, `r`, `object`) VALUES (?, ?, ?, ?, ?)', [r4(v.x), r4(v.y), r4(v.z - 1.2), r4(h), 299608302]);
      // 13.12.2026: über places.refreshMapObject – das Objekt ist damit auch per /buildmove, /buildremove erreichbar
      await built(p, c, 'objekt', res.insertId);
      notify(p, 'green', 'Blitzer', 'Object erstellt!');
    },
  });
  dev('/createfarmingprocess', {
    right: R.createfarmingprocess,
    args: ['str', 'int', 'int', 'int', 'int', 'int'],
    usage: '[Name] [Item-ID] [Menge] [Neue Item-ID] [Neue Menge] [Zeit]',
    run: async (p, c, [name, itemId, amount, newItemId, newAmount, time]) => {
      const res = await insert(
        'INSERT INTO `farming_processor` (`x`, `y`, `z`, `name`, `itemID`, `Amount`, `outgoingItemID`, `outgoingAmount`, `time`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [...pos4(p), name, itemId, amount, newItemId, newAmount, time],
      );
      notify(p, 'green', 'Farmen', 'Das hast einen Verarbeiter angelegt!');
      await built(p, c, 'verarbeiter', res.insertId);
    },
  });
  dev('/createfarmingsell', {
    right: R.createfarmingsell,
    args: ['str', 'int', 'int', 'num'],
    usage: '[Name] [Item-ID] [Menge] [Preis]',
    run: async (p, c, [name, itemId, amount, price]) => {
      const res = await insert('INSERT INTO `farming_sell` (`x`, `y`, `z`, `r`, `name`, `itemID`, `amount`, `price`) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
        ...pos4(p),
        r4(heading(p)),
        name.replace(/_/g, ' '),
        itemId,
        amount,
        price,
      ]);
      notify(p, 'green', 'Farmen', 'Das hast einen Händler angelegt!');
      await built(p, c, 'farmhaendler', res.insertId);
    },
  });

  /* ---------- CreateFuelstation.cs ---------- */
  dev('/createfuel', {
    right: R.createfuel,
    args: ['str'],
    usage: '[Name]',
    run: async (p, c, [name]) => {
      const res = await insert('INSERT INTO `fuelstation` (`x`, `y`, `z`, `fuelname`) VALUES (?, ?, ?, ?)', [...pos4(p), name]);
      notify(p, 'green', 'Tankstelle', 'Das hast eine Tankstelle angelegt!');
      await built(p, c, 'tankstelle', res.insertId);
    },
  });
  dev('/createpump', {
    right: R.createpump,
    args: ['int'],
    usage: '[Tankstellen-ID]',
    run: async (p, c, [stationId]) => {
      const res = await insert('INSERT INTO `fuelstation_fuelpumps` (`x`, `y`, `z`, `fuelstationID`) VALUES (?, ?, ?, ?)', [...pos4(p), stationId]);
      notify(p, 'green', 'Tankstelle', 'Das hast eine Tankstellen Säule angelegt!');
      await built(p, c, 'zapfsaeule', res.insertId);
    },
  });
  dev('/createoil', {
    right: R.createoil,
    args: [],
    usage: '',
    run: async (p, c) => {
      const res = await insert('INSERT INTO `oilstation` (`x`, `y`, `z`) VALUES (?, ?, ?)', [...pos4(p)]);
      notify(p, 'green', 'Pumpe', 'Du hast eine Ölpumpe hergestellt!');
      // Blip „Ölpumpe“ setzt jetzt fuel.reloadOilPump (wie beim Start auf dem Testserver); die Pumpe ist sofort nutzbar
      await built(p, c, 'oelpumpe', res.insertId);
    },
  });

  /* ---------- CreateHouse.cs ---------- */
  dev('/createstorage', {
    right: R.createstorage,
    args: [],
    usage: '',
    run: async (p, c) => {
      const res = await insert('INSERT INTO `storage` (`x`, `y`, `z`) VALUES (?, ?, ?)', [...pos5(p)]);
      notify(p, 'green', 'Lagerhalle', 'Lagerhalle angelegt!');
      // Blip „Lager NEU“ wie im Bestand (build-registry extraWorld), Lagerhalle sofort nutzbar (storage.reloadStorage)
      await built(p, c, 'lager', res.insertId);
    },
  });
  // /tphouse folgt mit dem HOUSE-System (braucht Var.house).

  /* ---------- CreateJob.cs ---------- */
  dev('/createjob', {
    right: R.createjob,
    args: ['str'],
    usage: '[Name]',
    run: async (p, c, [name]) => {
      const res = await insert('INSERT INTO `jobs` (`x`, `y`, `z`, `r`, `name`) VALUES (?, ?, ?, ?, ?)', [...pos4(p), r4(heading(p)), name]);
      notify(p, 'green', 'Jobs', 'Du hast den Job angelegt!');
      await built(p, c, 'job', res.insertId);
    },
  });
  dev('/addjobpoint', {
    right: R.addjobpoint,
    args: ['int'],
    usage: '[Job-ID]',
    run: async (p, c, [jobId]) => {
      const res = await insert('INSERT INTO `job_position` (`x`, `y`, `z`, `jobID`) VALUES (?, ?, ?, ?)', [...pos4(p), jobId]);
      notify(p, 'green', 'JobPoint', 'Du hast den JobPoint angelegt!');
      await built(p, c, 'jobpunkt', res.insertId);
    },
  });

  /* ---------- ChatEvent /addfishingspot, /addjobspot (Testserver; Bestand: Admin 7+ bzw. genau 7) ---------- */
  dev('/addfishingspot', {
    right: R.addfishingspot,
    args: [],
    usage: '',
    run: async (p, c) => {
      const res = await insert('INSERT INTO `fishing_position` (`x`, `y`, `z`) VALUES (?, ?, ?)', [...pos5(p)]);
      notify(p, 'green', 'Admin', 'Du hast einen Spot zum Fischen hinzugefügt!');
      await built(p, c, 'angelspot', res.insertId);
    },
  });
  dev('/addjobspot', {
    right: { exactLevel: 7 },
    desc: 'Müllmann-Jobspot an deiner Position anlegen (nur Rang 7)',
    args: [],
    usage: '',
    run: async (p, c) => {
      const res = await insert('INSERT INTO `job_position` (`x`, `y`, `z`, `jobID`) VALUES (?, ?, ?, 2)', [...pos5(p)]);
      notify(p, 'green', 'Admin', 'Du hast einen Spot für den Müllmann hinzugefügt!');
      await built(p, c, 'jobpunkt', res.insertId);
    },
  });

  /* ---------- CreateNavi.cs ---------- */
  dev('/createnavi', {
    right: R.createnavi,
    args: ['str', 'int'],
    usage: '[Name] [Typ]',
    run: async (p, c, [name, type]) => {
      const [x, y] = pos5(p);
      const res = await insert('INSERT INTO `navigation` (`name`, `x`, `y`, `type`) VALUES (?, ?, ?, ?)', [name.replace(/_/g, ' '), x, y, type]);
      notify(p, 'green', 'Navi', 'Angelegt!');
      await built(p, c, 'navi', res.insertId);
    },
  });

  /* ---------- CreatePed.cs ---------- */
  dev('/createped', {
    right: R.createped,
    args: ['str'],
    usage: '[Ped-Name]',
    run: async (p, c, [pedName]) => {
      const id = (await insert('INSERT INTO `ped` (`x`, `y`, `z`, `r`, `pedName`) VALUES (?, ?, ?, ?, ?)', [...pos4(p), r4(heading(p)), pedName])).insertId;
      saved(p, 'Ped', id);
      await built(p, c, 'ped', id);
    },
  });
  dev('/spawnped', {
    right: R.spawnped,
    args: ['str'],
    usage: '[Ped-Name]',
    run: (p, _c, [pedName]) => {
      deleteTestPed(p.id);
      testPeds.set(p.id, createWorldPed(GetHashKey(pedName), p.position, 0, 'Admin-Testped'));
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
    run: async (p, c, [name, place]) => {
      const description = (place ?? name).replace(/_/g, ' ');
      const res = await insert('INSERT INTO `shop` (`x`, `y`, `z`, `r`, `name`, `description`) VALUES (?, ?, ?, ?, ?, ?)', [...pos4(p), r4(heading(p)), name, description]);
      saved(p, 'Shop', res.insertId);
      await built(p, c, 'shop', res.insertId);
    },
  });

  /* ---------- CreateVehicleShop.cs ---------- */
  // /createdv – Ausstellungsfahrzeug aus dem Multi-Fahrzeug (/mveh) anlegen, in dem der Admin sitzt.
  // Bestand: player.Vehicle mit Data "mVeh", Modell aus "vehName", Position/Rotation.Z/Farben des Fahrzeugs.
  // Bestand: nur in der Datenbank, sichtbar erst nach Neustart. 13.12.2026: sofort – das Multi-Fahrzeug wird entfernt,
  // an seiner Stelle steht das Ausstellungsfahrzeug; der Admin wird 2,5 m zur linken Seite gestellt.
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
      const h = (GetEntityHeading(ent) * Math.PI) / 180;
      removeMultiVehicle(ent);
      p.position = { x: x - Math.cos(h) * 2.5, y: y - Math.sin(h) * 2.5, z };
      await built(p, c, 'ausstellung', res.insertId, {}, false);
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
    run: async (p, c, [name]) => {
      const res = await insert('INSERT INTO `vehicleshop` (`name`, `x`, `y`, `z`, `r`) VALUES (?, ?, ?, ?, ?)', [name.replace(/_/g, ' '), ...pos5(p), r5(heading(p))]);
      notify(p, 'green', 'Vehicle Shop', 'Du hast den Fahrzeughändler gesetzt!');
      await built(p, c, 'autohaus', res.insertId);
    },
  });
  dev('/cvsc', {
    right: R.cvsc,
    args: ['int'],
    usage: '[Autohaus-ID]',
    run: async (p, c, [shopId]) => {
      const v = p.position;
      if (!(await updateById(p, 'Vehicle Shop', 'UPDATE `vehicleshop` SET `camX` = ?, `camY` = ?, `camZ` = ? WHERE `id` = ?', [r5(v.x), r5(v.y), r5(v.z + 0.9), shopId]))) return;
      notify(p, 'green', 'Vehicle Shop', 'Du hast die Kamera gesetzt!');
      await applyLive(p, 'Autohaus camX', () => reloadDealer(db(), shopId));
      logAdmin(p, 'Bauen', `${rpLabel(c)} hat beim Fahrzeughändler ${shopId} die Kamera gesetzt.`, false, { after: pos5(p) });
    },
  });
  dev('/cvsv', {
    right: R.cvsv,
    args: ['int'],
    usage: '[Autohaus-ID]',
    run: async (p, c, [shopId]) => {
      if (!(await updateById(p, 'Vehicle Shop', 'UPDATE `vehicleshop` SET `vehX` = ?, `vehY` = ?, `vehZ` = ?, `vehR` = ? WHERE `id` = ?', [...pos5(p), r5(heading(p)), shopId]))) return;
      notify(p, 'green', 'Vehicle Shop', 'Du hast die Vehiclezone gesetzt!');
      await applyLive(p, 'Autohaus vehX', () => reloadDealer(db(), shopId));
      logAdmin(p, 'Bauen', `${rpLabel(c)} hat beim Fahrzeughändler ${shopId} die Fahrzeugzone gesetzt.`, false, { after: pos5(p) });
    },
  });
  dev('/cvsvs', {
    right: R.cvsvs,
    args: ['int'],
    usage: '[Autohaus-ID]',
    run: async (p, c, [shopId]) => {
      if (!(await updateById(p, 'Vehicle Shop', 'UPDATE `vehicleshop` SET `vehBuyX` = ?, `vehBuyY` = ?, `vehBuyZ` = ?, `vehBuyR` = ? WHERE `id` = ?', [...pos5(p), r5(heading(p)), shopId]))) return;
      notify(p, 'green', 'Vehicle Shop', 'Du hast die Kaufzone gesetzt!');
      await applyLive(p, 'Autohaus vehBuyX', () => reloadDealer(db(), shopId));
      logAdmin(p, 'Bauen', `${rpLabel(c)} hat beim Fahrzeughändler ${shopId} die Kaufzone gesetzt.`, false, { after: pos5(p) });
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
    run: async (p, c, [fid]) => {
      if (!(await fractionExists(fid))) return;
      if (!(await updateById(p, 'Fraktion', 'UPDATE `fraction` SET `storageX` = ?, `storageY` = ?, `storageZ` = ? WHERE `id` = ?', [...pos4(p), fid]))) return;
      notify(p, 'green', 'Fraktion', `Lager für Fraktion ${fid} gesetzt.`);
      const [x, y, z] = pos4(p);
      setFractionStoragePosition(fid, { x, y, z });
      logAdmin(p, 'Bauen', `${rpLabel(c)} hat das Lager der Fraktion ${fid} gesetzt.`, false, { after: [x, y, z] });
    },
  });
  dev('/sfi', {
    right: R.sfi,
    args: ['str', 'int'],
    usage: '[Name] [Fraktions-ID]',
    run: async (p, c, [name, fid]) => {
      if (!(await fractionExists(fid))) return;
      const id = (await insert('INSERT INTO `fraction_interaction` (`name`, `x`, `y`, `z`, `fractionID`) VALUES (?, ?, ?, ?, ?)', [name, ...pos4(p), fid])).insertId;
      saved(p, 'Fraktion', id);
      await built(p, c, 'fraktionspunkt', id);
    },
  });
  dev('/spawnhos', {
    right: R.spawnhos,
    args: ['bool'],
    usage: '[Versicherung true/false]',
    run: async (p, c, [insurance]) => {
      const id = (await insert('INSERT INTO `respawn_point` (`x`, `y`, `z`, `r`, `insurance`) VALUES (?, ?, ?, ?, ?)', [...pos4(p), r4(heading(p)), insurance ? 1 : 0])).insertId;
      saved(p, 'Respawn', id);
      await built(p, c, 'respawn', id);
    },
  });
  dev('/sfm', {
    right: R.sfm,
    args: ['int'],
    usage: '[Fraktions-ID]',
    run: async (p, c, [fid]) => {
      if (!(await fractionExists(fid))) return;
      saved(p, 'Fraktion', (await insert('INSERT INTO `fraction_bank` (`x`, `y`, `z`, `fractionID`) VALUES (?, ?, ?, ?)', [...pos4(p), fid])).insertId);
      // fraction_bank hat keine eigene ID (Schlüssel x/y/z/Fraktion) – nicht im Bau-Register, aber sofort wirksam
      await applyLive(p, '/sfm', () => loadFractionPoints(db()));
      logAdmin(p, 'Bauen', `${rpLabel(c)} hat eine Fraktionsbank für Fraktion ${fid} angelegt.`, false, { after: pos4(p) });
    },
  });
  dev('/sfe', {
    right: R.sfe,
    args: ['str', 'int', 'int'],
    usage: '[Name] [Fraktions-ID] [Interior-ID]',
    run: async (p, c, [name, fid, interiorId]) => {
      if (!(await fractionExists(fid))) return;
      const id = (await insert('INSERT INTO `fraction_enter` (`name`, `x`, `y`, `z`, `fractionID`, `interiorID`) VALUES (?, ?, ?, ?, ?, ?)', [name, ...pos4(p), fid, interiorId])).insertId;
      saved(p, 'Fraktion', id);
      await built(p, c, 'fraktionseingang', id);
    },
  });

  /* ---------- 13.12.2026 (Betreiberwunsch): /buildlist, /buildremove, /buildmove ---------- */
  // Gleiche Hürden wie die /create…-Befehle: Testserver und je Typ das Recht des zugehörigen Anlege-Befehls.
  const rights = R as Record<string, string>;
  const allowed = (p: IvPlayer, t: BuildType) => rights[t.right] !== undefined && can(p, rights[t.right]!);
  const allowedTypes = (p: IvPlayer) => BUILD_TYPES.filter((t) => allowed(p, t));
  const typeList = (p: IvPlayer) => allowedTypes(p).map((t) => t.key).join(', ');
  const nameOf = (t: BuildType, row: Row) => (t.nameCol && row[t.nameCol] != null && String(row[t.nameCol]) !== '' ? ` „${String(row[t.nameCol])}“` : '');
  // CMDS 14.12.2026: Register-Bedingung = erste Hürde der drei Befehle (Testserver + mindestens ein Bautyp erlaubt)
  const anyBuildType = (p: IvPlayer) => allowedTypes(p).length > 0;
  describeCommand('/buildlist', { group: 'Testserver', usage: '/buildlist [Typ] [Radius]', desc: 'Bauten in der Nähe mit IDs auflisten', testServerOnly: true, allow: anyBuildType });
  describeCommand('/buildremove', { group: 'Testserver', usage: '/buildremove <Typ> <ID>', desc: 'Bau entfernen (zweimal binnen 30 s bestätigen)', testServerOnly: true, allow: anyBuildType });
  describeCommand('/buildmove', { group: 'Testserver', usage: '/buildmove <Typ> <ID>', desc: 'Bau an deine Position versetzen', testServerOnly: true, allow: anyBuildType });

  // /buildlist [Typ] [Radius] – Bauten in der Nähe mit IDs (NativeUI-Liste)
  command('/buildlist', async ({ p, c, words }) => {
    if (!loadConfig().testServer || allowedTypes(p).length === 0) return;
    const syntax = () => notify(p, 'red', 'Syntax', `Benutzung: /buildlist [Typ] [Radius 1–${MAX_LIST_RADIUS}, Standard ${LIST_RADIUS}]. Typen: ${typeList(p)}`);
    let types = allowedTypes(p);
    let radiusArg = words[1];
    if (words[1] !== undefined && tryInt(words[1]) === null) {
      const t = buildType(words[1]);
      if (!t || !allowed(p, t)) return syntax();
      types = [t];
      radiusArg = words[2];
    }
    const radius = radiusArg === undefined ? LIST_RADIUS : tryInt(radiusArg);
    if (radius === null || radius < 1 || radius > MAX_LIST_RADIUS) return syntax();
    const q = db();
    const center = p.position;
    const found: BuildEntry[] = [];
    for (const t of types) found.push(...(await listNear(q, t, center, radius)));
    found.sort((a, b) => a.distance - b.distance);
    p.triggerEvent('window_show', 'NativeUI', JSON.stringify(buildListMenu(found.slice(0, MAX_LIST_ENTRIES), found.length, radius)));
    logAdmin(p, 'Bauen', `${rpLabel(c)} hat /buildlist ${types.length === 1 ? types[0]!.key : 'alle'} (${radius} m) aufgerufen: ${found.length} Treffer.`);
  });

  // /buildremove [Typ] [ID] – Prüfung auf Abhängigkeiten, Löschen erst beim zweiten gleichen Aufruf binnen 30 s
  command('/buildremove', async ({ p, c, words }) => {
    if (!loadConfig().testServer || allowedTypes(p).length === 0) return;
    const t = buildType(words[1]);
    const id = tryInt(words[2]);
    if (!t || !allowed(p, t) || id === null) return notify(p, 'red', 'Syntax', `Benutzung: /buildremove [Typ] [ID]. Typen: ${typeList(p)}`);
    const q = db();
    const row = await fetchBuildRow(q, t, id);
    if (!row) {
      dropPendingRemoval(c.accountId);
      return notify(p, 'red', 'Bauen', `${t.label} ${id} nicht gefunden.`);
    }
    const blockers = (await t.blockers?.(q, id, row)) ?? [];
    if (blockers.length > 0) {
      dropPendingRemoval(c.accountId);
      logAdmin(p, 'Bauen', `${rpLabel(c)} wollte ${t.label} ${id} löschen – verweigert: ${blockers.join('; ')}.`);
      return notify(p, 'red', 'Bauen', `${t.label} ${id} wird nicht gelöscht: ${blockers.join('; ')}.`, 15);
    }
    if (!confirmRemoval(c.accountId, t.key, id)) {
      return notify(p, 'yellow', 'Bauen', `${t.label} ${id}${nameOf(t, row)} wirklich löschen? Zum Bestätigen innerhalb von ${CONFIRM_MS / 1000} s erneut /buildremove ${t.key} ${id} eingeben.`, 15);
    }
    // Tabellen-/Spaltenname nur aus dem Register; die vollständige Zeile steht als Sicherung im Admin-Log (before)
    const res = await q.execute(`DELETE FROM \`${t.table}\` WHERE \`${t.idCol}\` = ? LIMIT 1`, [id]);
    if (res.affectedRows === 0) return notify(p, 'red', 'Bauen', `${t.label} ${id} nicht gefunden.`);
    clearExtras(t, id);
    await applyLive(p, `Löschen ${t.label} ${id}`, () => t.apply(q, id, row));
    notify(p, 'green', 'Bauen', `${t.label} ${id} gelöscht.`);
    logAdmin(p, 'Bauen', `${rpLabel(c)} hat ${t.label} ${id}${nameOf(t, row)} gelöscht.`, true, { before: row });
  });

  // /buildmove [Typ] [ID] – an die eigene Position (und Blickrichtung, falls der Typ eine hat) setzen
  command('/buildmove', async ({ p, c, words }) => {
    if (!loadConfig().testServer || allowedTypes(p).length === 0) return;
    const t = buildType(words[1]);
    const id = tryInt(words[2]);
    if (!t || !allowed(p, t) || id === null) return notify(p, 'red', 'Syntax', `Benutzung: /buildmove [Typ] [ID]. Typen: ${typeList(p)}`);
    const q = db();
    const before = await fetchBuildRow(q, t, id);
    if (!before) return notify(p, 'red', 'Bauen', `${t.label} ${id} nicht gefunden.`);
    const round = t.digits === 5 ? r5 : r4;
    const v = p.position;
    const sets = [`\`${t.x}\` = ?`, `\`${t.y}\` = ?`];
    const params: number[] = [round(v.x), round(v.y)];
    if (t.z) {
      sets.push(`\`${t.z}\` = ?`);
      params.push(round(v.z + (t.zOffset ?? 0)));
    }
    if (t.r) {
      sets.push(`\`${t.r}\` = ?`);
      params.push(round(heading(p)));
    }
    const res = await q.execute(`UPDATE \`${t.table}\` SET ${sets.join(', ')} WHERE \`${t.idCol}\` = ? LIMIT 1`, [...params, id]);
    if (res.affectedRows === 0) return notify(p, 'red', 'Bauen', `${t.label} ${id} nicht gefunden.`);
    const after = await fetchBuildRow(q, t, id);
    const hadExtras = hasExtras(t, id);
    await applyLive(p, `Verschieben ${t.label} ${id}`, async () => {
      await t.apply(q, id, after ?? before);
      if (hadExtras) placeExtras(t, id, v, after ?? before);
    });
    notify(p, 'green', 'Bauen', `${t.label} ${id} an deine Position gesetzt.`);
    logAdmin(p, 'Bauen', `${rpLabel(c)} hat ${t.label} ${id}${nameOf(t, before)} verschoben.`, true, { before, after: after ?? null });
  });
}

/** Für Tests */
export const _internal = { parseArg };
