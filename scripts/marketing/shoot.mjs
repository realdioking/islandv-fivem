// SNEAKPEEK 18.12.2026: erzeugt Sneak-Peek-Bilder (1920×1080 PNG) aus den echten Spieloberflächen.
// Nutzt die Design-Vorschau der UI (ui: `npm run serve`, http://localhost:5173/?design=1&w=<Fenster>&theme=new) bzw. die
// Website (http://localhost:8090) in einem unsichtbaren Edge/Chrome und steuert ihn über das DevTools-Protokoll –
// keine zusätzliche Abhängigkeit. Hintergrund: Los-Santos-Bild der Website, Einblendung mit Logo und Titel.
//   node --experimental-websocket scripts/marketing/shoot.mjs [name …]     (Node 22: ohne Schalter)
// Szenen: scripts/marketing/scenes.mjs. Ausgabe: docs/marketing/kampagne/sneakpeeks/.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { SCENES } from './scenes.mjs';

const ROOT = resolve(import.meta.dirname, '..', '..');
const OUT = join(ROOT, 'docs', 'marketing', 'kampagne', 'sneakpeeks');
const BROWSERS = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
];
const W = 1920;
const H = 1080;
const PORT = 9333;

const dataUrl = (file, mime) => `data:${mime};base64,${readFileSync(join(ROOT, file)).toString('base64')}`;
const ASSETS = {
  bg: dataUrl('web/public/hero-bg.webp', 'image/webp'),
  logo: dataUrl('web/public/logo-islandv.webp', 'image/webp'),
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data));
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };
  const send = (method, params = {}) => new Promise((ok, fail) => {
    const i = ++id;
    pending.set(i, (m) => (m.error ? fail(new Error(`${method}: ${m.error.message}`)) : ok(m.result)));
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  return { send, close: () => ws.close() };
}

async function evaluate(page, expression) {
  const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}

/** Bildaufbau: Inhalt (body > #app – einige Laptop-Apps haben ein eigenes id="app") auf ~83 % verkleinert und oben mittig, darunter ein Titelbalken mit Logo, „SNEAK PEEK #n“,
 *  Titel und Untertitel – so verdeckt die Einblendung nichts von der Oberfläche. */
const BAND = 184;
const frameJs = (s) => `(() => {
  const st = document.createElement('style');
  st.textContent = \`html,body{background:#0d1217 url(${ASSETS.bg}) center/cover no-repeat!important;overflow:hidden!important}
    body>#app{width:100vw;height:100vh;position:relative;transform:scale(${(H - BAND - 20) / H});transform-origin:50% 0;margin-top:14px!important;box-shadow:0 18px 60px rgba(0,0,0,.55);border-radius:6px;overflow:hidden}\`;
  document.head.appendChild(st);
  const o = document.createElement('div');
  o.innerHTML = \`<div style="position:fixed;left:0;right:0;bottom:0;height:${BAND}px;z-index:2147483646;display:flex;align-items:center;gap:30px;padding:0 70px;
      background:linear-gradient(0deg,rgba(14,19,24,.97),rgba(14,19,24,.86));border-top:2px solid #4f6c82;font-family:'Segoe UI','Open Sans',Arial,sans-serif">
      <img src="${ASSETS.logo}" style="height:96px">
      <div style="flex:1">
        <div style="display:inline-block;background:#4f6c82;color:#fff;font-weight:700;letter-spacing:.16em;font-size:17px;padding:5px 14px;border-radius:3px">SNEAK PEEK #${s.week} · ${s.part}/3</div>
        <div style="color:#fff;font-size:46px;font-weight:800;margin-top:6px;line-height:1.1">${s.title}</div>
        <div style="color:#afc2d0;font-size:22px;margin-top:4px">${s.subtitle ?? ''}</div>
      </div>
      <div style="color:#6f8597;font-size:20px;font-weight:600;letter-spacing:.08em">GTA V Roleplay · FiveM</div>
    </div>\`;
  document.body.appendChild(o);
})()`;

async function main() {
  const browser = BROWSERS.find((b) => existsSync(b));
  if (!browser) throw new Error('Kein Edge/Chrome gefunden');
  mkdirSync(OUT, { recursive: true });
  const only = process.argv.slice(2);
  const scenes = SCENES.filter((s) => !only.length || only.includes(s.name));
  const profile = mkdtempSync(join(tmpdir(), 'iv-peek-'));
  const proc = spawn(browser, [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`,
    '--hide-scrollbars', '--force-device-scale-factor=1', '--no-first-run', '--disable-extensions', 'about:blank',
  ], { stdio: 'ignore' });
  try {
    let targets;
    for (let i = 0; i < 50 && !targets; i++) {
      await sleep(200);
      targets = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).catch(() => undefined);
    }
    const tab = targets.find((t) => t.type === 'page');
    const page = await cdp(tab.webSocketDebuggerUrl);
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    for (const s of scenes) {
      // vor dem Laden: Netzwerk-/Fetch-Attrappen (z. B. Website-API) und Zeit
      const pre = await page.send('Page.addScriptToEvaluateOnNewDocument', { source: s.before ?? '' });
      await page.send('Page.navigate', { url: s.url });
      await sleep(s.loadMs ?? 2500);
      // UI-Vorschau: Auswahlleiste und Farbverlauf ausblenden (Hintergrund kommt vom Rahmen)
      if (s.ui !== false) await evaluate(page, "(() => { const st = document.createElement('style'); st.textContent = '.design-preview__bar{display:none!important}.design-preview,body>#app{background:transparent!important}body>#app{box-shadow:none!important}'; document.head.appendChild(st) })()");
      const setup = typeof s.setup === 'function' ? s.setup() : s.setup;
      if (setup) await evaluate(page, `(async () => { ${setup} })()`);
      await sleep(s.settleMs ?? 1200);
      await evaluate(page, frameJs(s));
      await sleep(300);
      const shot = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      const file = join(OUT, `woche-${String(s.week).padStart(2, '0')}-${s.part}-${s.name}.png`);
      writeFileSync(file, Buffer.from(shot.data, 'base64'));
      await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: pre.identifier });
      console.log(`✓ ${file}`);
    }
    page.close();
  } finally {
    proc.kill();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
