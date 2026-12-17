import { randomInt } from 'node:crypto';
import { characterOf, characters, type Character } from '../character/character';
import { db, type Queryable } from '../core/db';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { defineSetting } from '../core/server-settings';
import { applyBankCredits, creditBankInTx, type BankCredit } from './bank-credit';

/**
 * REFERRAL 18.12.2026 (Betreiber: „User werben User – eigener Code, den jemand beim Account-Erstellen eingeben kann;
 * beide werden belohnt, einmal wenn der Charakter erstellt wurde und fortlaufend noch 3 weitere Male anhand des
 * Visum-Levels des neuen Spielers“).
 *
 * - Jeder Account hat einen festen Werbe-Code (8 Zeichen, ohne verwechselbare Zeichen), sichtbar im UCP.
 * - Eingeben: beim Anlegen des ersten Charakters (Charakterauswahl) oder nachträglich im UCP, solange der Account
 *   jung ist (Einstellung „bis Tage nach Account-Erstellung“) und noch keine Visumstufe der ersten Belohnung erreicht hat.
 * - Missbrauchsschutz: nicht der eigene Code, nicht von einem Account, der dieselbe Geräte-Kennung nutzt
 *   (Multiaccount), nur ein Werber je Account. Jede Stufe wird genau einmal gezahlt (UNIQUE in referral_reward).
 * - Stufe 0: Charakter erstellt. Stufen 1–3: ein Charakter des Geworbenen erreicht das eingestellte Visum.
 *   Der Geworbene bekommt den Betrag auf den Charakter, der die Stufe erreicht hat; der Werber auf seinen zuletzt
 *   gespielten Charakter. Hat der Werber noch keinen Charakter, wird sein Anteil beim nächsten Spawn nachgezahlt.
 * - Alle Beträge und Stufen sind Einstellungen (/settings, Kategorie „Spieler werben Spieler“).
 */
const log = createLogger('referral');
const CATEGORY = 'Spieler werben Spieler';

const money = (key: string, label: string, def: number) =>
  defineSetting({ key: `referral.${key}`, label: `Werben: ${label} ($)`, category: CATEGORY, type: 'int', default: def, min: 0, max: 10_000_000 });
const level = (key: string, label: string, def: number) =>
  defineSetting({ key: `referral.${key}`, label: `Werben: ${label}`, category: CATEGORY, type: 'int', default: def, min: 2, max: 200, hint: 'Visum (Charakter-Level) des Geworbenen' });

export const REFERRAL_SETTINGS = {
  enabled: defineSetting({ key: 'referral.enabled', label: 'Werben: Spieler werben Spieler aktiv', category: CATEGORY, type: 'bool', default: true, hint: 'aus = keine neuen Codes eingeben, keine Auszahlungen' }),
  entryDays: defineSetting({ key: 'referral.entryDays', label: 'Werben: Code nachträglich im UCP eingeben bis (Tage nach Account-Erstellung)', category: CATEGORY, type: 'int', default: 7, min: 0, max: 90 }),
  createReferrer: money('createReferrer', 'Charakter erstellt – Werber', 2_500),
  createNew: money('createNew', 'Charakter erstellt – Geworbener', 2_500),
  step1Level: level('step1Level', 'Stufe 1 bei Visum', 3),
  step1Referrer: money('step1Referrer', 'Stufe 1 – Werber', 5_000),
  step1New: money('step1New', 'Stufe 1 – Geworbener', 2_500),
  step2Level: level('step2Level', 'Stufe 2 bei Visum', 5),
  step2Referrer: money('step2Referrer', 'Stufe 2 – Werber', 7_500),
  step2New: money('step2New', 'Stufe 2 – Geworbener', 5_000),
  step3Level: level('step3Level', 'Stufe 3 bei Visum', 8),
  step3Referrer: money('step3Referrer', 'Stufe 3 – Werber', 15_000),
  step3New: money('step3New', 'Stufe 3 – Geworbener', 7_500),
};
const S = REFERRAL_SETTINGS;

export interface ReferralStep {
  step: number;
  /** nötiges Visum (Stufe 0: Charakter erstellt = 1) */
  level: number;
  referrer: number;
  referred: number;
}

/** Stufen in Auszahlungsreihenfolge; Visumstufen aufsteigend wie eingestellt */
export function referralSteps(): ReferralStep[] {
  return [
    { step: 0, level: 1, referrer: S.createReferrer.get(), referred: S.createNew.get() },
    { step: 1, level: S.step1Level.get(), referrer: S.step1Referrer.get(), referred: S.step1New.get() },
    { step: 2, level: S.step2Level.get(), referrer: S.step2Referrer.get(), referred: S.step2New.get() },
    { step: 3, level: S.step3Level.get(), referrer: S.step3Referrer.get(), referred: S.step3New.get() },
  ];
}

