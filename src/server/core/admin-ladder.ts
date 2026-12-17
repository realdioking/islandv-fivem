/**
 * ADMINLEITER 17.12.2026 (Betreiber: „neue Adminränge eigene Stufen bekommen und man auswählen kann wo sie zwischen
 * gepackt werden … die Ränge die hoch gehen verschieben sich um eine Stufe hoch und die Rechtkopplung soll das
 * mitmachen“; „Gamedesigner soll kein Adminrang sein sondern Zusatzrang“).
 *
 * Reiner Zustand ohne Datenbank (gefüllt von admin/ranks.ts), damit core/rights.ts ihn ohne Zyklus nutzen kann.
 *
 * - Jeder Rang hat eine feste **ID** und eine **Stufe** (Position 1…n in der Leiter, 1 = niedrigster).
 *   Grundränge haben die IDs ihrer bisherigen Level: 2 Einreisebeamter … 8 Projektleiter. Eigene Ränge ab ID 9.
 * - Rechte (Mindestrang) und Accounts (`account.adminRankId`) zeigen auf **IDs** – wird ein Rang eingefügt, rücken die
 *   Stufen darüber hoch und die Rechte wandern mit, ohne dass sich eine Zahl in der Datenbank ändert.
 * - ID 1 ist keine Leiterstufe mehr, sondern die Schwelle „alle Teamränge + Gamedesigner“ (bisher Mindestrang 1 =
 *   ab Gamedesign). Gamedesigner ist jetzt eine Zusatzrolle (`account_roles.gamedesign`) und erhält genau diese Rechte.
 * - `account.adminLevel` bleibt als **Vergleichsstufe** bestehen (höchster Grundrang ≤ eigener Rang): alle festen
 *   Abfragen wie `adminLevel(p) >= 6` und der Client (Noclip ab 4) behalten ihre Bedeutung.
 */
export const TEAM_THRESHOLD_ID = 1;
export const OWNER_ID = 8;
export const BUILTIN_IDS: readonly number[] = [2, 3, 4, 5, 6, 7, 8];

export interface LadderRank {
  id: number;
  name: string;
  builtin: boolean;
}

/** Aktive Ränge von unten nach oben */
let ladder: LadderRank[] = [
  { id: 2, name: 'Einreisebeamter', builtin: true },
  { id: 3, name: 'Supporter', builtin: true },
  { id: 4, name: 'Moderator', builtin: true },
  { id: 5, name: 'Administrator', builtin: true },
  { id: 6, name: 'Superadministrator', builtin: true },
  { id: 7, name: 'Manager', builtin: true },
  { id: 8, name: 'Projektleiter', builtin: true },
];
let posById = new Map<number, number>();
const DEFAULT_LADDER = ladder.map((r) => ({ ...r }));

function index(): void {
  posById = new Map(ladder.map((r, i) => [r.id, i + 1]));
}
index();

/** Leiter ersetzen (von unten nach oben). Projektleiter muss oben stehen – sonst bleibt die alte Leiter. */
export function setLadder(list: readonly LadderRank[]): boolean {
  if (list.length === 0 || list[list.length - 1]!.id !== OWNER_ID || new Set(list.map((r) => r.id)).size !== list.length) return false;
  ladder = list.map((r) => ({ ...r }));
  index();
  return true;
}
export function resetLadder(): void {
  ladder = DEFAULT_LADDER.map((r) => ({ ...r }));
  index();
}

export const ladderRanks = (): readonly LadderRank[] => ladder;
export const ownerPos = (): number => ladder.length;

/**
 * Stufe einer Rang-ID: Leiterstufe; ID 1 (Teamschwelle) → 1; unbekannt/archiviert → über dem Projektleiter (= niemand).
 * Als Mindestrang verstanden heißt das: unbekannte Rang-ID in einem Recht → nur noch der Projektleiter.
 */
export function stageOf(id: number): number {
  if (id === TEAM_THRESHOLD_ID) return 1;
  return posById.get(id) ?? ownerPos() + 1;
}
export const isLadderRank = (id: number): boolean => posById.has(id);
export const rankAtStage = (stage: number): LadderRank | undefined => ladder[stage - 1];
export const ladderName = (id: number): string | undefined => ladder.find((r) => r.id === id)?.name;

/** Vergleichsstufe (bisheriges Level) eines Rangs: höchster Grundrang, der nicht über ihm steht; mindestens 2 */
export function compatLevel(id: number): number {
  const stage = posById.get(id);
  if (stage === undefined) return 0;
  let level = 2;
  for (const r of ladder.slice(0, stage)) if (r.builtin) level = r.id;
  return level;
}

/** Rang-ID eines Accounts: eigener Rang (aktiv) oder Grundrang seines Levels; 0 = kein Rang */
export function rankIdFor(level: number, rankId: number | null | undefined): number {
  if (rankId && posById.has(rankId)) return rankId;
  if (level <= 0) return 0;
  return posById.has(level) ? level : 0; // Alt-Level 1 (Gamedesign) ist kein Rang mehr (V121 → Zusatzrolle)
}

/** Stufe eines Accounts (0 = kein Rang) */
export function stageForAccount(level: number, rankId: number | null | undefined): number {
  const id = rankIdFor(level, rankId);
  return id ? stageOf(id) : 0;
}
