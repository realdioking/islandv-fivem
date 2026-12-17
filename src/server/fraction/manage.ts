import { actorOfPlayer, canActor, logActor, type AdminActor } from '../admin/actor';
import { defineSettingTool, type ToolAction } from '../admin/settings-tools';
import { characters, type Character } from '../character/character';
import { rpLabel } from '../character/lookup';
import { command, joinFrom, tryInt } from '../chat/registry';
import { db } from '../core/db';
import { logFractionActivity } from '../core/gamelog';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { can, defineRights } from '../core/rights';
import { allShops, saveShopOwner, setShopBlipColor } from '../economy/shop';
import { colorByKey, FRACTION_COLORS } from '../../shared/fraction-colors';
import { cleanFractionName, FRACTION_TYPES, freeFractionId, nameFormatError, PROTECTED_FRACTION_MAX } from '../../shared/fraction-manage-rules';
import {
  addLoadedFraction,
  allArchivedFractions,
  allFractions,
  archivedFractionById,
  archiveLoadedFraction,
  fractionById,
  fractionFromRow,
  releaseFractionRoles,
  restoreLoadedFraction,
} from './core';
import { allDealers } from './drug-dealer';
import { actorOf, releaseServiceIdentity } from './service-identity';
import { allTerritories, setTerritoryOwner, territoryOwner } from './territories';

/**
 * FRAKVERW 17.12.2026 (Betreiber: „Via ingame /settings oder später über ACP soll man Fraktionen erstellen, bearbeiten
 * oder löschen können … spieler entsprechend aus der Fraktion entfernen sowohl ingame als auch discord“ und „löschen von
 * adminrängen oder fraktionen sollte doch nicht funktionieren … das gesamte System soll sicher sein“; AskUserQuestion:
 * „Archivieren“).
 *
 * - Anlegen: Typ bestimmt den ID-Bereich (das Verhalten vieler Systeme hängt an der ID: 1–10 Staat, 11–30 Gang,
 *   31–40 Waffen-Gang). Es wird die kleinste freie ID des Bereichs vergeben – archivierte zählen als belegt.
 * - Bearbeiten: Name (eindeutig, auch gegenüber archivierten) und Farbe (Blip + Discord-Rollenfarbe, shared/fraction-colors).
 * - „Löschen“ = Archivieren: alle Mitglieder (online und offline) verlassen die Fraktion wie bei einer Kündigung
 *   (Dienstidentität frei, Waffen weg), Gebiete/Schutzgeld-Läden/Händler werden neutral. Geld, Lager, Fahrzeuge, Logs
 *   bleiben; die Zeile wird nie gelöscht. Wiederherstellen jederzeit (ohne Mitglieder).
 * - Nicht archivierbar: die Grundfraktionen 1–7 (fest im Code verdrahtete Dienste) und Fraktionen im Gangwar.
 * Der Discord-Bot folgt aus der Datenbank (Rolle anlegen/umbenennen/Farbe, Rollen entziehen) – er löscht nie etwas.
 *
 * Eine Logik für /settings, Befehl und später ACP: alle drei laufen über /fraktionadmin (handleChat, Rechte, Admin-Log).
 */
const log = createLogger('fraction-manage');
const HEADER = 'Fraktionsverwaltung';

export const FRACTION_MANAGE_RIGHTS = defineRights('Fraktionen', {
  manage: { key: 'fraction.manage', label: '/fraktionadmin – Fraktionen anlegen, umbenennen, Farbe ändern', minRank: 7, roles: ['frakver'] },
  archive: { key: 'fraction.archive', label: '/fraktionadmin archivieren/wiederherstellen – Fraktion stilllegen (Mitglieder raus)', minRank: 8 },
});

export type Result = { ok: true; text: string; id: number } | { ok: false; text: string };
const fail = (text: string): Result => ({ ok: false, text });

const known = () => [...allFractions(), ...allArchivedFractions()];

/** Name prüfen (Format + eindeutig, auch gegenüber archivierten); Fehlertext oder null */
export function nameError(name: string, exceptId = 0): string | null {
  const format = nameFormatError(name);
  if (format) return format;
  const taken = known().find((f) => f.id !== exceptId && f.name.trim().toLowerCase() === name.toLowerCase());
  if (taken) return `Den Namen hat schon Fraktion ${taken.id}${taken.archived ? ' (archiviert)' : ''}.`;
  return null;
}

const clean = cleanFractionName;