// ---------- Code ----------

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 8;

/** Eingabe vereinheitlichen: Großbuchstaben, ohne Leer-/Trennzeichen; ungültige Zeichen bleiben (→ nicht gefunden) */
export function normalizeCode(raw: unknown): string {
  return String(raw ?? '')
    .toUpperCase()
    .replace(/[\s\-_.]+/g, '')
    .slice(0, 16);
}
export const isCodeFormat = (code: string): boolean => code.length === CODE_LENGTH && [...code].every((ch) => ALPHABET.includes(ch));

export function newCode(rand: (max: number) => number = randomInt): string {
  let s = '';
  for (let i = 0; i < CODE_LENGTH; i++) s += ALPHABET[rand(ALPHABET.length)];
  return s;
}

const isDuplicate = (e: unknown) => (e as { code?: string })?.code === 'ER_DUP_ENTRY' || Number((e as { errno?: number })?.errno) === 1062;

/** Werbe-Code des Accounts (beim ersten Abruf erzeugt) */
export async function codeOf(accountId: number, q: Queryable = db()): Promise<string> {
  const rows = await q.query<{ code: string }>('SELECT `code` FROM `referral_code` WHERE `account_id` = ?', [accountId]);
  if (rows[0]) return String(rows[0].code);
  for (let i = 0; i < 8; i++) {
    const code = newCode();
    try {
      await q.execute('INSERT INTO `referral_code` (`account_id`, `code`) VALUES (?, ?)', [accountId, code]);
      return code;
    } catch (e) {
      if (!isDuplicate(e)) throw e;
      // Account hat parallel schon einen bekommen, oder der Code ist vergeben → erneut lesen bzw. neuer Versuch
      const again = await q.query<{ code: string }>('SELECT `code` FROM `referral_code` WHERE `account_id` = ?', [accountId]);
      if (again[0]) return String(again[0].code);
    }
  }
  throw new Error('Kein freier Werbe-Code gefunden');
}

// ---------- Eingeben ----------

export type CheckResult = { ok: true; referrerId: number; referrerName: string } | { ok: false; error: string };

/** Prüft einen Code für diesen Account (ohne zu speichern) */
export async function checkCode(accountId: number, raw: unknown, q: Queryable = db()): Promise<CheckResult> {
  if (!S.enabled.get()) return { ok: false, error: 'Spieler werben Spieler ist derzeit ausgeschaltet.' };
  const code = normalizeCode(raw);
  if (!isCodeFormat(code)) return { ok: false, error: `Der Werbe-Code hat ${CODE_LENGTH} Zeichen (Buchstaben und Ziffern).` };
  const rows = await q.query<{ account_id: number; username: string; banned: number }>(
    'SELECT r.`account_id`, a.`username`, a.`banned` FROM `referral_code` r JOIN `account` a ON a.`id` = r.`account_id` WHERE r.`code` = ? LIMIT 1',
    [code],
  );
  const r = rows[0];
  if (!r || Number(r.banned) === 1) return { ok: false, error: 'Diesen Werbe-Code gibt es nicht.' };
  const referrerId = Number(r.account_id);
  if (referrerId === accountId) return { ok: false, error: 'Den eigenen Werbe-Code kannst du nicht eingeben.' };
  if ((await q.query('SELECT 1 FROM `referral` WHERE `referred_account_id` = ? LIMIT 1', [accountId])).length) return { ok: false, error: 'Du hast bereits einen Werbe-Code eingegeben.' };
  // Multiaccount: gleiche Geräte-Kennung → keine Belohnung (Betreiberentscheidung: Multiaccount nur Hinweis, hier aber kein Geld)
  const shared = await q.query('SELECT 1 FROM `account_tokens` a JOIN `account_tokens` b ON b.`token` = a.`token` WHERE a.`account_id` = ? AND b.`account_id` = ? LIMIT 1', [accountId, referrerId]);
  if (shared.length) return { ok: false, error: 'Dieser Werbe-Code kann für deinen Account nicht verwendet werden.' };
  return { ok: true, referrerId, referrerName: String(r.username) };
}

