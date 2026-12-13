import { formatGermanDate, toDbDateTime, parseDbDate } from '../../shared/datetime';
import { command } from '../chat/registry';
import { db, type Queryable } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected, type IvPlayer } from '../core/player';
import { every } from '../core/timers';
import type { ShopFight } from '../fraction/gangwar';
import { characterOf, characters, type Character } from './character';

/**
 * Erfolge / Achievements (Betreiberfreigabe 13.12.2026) – reine Langzeitmotivation, KEINE Belohnung in Geld oder Items.
 *
 * Aufbau:
 * - Jeder Erfolg hängt an einem Zähler (`stat`). Mehrere Stufen teilen sich einen Zähler (z. B. Ernten 100/1.000/10.000).
 * - Zähler-Erfolge werden über leichte Aufrufe an vorhandenen Stellen erhöht (`trackAchievement`): Routenjobs,
 *   Farming, Angeln, Payday, Autohaus, Tutorial, Lotto, Paintball. Gangwar-Siege kommen über den vorhandenen
 *   Listener `onShopFightEnd` (gangwar.ts bleibt unverändert; main.ts übergibt ihn an registerAchievements, damit
 *   die Systeme mit Zähler-Aufruf nicht über dieses Modul von gangwar.ts abhängen – keine neuen Importzyklen).
 * - Zustands-Erfolge (Sozialstufe, Lizenzen, eigenes Haus, Ehe) liest das Modul selbst vom Charakter: beim Laden und
 *   jede Minute für alle Online-Charaktere (reine Vergleiche ohne Datenbank). So müssen Haus-, Makler-, Hochzeits-
 *   und Führerscheincode nicht angefasst werden. Zustandswerte zählen nur nach oben (Scheidung/Hausverkauf nehmen
 *   einen erreichten Erfolg nicht weg).
 * - Persistenz in `character_achievements` (V053): eine Zeile je Charakter und Erfolg mit Fortschritt (auf den Zielwert
 *   begrenzt) und Freischaltzeit. Geschrieben wird gebündelt: geänderte Zeilen werden markiert und alle 60 s sowie beim
 *   Verlassen in EINER Anweisung je Charakter gespeichert – nie bei jedem Zähler-Inkrement.
 * - Der Zählerstand nach dem Laden ist das Maximum der gespeicherten Fortschritte seiner Erfolge (bei ausstehenden
 *   Stufen exakt; sind alle Stufen erreicht, wird nicht weiter geschrieben).
 * - Anzeige: Profil-App des Handys (Bereich „Erfolge“, Event achievements_request → smartphone_setAchievements) und
 *   Chatbefehl /erfolge (Kurzübersicht).
 */
const log = createLogger('achievements');

export type AchievementCategory = 'Einstieg' | 'Leben' | 'Besitz' | 'Arbeit' | 'Freizeit' | 'Fraktion';

export type AchievementStat =
  | 'tutorial'
  | 'level'
  | 'licenseCar'
  | 'licenses'
  | 'house'
  | 'married'
  | 'vehiclesBought'
  | 'paydays'
  | 'routeStops'
  | 'harvests'
  | 'fishCaught'
  | 'lotteryTickets'
  | 'paintballKills'
  | 'gangwarWins';

export interface AchievementDef {
  /** dauerhafte ID (Spalte achievement_id) – nie umbenennen */
  id: string;
  title: string;
  description: string;
  category: AchievementCategory;
  stat: AchievementStat;
  /** Zielwert des Zählers */
  target: number;
  /** Font-Awesome-Klasse wie bei den Handy-App-Symbolen */
  icon: string;
}

const A = (id: string, title: string, description: string, category: AchievementCategory, stat: AchievementStat, target: number, icon: string): AchievementDef => ({
  id,
  title,
  description,
  category,
  stat,
  target,
  icon,
});

