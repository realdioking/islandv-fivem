import type { Character } from '../../character/character';
import { rpLabel, rpName } from '../../character/lookup';
import { loadConfig } from '../../core/config';
import { db } from '../../core/db';
import { trackEntity } from '../../core/entity-registry';
import { emitAll } from '../../core/events';
import { createLogger } from '../../core/logger';
import { notify } from '../../core/notify';
import { adminLevel } from '../../core/permissions';
import { players, type IvPlayer } from '../../core/player';
import { allDealers, refreshDealerOffers } from '../../vehicles/dealer';
import { spawnType } from '../../vehicles/model-type';
import { allVehicles, despawnAndForget, indexEntity, vehicleByEntity, vehicleById, type IvVehicle } from '../../vehicles/vehicle';
import { logAdmin } from '../log';
import { command, tryInt, tryNum } from '../../chat/registry';
import { AdminVehicle, adminStillPresent, seatDriverLater, spawnAdminVehicle, vehicleTypeOf } from './admin-vehicle';
import { can, defineRights } from '../../core/rights';
import { round2 as r2 } from '../../../shared/math';
import { FV_MAX, insertFractionVehicles } from '../fraction-vehicles';

const R = defineRights('Fahrzeuge', {
  aveh: { label: '/aveh – Admin-Oppressor an/aus', minRank: 1 },
  veh: { label: '/veh – eigenes Admin-Fahrzeug erzeugen', minRank: 3 },
  fixveh: { label: '/fixveh – Fahrzeuge reparieren', minRank: 3 },
  getveh: { label: '/getveh – Fahrzeug zu sich holen', minRank: 3 },
  gotoveh: { label: '/gotoveh – zu einem Fahrzeug teleportieren', minRank: 3 },
  mveh: { label: '/mveh – Multi-Fahrzeug (ohne Datenbank) erzeugen', minRank: 5 },
  dvm: { label: '/dvm – alle Multi-Fahrzeuge entfernen', minRank: 5 },
  dv: { label: '/dv – Fahrzeug einparken/entfernen', minRank: 3 },
  dvr: { label: '/dvr – Fahrzeuge im Umkreis einparken/entfernen', minRank: 3 },
  sfv: { label: '/sfv – Fraktionsfahrzeuge anlegen', minRank: 6 },
  mod: { label: '/mod – Tuningteil testweise setzen (Testserver)', minRank: 7 },
});

/**
 * ADM-01 / PLY-07 – Fahrzeug-Teambefehle aus ChatEvent.chat_send ("TEAM COMMANDS"/"TESTING"):
 * /aveh, /veh, /fixveh, /getveh, /gotoveh, /mveh, /dvm, /dv, /dvr, /sfv, /refreshveh, /mod.
 *
 * Abweichungen vom Bestand (mit Grund):
 * - /dv ohne ID hatte KEINE Rechteprüfung: jeder Spieler (auch als Beifahrer in fremden Autos) konnte damit jedes
 *   registrierte Fahrzeug in die Garage schicken. Jetzt wie /dv ID ab Level 3 (Sicherheit).
 * - /aveh: Der Bestand legte das Fahrzeug unter −10000·charID ab, gab ihm aber die ID −charID (dieselbe wie /veh) – /dv,
 *   /fixveh usw. fanden dann das /veh-Fahrzeug bzw. nichts. Hier tragen beide ihre eigene ID (−10000·charID bzw. −charID).
 * - /fixveh: Reparatur über IvVehicle.fix() + veh_fix (Muster vehicle-items.ts), damit die Schadenszustände (State Bags)
 *   mit zurückgesetzt werden – RAGE-Repair() setzte nur das Modell zurück, beim nächsten Streamen kamen alte Schäden wieder.
 * - /getveh, /gotoveh: nur Fahrzeuge mit ID (Register). Der Bestand las GetData<int>("vehicleID") auch bei Fahrzeugen ohne
 *   ID (Ergebnis 0) – „/getveh 0“ holte alle Job-/Multi-Fahrzeuge. /getveh speichert die neue Position (saveVehiclePos)
 *   nach 500 ms, damit der Server die gesetzte Position bereits kennt.
 * - /dv, /dvr: SQL parametrisiert; Admin-Fahrzeuge (negative ID) schreiben nichts in die Datenbank (Bestand: UPDATE ohne Treffer).
 * - /dvr: Radius wird mit Punkt oder Komma angenommen (Bestand: Replace('.', ',') – je nach Serverkultur falsch geparst).
 * - /sfv: Einfügen in einer Transaktion und höchstens 100 Fahrzeuge je Aufruf (Bestand unbegrenzt – ein Tippfehler in
 *   der Anzahl hätte den Server mit Millionen INSERTs blockiert). Mehr als 100 → wie ein Eingabefehler still verworfen.
 * - /refreshveh: das neue Angebot wird nach der Rotation sofort geladen (Bestand: fest 10 s später, weil die Rotation
 *   nicht abgewartet wurde).
 * - /mod: RAGE SetMod → State Bag `mods` (Client wendet Tuning darüber an); wie im Bestand nicht gespeichert.
 * - /mveh, /veh: Fahrzeugart für FiveM aus `vehicles` bzw. Modellname (admin-vehicle.ts).
 */
