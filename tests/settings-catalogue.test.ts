import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * 13.12.2026 Settings-Audit („alle Caps/Cooldowns live änderbar“): statischer Katalog-Check über alle Server-Module.
 * Jeder fest angegebene Einstellungsschlüssel (defineSetting key, tunedSetting/scaledSetting erstes Argument) ist
 * gültig und nur einmal vergeben – ein doppelter Schlüssel würde sonst erst beim Serverstart (defineSetting wirft)
 * auffallen. Zusammengesetzte Schlüssel (Template-Strings) prüft defineSetting zur Laufzeit.
 */
const ROOT = join(__dirname, '..', 'src', 'server');
const KEY = /^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

function settingKeys(): { key: string; file: string }[] {
  const out: { key: string; file: string }[] = [];
  for (const f of files(ROOT)) {
    if (f.endsWith(join('core', 'server-settings.ts')) || f.endsWith(join('core', 'tuning.ts'))) continue;
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/defineSetting\(\{\s*key:\s*'([^']+)'/g)) out.push({ key: m[1]!, file: f });
    for (const m of src.matchAll(/(?:tunedSetting|scaledSetting)\(\s*'([^']+)'/g)) out.push({ key: m[1]!, file: f });
  }
  return out;
}

describe('Einstellungs-Katalog', () => {
  const keys = settingKeys();
  it('findet die Einstellungen der Systeme (Audit 13.12.2026)', () => {
    expect(keys.length).toBeGreaterThan(250);
    for (const k of ['loans.maxActivePerCharacter', 'loans.maxExtendDays', 'support.requestCooldownSeconds', 'garage.impoundFee', 'casino.rouletteMaxBet', 'business.foundingPrice'])
      expect(keys.map((x) => x.key)).toContain(k);
  });
  it('Schlüssel gültig und eindeutig', () => {
    const seen = new Map<string, string>();
    for (const { key, file } of keys) {
      expect(key, file).toMatch(KEY);
      expect(seen.get(key), `${key} doppelt: ${file}`).toBeUndefined();
      seen.set(key, file);
    }
  });
});
