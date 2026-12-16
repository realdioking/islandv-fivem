import type { Migration } from '../core/migrations';
import { validateHandle } from '../laptop/social-core';

/**
 * V109 RENAME Islapic-Handles (Betreiber 16.12.2026: „ich will die @handle auch umstellen“). Fraktionskonten wurden mit
 * einem Handle aus dem damaligen Fraktionsnamen angelegt (social-accounts-core.ts orgHandleBase: zu lange Namen →
 * Anfangsbuchstaben, z. B. „Los Santos Police Department“ → @lspd, „Department of Justice“ → @doj). V107/V108 haben nur
 * Namen umgestellt; hier folgt das Handle der Fraktionskonten (owner_type 'faction', nicht aufgelöst):
 *
 * - Ganze Handle-Teile (getrennt durch „_“ oder „.“, Ziffern-Suffix erlaubt) werden ersetzt: lspd → sapd, lsmd → samd,
 *   doj → gov. Eigene Zusätze bleiben (z. B. @lspd_academy → @sapd_academy).
 * - Ist das neue Handle vergeben oder ungültig, wird „_2“ … „_9“ angehängt; geht nichts, bleibt das alte (Log).
 * - Es gibt keine gespeicherten Erwähnungen (Beiträge, Likes, Follows verweisen über die Profil-ID) – alte @-Namen im
 *   Fließtext alter Beiträge bleiben als Text stehen.
 * - `handle_changed_at` bleibt unverändert (keine Wartezeit für die Fraktion durch die Umstellung).
 * Mehrfach ausführbar (umgestellte Handles enthalten keine alten Teile mehr); Backup vorher.
 */
export const HANDLE_RENAMES: Readonly<Record<string, string>> = { lspd: 'sapd', lsmd: 'samd', doj: 'gov' };

/** Neues Handle oder null, wenn kein alter Teil enthalten ist. Teil = Wort zwischen „_“/„.“ mit optionalen Ziffern. */
export function renamedFractionHandle(handle: string): string | null {
  let changed = false;
  const out = String(handle ?? '')
    .split(/([_.])/)
    .map((part) => {
      const m = /^([a-z]+)(\d*)$/.exec(part);
      const repl = m ? HANDLE_RENAMES[m[1]!] : undefined;
      if (!m || repl === undefined) return part;
      changed = true;
      return repl + m[2];
    })
    .join('');
  return changed ? out : null;
}

/** Kandidaten in fester Reihenfolge: neues Handle, dann mit _2 … _9 (gekürzt auf die Höchstlänge), nur gültige */
export function fractionHandleCandidates(handle: string): string[] {
  const next = renamedFractionHandle(handle);
  if (!next) return [];
  const out: string[] = [];
  const push = (h: string) => {
    const v = validateHandle(h);
    if (!('error' in v) && !out.includes(v.handle)) out.push(v.handle);
  };
  push(next);
  for (let i = 2; i <= 9; i++) push(`${next.slice(0, 20 - 2).replace(/[_.]+$/, '')}_${i}`);
  return out;
}

const v109: Migration = {
  version: 109,
  name: 'social_fraction_handles',
  backupFirst: true,
  async up(ctx) {
    if (!(await ctx.tableExists('social_profiles')) || !(await ctx.columnExists('social_profiles', 'owner_type'))) return;
    const rows = await ctx.db.query("SELECT `character_id`, `handle` FROM `social_profiles` WHERE `owner_type` = 'faction' AND `deleted_at` IS NULL");
    let changed = 0;
    for (const r of rows) {
      const old = String(r.handle ?? '');
      const candidates = fractionHandleCandidates(old);
      if (!candidates.length) continue;
      let done = false;
      for (const h of candidates) {
        const [taken] = await ctx.db.query('SELECT 1 AS `x` FROM `social_profiles` WHERE `handle` = ? LIMIT 1', [h]);
        if (taken) continue;
        const res = await ctx.db.execute('UPDATE IGNORE `social_profiles` SET `handle` = ? WHERE `character_id` = ? AND `handle` = ?', [h, r.character_id as number, old]);
        if (res.affectedRows > 0) {
          ctx.log(`social_profiles: @${old} → @${h}`);
          changed++;
          done = true;
          break;
        }
      }
      if (!done) ctx.log(`FEHLER social_profiles: kein freies neues Handle für @${old} – bleibt unverändert`);
    }
    ctx.log(`social_profiles: ${changed} Fraktions-Handle(s) umgestellt`);
  },
};

export const SOCIAL_FRACTION_HANDLE_MIGRATIONS: readonly Migration[] = [v109];
