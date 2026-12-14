import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * UPLOAD (14.12.2026, docs/specs/UPLOAD-bilder.md): Client-Brücke NUI → latentes Server-Event → Antwort an die
 * anfragende Komponente; IslaPic-Beitrag hängt den Foto-Token hinter Gebiet/Straße an. Ingame nicht geprüft.
 */
type Fn = (...a: unknown[]) => unknown;
const local = new Map<string, Fn[]>();
const net = new Map<string, Fn[]>();
const latent: { name: string; bps: number; args: unknown[] }[] = [];
const remote: { name: string; args: unknown[] }[] = [];
const nui: { target: string; method: string; args: unknown[] }[] = [];
Object.assign(globalThis, {
  on: (n: string, f: Fn) => local.set(n, [...(local.get(n) ?? []), f]),
  onNet: (n: string, f: Fn) => net.set(n, [...(net.get(n) ?? []), f]),
  emit: () => undefined,
  emitNet: (name: string, ...args: unknown[]) => remote.push({ name, args }),
  TriggerLatentServerEvent: (name: string, bps: number, ...args: unknown[]) => latent.push({ name, bps, args }),
  SendNuiMessage: (json: string) => nui.push(JSON.parse(json) as { target: string; method: string; args: unknown[] }),
  PlayerPedId: () => 1,
  GetEntityCoords: () => [100, 200, 30],
  GetNameOfZone: () => 'SANDY',
  GetLabelText: () => 'Sandy Shores',
  GetStreetNameAtCoord: () => [11, 0],
  GetStreetNameFromHashKey: () => 'Algonquin Blvd',
});

let U: typeof import('../../src/client/modules/upload');
const fire = async (map: Map<string, Fn[]>, name: string, ...args: unknown[]) => {
  for (const f of map.get(name) ?? []) await f(...args);
  await new Promise((r) => setTimeout(r, 0));
};
const results = () => nui.filter((m) => m.method === 'uploadResult').map((m) => ({ target: m.target, id: m.args[0], data: JSON.parse(String(m.args[1])) as Record<string, unknown> }));

beforeAll(async () => {
  U = await import('../../src/client/modules/upload');
  (await import('../../src/client/modules/laptop')).initLaptop(); // ruft initUpload auf
});
beforeEach(() => {
  latent.length = 0;
  remote.length = 0;
  nui.length = 0;
  U.resetUploadClient();
  vi.useRealTimers();
});

describe('Bild-Upload (Client)', () => {
  it('sendet latent mit Bandbreitenlimit und gibt die Antwort an die anfragende Komponente', async () => {
    await fire(local, 'upload_image', 'SOCIAL', 'social_post', 5, 'data:image/jpeg;base64,AAAA');
    expect(latent).toEqual([{ name: 'upload_image', bps: U.UPLOAD_BPS, args: ['social_post', 5, 'data:image/jpeg;base64,AAAA'] }]);
    expect(remote).toHaveLength(0); // nicht als normales Event
    await fire(net, 'upload_image_result', 5, JSON.stringify({ ok: true, token: 'x' }));
    expect(results()).toEqual([{ target: 'SOCIAL', id: 5, data: { ok: true, token: 'x' } }]);
    await fire(net, 'upload_image_result', 5, '{}'); // doppelt/unerwartet → ignoriert
    expect(results()).toHaveLength(1);
  });

  it('nur erlaubte Komponenten, gültige Anfrage, ein Upload gleichzeitig, Größe begrenzt', async () => {
    await fire(local, 'upload_image', 'FREMD', 'social_post', 1, 'AAAA');
    expect(latent).toHaveLength(0);
    expect(nui).toHaveLength(0);
    await fire(local, 'upload_image', 'SOCIAL', 'social_post', 2, 'x'.repeat(U.UPLOAD_MAX_CHARS + 1));
    await fire(local, 'upload_image', 'SOCIAL', '../böse', 3, 'AAAA');
    await fire(local, 'upload_image', 'SOCIAL', 'social_post', 4, 'AAAA');
    await fire(local, 'upload_image', 'SOCIAL', 'social_post', 6, 'AAAA');
    expect(latent).toHaveLength(1);
    expect(results().map((r) => [r.id, r.data.error])).toEqual([
      [2, 'Das Bild ist zu groß.'],
      [3, 'Unbekannter Upload.'],
      [6, 'Es läuft schon ein Upload – bitte warten.'],
    ]);
  });

  it('ohne Antwort des Servers nach Zeitlimit als fehlgeschlagen gemeldet', async () => {
    vi.useFakeTimers();
    await (local.get('upload_image')![0]!)('SOCIAL', 'social_avatar', 9, 'AAAA');
    vi.advanceTimersByTime(U.UPLOAD_TIMEOUT_MS + 1);
    expect(results()).toEqual([{ target: 'SOCIAL', id: 9, data: { ok: false, error: 'Keine Antwort vom Server – bitte erneut versuchen.' } }]);
    vi.useRealTimers();
  });

  it('Team-Löschung wird an den Server weitergeleitet, Löschmeldung an die Komponenten', async () => {
    await fire(net, 'upload_image_delete', 'T'.repeat(32), 'Grund');
    expect(remote).toEqual([{ name: 'upload_image_delete', args: ['T'.repeat(32), 'Grund'] }]);
    await fire(net, 'upload_image_deleted', 'T'.repeat(32));
    expect(nui.filter((m) => m.method === 'imageDeleted')).toEqual([expect.objectContaining({ target: 'SOCIAL', args: ['T'.repeat(32)] })]);
  });

  it('IslaPic-Beitrag: Foto-Token hinter Gebiet/Straße (mit und ohne Ort)', async () => {
    await fire(net, 'laptop_social_post', 'Hallo', 0, true, 'TOKEN');
    await fire(net, 'laptop_social_post', 'Hallo', 0, false, 'TOKEN');
    await fire(net, 'laptop_social_post', 'Hallo', 2, false);
    expect(remote.map((r) => r.args)).toEqual([
      ['Hallo', 0, true, 'Sandy Shores', 'Algonquin Blvd', 'TOKEN'],
      ['Hallo', 0, false, '', '', 'TOKEN'],
      ['Hallo', 2, false, '', '', ''],
    ]);
  });
});