export async function createFraction(typeKey: string, colorKey: string, rawName: string): Promise<Result> {
  const type = FRACTION_TYPES.find((t) => t.key === typeKey);
  if (!type) return fail(`Typ: ${FRACTION_TYPES.map((t) => t.key).join(', ')}.`);
  const color = colorByKey(colorKey);
  if (!color) return fail(`Farbe: ${FRACTION_COLORS.map((c) => c.key).join(', ')}.`);
  const name = clean(rawName);
  const err = nameError(name);
  if (err) return fail(err);
  // ID in der DB prüfen (nicht nur im Speicher) – auch Zeilen, die beim Start nicht geladen wurden, zählen als belegt
  const rows = await db().query<{ id: number }>('SELECT `id` FROM `fraction` WHERE `id` BETWEEN ? AND ?', [type.min, type.max]);
  const id = freeFractionId(type, [...known().map((f) => f.id), ...rows.map((r) => Number(r.id))]);
  if (id === null) return fail(`Im Bereich ${type.min}–${type.max} ist keine ID mehr frei.`);
  await db().execute('INSERT INTO `fraction` (`id`, `name`, `blipColor`, `vehColor`, `money`, `archived`) VALUES (?, ?, ?, 0, 0, 0)', [id, name, color.blip]);
  const [row] = await db().query('SELECT * FROM `fraction` WHERE `id` = ?', [id]);
  addLoadedFraction(fractionFromRow(row ?? { id, name, blipColor: color.blip }));
  return { ok: true, id, text: `Fraktion ${id} „${name}“ (${type.label}, ${color.label}) angelegt. Ränge, Basis, Lager und Ausrüstung bitte noch einrichten.` };
}

export async function renameFraction(id: number, rawName: string): Promise<Result> {
  const f = fractionById(id) ?? archivedFractionById(id);
  if (!f) return fail(`Fraktion ${id} gibt es nicht.`);
  const name = clean(rawName);
  const err = nameError(name, id);
  if (err) return fail(err);
  if (name === f.name) return fail('Der Name ist schon so.');
  await db().execute('UPDATE `fraction` SET `name` = ? WHERE `id` = ?', [name, id]);
  const old = f.name;
  f.name = name;
  return { ok: true, id, text: `Fraktion ${id}: „${old}“ → „${name}“.` };
}

export async function setFractionColor(id: number, colorKey: string): Promise<Result> {
  const f = fractionById(id) ?? archivedFractionById(id);
  if (!f) return fail(`Fraktion ${id} gibt es nicht.`);
  const color = colorByKey(colorKey);
  if (!color) return fail(`Farbe: ${FRACTION_COLORS.map((c) => c.key).join(', ')}.`);
  await db().execute('UPDATE `fraction` SET `blipColor` = ? WHERE `id` = ?', [color.blip, id]);
  f.blipColor = color.blip;
  // Schutzgeld-Läden der Fraktion sofort umfärben (wie beim Besitzwechsel)
  for (const s of allShops()) if (!s.isGunstore && s.owningFrac === id) setShopBlipColor(s, color.blip);
  return { ok: true, id, text: `Fraktion ${id} „${f.name}“: Farbe ${color.label}.` };
}

/** Online-Mitglied wie bei einer Kündigung zurücksetzen (Speicher; DB macht archiveFraction gesammelt) */
function resetOnlineMember(t: Character, fractionName: string): void {
  releaseFractionRoles(t);
  Object.assign(t, {
    fractionId: 0,
    fracRank: 0,
    duty: false,
    gtf: false,
    fmedic: false,
    specialduty: false,
    swatchief: false,
    hrtchief: false,
    secrservchief: false,
    sfchief: false,
  });
  if (t.online) {
    void hooks.fractionChanged.run(t.player);
    notify(t.player, 'red', 'Fraktion', `Die Fraktion ${fractionName} wurde aufgelöst. Du bist kein Mitglied mehr.`, 15);
  }
}