/** Darf der Account (noch) einen Code eingeben? (nachträglich im UCP) */
export async function canEnterLater(accountId: number, q: Queryable = db(), now = Date.now()): Promise<{ ok: boolean; reason: string }> {
  if (!S.enabled.get()) return { ok: false, reason: 'Spieler werben Spieler ist derzeit ausgeschaltet.' };
  if ((await q.query('SELECT 1 FROM `referral` WHERE `referred_account_id` = ? LIMIT 1', [accountId])).length) return { ok: false, reason: 'Du hast bereits einen Werbe-Code eingegeben.' };
  const [acc] = await q.query<{ regDate: Date | string | null }>('SELECT `regDate` FROM `account` WHERE `id` = ?', [accountId]);
  const reg = acc?.regDate ? new Date(acc.regDate).getTime() : NaN;
  if (!Number.isFinite(reg) || now - reg > S.entryDays.get() * 86_400_000) return { ok: false, reason: `Nachträglich geht es nur in den ersten ${S.entryDays.get()} Tagen nach der Account-Erstellung.` };
  const [lv] = await q.query<{ m: number | null }>('SELECT MAX(`level`) AS `m` FROM `characters` WHERE `account_id` = ?', [accountId]);
  if (Number(lv?.m ?? 0) >= S.step1Level.get()) return { ok: false, reason: 'Dein Charakter ist schon zu weit – der Code muss vor der ersten Belohnungsstufe eingegeben werden.' };
  return { ok: true, reason: '' };
}

/** Code prüfen und Werber speichern. Auszahlung folgt über settle (Spawn/Charaktererstellung/Visum) */
export async function enterCode(accountId: number, raw: unknown, opts: { late: boolean }, q: Queryable = db()): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  if (opts.late) {
    const can = await canEnterLater(accountId, q);
    if (!can.ok) return { ok: false, error: can.reason };
  }
  const chk = await checkCode(accountId, raw, q);
  if (!chk.ok) return chk;
  try {
    await q.execute('INSERT INTO `referral` (`referred_account_id`, `referrer_account_id`) VALUES (?, ?)', [accountId, chk.referrerId]);
  } catch (e) {
    if (isDuplicate(e)) return { ok: false, error: 'Du hast bereits einen Werbe-Code eingegeben.' };
    throw e;
  }
  log.info(`Account ${accountId} wurde von Account ${chk.referrerId} geworben`);
  // Hat der Account schon einen fertigen Charakter online, gleich auszahlen, was fällig ist
  for (const c of characters.values()) if (c.loaded && c.created && c.accountId === accountId) void settleReferred(c);
  return { ok: true, text: `Werbe-Code von ${chk.referrerName} gespeichert. Ihr werdet beide belohnt, sobald die Stufen erreicht sind.` };
}

// ---------- Auszahlen ----------

const fmt = (n: number) => `${n.toLocaleString('de-DE')} $`;
const stepText = (st: ReferralStep) => (st.step === 0 ? 'Charakter erstellt' : `Visum ${st.level} erreicht`);
let busy = new Set<number>();

/** Fällige Stufen für den Geworbenen auszahlen (Charakter c hat sie erreicht) */
export async function settleReferred(c: Character): Promise<void> {
  if (!S.enabled.get() || !c.created) return;
  if (busy.has(c.accountId)) return;
  busy.add(c.accountId);
  try {
    const [link] = await db().query<{ referrer_account_id: number }>('SELECT `referrer_account_id` FROM `referral` WHERE `referred_account_id` = ?', [c.accountId]);
    if (!link) return;
    const referrerId = Number(link.referrer_account_id);
    const done = new Set((await db().query<{ step: number }>('SELECT `step` FROM `referral_reward` WHERE `referred_account_id` = ?', [c.accountId])).map((r) => Number(r.step)));
    const due = referralSteps().filter((st) => !done.has(st.step) && c.level >= st.level);
    if (!due.length) return;
    for (const st of due) {
      let credit: BankCredit | null = null;
      const inserted = await db().transaction(async (tx) => {
        try {
          await tx.execute(
            'INSERT INTO `referral_reward` (`referred_account_id`, `referrer_account_id`, `step`, `level`, `new_character_id`, `new_amount`, `referrer_amount`) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [c.accountId, referrerId, st.step, st.level, c.characterId, st.referred, st.referrer],
          );
        } catch (e) {
          if (isDuplicate(e)) return false;
          throw e;
        }
        credit = await creditBankInTx(tx, c.characterId, st.referred, `Spieler werben Spieler: ${stepText(st)}`);
        return true;
      });
      if (!inserted) continue;
      applyBankCredits([credit]);
      if (st.referred > 0) notify(c.player, 'green', 'Spieler werben Spieler', `${stepText(st)}: ${fmt(st.referred)} aufs Konto. Dein Werber wird ebenfalls belohnt.`, 15);
    }
    await payReferrer(referrerId);
  } catch (e) {
    log.error(`Werben: Auszahlung für Account ${c.accountId} fehlgeschlagen`, e);
  } finally {
    busy.delete(c.accountId);
  }
}

