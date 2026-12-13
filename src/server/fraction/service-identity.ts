import { characters, type Character } from '../character/character';
import { db, type Queryable } from '../core/db';
import { createLogger } from '../core/logger';

/**
 * Dienstidentität eines Staatsbeamten: Dienstnummer und Sondereinheits-Codename (SWAT/HRT/Secret Service/SF).
 * Betreiberwunsch 13.12.2026: „bei kick oder frakwechsel egal wie sollen auch die dienstnummern und codenamen wieder
 * frei gemacht werden.“
 *
 * Festlegungen:
 * - EIN Weg zum Freigeben: releaseServiceIdentity(). Aufgerufen von jedem Verlassen der Fraktion – Laptop-Kündigung
 *   aller Fraktions-Apps (laptop/lspd.ts, laptop/staff.ts, laptop/state-app.ts, laptop/darknet.ts; online wie
 *   offline), Fraktionswechsel per /sf (admin/commands/rights.ts) und – nur falls Altlasten vorhanden sind – beim
 *   Beitritt (laptop/invites.ts). Suspendierung gibt nichts frei (Betreiber).
 * - Geleert werden `dienstnummer` und alle vier Codename-Spalten (Spalten NOT NULL → ''), in der DB und – falls der
 *   Charakter online ist – im Speicher. Seit V062 (13.12.2026, Betreiberwunsch Special Units) zusätzlich die Unit-Rollen:
 *   Commander (`unit_commander`) und die vier Chief-Felder (vorher setzte nur die Laptop-Kündigung sie zurück – nach
 *   /sf blieb z. B. ein swatchief in der neuen Fraktion stehen und öffnete die Special-Units-App). Eine freigegebene Dienstnummer wird in log_service_number protokolliert
 *   (Weg = source, z. B. 'leave'); Codenamen passen nicht in die VARCHAR(4)-Spalten des Protokolls und gehen ins
 *   Serverlog.
 * - Mit `q` läuft die Freigabe in der Transaktion des Aufrufers (Kündigung: Freigabe + Zurücksetzen atomar), sonst in
 *   einer eigenen. `expectFraction`: nur freigeben, wenn der Charakter in der DB noch in dieser Fraktion ist (Offline-
 *   Kündigung; verhindert, dass ein inzwischen woanders Eingetretener seine neue Nummer verliert).
 *
 * Codename-Anzeige: Gültig ist nur der Codename der EIGENEN Fraktion (Bestand GetCharacterDisplayName/PersonalID:
 * 2 → swatcn, 3 → hrtcn, 6 → secrservcn, 7 → sfcn). fractionCodename() ist die gemeinsame Quelle aller Anzeigen
 * (Funk-HUD, Notrufe, Leitstelle, Akten, Einsätze, Streifen).
 */
const log = createLogger('service-identity');

export type CodenameField = 'swatcn' | 'hrtcn' | 'sfcn' | 'secrservcn';
export const CODENAME_FIELDS: readonly CodenameField[] = ['swatcn', 'hrtcn', 'sfcn', 'secrservcn'];
/** Fraktion → Codename-Spalte der Sondereinheit */
export const CODENAME_FIELD_BY_FRACTION: Readonly<Record<number, CodenameField>> = { 2: 'swatcn', 3: 'hrtcn', 6: 'secrservcn', 7: 'sfcn' };
/** Einheitsbezeichnung im Spezialdienst ohne vergebenen Codename */
export const SPECIAL_UNIT_TITLE: Readonly<Record<number, string>> = { 2: 'SWAT Officer', 3: 'HRT Agent', 6: 'Secret Service Beamter', 7: 'Special Forces Soldat' };

type CodenameSource = Pick<Character, 'fractionId' | CodenameField>;
type RowLike = { fractionID?: unknown } & Partial<Record<CodenameField, unknown>>;

/** Codename der eigenen Fraktion oder '' */
export function fractionCodename(c: CodenameSource): string {
  const field = CODENAME_FIELD_BY_FRACTION[c.fractionId];
  return field ? String(c[field] ?? '').trim() : '';
}
/** Wie fractionCodename, aber aus einer DB-Zeile (fractionID + Codename-Spalten) */
export function fractionCodenameFromRow(r: RowLike): string {
  const field = CODENAME_FIELD_BY_FRACTION[Number(r.fractionID ?? 0) || 0];
  const v = field ? r[field] : undefined;
  return v === null || v === undefined ? '' : String(v).trim();
}

export interface ServiceIdentityActor {
  characterId: number;
  name: string;
}
/** Ausführender aus einem Charakter */
export const actorOf = (c: Pick<Character, 'characterId' | 'firstname' | 'lastname'>): ServiceIdentityActor => ({ characterId: c.characterId, name: `${c.firstname} ${c.lastname}` });

export interface ReleaseTarget {
  characterId: number;
  /** Fraktion, die verlassen wird (für das Protokoll) */
  fractionId: number;
  /** nur freigeben, wenn `fractionID` in der DB noch diesen Wert hat */
  expectFraction?: number;
}
export interface ReleasedIdentity {
  /** freigegebene Dienstnummer ('' = keine) */
  dienstnummer: string;
  /** freigegebene Codenamen */
  codenames: string[];
  /** freigegebene Unit-Rollen (z. B. 'swatchief', 'commander') */
  roles: string[];
}