export async function archiveFraction(id: number, actor: Pick<Character, 'characterId' | 'firstname' | 'lastname'>): Promise<Result> {
  if (archivedFractionById(id)) return fail(`Fraktion ${id} ist schon archiviert.`);
  const f = fractionById(id);
  if (!f) return fail(`Fraktion ${id} gibt es nicht.`);
  if (id <= PROTECTED_FRACTION_MAX) return fail(`Fraktion ${id} „${f.name}“ ist eine Grundfraktion und kann nicht archiviert werden.`);
  if (f.inGangwar) return fail(`„${f.name}“ ist gerade im Gangwar – danach erneut versuchen.`);

  // 1. Mitglieder: online zuerst (Waffen, Rollen, Flags), dann alle Zeilen in einer Transaktion
  const online = [...characters.values()].filter((c) => c.fractionId === id);
  for (const t of online) await t.weapons.removeAll(db());
  const rows = await db().query<{ id: number }>('SELECT `id` FROM `characters` WHERE `fractionID` = ?', [id]);
  await db().transaction(async (tx) => {
    for (const r of rows) await releaseServiceIdentity({ characterId: Number(r.id), fractionId: id, expectFraction: id }, actorOf(actor), 'archive', tx);
    await tx.execute(
      'UPDATE `characters` SET `fractionID` = NULL, `fracRank` = 0, `duty` = 0, `gtf` = 0, `fmedic` = 0, `specialduty` = 0, `swatchief` = 0, `hrtchief` = 0, `sfchief` = 0, `secrservchief` = 0 WHERE `fractionID` = ?',
      [id],
    );
    await tx.execute('UPDATE `fraction` SET `archived` = 1, `archivedAt` = NOW() WHERE `id` = ?', [id]);
  });
  for (const r of rows) logFractionActivity(Number(r.id), false, id);
  for (const t of online) resetOnlineMember(t, f.name);
  archiveLoadedFraction(id);

  // 2. Besitz neutral: Gebiete, Schutzgeld-Läden, Händler
  let neutral = 0;
  for (const t of allTerritories()) if (territoryOwner(t.id) === id && (await setTerritoryOwner(t.id, 0))) neutral++;
  for (const s of allShops()) {
    if (s.owningFrac !== id) continue;
    s.owningFrac = 0;
    if (!s.isGunstore) setShopBlipColor(s, s.blipColor ?? 0);
    await saveShopOwner(s);
    neutral++;
  }
  for (const d of allDealers()) {
    if (d.owningFractionId !== id) continue;
    d.owningFractionId = 0;
    await db().execute('UPDATE `dealer` SET `owningFractionID` = 0 WHERE `id` = ?', [d.id]);
    neutral++;
  }
  log.info(`Fraktion ${id} „${f.name}“ archiviert: ${rows.length} Mitglieder entfernt, ${neutral} Besitztümer neutral`);
  return { ok: true, id, text: `Fraktion ${id} „${f.name}“ archiviert: ${rows.length} Mitglieder entfernt, ${neutral} Gebiete/Läden/Händler neutral. Geld, Lager und Fahrzeuge bleiben.` };
}

export async function restoreFraction(id: number): Promise<Result> {
  const f = archivedFractionById(id);
  if (!f) return fail(fractionById(id) ? `Fraktion ${id} ist nicht archiviert.` : `Fraktion ${id} gibt es nicht.`);
  const err = nameError(f.name, id);
  if (err) return fail(`${err} Bitte zuerst umbenennen.`);
  await db().execute('UPDATE `fraction` SET `archived` = 0, `archivedAt` = NULL WHERE `id` = ?', [id]);
  restoreLoadedFraction(id);
  return { ok: true, id, text: `Fraktion ${id} „${f.name}“ wiederhergestellt (ohne Mitglieder).` };
}

const USAGE =
  '/fraktionadmin liste | anlegen <Typ> <Farbe> <Name> | umbenennen <ID> <Name> | farbe <ID> <Farbe> | archivieren <ID> | wiederherstellen <ID>';
const colorChoices = FRACTION_COLORS.map((c) => [c.key, c.label] as const);
const typeChoices = FRACTION_TYPES.map((t) => [t.key, t.label] as const);

function rowActions(id: number, name: string, archived: boolean): ToolAction[] {
  if (archived) return [{ id: `restore:${id}`, label: 'Wiederherstellen', command: `/fraktionadmin wiederherstellen ${id}`, confirm: `Fraktion „${name}“ wiederherstellen?` }];
  const out: ToolAction[] = [
    { id: `rename:${id}`, label: 'Umbenennen', command: `/fraktionadmin umbenennen ${id} {name}`, fields: [{ name: 'name', label: 'Neuer Name', type: 'text' }] },
    { id: `color:${id}`, label: 'Farbe', command: `/fraktionadmin farbe ${id} {farbe}`, fields: [{ name: 'farbe', label: 'Farbe', type: 'choice', choices: colorChoices }] },
  ];
  if (id > PROTECTED_FRACTION_MAX)
    out.push({
      id: `archive:${id}`,
      label: 'Archivieren',
      command: `/fraktionadmin archivieren ${id}`,
      confirm: `Fraktion „${name}“ archivieren? Alle Mitglieder werden entfernt (auch auf Discord), Gebiete/Läden/Händler neutral. Geld, Lager und Fahrzeuge bleiben, wiederherstellbar.`,
      danger: true,
    });
  return out;
}