/** Alle Erfolge (Reihenfolge = Anzeige-Reihenfolge) */
export const ACHIEVEMENTS: readonly AchievementDef[] = Object.freeze([
  A('tutorial_done', 'Willkommen auf IslandV', 'Schließe das Einsteiger-Tutorial ab.', 'Einstieg', 'tutorial', 1, 'fas fa-graduation-cap'),
  A('license_car', 'Freie Fahrt', 'Erhalte den PKW-Führerschein.', 'Einstieg', 'licenseCar', 1, 'fas fa-id-card'),
  A('licenses_all', 'Lizenzsammler', 'Besitze alle 7 Lizenzen der Fahrschule.', 'Einstieg', 'licenses', 7, 'fas fa-certificate'),
  A('level_5', 'Angekommen', 'Erreiche Sozialstufe 5.', 'Leben', 'level', 5, 'fas fa-star'),
  A('level_10', 'Bekanntes Gesicht', 'Erreiche Sozialstufe 10.', 'Leben', 'level', 10, 'fas fa-star'),
  A('level_25', 'Urgestein', 'Erreiche Sozialstufe 25.', 'Leben', 'level', 25, 'fas fa-star'),
  A('payday_10', 'Erste Gehälter', 'Erhalte 10 Paydays.', 'Leben', 'paydays', 10, 'fas fa-money-check-alt'),
  A('payday_100', 'Dauerbrenner', 'Erhalte 100 Paydays.', 'Leben', 'paydays', 100, 'fas fa-money-check-alt'),
  A('payday_500', 'Inventar der Insel', 'Erhalte 500 Paydays.', 'Leben', 'paydays', 500, 'fas fa-money-check-alt'),
  A('married', 'Ja, ich will!', 'Heirate auf IslandV.', 'Leben', 'married', 1, 'fas fa-ring'),
  A('house_owner', 'Eigene vier Wände', 'Besitze ein eigenes Haus.', 'Besitz', 'house', 1, 'fas fa-home'),
  A('vehicle_1', 'Neuwagen', 'Kaufe dein erstes Fahrzeug beim Autohaus.', 'Besitz', 'vehiclesBought', 1, 'fas fa-car'),
  A('vehicle_5', 'Fuhrpark', 'Kaufe 5 Fahrzeuge beim Autohaus.', 'Besitz', 'vehiclesBought', 5, 'fas fa-car'),
  A('route_1', 'Erster Auftrag', 'Erledige einen Auftrag als Trucker, Lieferfahrer oder Busfahrer.', 'Arbeit', 'routeStops', 1, 'fas fa-truck'),
  A('route_100', 'Fleißige Fahrerin, fleißiger Fahrer', 'Erledige 100 Routenjob-Aufträge.', 'Arbeit', 'routeStops', 100, 'fas fa-truck'),
  A('route_500', 'König der Straße', 'Erledige 500 Routenjob-Aufträge.', 'Arbeit', 'routeStops', 500, 'fas fa-truck'),
  A('harvest_100', 'Grüner Daumen', 'Ernte 100-mal auf den Feldern.', 'Arbeit', 'harvests', 100, 'fas fa-seedling'),
  A('harvest_1000', 'Landwirt', 'Ernte 1.000-mal auf den Feldern.', 'Arbeit', 'harvests', 1000, 'fas fa-seedling'),
  A('harvest_10000', 'Großgrundbesitzer', 'Ernte 10.000-mal auf den Feldern.', 'Arbeit', 'harvests', 10000, 'fas fa-seedling'),
  A('fish_1', 'Petri Heil', 'Fange deinen ersten Fang beim Angeln.', 'Freizeit', 'fishCaught', 1, 'fas fa-fish'),
  A('fish_100', 'Angler', 'Fange 100-mal etwas beim Angeln.', 'Freizeit', 'fishCaught', 100, 'fas fa-fish'),
  A('fish_500', 'Alter Seebär', 'Fange 500-mal etwas beim Angeln.', 'Freizeit', 'fishCaught', 500, 'fas fa-fish'),
  A('lottery_1', 'Glücksspieler', 'Kaufe dein erstes Los der Staatslotterie.', 'Freizeit', 'lotteryTickets', 1, 'fas fa-ticket-alt'),
  A('lottery_50', 'Stammkunde der Lotterie', 'Kaufe insgesamt 50 Lose der Staatslotterie.', 'Freizeit', 'lotteryTickets', 50, 'fas fa-ticket-alt'),
  A('paintball_10', 'Farbklecks', 'Erziele 10 Treffer-Kills beim Paintball.', 'Freizeit', 'paintballKills', 10, 'fas fa-crosshairs'),
  A('paintball_100', 'Paintball-Profi', 'Erziele 100 Treffer-Kills beim Paintball.', 'Freizeit', 'paintballKills', 100, 'fas fa-crosshairs'),
  A('gangwar_1', 'Revier verteidigt', 'Gewinne einen Schutzgeld-Kampf mit deiner Fraktion.', 'Fraktion', 'gangwarWins', 1, 'fas fa-flag'),
  A('gangwar_10', 'Herrscher der Straße', 'Gewinne 10 Schutzgeld-Kämpfe mit deiner Fraktion.', 'Fraktion', 'gangwarWins', 10, 'fas fa-flag'),
]);

