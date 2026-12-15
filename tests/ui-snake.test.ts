import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * SNAKE 15.12.2026 – Ringle (ui/src/components/window/smartphoneApps/snake.vue): Spiellogik ohne Browser geprüft
 * (Schritt, Eingabe-Puffer, keine Umkehr, Wachsen, Game Over, Futter nie auf der Schlange). Ersetzt keine Sichtprüfung.
 */
const dir = mkdtempSync(join(tmpdir(), 'snake-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function snake(): Promise<Record<string, any>> {
  const src = readFileSync('ui/src/components/window/smartphoneApps/snake.vue', 'utf8');
  let script = src.slice(src.indexOf('<script>') + 8, src.indexOf('</script>'));
  script = script.replace(/^\s*import .*$/gm, '').replace('Windows.register(', '(');
  const file = join(dir, 'snake.mjs');
  writeFileSync(file, script);
  return (await import(pathToFileURL(file).href)).default;
}

function vmOf(C: Record<string, any>, g: Record<string, unknown>): Record<string, any> {
  const vm: Record<string, any> = { ...C.data(), windowName: 'game', g: { dir: null, queue: [], apple: null, ...g } };
  for (const [k, f] of Object.entries(C.methods as Record<string, (...a: unknown[]) => unknown>)) vm[k] = f.bind(vm);
  return vm;
}

describe('Ringle (Snake)', () => {
  it('Eingabe-Puffer: zwei schnelle Richtungen nacheinander, direkte Umkehr wird verworfen', async () => {
    const C = await snake();
    const vm = vmOf(C, { cols: 10, rows: 10, head: { x: 5, y: 5 }, trail: [{ x: 5, y: 5 }] });
    vm.g.dir = 'ArrowRight';
    vm.onKeyPress({ keyCode: 37 }); // Umkehr
    expect(vm.g.queue).toEqual([]);
    vm.onKeyPress({ keyCode: 38 });
    vm.onKeyPress({ keyCode: 37 });
    vm.onKeyPress({ keyCode: 40 }); // Puffer voll (2)
    expect(vm.g.queue).toEqual(['ArrowUp', 'ArrowLeft']);
    vm.step();
    expect(vm.g.head).toEqual({ x: 5, y: 4 });
    vm.step();
    expect(vm.g.head).toEqual({ x: 4, y: 4 });
  });
  it('Rand: auf der anderen Seite wieder herein; Länge bleibt bei 5', async () => {
    const C = await snake();
    const vm = vmOf(C, { cols: 10, rows: 10, head: { x: 0, y: 3 }, trail: [{ x: 0, y: 3 }], dir: 'ArrowLeft' });
    vm.step();
    expect(vm.g.head).toEqual({ x: 9, y: 3 });
    for (let i = 0; i < 8; i++) vm.step();
    expect(vm.g.trail).toHaveLength(5);
  });
  it('Futter: wächst um 1, maximale Länge zählt mit, neues Futter nie auf der Schlange', async () => {
    const C = await snake();
    const vm = vmOf(C, { cols: 3, rows: 2, head: { x: 0, y: 0 }, trail: [{ x: 0, y: 0 }], dir: 'ArrowRight', apple: { x: 1, y: 0 } });
    vm.step();
    expect(vm.tail).toBe(6);
    expect(vm.maxTail).toBe(6);
    const onSnake = vm.g.trail.some((t: { x: number; y: number }) => t.x === vm.g.apple.x && t.y === vm.g.apple.y);
    expect(onSnake).toBe(false);
  });
  it('Biss in den eigenen Körper → Game Over (Leertaste startet neu)', async () => {
    const C = await snake();
    const trail = [{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 2 }, { x: 4, y: 3 }, { x: 3, y: 3 }];
    const vm = vmOf(C, { cols: 10, rows: 10, head: { x: 3, y: 3 }, trail, dir: 'ArrowUp' });
    vm.tail = 6;
    vm.step(); // nach oben auf (3,2) – Teil des Körpers
    expect(vm.gameOver).toBe(true);
  });
  it('Geschwindigkeit wie bisher: 9 + (Länge − 5) / 3 Schritte je Sekunde', async () => {
    const C = await snake();
    const vm = vmOf(C, {});
    expect(vm.stepMs()).toBeCloseTo(1000 / 9);
    vm.tail = 11;
    expect(vm.stepMs()).toBeCloseTo(1000 / 11);
    expect(C.computed.speed.call({ tail: 5 })).toBe(888); // Anzeige wie bisher (Screenshot: 888)
  });
});
