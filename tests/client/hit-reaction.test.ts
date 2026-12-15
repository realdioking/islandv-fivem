import { describe, expect, it } from 'vitest';

/** MELEEHIT 15.12.2026: Rückgabe des Überschusses nach nativem Nahkampftreffer (GTA-Trefferreaktion bleibt) */
describe('Nahkampf-Rückgabe', () => {
  it('zuerst Weste (so viel wie gesunken), Rest aufs Leben, nie mehr als verloren', async () => {
    const { splitRefund } = await import('../../src/client/modules/weapons');
    expect(splitRefund(33, 0, 50)).toEqual({ armour: 0, health: 33 });
    expect(splitRefund(33, 20, 30)).toEqual({ armour: 20, health: 13 });
    expect(splitRefund(33, 50, 0)).toEqual({ armour: 33, health: 0 });
    expect(splitRefund(33, 0, 10)).toEqual({ armour: 0, health: 10 });
    expect(splitRefund(-5, 10, 10)).toEqual({ armour: 0, health: 0 });
  });
});