const log = createLogger('admin-vehicles');
const AVEH_MODEL = 'Oppressor2';
/** Bestand: Var.vehicles-Schlüssel −10000·charID (/aveh) bzw. −charID (/veh) */
const avehId = (c: Character) => -10000 * c.characterId;
const vehId = (c: Character) => -1 * c.characterId;
/** Bestand: vehicle.SetData("mVeh", true) – Multi-Fahrzeuge ohne Datenbankeintrag */
const multiVehicles = new Map<number, string>();
/** Modellname eines Multi-Fahrzeugs (Bestand: GetData<String>("vehName"), z. B. für /createdv) */
export const multiVehicleModel = (entity: number) => multiVehicles.get(entity);
const SFV_MAX = FV_MAX;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

const pedVehicle = (p: IvPlayer) => GetVehiclePedIsIn(p.ped, false);

/**
 * 13.12.2026 – /aveh und /veh warten auf die DB (Fahrzeugart). Ein zweiter Aufruf während dieser Zeit (Doppelklick, Makro)
 * erzeugte ein zweites Entity unter derselben ID; das erste blieb verwaist. Je Charakter läuft deshalb höchstens ein
 * Admin-Fahrzeug-Vorgang gleichzeitig; weitere Aufrufe werden bis zum Ende still verworfen.
 */
const adminVehicleBusy = new Set<number>();
async function exclusiveAdminVehicle(c: Character, fn: () => Promise<void>): Promise<void> {
  if (adminVehicleBusy.has(c.characterId)) return;
  adminVehicleBusy.add(c.characterId);
  try {
    await fn();
  } finally {
    adminVehicleBusy.delete(c.characterId);
  }
}

/** Einparken wie /dv und /dvr: inGarage = 1, Motor aus, km/Tank sichern, Fahrzeug weg (Leitstelle über onVehicleRemoved) */
export async function parkVehicle(v: IvVehicle): Promise<void> {
  despawnAndForget(v);
  if (v.id > 0) {
    await db().execute('UPDATE `character_vehicles` SET `inGarage` = 1, `engine` = 0, `km` = ?, `fuel` = ? WHERE `id` = ?', [r3(v.km), r2(v.fuel), v.id]);
  }
}

