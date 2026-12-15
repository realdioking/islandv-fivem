import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it, vi } from 'vitest';

/**
 * ISLAND2 15.12.2026 – Dynamic Island und Handy-Startbildschirm (docs/specs/ISLAND2-dynamic-island.md):
 * schmaler, immer schwarz, Lauftext nur bei Überlänge, Island im geöffneten Handy anklickbar → Anruffenster,
 * Anruf-App zeigt während eines Anrufs sofort die Anrufansicht, das Handy fährt aus der Lage der Island heraus,
 * App-Raster endet über dem Home-Balken. Statische Prüfung + Logik von IslandContent.vue; ersetzt keine Sichtprüfung.
 */
const ui = (p: string) => readFileSync(`ui/src/${p}`, 'utf8');
const between = (s: string, a: string, b: string) => s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a)));

/** <script> von IslandContent.vue als Modul laden (keine Importe darin) */
const dir = mkdtempSync(join(tmpdir(), 'island-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
async function islandContent(): Promise<Record<string, any>> {
  const src = ui('components/hud/IslandContent.vue');
  const script = src.slice(src.indexOf('<script>') + 8, src.indexOf('</script>'));
  const file = join(dir, 'island-content.mjs');
  writeFileSync(file, script);
  return (await import(pathToFileURL(file).href)).default;
}

describe('IslandContent (Lauftext nur bei Überlänge)', () => {
  it('misst erst nach dem Aufklappen; Lauftext nur, wenn der Text breiter ist; Dauer nach Länge', async () => {
    vi.useFakeTimers();
    const C = await islandContent();
    const vm: Record<string, any> = { run: true, duration: 8, $refs: { box: { clientWidth: 100 }, txt: { scrollWidth: 60 } } };
    for (const [k, f] of Object.entries(C.methods as Record<string, (...a: unknown[]) => unknown>)) vm[k] = f.bind(vm);
    vm.remeasure();
    expect(vm.run).toBe(false);
    vi.advanceTimersByTime(449);
    expect(vm.run).toBe(false);
    vi.advanceTimersByTime(1);
    expect(vm.run).toBe(false); // passt hinein → kein Lauftext
    vm.$refs.txt.scrollWidth = 300;
    vm.remeasure();
    vi.advanceTimersByTime(450);
    expect(vm.run).toBe(true);
    expect(vm.duration).toBe(Math.round((400 / 100) * 3.2)); // 13 s
    // während des Aufklappens (Island noch schmal) nicht messen
    vm.$refs.box.clientWidth = 3;
    vm.remeasure();
    vi.advanceTimersByTime(450);
    expect(vm.run).toBe(false);
    vm.cleanup();
    vm.cleanup(); // wiederholbar (beforeDestroy und beforeUnmount)
    vi.useRealTimers();
  });

  it('neu gemessen wird bei Textwechsel (Watcher) und Breitenänderung (ResizeObserver), nicht im Takt', () => {
    const src = ui('components/hud/IslandContent.vue');
    expect(src).toContain('text: { handler: "remeasure", immediate: true }');
    expect(src).toContain('new ResizeObserver(() => this.remeasure())');
    expect(src).not.toMatch(/setInterval|requestAnimationFrame/);
    expect(src).toMatch(/\.pic_run \{ padding-left: 100%; animation: pic_scroll/);
    expect(src).toMatch(/beforeDestroy\(\) \{\s*this\.cleanup\(\)\s*\},\s*beforeUnmount\(\) \{\s*this\.cleanup\(\)/);
  });
});

describe('Island: schmaler und immer schwarz (beide Designs)', () => {
  it('HUD: 14vh aktiv, schwarz, kein grüner Klingel-Hintergrund; Inhalt aus IslandContent', () => {
    const src = ui('components/hud/PhoneIsland.vue');
    expect(src).toContain('.pi_wide { width: 14vh; }');
    expect(src).not.toContain('.pi_ringing { background');
    expect(src).toContain('<IslandContent v-else :mode="mode" :shown="shown" :msg-key="msgKey" />');
    const alt = ui('style/theme/alt/phone-island.css');
    expect(between(alt, 'body:not(.theme-new) .pi_island {', '}')).toContain('background: #000;');
    expect(alt).not.toMatch(/\.pi_ringing \{[^}]*background/);
    expect(alt).not.toContain('width: 21vh');
    expect(alt).toMatch(/body:not\(\.theme-new\) \.pi_wrap \{\s*right: 4\.5vh;/);
  });

  it('Herausholen: Island verschwindet ohne Wegrutschen, erscheint nach dem Wegstecken erst am Ziel (beide Designs)', () => {
    const src = ui('components/hud/PhoneIsland.vue');
    expect(src).toContain('.pi_t-leave-active { transition: opacity 0.08s linear; }');
    expect(src).toContain('.pi_wrap.pi_handover .pi_phone { animation: pi_back 0.3s linear; }');
    expect(src).not.toContain('body.theme-new .pi_wrap.pi_handover');
  });
});

describe('Island im geöffneten Handy', () => {
  const src = ui('components/window/Smartphone.vue');
  it('gleiche Lage/Größe/Farbe, anklickbar bei Anruf/Klingeln, keine zweite Kamera-Island', () => {
    expect(src).toContain(`<div class="spn_island" v-if="$theme.current === 'new' && !live"></div>`);
    expect(src).toMatch(/<div v-if="live" class="spn_live"[^>]*@click="openLive\(\)">\s*<IslandContent :mode="live.mode" :shown="live.shown" :msg-key="live.msgKey" \/>/);
    const css = between(src, '\n.spn_live {', '}');
    for (const d of ['top: 1.9vh;', 'left: 12.5vh;', 'width: 14vh;', 'background: #000;', 'pointer-events: auto;']) expect(css).toContain(d);
    expect(between(src, 'body.theme-new .spn_live {', '}')).toContain('top: 1.2vh;');
    expect(src).toContain('clickable: pi.mode !== "message"');
    expect(src).toContain('this.show(pi.call.state ? "phoneCall" : "groups")');
  });

  it('meldet das Öffnen/Wegstecken sofort an die Island (kein 300-ms-Versatz)', () => {
    expect(src).toMatch(/this\.island = \(window\.components && window\.components\.PhoneIsland\) \|\| null\s*if \(this\.island\) this\.island\.setOpen\(true\)/);
    expect(src).toMatch(/beforeDestroy\(\) \{[\s\S]*?if \(this\.island\) this\.island\.setOpen\(false\)/);
  });

  it('Design „Alt“: Handy fährt aus der Lage der Island heraus (nur wenn sie sichtbar war)', () => {
    expect(src).toMatch(/body:not\(\.theme-new\) \[data-slide="phone"\]:not\(\.spn_full\) \{\s*animation: spn_in/);
    expect(src).toMatch(/body:not\(\.theme-new\) \[data-slide="phone"\]:not\(\.spn_full\)\.iv-out \{\s*animation: spn_out/);
  });

  it('Startbildschirm: App-Bereich endet über dem Home-Balken', () => {
    expect(between(src, '\n.sp_home_scroll {', '}')).toContain('height: 43vh;');
  });
});

describe('Anruf-App während eines Anrufs', () => {
  it('zeigt sofort die Anrufansicht bzw. „Eingehender Anruf“ statt des Ziffernblatts', async () => {
    const src = ui('components/window/smartphoneApps/phoneCall.vue');
    const mounted = between(src, 'mounted: function () {', "mp.trigger('smartphone_requestCalls')");
    const run = (call: Record<string, unknown> | null) => {
      const vm = { window: 'number', callData: { name: '', callTime: '00:00:00' } };
      const g = globalThis as Record<string, unknown>;
      g.window = { components: call ? { PhoneIsland: { call } } : {} };
      new Function(mounted.replace('mounted: function () {', '')).call(vm);
      delete g.window;
      return vm;
    };
    expect(run({ state: 'active', name: 'Max', number: '555' })).toMatchObject({ window: 'call', callData: { name: 'Max' } });
    expect(run({ state: 'outgoing', name: '', number: '555' })).toMatchObject({ window: 'call', callData: { name: '555' } });
    expect(run({ state: 'ringing', name: '', number: '777' })).toMatchObject({ window: 'getCall', callData: { name: '777' } });
    expect(run({ state: '', name: '', number: '' })).toMatchObject({ window: 'number' });
    expect(run(null)).toMatchObject({ window: 'number' });
  });
});