const EMPTY: ReleasedIdentity = { dienstnummer: '', codenames: [], roles: [] };
const CHIEF_FIELDS = ['swatchief', 'hrtchief', 'sfchief', 'secrservchief'] as const;
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));

/** Online-Charakter zur Charakter-ID (characters ist nach Account geschlüsselt) */
const onlineByCharacterId = (characterId: number): Character | undefined => {
  for (const c of characters.values()) if (c.characterId === characterId) return c;
  return undefined;
};

/** Hat der Online-Charakter noch Dienstnummer oder Codename? (spart die Abfrage, wo nichts freizugeben ist) */
export const holdsServiceIdentity = (c: Pick<Character, 'dienstnummer' | CodenameField | 'unitCommander' | (typeof CHIEF_FIELDS)[number]>): boolean =>
  c.dienstnummer !== '' || CODENAME_FIELDS.some((f) => c[f] !== '') || c.unitCommander || CHIEF_FIELDS.some((f) => c[f]);

/** null: Charakter nicht vorhanden bzw. (mit `expectFraction`) nicht mehr in der Fraktion */
async function releaseIn(q: Queryable, target: ReleaseTarget, actor: ServiceIdentityActor, source: string): Promise<ReleasedIdentity | null> {
  const cond = target.expectFraction !== undefined ? ' AND `fractionID` = ?' : '';
  const params = target.expectFraction !== undefined ? [target.characterId, target.expectFraction] : [target.characterId];
  const [r] = await q.query(
    `SELECT \`firstname\`, \`lastname\`, \`dienstnummer\`, \`swatcn\`, \`hrtcn\`, \`sfcn\`, \`secrservcn\`, \`swatchief\`, \`hrtchief\`, \`sfchief\`, \`secrservchief\`, \`unit_commander\` FROM \`characters\` WHERE \`id\` = ?${cond} LIMIT 1 FOR UPDATE`,
    params,
  );
  if (!r) return null;
  const dienstnummer = str(r.dienstnummer);
  const codenames = CODENAME_FIELDS.map((f) => str(r[f])).filter((v) => v !== '');
  const on = (v: unknown) => v === true || Number(v) === 1;
  const roles = [...CHIEF_FIELDS.filter((f) => on(r[f])), ...(on(r.unit_commander) ? ['commander'] : [])];
  if (dienstnummer === '' && codenames.length === 0 && roles.length === 0) return EMPTY;
  await q.execute(
    "UPDATE `characters` SET `dienstnummer` = '', `swatcn` = '', `hrtcn` = '', `sfcn` = '', `secrservcn` = '', `swatchief` = 0, `hrtchief` = 0, `sfchief` = 0, `secrservchief` = 0, `unit_commander` = 0 WHERE `id` = ?",
    [target.characterId],
  );
  const name = `${str(r.firstname)} ${str(r.lastname)}`.trim();
  if (dienstnummer !== '') {
    await q.execute(
      'INSERT INTO `log_service_number` (`fraction_id`, `target_character_id`, `target_name`, `old_value`, `new_value`, `actor_character_id`, `actor_name`, `source`) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [target.fractionId, target.characterId, name.slice(0, 64), dienstnummer, '', actor.characterId, actor.name.slice(0, 64), source.slice(0, 16)],
    );
  }
  log.info(
    `Fraktion ${target.fractionId}: ${actor.name} (${actor.characterId}) gibt Dienstidentität von ${name} (${target.characterId}) frei – Dienstnummer „${dienstnummer || '–'}“, Codename „${codenames.join(', ') || '–'}“, Unit-Rollen „${roles.join(', ') || '–'}“ (${source})`,
  );
  return { dienstnummer, codenames, roles };
}

/**
 * Dienstnummer und Codenamen eines Charakters freigeben (DB + Online-Speicher, Protokoll). Gibt zurück, was frei wurde.
 * Der Online-Charakter wird immer geleert (auch wenn die DB schon leer war), damit Speicher und DB übereinstimmen –
 * außer mit `expectFraction`, wenn die DB-Zeile nicht (mehr) in dieser Fraktion ist.
 */
export async function releaseServiceIdentity(target: ReleaseTarget, actor: ServiceIdentityActor, source: string, q?: Queryable): Promise<ReleasedIdentity> {
  const run = (tx: Queryable) => releaseIn(tx, target, actor, source);
  const result = q ? await run(q) : await db().transaction(run);
  // Mit expectFraction und nicht (mehr) Mitglied: nichts anfassen. Ohne: der Aufrufer nimmt den Charakter gerade aus
  // der Fraktion – der Speicher wird in jedem Fall geleert.
  if (result === null && target.expectFraction !== undefined) return EMPTY;
  const live = onlineByCharacterId(target.characterId);
  if (live) {
    live.dienstnummer = '';
    for (const f of CODENAME_FIELDS) live[f] = '';
    for (const f of CHIEF_FIELDS) live[f] = false;
    live.unitCommander = false;
  }
  return result ?? EMPTY;
}

/** System als Ausführender (z. B. Altlasten beim Beitritt) */
export const SYSTEM_ACTOR: ServiceIdentityActor = { characterId: 0, name: 'System' };