const BY_ID = new Map(ACHIEVEMENTS.map((a) => [a.id, a]));
const BY_STAT = new Map<AchievementStat, AchievementDef[]>();
for (const a of ACHIEVEMENTS) {
  const list = BY_STAT.get(a.stat) ?? [];
  list.push(a);
  BY_STAT.set(a.stat, list);
}
export const achievementById = (id: string): AchievementDef | undefined => BY_ID.get(id);

/** Lizenzen der Fahrschule (laptop/driving.ts DMV_LICENSES, Spalten in `characters`) */
const LICENSE_FIELDS = ['car', 'truck', 'bike', 'boat', 'planeA', 'planeB', 'transport'] as const;

const SAVE_MS = 60_000;
const STATE_CHECK_MS = 60_000;
/** Mehr gleichzeitige Freischaltungen (z. B. erster Login nach Einführung) → eine Sammelmeldung */
const MAX_SINGLE_NOTIFICATIONS = 2;

interface Row {
  progress: number;
  unlockedAt: Date | null;
  dirty: boolean;
}
interface Entry {
  characterId: number;
  stats: Map<AchievementStat, number>;
  rows: Map<string, Row>;
}

const entries = new Map<number, Entry>(); // Charakter-ID

const newEntry = (characterId: number): Entry => ({ characterId, stats: new Map(), rows: new Map() });

/** Zähler auf `value` setzen (nur nach oben) und betroffene Erfolge aktualisieren; liefert neu freigeschaltete */
function applyStat(e: Entry, stat: AchievementStat, value: number, now: Date): AchievementDef[] {
  const before = e.stats.get(stat) ?? 0;
  if (!(value > before)) return [];
  e.stats.set(stat, value);
  const unlocked: AchievementDef[] = [];
  for (const a of BY_STAT.get(stat) ?? []) {
    let r = e.rows.get(a.id);
    if (r?.unlockedAt) continue;
    const progress = Math.min(value, a.target);
    if (!r) e.rows.set(a.id, (r = { progress: 0, unlockedAt: null, dirty: false }));
    if (progress === r.progress) continue;
    r.progress = progress;
    r.dirty = true;
    if (progress >= a.target) {
      r.unlockedAt = now;
      unlocked.push(a);
    }
  }
  return unlocked;
}

function announce(c: Character, unlocked: AchievementDef[]): void {
  if (!unlocked.length || !c.online || !isConnected(c.player)) return;
  if (unlocked.length > MAX_SINGLE_NOTIFICATIONS) {
    notify(c.player, 'green', 'Erfolge', `${unlocked.length} Erfolge freigeschaltet: ${unlocked.map((a) => a.title).join(', ')}. Details in der Profil-App.`, 15);
  } else {
    for (const a of unlocked) notify(c.player, 'green', 'Erfolg freigeschaltet', `${a.title} – ${a.description}`, 10);
  }
  c.player.triggerEvent('sound_play', 'notification', 20, false);
  for (const a of unlocked) log.info(`${c.fullName} (#${c.characterId}) hat den Erfolg ${a.id} freigeschaltet`);
}

/**
 * Zähler-Ereignis an einer vorhandenen Stelle (Aufruf als einzelne additive Zeile im jeweiligen System).
 * Nur ganze positive Schritte; Fehler werden geloggt und stören das aufrufende System nie.
 */
export function trackAchievement(c: Character | undefined, stat: AchievementStat, amount = 1): void {
  try {
    if (!c || !c.loaded || !Number.isInteger(amount) || amount < 1) return;
    const e = entries.get(c.characterId);
    if (!e) return; // noch nicht geladen (Ladefehler) – kein Fortschritt ohne Grundlage
    announce(c, applyStat(e, stat, (e.stats.get(stat) ?? 0) + amount, new Date()));
  } catch (err) {
    log.error(`Erfolgszähler ${stat} für ${c?.characterId}`, err);
  }
}

/** Zustandswerte des Charakters (Sozialstufe, Lizenzen, Haus, Ehe) */
export function stateStats(c: Character): [AchievementStat, number][] {
  const licenses = LICENSE_FIELDS.reduce((n, f) => n + (c[f] ? 1 : 0), 0);
  return [
    ['level', Math.max(0, Math.trunc(c.level))],
    ['licenseCar', c.car ? 1 : 0],
    ['licenses', licenses],
    ['house', c.ownHouse > 0 ? 1 : 0],
    ['married', c.marriedCharacterId !== 0 ? 1 : 0],
  ];
}