/** Offene Werber-Anteile auszahlen (auf den geladenen bzw. zuletzt gespielten Charakter des Werbers) */
export async function payReferrer(referrerId: number): Promise<void> {
  const open = await db().query<{ id: number; referrer_amount: number; step: number; level: number }>(
    'SELECT `id`, `referrer_amount`, `step`, `level` FROM `referral_reward` WHERE `referrer_account_id` = ? AND `referrer_paid` = 0 ORDER BY `id`',
    [referrerId],
  );
  if (!open.length) return;
  let target: Character | undefined;
  for (const x of characters.values()) if (x.loaded && x.created && x.accountId === referrerId) target = x;
  let charId = target?.characterId;
  if (!charId) {
    const [r] = await db().query<{ id: number }>('SELECT `id` FROM `characters` WHERE `account_id` = ? AND `created` = 1 ORDER BY `lastLogin` DESC, `id` DESC LIMIT 1', [referrerId]);
    charId = r ? Number(r.id) : undefined;
  }
  if (!charId) return; // noch kein Charakter – beim nächsten Spawn
  let total = 0;
  for (const row of open) {
    let credit: BankCredit | null = null;
    const amount = Number(row.referrer_amount) || 0;
    const ok = await db().transaction(async (tx) => {
      const res = await tx.execute('UPDATE `referral_reward` SET `referrer_paid` = 1, `referrer_character_id` = ?, `paid_at` = NOW() WHERE `id` = ? AND `referrer_paid` = 0', [charId, row.id]);
      if (res.affectedRows !== 1) return false;
      credit = await creditBankInTx(tx, charId, amount, `Spieler werben Spieler: geworbener Spieler (${Number(row.step) === 0 ? 'Charakter erstellt' : `Visum ${row.level}`})`);
      return true;
    });
    if (!ok) continue;
    applyBankCredits([credit]);
    total += amount;
  }
  if (target && total > 0) notify(target.player, 'green', 'Spieler werben Spieler', `Ein von dir geworbener Spieler hat eine Stufe erreicht: ${fmt(total)} aufs Konto.`, 15);
}

// ---------- UCP ----------

export interface ReferralView {
  enabled: boolean;
  entryDays: number;
  code: string;
  steps: ReferralStep[];
  referrer: string | null;
  canEnter: { ok: boolean; reason: string };
  referred: { name: string; since: string; level: number; steps: number }[];
  earned: number;
  open: number;
}

export async function referralView(accountId: number, q: Queryable = db()): Promise<ReferralView> {
  const code = await codeOf(accountId, q);
  const [me] = await q.query<{ username: string }>('SELECT a.`username` FROM `referral` r JOIN `account` a ON a.`id` = r.`referrer_account_id` WHERE r.`referred_account_id` = ?', [accountId]);
  const referred = await q.query<{ id: number; username: string; created_at: Date | string; lvl: number | null; steps: number }>(
    'SELECT a.`id`, a.`username`, r.`created_at`, (SELECT MAX(c.`level`) FROM `characters` c WHERE c.`account_id` = a.`id`) AS `lvl`, ' +
      '(SELECT COUNT(*) FROM `referral_reward` w WHERE w.`referred_account_id` = a.`id`) AS `steps` ' +
      'FROM `referral` r JOIN `account` a ON a.`id` = r.`referred_account_id` WHERE r.`referrer_account_id` = ? ORDER BY r.`created_at` DESC LIMIT 200',
    [accountId],
  );
  const [sum] = await q.query<{ paid: number | null; open: number | null }>(
    'SELECT SUM(CASE WHEN `referrer_paid` = 1 THEN `referrer_amount` ELSE 0 END) AS `paid`, SUM(CASE WHEN `referrer_paid` = 0 THEN `referrer_amount` ELSE 0 END) AS `open` FROM `referral_reward` WHERE `referrer_account_id` = ?',
    [accountId],
  );
  return {
    enabled: S.enabled.get(),
    entryDays: S.entryDays.get(),
    code,
    steps: referralSteps(),
    referrer: me ? String(me.username) : null,
    canEnter: await canEnterLater(accountId, q),
    referred: referred.map((r) => ({ name: String(r.username), since: new Date(r.created_at).toISOString(), level: Number(r.lvl) || 0, steps: Number(r.steps) || 0 })),
    earned: Number(sum?.paid) || 0,
    open: Number(sum?.open) || 0,
  };
}

/** Für Tests */
export function resetReferralState(): void {
  busy = new Set();
}

export function registerReferral(): void {
  const run = (p: Parameters<typeof characterOf>[0]) => {
    const c = characterOf(p);
    if (!c?.created) return;
    void settleReferred(c);
    void payReferrer(c.accountId).catch((e) => log.error(`Werben: Nachzahlung an Account ${c.accountId} fehlgeschlagen`, e));
  };
  hooks.characterSpawned.add('referral', run);
  hooks.characterCreated.add('referral', run);
  hooks.characterLevelUp.add('referral', (p) => {
    const c = characterOf(p);
    if (c) void settleReferred(c);
  });
}
