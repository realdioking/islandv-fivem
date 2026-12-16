import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** LOADKICK 16.12.2026 – Ladebildschirm zählt nicht mehr zur 5-Minuten-Login-Frist */
describe('Login-Frist und Ladefrist', () => {
  const src = readFileSync('src/server/auth/login.ts', 'utf8');
  it('Beitritt startet die Ladefrist, das Login-Fenster die Login-Frist', () => {
    expect(src).toMatch(/on\('playerJoining'[\s\S]*?armLoginTimer\(p, 'loading'\)/);
    expect(src).toMatch(/p\.dimension = loginBucket\(\);\n  armLoginTimer\(p\);\n  if \(entry\.mode === 'auto'\)/);
  });
  it('Ladefrist länger als Login-Frist, in /settings, eigener Kick-Text', () => {
    expect(src).toContain("export const LOADING_TIMEOUT_MS = 30 * 60_000;");
    expect(src).toContain("scaledSetting('auth.loadingTimeout'");
    expect(src).toContain("const text = phase === 'loading' ? LOADING_TIMEOUT_TEXT : LOGIN_TIMEOUT_TEXT;");
  });
});
