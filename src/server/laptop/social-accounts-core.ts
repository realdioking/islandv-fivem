import { cleanText } from '../../shared/validation';
import { BAD_FRACTION_MIN } from '../../shared/fractions';
import { SOCIAL_LIMITS, validateHandle } from './social-core';

/**
 * ISLAACC (Betreiberwunsch 14.12.2026, docs/specs/ISLAACC-islapic-konten.md) – reine Logik ohne Datenbank/FiveM:
 * Handle und Anzeigename der Organisationskonten, Zugriffsregeln, Suchbegriff und LIKE-Maskierung.
 * Getestet in tests/islapic-accounts.test.ts.
 */
export type OrgType = 'faction' | 'business';
export const isOrgType = (v: unknown): v is OrgType => v === 'faction' || v === 'business';

/** Eindeutiger Schlüssel eines bestehenden Organisationskontos (Spalte org_key, UNIQUE) */
export const orgKey = (type: OrgType, ownerId: number): string => `${type}:${ownerId}`;

/** Einstellungsgruppe einer Fraktion: Gangs/Darknet sind alle IDs ab 11 (shared/fractions.ts) */
export const factionGroup = (fractionId: number): 'faction' | 'gang' => (fractionId >= BAD_FRACTION_MIN ? 'gang' : 'faction');

const UMLAUTS: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };

/** Grundform des Handles aus dem Namen: klein, Umlaute umschrieben, Wörter mit „_“; zu lang → Anfangsbuchstaben */
export function orgHandleBase(name: string): string {
  const s = String(name ?? '')
    .toLowerCase()
    .replace(/[äöüß]/g, (ch) => UMLAUTS[ch] ?? ch)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '');
  const words = s.split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length) return '';
  const joined = words.join('_');
  const max = SOCIAL_LIMITS.handleMax;
  if (joined.length <= max) return joined;
  const initials = words.map((w) => w[0]).join('');
  if (initials.length >= SOCIAL_LIMITS.handleMin) return initials.slice(0, max);
  return joined.slice(0, max).replace(/_+$/, '');
}

/**
 * Handle-Kandidaten in fester Reihenfolge (nur gültige, nicht reservierte): Grundform, Grundform_2 … _N, zuletzt
 * „fraktion_<id>“ bzw. „firma_<id>“. Die Datenbank (UNIQUE) entscheidet, welcher frei ist.
 */
export function orgHandleCandidates(name: string, type: OrgType, ownerId: number, count = 20): string[] {
  const out: string[] = [];
  const push = (h: string) => {
    const v = validateHandle(h);
    if (!('error' in v) && !out.includes(v.handle)) out.push(v.handle);
  };
  const word = type === 'faction' ? 'fraktion' : 'firma';
  let base = orgHandleBase(name);
  if (base && base.length < SOCIAL_LIMITS.handleMin) base = `${base}_${word}`;
  const max = SOCIAL_LIMITS.handleMax;
  if (base) {
    push(base);
    for (let i = 2; i <= count; i++) {
      const suffix = `_${i}`;
      push(`${base.slice(0, max - suffix.length).replace(/[_.]+$/, '')}${suffix}`);
    }
  }
  push(`${word}_${ownerId}`);
  return out;
}

/** Anzeigename des Kontos aus dem Organisationsnamen (2–32 Zeichen, sonst „Fraktion 5“ / „Unternehmen 7“) */
export function orgDisplayName(name: string, type: OrgType, ownerId: number): string {
  const n = cleanText(name, SOCIAL_LIMITS.nameMax);
  if (n.length >= SOCIAL_LIMITS.nameMin) return n;
  return `${type === 'faction' ? 'Fraktion' : 'Unternehmen'} ${ownerId}`;
}

export interface OrgAccessInput {
  type: OrgType;
  /** Mitgliedschaft besteht (Fraktion bzw. Unternehmen = Besitzer des Kontos) */
  member: boolean;
  /** Fraktionsrang (bei Unternehmen ohne Bedeutung) */
  rank: number;
  /** Unternehmen: Besitzer bzw. Manager (coOwner) */
  owner: boolean;
  manager: boolean;
  /** Fraktion: suspendiert */
  suspended: boolean;
  /** von der Leitung vergebener Zugriff (social_account_access) */
  granted: boolean;
}
export interface OrgAccessRules {
  /** Ab diesem Fraktionsrang immer Zugriff und Vergabe (Einstellung social.orgFactionRank, Standard 12) */
  factionRank: number;
  /** Unternehmen: Manager wie Besitzer (Einstellung social.orgBusinessManagers, Standard aus) */
  businessManagers: boolean;
}
export interface OrgAccessResult {
  access: boolean;
  /** Zugriff ohne Vergabe (Rang bzw. Besitzer) */
  byRank: boolean;
  /** darf anderen Mitgliedern Zugriff geben/entziehen */
  canGrant: boolean;
}

/**
 * Zugriffsregel: Ohne Mitgliedschaft nie (Austritt/Entlassung → Zugriff verfällt sofort, auch eine alte Vergabe zählt
 * nicht mehr). Fraktion: Rang ≥ social.orgFactionRank immer, sonst nur mit Vergabe; Suspendierte nie.
 * Unternehmen: Besitzer immer (Manager nur mit Einstellung), sonst nur mit Vergabe.
 */
export function orgAccess(i: OrgAccessInput, r: OrgAccessRules): OrgAccessResult {
  if (!i.member) return { access: false, byRank: false, canGrant: false };
  const byRank = i.type === 'faction' ? i.rank >= r.factionRank : i.owner || (r.businessManagers && i.manager);
  const blocked = i.type === 'faction' && i.suspended;
  return { access: !blocked && (byRank || i.granted), byRank, canGrant: !blocked && byRank };
}

/* ---------- Suche ---------- */

export const SEARCH_MIN = 2;
export const SEARCH_MAX = 32;
export const SEARCH_LIMIT = 20;

/** Suchbegriff: bereinigt, führendes „@“ entfernt, 2–32 Zeichen */
export function searchTerm(raw: string): { term: string } | { error: string } {
  const term = cleanText(String(raw ?? ''), SEARCH_MAX * 2)
    .replace(/^@+/, '')
    .trim()
    .slice(0, SEARCH_MAX);
  if (term.length < SEARCH_MIN) return { error: `Bitte mindestens ${SEARCH_MIN} Zeichen eingeben.` };
  return { term };
}

/** Platzhalter für LIKE maskieren (Standard-Escape-Zeichen von MariaDB ist „\“) */
export const escapeLike = (s: string): string => s.replace(/[\\%_]/g, (m) => `\\${m}`);