export function registerFractionManage(): void {
  defineSettingTool({
    key: 'fraction.manage',
    category: 'Fraktionen',
    run: (a, words) => fractionAdminCommand(a, words, `${a.name} (ACP)`, { characterId: 0, firstname: 'ACP', lastname: a.name }),
    label: 'Fraktionen verwalten',
    hint: 'Löschen gibt es nicht: „Archivieren“ legt still (Mitglieder raus, Daten bleiben). Grundfraktionen 1–7 sind geschützt. Discord folgt automatisch.',
    actions: () => [
      {
        id: 'create',
        label: 'Fraktion anlegen',
        command: '/fraktionadmin anlegen {typ} {farbe} {name}',
        fields: [
          { name: 'typ', label: 'Typ', type: 'choice', choices: typeChoices },
          { name: 'farbe', label: 'Farbe', type: 'choice', choices: colorChoices },
          { name: 'name', label: 'Name', type: 'text' },
        ],
      },
    ],
    rows: () =>
      [...allFractions(), ...allArchivedFractions()]
        .sort((a, b) => a.id - b.id)
        .map((f) => ({ label: `${f.id}: ${f.name}${f.archived ? ' (archiviert)' : ''}`, actions: rowActions(f.id, f.name, !!f.archived) })),
  });

  command('/fraktionadmin', async ({ p, c, check, words }) => {
    const [, action = ''] = check;
    const archiveAction = action === 'archivieren' || action === 'wiederherstellen';
    if (!can(p, archiveAction ? FRACTION_MANAGE_RIGHTS.archive : FRACTION_MANAGE_RIGHTS.manage)) return;
    const r = await fractionAdminCommand(actorOfPlayer(p), words, rpLabel(c), c);
    notify(p, r.ok ? 'green' : 'red', HEADER, r.text, 15);
  });
}

/**
 * /fraktionadmin für Spieler und Web-ACP: gleiche Rechte (anlegen/umbenennen/farbe: manage, archivieren/wiederherstellen:
 * archive), gleiche Logik, gleiches Admin-Log. `by` steht im Dienstausweis-Protokoll (Web: „ACP <Account>“).
 */
export async function fractionAdminCommand(a: AdminActor, words: string[], label: string, by: Pick<Character, 'characterId' | 'firstname' | 'lastname'>): Promise<{ ok: boolean; text: string }> {
  const check = words.map((w) => w.toLowerCase());
  const [, action = ''] = check;
  const archiveAction = action === 'archivieren' || action === 'wiederherstellen';
  if (!canActor(a, archiveAction ? FRACTION_MANAGE_RIGHTS.archive : FRACTION_MANAGE_RIGHTS.manage)) return { ok: false, text: 'Dazu fehlt dir das Recht.' };
  const id = tryInt(check[2]);
  try {
    let r: Result;
    if (action === 'liste') {
      const list = [...allFractions(), ...allArchivedFractions()].sort((x, y) => x.id - y.id);
      return { ok: true, text: list.map((f) => `${f.id}: ${f.name}${f.archived ? ' (archiviert)' : ''}`).join(' · ') };
    } else if (action === 'anlegen') r = await createFraction(check[2] ?? '', check[3] ?? '', joinFrom(words, 4));
    else if (action === 'umbenennen' && id !== null) r = await renameFraction(id, joinFrom(words, 3));
    else if (action === 'farbe' && id !== null) r = await setFractionColor(id, check[3] ?? '');
    else if (action === 'archivieren' && id !== null) r = await archiveFraction(id, by);
    else if (action === 'wiederherstellen' && id !== null) r = await restoreFraction(id);
    else return { ok: false, text: USAGE };
    if (r.ok) logActor(a, 'Fraktion', `${label}: ${r.text}`);
    return { ok: r.ok, text: r.text };
  } catch (e) {
    log.error('/fraktionadmin', e);
    return { ok: false, text: 'Speichern fehlgeschlagen – nichts geändert oder nur teilweise, bitte Log prüfen.' };
  }
}