export function registerVehicleCommands(): void {
  // /aveh – Oppressor Mk II an/aus (Level 1+)
  command('/aveh', async ({ p, c }) => {
    if (!can(p, R.aveh)) return;
    await exclusiveAdminVehicle(c, async () => {
      const existing = vehicleById(avehId(c));
      if (existing) {
        despawnAndForget(existing);
        logAdmin(p, 'Fahrzeug', `${rpLabel(c)} hat das AVEH entfernt!`, true);
        return;
      }
      logAdmin(p, 'Fahrzeug', `${rpLabel(c)} hat das AVEH gespawnt!`, true);
      await spawnAdminVehicle(p, c, avehId(c), AVEH_MODEL, 150, 150);
    });
  });

  // /veh MODELL (Level 3+) – eigenes Admin-Fahrzeug erzeugen bzw. Modell tauschen
  command('/veh', async ({ p, c, check }) => {
    if (check.length < 2) return;
    if (!can(p, R.veh)) return;
    const model = check[1]!;
    await exclusiveAdminVehicle(c, () => spawnOrSwapVeh(p, c, model));
  });

  async function spawnOrSwapVeh(p: IvPlayer, c: Character, model: string): Promise<void> {
    const v = vehicleById(vehId(c));
    if (v instanceof AdminVehicle) {
      // 13.12.2026: Fahrzeugart VOR dem Despawn lesen und danach erneut prüfen – sonst stand das Fahrzeug während der
      // DB-Abfrage ohne Entity im Register bzw. wurde zwischenzeitlich (/dv, Verlassen) entfernt und hier neu erzeugt.
      const vehicleType = await vehicleTypeOf(model);
      if (vehicleById(vehId(c)) !== v || !adminStillPresent(p, c)) return;
      v.primaryColor = 0;
      v.secondaryColor = 0;
      v.despawn();
      const pos = p.position;
      v.x = pos.x;
      v.y = pos.y;
      v.z = pos.z;
      v.r = p.heading;
      v.modelName = model;
      v.vehicleType = vehicleType;
      v.defect = false;
      v.fix(); // health 1000; neues Fahrzeug ohne Schäden
      v.engine = true;
      v.fuel = 100;
      v.hasNeon = true;
      v.hasNeonActive = true;
      v.neon = [255, 0, 0];
      v.trunkOpen = false; // SetData("Trunk", false)
      if (v.spawn()) {
        indexEntity(v);
        seatDriverLater(p, v.entity);
      } else despawnAndForget(v); // ungültiges Modell: keinen Registereintrag ohne Fahrzeug zurücklassen
      logAdmin(p, 'Fahrzeug', `${rpLabel(c)} hat das das Fahrzeug: ${model} gespawnt!`, true);
      return;
    }
    logAdmin(p, 'Fahrzeug', `${rpLabel(c)} hat das Fahrzeug: ${model} gespawnt!`, true);
    await spawnAdminVehicle(p, c, vehId(c), model, 0, 0);
  }

  // /fixveh (Level 3+) – im Fahrzeug: dieses inkl. Tank; zu Fuß: alle Fahrzeuge in 3 m
  command('/fixveh', ({ p, c }) => {
    if (!can(p, R.fixveh)) return;
    const ent = pedVehicle(p);
    if (ent !== 0) {
      const v = vehicleByEntity(ent);
      if (!v) return;
      v.fuel = v.maxFuel;
      v.fix();
      emitAll('veh_fix', NetworkGetNetworkIdFromEntity(v.entity));
      notify(p, 'green', 'Repariert', 'Das Fahrzeug wurde repariert!');
      logAdmin(p, 'Fahrzeug', `${rpLabel(c)} hat das Fahrzeug mit der ID ${v.id} repariert!`, true);
      return;
    }
    for (const v of [...allVehicles()]) {
      if (!v.exists() || p.distanceTo(v.position()) > 3) continue;
      v.fix();
      emitAll('veh_fix', NetworkGetNetworkIdFromEntity(v.entity));
      notify(p, 'green', 'Repariert', 'Das Fahrzeug wurde repariert!');
      logAdmin(p, 'Fahrzeug', `${rpLabel(c)} hat das Fahrzeug mit der ID ${v.id} repariert!`, true);
    }
  });

  // /getveh ID (Level 3+) – Fahrzeug zu sich holen
  command('/getveh', ({ p, c, check }) => {
    if (check.length < 2) return;
    const id = tryInt(check[1]);
    if (id === null) return;
    if (!can(p, R.getveh)) return;
    if (id < 0) return;
    const v = vehicleById(id);
    if (!v || !v.exists()) return;
    const pos = p.position;
    // Insassen werden mitversetzt – für das Anti-Cheat kein Teleport
    for (const o of players.all()) if (GetVehiclePedIsIn(o.ped, false) === v.entity) o.markServerMove();
    SetEntityCoords(v.entity, pos.x, pos.y, pos.z, false, false, false, false);
    SetEntityHeading(v.entity, p.heading);
    notify(p, 'yellow', 'Admin', `Du hast das Fahrzeug mit der ID ${id} zu dir teleportiert!`);
    logAdmin(p, 'Fahrzeug', `${rpLabel(c)} hat das Fahrzeug mit der ID ${id} zu sich teleportiert!`, true);
    // saveVehiclePos: Position (ohne lastUsed) und Schäden
    setTimeout(() => {
      if (vehicleById(id) !== v || !v.exists()) return;
      void Promise.all([v.savePosition(false), v.saveSync()]).catch((e) => log.error(`Fahrzeug ${id} speichern`, e));
    }, 500);
  });

  // /gotoveh ID (Level 3+) – zum Fahrzeug teleportieren
  command('/gotoveh', ({ p, c, check }) => {
    if (check.length < 2) return;
    const id = tryInt(check[1]);
    if (id === null) return;
    if (!can(p, R.gotoveh)) return;
    const v = vehicleById(id);
    if (!v || !v.exists()) return;
    p.position = v.position();
    p.heading = GetEntityHeading(v.entity);
    const text = `${rpLabel(c)} hat sich zu dem Fahrzeug mit der ID ${id} teleportiert!`;
    notify(p, 'yellow', 'Admin', text);
    logAdmin(p, 'Fahrzeug', text, true);
  });

  // /mveh MODELL (Level 5+) – Multi-Fahrzeug ohne Datenbank
  command('/mveh', async ({ p, c, check }) => {
    if (check.length < 2) return;
    if (!can(p, R.mveh)) return;
    const model = check[1]!;
    const pos = p.position;
    const ent = trackEntity(CreateVehicleServerSetter(GetHashKey(model), spawnType(model, await vehicleTypeOf(model)), pos.x, pos.y, pos.z, p.heading), 'vehicle', 'Admin-Fahrzeuge');
    if (!ent || !DoesEntityExist(ent)) return;
    SetVehicleColours(ent, 0, 0);
    SetVehicleDoorsLocked(ent, 1); // Locked = false
    SetVehicleNumberPlateText(ent, 'MAVEH');
    const st = Entity(ent).state;
    st.set('engine', true, true); // EngineStatus = true
    multiVehicles.set(ent, model); // SetData("mVeh", true), SetData("vehName", model)
    logAdmin(p, 'Fahrzeug', `${rpLabel(c)} hat ein Multi Fahrzeug: ${model} gespawnt!`, true);
  });

  // /dvm (Level 5+) – alle Multi-Fahrzeuge entfernen
  command('/dvm', ({ p, c }) => {
    if (!can(p, R.dvm)) return;
    for (const ent of [...multiVehicles.keys()]) {
      multiVehicles.delete(ent);
      if (!DoesEntityExist(ent)) continue;
      DeleteEntity(ent);
      logAdmin(p, 'Fahrzeug', `${rpLabel(c)} hat alle Multi Fahrzeuge eingeparkt!`, true);
    }
  });

  // /dv [ID] (Level 3+) – einparken; negative ID: Admin-Fahrzeug nur entfernen
  command('/dv', async ({ p, c, check }) => {
    if (check.length === 1) {
      if (!can(p, R.dv)) return; // Bestand: ohne Prüfung (siehe Kopf)
      const ent = pedVehicle(p);
      if (ent === 0) return;
      const v = vehicleByEntity(ent);
      if (!v) return;
      await parkVehicle(v);
      notify(p, 'yellow', 'Einparken', `Das Fahrzeug mit der ID ${v.id} wurde eingeparkt!`);
      logAdmin(p, 'Fahrzeug', `${rpLabel(c)} hat das Fahrzeug mit der ID ${v.id} eingeparkt!`, true);
      return;
    }
    if (check.length !== 2) return;
    const id = tryInt(check[1]);
    if (id === null) return;
    if (!can(p, R.dv)) return;
    const v = vehicleById(id);
    if (!v) return;
    if (id >= 0) {
      await parkVehicle(v);
      notify(p, 'yellow', 'Einparken', `Das Fahrzeug mit der ID ${id} wurde eingeparkt!`);
      logAdmin(p, 'Fahrzeug', `${rpLabel(c)} hat das Fahrzeug mit der ID ${id} eingeparkt!`, true);
    } else {
      despawnAndForget(v);
      notify(p, 'yellow', 'Einparken', `Das Fahrzeug mit der ID ${id} wurde eingeparkt!`);
    }
  });

  // /dvr RADIUS (Level 3+) – alle Fahrzeuge im Umkreis einparken bzw. löschen
  command('/dvr', async ({ p, c, check }) => {
    if (!can(p, R.dvr)) return;
    if (check.length !== 2) {
      notify(p, 'red', 'Syntax', 'Nutze: /dvr [Radius]');
      return;
    }
    const radius = tryNum(check[1]);
    if (radius === null) {
      notify(p, 'red', 'Fehler', 'Ungültiger Radius!');
      return;
    }
    const pos = p.position;
    let count = 0;
    for (const ent of (GetAllVehicles() as number[]).slice()) {
      if (!DoesEntityExist(ent)) continue;
      const [x = 0, y = 0, z = 0] = GetEntityCoords(ent);
      if (Math.hypot(pos.x - x, pos.y - y, pos.z - z) > radius) continue;
      const v = vehicleByEntity(ent);
      if (v) await parkVehicle(v);
      else {
        // temporäres Fahrzeug ohne Datenbank-ID
        multiVehicles.delete(ent);
        DeleteEntity(ent);
      }
      count++;
    }
    notify(p, 'yellow', 'Radius Einparken', `${count} Fahrzeuge im Umkreis von ${radius}m eingeparkt!`);
    logAdmin(p, 'Fahrzeug', `${rpName(c)} hat ${count} Fahrzeuge im Radius ${radius} eingeparkt.`, true);
  });

  // /sfv FRAKTION GARAGE FAHRZEUGTYP ANZAHL PRIMÄR SEKUNDÄR (Level 6+) – Fraktionsfahrzeuge anlegen
  command('/sfv', async ({ p, c, check }) => {
    if (!can(p, R.sfv)) return;
    const [fractionId, garageId, vehicleId, amount, primary, secondary] = [1, 2, 3, 4, 5, 6].map((i) => tryInt(check[i]));
    if (fractionId == null || garageId == null || vehicleId == null || amount == null || primary == null || secondary == null) return; // Int32.Parse → catch → return
    if (amount > SFV_MAX) return;
    notify(p, 'SkyBlue', 'Fraktion', 'Fahrzeug hinzugefügt!', 15);
    // gleiche Einfügung wie das Panel /fraktionsfahrzeuge (admin/fraction-vehicles.ts)
    if (amount > 0) await db().transaction((tx) => insertFractionVehicles(tx, { vehicleId, primary, secondary, garageId, fractionId }, amount));
    logAdmin(p, 'Fahrzeuge', `${rpLabel(c)} hat Fahrzeuge in eine Fraktion gesetzt. FraktionsID: ${fractionId} Garage: ${garageId} FahrzeugID: ${vehicleId} Anzahl: ${amount}`, true);
  });

  // /refreshveh (nur Level 7 – Bestand: ==) – Autohaus-Rotation
  command('/refreshveh', async ({ p, c }) => {
    if (adminLevel(p) !== 7) return;
    for (const d of [...allDealers()]) {
      try {
        await refreshDealerOffers(db(), d);
      } catch (e) {
        log.error(`Fehler beim Laden der Fahrzeuge für Vehicleshop ID ${d.id}`, e);
      }
    }
    notify(p, 'purple', 'Rotation', `${p.accountName ?? ''} hat die Rotation der Fahrzeuge durchgeführt!`);
    logAdmin(p, 'Rotation', `${rpLabel(c)} hat die Rotation der Fahrzeuge ausgeführt!`, true);
  });

  // /mod TYP WERT (nur Testserver, Level 7+) – Tuningteil am aktuellen Fahrzeug setzen (nicht gespeichert)
  command('/mod', ({ p, check }) => {
    if (!loadConfig().testServer) return;
    if (check.length < 3) return;
    if (!can(p, R.mod)) return;
    const ent = pedVehicle(p);
    if (ent === 0) return;
    const type = tryInt(check[1]);
    const value = tryInt(check[2]);
    if (type === null || value === null) return;
    const st = Entity(ent).state;
    const mods = new Map<number, number>(Array.isArray(st.mods) ? (st.mods as [number, number][]) : []);
    mods.set(type, value);
    st.set('mods', [...mods], true);
  });
}

/** 13.12.2026 (/createdv ohne Neustart): Multi-Fahrzeug entfernen, nachdem es als Ausstellungsfahrzeug gespeichert wurde */
export function removeMultiVehicle(entity: number): void {
  multiVehicles.delete(entity);
  if (DoesEntityExist(entity)) DeleteEntity(entity);
}

/** Für Tests */
export function clearMultiVehicles(): void {
  multiVehicles.clear();
}