/** Zustands-Erfolge prüfen (beim Laden, minütlich, nach dem Payday) */
export function checkStateAchievements(c: Character, now = new Date()): void {
  const e = entries.get(c.characterId);
  if (!e || !c.loaded) return;
  const unlocked: AchievementDef[] = [];
  for (const [stat, value] of stateStats(c)) unlocked.push(...applyStat(e, stat, value, now));
  announce(c, unlocked);
}

/** Payday-Hook (eine Zeile in payday.ts): Payday zählen und die Sozialstufe sofort prüfen */
export function trackPayday(c: Character): void {
  trackAchievement(c, 'paydays');
  checkStateAchievements(c);
}

/* ---------- Laden / Speichern ---------- */

export async function loadAchievements(characterId: number, q: Queryable = db()): Promise<Entry> {
  const rows = await q.query<{ achievement_id: string; progress: number; unlocked_at: unknown }>(
    'SELECT `achievement_id`, `progress`, `unlocked_at` FROM `character_achievements` WHERE `character_id` = ?',
    [characterId],
  );
  const e = newEntry(characterId);
  for (const r of rows) {
    const def = BY_ID.get(String(r.achievement_id));
    if (!def) continue; // entfernte/umbenannte Definition: Zeile bleibt in der DB unangetastet
    const progress = Math.max(0, Math.min(def.target, Math.trunc(Number(r.progress) || 0)));
    const unlockedAt = parseDbDate(r.unlocked_at);
    e.rows.set(def.id, { progress: unlockedAt ? def.target : progress, unlockedAt, dirty: false });
    const v = unlockedAt ? def.target : progress;
    if (v > (e.stats.get(def.stat) ?? 0)) e.stats.set(def.stat, v);
  }
  entries.set(characterId, e);
  return e;
}

/** Geänderte Zeilen eines Charakters in einer Anweisung schreiben */
export async function saveAchievements(characterId: number, q: Queryable = db()): Promise<number> {
  const e = entries.get(characterId);
  if (!e) return 0;
  const changed = [...e.rows.entries()].filter(([, r]) => r.dirty);
  if (!changed.length) return 0;
  for (const [, r] of changed) r.dirty = false;
  try {
    await q.execute(
      `INSERT INTO \`character_achievements\` (\`character_id\`, \`achievement_id\`, \`progress\`, \`unlocked_at\`) VALUES ${changed.map(() => '(?, ?, ?, ?)').join(', ')}
       ON DUPLICATE KEY UPDATE \`progress\` = GREATEST(\`progress\`, VALUES(\`progress\`)), \`unlocked_at\` = COALESCE(\`unlocked_at\`, VALUES(\`unlocked_at\`))`,
      changed.flatMap(([id, r]) => [characterId, id, r.progress, r.unlockedAt ? toDbDateTime(r.unlockedAt) : null]),
    );
  } catch (err) {
    for (const [, r] of changed) r.dirty = true; // beim nächsten Durchlauf erneut versuchen
    throw err;
  }
  return changed.length;
}

/** Alle geänderten Stände schreiben; Einträge ohne geladenen Charakter danach verwerfen */
export async function saveAllAchievements(q: Queryable = db()): Promise<void> {
  const online = new Set([...characters.values()].map((c) => c.characterId));
  for (const id of [...entries.keys()]) {
    try {
      await saveAchievements(id, q);
      if (!online.has(id)) entries.delete(id);
    } catch (err) {
      log.error(`Erfolge von Charakter ${id} nicht gespeichert`, err);
    }
  }
}

/* ---------- Anzeige ---------- */

export interface AchievementView {
  id: string;
  title: string;
  description: string;
  category: AchievementCategory;
  icon: string;
  progress: number;
  target: number;
  unlocked: boolean;
  /** Freischaltdatum dd.MM.yyyy oder '' */
  unlockedAt: string;
}

