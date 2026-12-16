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
    expect(between(alt, 'body:not(.theme-new-phone) .pi_island {', '}')).toContain('background: #000;');
    expect(alt).not.toMatch(/\.pi_ringing \{[^}]*background/);
    expect(alt).not.toContain('width: 21vh');
    expect(alt).toMatch(/body:not\(\.theme-new-phone\) \.pi_wrap \{\s*right: 4\.5vh;/);
  });

  it('Herausholen: Island verschwindet ohne Wegrutschen, erscheint nach dem Wegstecken erst am Ziel (beide Designs)', () => {
    const src = ui('components/hud/PhoneIsland.vue');
    expect(src).toContain('.pi_t-leave-active { transition: opacity 0.08s linear; }');
    expect(src).toContain('.pi_wrap.pi_handover .pi_phone { animation: pi_back 0.3s linear; }');
    expect(src).not.toContain('body.theme-new-phone .pi_wrap.pi_handover');
  });
});

describe('Island im geöffneten Handy', () => {
  const src = ui('components/window/Smartphone.vue');
  it('gleiche Lage/Größe/Farbe, anklickbar bei Anruf/Klingeln, keine zweite Kamera-Island', () => {
    expect(src).toContain(`<div class="spn_island" v-if="$theme.areas.phone === 'new' && !live"></div>`);
    expect(src).toMatch(/<div v-if="live" class="spn_live"[^>]*@click="openLive\(\)">\s*<IslandContent :mode="live.mode" :shown="live.shown" :msg-key="live.msgKey" \/>/);
    const css = between(src, '\n.spn_live {', '}');
    for (const d of ['top: 1.9vh;', 'left: 12.5vh;', 'width: 14vh;', 'background: #000;', 'pointer-events: auto;']) expect(css).toContain(d);
    expect(between(src, 'body.theme-new-phone .spn_live {', '}')).toContain('top: 1.2vh;');
    expect(src).toContain('clickable: pi.mode !== "message"');
    expect(src).toContain('if (!msg) return this.show("phoneCall")'); // GRPWIN 15.12.2026: auch der Gruppenanruf
  });

  it('meldet das Öffnen/Wegstecken sofort an die Island (kein 300-ms-Versatz)', () => {
    expect(src).toMatch(/this\.island = \(window\.components && window\.components\.PhoneIsland\) \|\| null\s*if \(this\.island\) this\.island\.setOpen\(true\)/);
    expect(src).toMatch(/beforeDestroy\(\) \{[\s\S]*?if \(this\.island\) this\.island\.setOpen\(false\)/);
  });

  it('Design „Alt“: Handy fährt aus der Lage der Island heraus (nur wenn sie sichtbar war)', () => {
    expect(src).toMatch(/body:not\(\.theme-new-phone\) \[data-slide="phone"\]:not\(\.spn_full\) \{\s*animation: spn_in/);
    expect(src).toMatch(/body:not\(\.theme-new-phone\) \[data-slide="phone"\]:not\(\.spn_full\)\.iv-out \{\s*animation: spn_out/);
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

/**
 * ISLAND3 / ICONS-v2 15.12.2026: Klick auf die Island bei Nachrichten (SMS → Chat des Absenders, Gruppe → Gruppe) und
 * Handy-App-Bilder aus icons/v2/smartphone (beide Designs, Ersatzkachel bei fehlendem Bild).
 */
const methodBody = (src: string, head: string) => {
  const start = src.indexOf(head);
  return src.slice(start + head.length, src.indexOf('\n        },', start));
};

describe('ISLAND3: Island-Nachricht anklickbar', () => {
  it('PhoneIsland.message merkt Art und Ziel (unbekannte Art → nicht anklickbar)', () => {
    const src = ui('components/hud/PhoneIsland.vue');
    const fn = new Function('title', 'text', 'kind', 'target', 'const MAX_QUEUE = 5;' + methodBody(src, 'message(title, text, kind, target) {'));
    const vm = { queue: [] as Record<string, unknown>[], current: null, next() {} };
    fn.call(vm, 'Max', 'Hi', 'sms', 555);
    fn.call(vm, 'Clique · Anna', 'Yo', 'group', '7');
    fn.call(vm, 'Alt', 'ohne Art');
    fn.call(vm, 'X', 'Y', 'evil', -3);
    expect(vm.queue).toEqual([
      { title: 'Max', text: 'Hi', kind: 'sms', target: 555 },
      { title: 'Clique · Anna', text: 'Yo', kind: 'group', target: 7 },
      { title: 'Alt', text: 'ohne Art', kind: '', target: 0 },
      { title: 'X', text: 'Y', kind: '', target: 0 },
    ]);
  });

  it('Smartphone.openLive: SMS → Nachrichten-App + Chat, Gruppe → Gruppen-App + Gruppe, ohne Ziel nur die App', () => {
    const src = ui('components/window/Smartphone.vue');
    const live = new Function(methodBody(src, '        live() {'));
    const open = new Function('mp', methodBody(src, '        openLive() {'));
    const run = (pi: Record<string, unknown>) => {
      const sent: unknown[][] = [];
      const vm: Record<string, any> = { island: pi, shown: [] as string[] };
      vm.show = (w: string) => vm.shown.push(w);
      // APPMERGE 15.12.2026: Gruppen liegen in der Nachrichten-App (openGroup → messages.openGroup)
      vm.openGroup = (id: unknown) => vm.shown.push(`group:${id}`);
      vm.live = live.call(vm);
      open.call(vm, { trigger: (...a: unknown[]) => sent.push(a) });
      return { shown: vm.shown, sent, clickable: vm.live && vm.live.clickable };
    };
    const msg = (current: unknown) => ({ mode: 'message', shown: current, msgKey: 1, call: { state: '' }, current });
    expect(run(msg({ title: 'Max', text: 'Hi', kind: 'sms', target: 555 }))).toEqual({ shown: ['messages'], sent: [['smartphone_getChat', 555]], clickable: true });
    expect(run(msg({ title: 'Bank', text: 'Rate', kind: 'sms', target: 0 }))).toEqual({ shown: ['messages'], sent: [], clickable: true });
    expect(run(msg({ title: 'G · A', text: 'Yo', kind: 'group', target: 7 }))).toEqual({ shown: ['group:7'], sent: [], clickable: true });
    expect(run(msg({ title: 'alt', text: 'x', kind: '', target: 0 }))).toEqual({ shown: [], sent: [], clickable: false });
    // Anrufe wie ISLAND2
    expect(run({ mode: 'call', shown: {}, msgKey: 0, call: { state: 'active' }, current: null })).toMatchObject({ shown: ['phoneCall'], sent: [] });
    expect(run({ mode: 'ringing', shown: {}, msgKey: 0, call: { state: '' }, group: { state: 'ringing', id: 4 }, current: null })).toMatchObject({ shown: ['phoneCall'], sent: [] }); // GRPWIN
  });
});

describe('ICONS-v2: Handy-App-Bilder', () => {
  const src = ui('components/window/Smartphone.vue');
  it('jedes Bild aus phone/apps.ts appList hat eine SVG unter icons/v2/smartphone; Pfad über appImage', () => {
    const oneLiner = (name: string) => src.match(new RegExp(name + '\\(img\\) \\{ (.*) \\},'))![1]!;
    const appImage = new Function('img', oneLiner('appImage'));
    const apps = readFileSync('src/server/phone/apps.ts', 'utf8');
    const images = [...between(apps, 'export function appList', 'return apps.map').matchAll(/'([a-z]+\.(?:png|svg))'/g)].map((m) => m[1]!);
    expect(images.length).toBeGreaterThanOrEqual(18); // APPMERGE 15.12.2026: groups/history keine eigenen Apps mehr
    for (const img of images) {
      const path = String(appImage(img));
      expect(path).toBe(`icons/v2/smartphone/${img.replace(/\.(png|svg)$/, '')}.svg`);
      expect(() => readFileSync(`ui/public/${path}`)).not.toThrow();
    }
    expect(appImage('snake.png')).toBe('icons/v2/smartphone/snake.svg'); // Ringle-Item (Lücke geschlossen)
    expect(src).toContain(`:src="path('home_button.png')"`);
    expect(src).toContain("path(img) { return 'icons/smartphone/' + img },");
  });

  it('beide Designs zeigen die SVG; Ersatz bei fehlendem Bild; keine zweite Rundung/Kasten-Schatten; kein $set', () => {
    expect(src).toContain('<img v-if="!missingIcons[app.image]" class="sp_phone_icon sp_app_svg" :src="appImage(app.image)" alt="" @error="iconMissing(app.image)">');
    expect(src).toMatch(/<div v-else-if="\$theme\.areas\.phone === 'new' && appIcon\(app\.window\)" class="sp_phone_icon spn_icon"/);
    expect(src).toContain('<div v-else class="sp_phone_icon sp_icon_empty"></div>');
    expect(src).toContain('.sp_phone_icon.sp_app_svg { border-radius: 0;');
    expect(between(src, 'body.theme-new-phone .sp_phone_icon.sp_app_svg {', '}')).toMatch(/border-radius: 0; box-shadow: none; filter: drop-shadow/);
    expect(src).not.toContain('this.$set(');
    const body = src.match(/iconMissing\(img\) \{ (.*) \},/)![1]!;
    const vm = { missingIcons: { 'a.png': true } as Record<string, boolean> };
    const before = vm.missingIcons;
    new Function('img', body).call(vm, 'b.png');
    expect(vm.missingIcons).toEqual({ 'a.png': true, 'b.png': true });
    expect(vm.missingIcons).not.toBe(before); // neues Objekt → reaktiv auch ohne $set
  });

  it('Nachrichten-App: Navigation-Symbol aus v2', () => {
    const msg = ui('components/window/smartphoneApps/messages.vue');
    expect(msg).toContain("return 'icons/v2/smartphone/navigation.svg'");
    expect(msg).not.toContain("return 'icons/smartphone/navigation.png'");
  });
});

describe('APPMERGE/GRPCALL 15.12.2026: Verlauf in der Anruf-App, Gruppen in der Nachrichten-App, Anrufleiste', () => {
  const app = (f: string) => ui(`components/window/smartphoneApps/${f}.vue`);
  it('Anruf-App: Reiter Tastatur/Verlauf, Verlauf eingebettet; ein Anruf springt auf die Tastatur-Ansicht zurück', () => {
    const src = app('phoneCall');
    expect(src).toContain(`<history v-if="view == 'number' && tab == 'history'" :tabs="tabs" @tab="tab = $event" />`);
    expect(src).toContain(`<PhoneTabs :tabs="tabs" active="dial" @select="tab = $event" />`);
    expect(between(src, 'setCallData: function(number,callTime, name){', '}')).toContain('this.tab = "dial"');
    expect(between(src, 'setCallRequestData: function(number,name){', '}')).toContain('this.tab = "dial"');
    expect(app('history')).toContain(`<PhoneTabs v-if="tabs" :tabs="tabs" active="history" @select="$emit('tab', $event)" />`);
  });
  it('Nachrichten-App: Reiter Chats/Gruppen, Gruppen eingebettet; openGroup öffnet Reiter und Gruppe', () => {
    const src = app('messages');
    expect(src).toContain(`<groups v-if="window == 'menu' && tab == 'groups'" :tabs="tabs" @tab="tab = $event" />`);
    expect(src).toContain(`<PhoneTabs :tabs="tabs" active="chats" @select="tab = $event" />`);
    const head = '            openGroup(id) {';
    const at = src.indexOf(head);
    const open = new Function('mp', 'id', src.slice(at + head.length, src.indexOf('\n            },', at)));
    const sent: unknown[][] = [];
    const vm: Record<string, unknown> = { window: 'sms', tab: 'chats' };
    open.call(vm, { trigger: (...a: unknown[]) => sent.push(a) }, 9);
    expect(vm).toMatchObject({ window: 'menu', tab: 'groups' });
    expect(sent).toEqual([['groups_open', 9]]);
    open.call(vm, { trigger: (...a: unknown[]) => sent.push(a) }, 0);
    expect(sent).toHaveLength(1);
    expect(app('groups')).toContain(`<PhoneTabs v-if="tabs" :tabs="tabs" active="groups" @select="$emit('tab', $event)" />`);
  });
  it('GRPWIN 15.12.2026: Gruppen-Chat ohne Anrufleiste, Hörer öffnet das Anruffenster', () => {
    const src = app('groups');
    expect(src).not.toContain('grp_callbar');
    expect(src).not.toContain('Im Gruppenanruf');
    expect(src).toContain('<button @click="openCall()"');
    const head = '            openCall() {';
    const at = src.indexOf(head);
    const fn = new Function('mp', 'window', src.slice(at + head.length, src.indexOf('\n            },', at)));
    const sent: unknown[][] = [];
    const shown: string[] = [];
    const win = { components: { Smartphone: { show: (n: string) => shown.push(n) } } };
    fn.call({ chat: { id: 5, call: null } }, { trigger: (...x: unknown[]) => sent.push(x) }, win);
    fn.call({ chat: { id: 5, call: { inCall: true } } }, { trigger: (...x: unknown[]) => sent.push(x) }, win);
    expect(sent).toEqual([['groups_call', 5]]);
    expect(shown).toEqual(['phoneCall', 'phoneCall']);
  });
  it('GRPWIN/CONF: Anruffenster zeigt Gruppenanruf wie einen Anruf, mit Teilnehmern und „Hinzufügen“', () => {
    const src = app('phoneCall');
    expect(src).toContain(`v-if="view == 'call' || view == 'groupCall'"`);
    expect(src).toContain(`v-if="view == 'getCall' || view == 'groupRing'"`);
    expect(src).toContain(`<a v-if="view == 'call'" @click="openAdd()" title="Teilnehmer hinzufügen">`);
    expect(src).toContain('if (this.groupCall) mp.trigger("groups_callSpeaker")');
    expect(src).toContain('if (this.groupCall) return mp.trigger("groups_callAccept", this.groupCall.id)');
    expect(src).toContain('if (g.state == "ringing") mp.trigger("groups_callDecline", g.id)');
    expect(src).toContain('body.theme-new-phone .spc_member');
  });
  it('Island merkt sich die Gruppen-ID des Gruppenanrufs', () => {
    const src = ui('components/hud/PhoneIsland.vue');
    expect(src).toContain('setGroupCall(state, name, id) {');
    expect(src).toContain('this.group = { state: state || "", name: name || "", since: Date.now(), id: groupId }');
  });
});
