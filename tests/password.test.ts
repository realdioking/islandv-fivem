import { describe, expect, it } from 'vitest';
import { checkPassword, hashPassword, legacySha1, verifyScrypt } from '../src/server/core/password';

describe('legacySha1 (Kompatibilität zum RageMP-Login)', () => {
  it('entspricht SHA1 in Kleinbuchstaben-Hex', () => {
    expect(legacySha1('test')).toBe('a94a8fe5ccb19ba61c4c0873d391e987982fbbd3');
  });
  it('ersetzt Nicht-ASCII-Zeichen wie .NET Encoding.ASCII durch "?"', () => {
    expect(legacySha1('Pässwort')).toBe(legacySha1('P?sswort'));
  });
});

describe('neues Passwortformat', () => {
  it('erzeugt und prüft scrypt-Hashes', async () => {
    const h = await hashPassword('geheim123');
    expect(h.startsWith('scrypt$')).toBe(true);
    expect(h.length).toBeLessThanOrEqual(128);
    expect(await verifyScrypt('geheim123', h)).toBe(true);
    expect(await verifyScrypt('falsch', h)).toBe(false);
  });
  it('akzeptiert Altpasswort und fordert Upgrade an', async () => {
    const r = await checkPassword('test', 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd3', null);
    expect(r).toEqual({ ok: true, needsUpgrade: true });
    expect(await checkPassword('nope', 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd3', null)).toEqual({ ok: false, needsUpgrade: false });
  });
  it('bevorzugt den neuen Hash, wenn vorhanden', async () => {
    const h = await hashPassword('neu');
    expect((await checkPassword('neu', 'irrelevant', h)).ok).toBe(true);
    expect((await checkPassword('test', 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd3', h)).ok).toBe(false);
  });
});