export function achievementList(c: Character): { unlocked: number; total: number; list: AchievementView[] } {
  const e = entries.get(c.characterId);
  const list = ACHIEVEMENTS.map((a): AchievementView => {
    const r = e?.rows.get(a.id);
    const stat = e?.stats.get(a.stat) ?? 0;
    const unlocked = !!r?.unlockedAt;
    return {
      id: a.id,
      title: a.title,
      description: a.description,
      category: a.category,
      icon: a.icon,
      progress: unlocked ? a.target : Math.min(a.target, Math.max(r?.progress ?? 0, stat)),
      target: a.target,
      unlocked,
      unlockedAt: r?.unlockedAt ? formatGermanDate(r.unlockedAt) : '',
    };
  });
  return { unlocked: list.filter((x) => x.unlocked).length, total: list.length, list };
}

const fmt = (n: number) => n.toLocaleString('de-DE');

/** Kurzübersicht für /erfolge: Anzahl, die letzten Freischaltungen, die nächsten Ziele */
export function achievementSummary(c: Character): string {
  const { unlocked, total, list } = achievementList(c);
  const e = entries.get(c.characterId);
  const recent = ACHIEVEMENTS.filter((a) => e?.rows.get(a.id)?.unlockedAt)
    .sort((a, b) => e!.rows.get(b.id)!.unlockedAt!.getTime() - e!.rows.get(a.id)!.unlockedAt!.getTime())
    .slice(0, 3)
    .map((a) => a.title);
  const next = list
    .filter((x) => !x.unlocked && x.progress > 0)
    .sort((a, b) => b.progress / b.target - a.progress / a.target)
    .slice(0, 3)
    .map((x) => `${x.title} ${fmt(x.progress)}/${fmt(x.target)}`);
  let text = `${unlocked} von ${total} Erfolgen freigeschaltet.`;
  if (recent.length) text += ` Zuletzt: ${recent.join(', ')}.`;
  if (next.length) text += ` Als Nächstes: ${next.join(' · ')}.`;
  return `${text} Alle Erfolge findest du in der Profil-App deines Handys.`;
}

/* ---------- Gangwar (vorhandener Listener, gangwar.ts bleibt unverändert) ---------- */

export function handleShopFightEnd(fight: ShopFight, winnerId: number): void {
  const ids = winnerId === fight.ownerId ? fight.defenders : winnerId === fight.attackerId ? fight.attackers : null;
  if (!ids) return;
  for (const c of characters.values()) {
    // nur Teilnehmer, die noch in der Siegerfraktion sind
    if (ids.has(c.characterId) && c.fractionId === winnerId) trackAchievement(c, 'gangwarWins');
  }
}

/* ---------- Anmeldung ---------- */

/** Anmeldung; `subscribeShopFightEnd` = gangwar.onShopFightEnd (aus main.ts, siehe Kopfkommentar) */
export function registerAchievements(subscribeShopFightEnd?: (fn: (fight: ShopFight, winnerId: number) => void) => void): void {
  hooks.characterLoaded.add('achievements', async (p) => {
    const c = characterOf(p);
    if (!c) return;
    // ungespeicherter Stand eines vorherigen Ladevorgangs desselben Charakters zuerst schreiben
    if (entries.has(c.characterId)) await saveAchievements(c.characterId).catch((err) => log.error('Erfolge vor dem Neuladen speichern', err));
    await loadAchievements(c.characterId);
    checkStateAchievements(c);
  });
  hooks.playerLeaving.add('achievements', async (p) => {
    const c = characterOf(p);
    if (!c) return;
    checkStateAchievements(c);
    try {
      await saveAchievements(c.characterId);
      entries.delete(c.characterId);
    } catch (err) {
      // Eintrag bleibt; der 60-s-Speicherlauf versucht es erneut und verwirft ihn danach
      log.error(`Erfolge von Charakter ${c.characterId} beim Verlassen nicht gespeichert`, err);
    }
  });
  every('achievementsState', STATE_CHECK_MS, () => {
    for (const c of characters.values()) if (c.online) checkStateAchievements(c);
  });
  every('achievementsSave', SAVE_MS, () => saveAllAchievements());
  subscribeShopFightEnd?.(handleShopFightEnd);

  const send = (p: IvPlayer, c: Character) => p.triggerEvent('smartphone_setAchievements', JSON.stringify(achievementList(c)));
  onClient('achievements_request', [], (p) => {
    const c = characterOf(p);
    if (c) send(p, c);
  });
  command('/erfolge', ({ p, c }) => notify(p, 'yellow', 'Erfolge', achievementSummary(c), 20));
}

/** Für Tests */
export function resetAchievementsForTests(): void {
  entries.clear();
}
export function achievementEntryForTests(characterId: number): Entry | undefined {
  return entries.get(characterId);
}
