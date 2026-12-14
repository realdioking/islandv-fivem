#!/usr/bin/env node
/**
 * Erzeugt aus docs/TESTCHECKLISTE.md die anklickbare Seite docs/TESTCHECKLISTE.html (Betreiberwunsch 12.12.2026).
 * Abgehakte Kästchen speichert der Browser (localStorage) je Punkt unter einer Kennung aus dem Punkttext;
 * ein umformulierter Punkt gilt daher als neu. „Erledigte kopieren“ liefert die getesteten Punkte als Text,
 * damit sie in die Markdown-Datei übernommen werden können.
 *
 * 13.12.2026 (Betreiberwunsch „/checkliste ingame“): Zusätzlich entsteht src/server/devtools/checklist-data.ts – dieselbe
 * Struktur als Modul für den Server (esbuild bündelt es mit; es liegt im Repository, damit `npm run build:ui` auf dem
 * VPS ohne diesen Generator auskommt). Die Kennung je Punkt ist dieselbe wie in der HTML-Seite (Hash aus dem
 * Punkttext): Wandert ein Punkt unverändert in einen anderen Bereich (z. B. „Bereits ingame getestet“), bleibt sein
 * ingame gespeicherter Stand erhalten. Gleiche Texte an mehreren Stellen erhalten -2, -3 … in Dokumentreihenfolge.
 *
 * Aufruf: node scripts/gen-testcheckliste.mjs          (schreibt HTML-Datei und Server-Modul)
 *         node scripts/gen-testcheckliste.mjs --check  (Fehlercode 1, wenn eine der beiden Dateien veraltet ist)
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'docs', 'TESTCHECKLISTE.md');
const OUT = join(ROOT, 'docs', 'TESTCHECKLISTE.html');
const DATA_OUT = join(ROOT, 'src', 'server', 'devtools', 'checklist-data.ts');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Kleine Inline-Formatierung: `code` und **fett** */
const inline = (s) =>
  esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');

/** FNV-1a (32 bit) als stabile Kennung je Punkt */
export function itemId(text) {
  let h = 0x811c9dc5;
  for (const ch of text) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/*
 * CHECKAUTO (14.12.2026): Marker am Ende eines Punkts, unsichtbar in Markdown-Vorschau und HTML-Seite:
 *   <!-- auto: cmd=/defcon event=laptop_justice_payBail hook=prisonerJailed -->  automatische Erkennung (Ingame-Checkliste)
 *   <!-- run: /defcon 2 -->                                                     zusätzlicher ausführbarer Befehl
 * Befehle in `Backticks` (`/befehl …`) sind ohne Marker ausführbar. Die Kennung des Punkts wird aus dem Text OHNE Marker
 * gebildet – ein Marker ändert also weder Kennung noch gespeicherten Stand. Unbekannte oder fehlerhafte Marker brechen
 * den Generator ab (kein stilles Verwerfen).
 */
const MARKER_RE = /\s*<!--([\s\S]*?)-->/g;
const AUTO_RE = /^(cmd|event|hook)=(\S+)$/;
const AUTO_VALUE = { cmd: /^\/[\p{L}\p{N}_]+$/u, event: /^[A-Za-z0-9_:.$-]{1,64}$/, hook: /^[A-Za-z]{1,40}$/ };
const CODE_CMD_RE = /`(\/[\p{L}\p{N}_]+(?: [^`]*)?)`/gu;

/** Punkttext ohne Marker sowie Auslöser (auto) und ausführbare Befehle (run) */
export function splitMarkers(raw) {
  const auto = [];
  const run = [];
  const text = raw.replace(MARKER_RE, (_all, body) => {
    const m = /^\s*(auto|run):\s*([\s\S]*?)\s*$/.exec(body);
    if (!m) throw new Error(`Unbekannter Marker in der Testcheckliste: <!--${body}-->`);
    if (m[1] === 'run') {
      if (!/^\/[\p{L}\p{N}_]+( |$)/u.test(m[2])) throw new Error(`run-Marker muss mit einem Befehl beginnen: ${m[2]}`);
      run.push(m[2].replace(/ +/g, ' '));
    } else {
      for (const tok of m[2].split(/\s+/).filter(Boolean)) {
        const t = AUTO_RE.exec(tok);
        if (!t || !AUTO_VALUE[t[1]].test(t[2])) throw new Error(`Ungültiger auto-Marker: ${tok} (erlaubt: cmd=/befehl, event=name, hook=name)`);
        const key = `${t[1]}:${t[1] === 'cmd' ? t[2].toLowerCase() : t[2]}`;
        if (!auto.includes(key)) auto.push(key);
      }
    }
    return '';
  }).trim();
  const fromCode = [...text.matchAll(CODE_CMD_RE)].map((c) => c[1].trim().replace(/ +/g, ' '));
  const runs = [];
  for (const r of [...fromCode, ...run]) if (!runs.includes(r)) runs.push(r);
  return { text, auto, run: runs };
}

/** Ein Punkt: Kennung aus dem Text ohne Marker; auto/run nur, wenn vorhanden */
function checklistItem(raw, done) {
  const { text, auto, run } = splitMarkers(raw);
  const item = { id: itemId(text), text, done };
  if (auto.length) item.auto = auto;
  if (run.length) item.run = run;
  return item;
}

/** Markdown → Struktur { title, intro[], sections[{ title, groups[{ title, items[{ id, text, done }] }] }] } */
export function parseChecklist(md) {
  const doc = { title: 'Testcheckliste', intro: [], sections: [] };
  let section = null;
  let group = null;
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trimEnd();
    let m;
    if ((m = /^# (.+)$/.exec(line))) doc.title = m[1];
    else if ((m = /^## (.+)$/.exec(line))) {
      section = { title: m[1], groups: [] };
      group = null;
      doc.sections.push(section);
    } else if ((m = /^### (.+)$/.exec(line))) {
      if (!section) continue;
      group = { title: m[1], items: [] };
      section.groups.push(group);
    } else if ((m = /^- \[( |x|X)\] (.+)$/.exec(line))) {
      if (!section) continue;
      if (!group) {
        group = { title: '', items: [] };
        section.groups.push(group);
      }
      group.items.push(checklistItem(m[2], m[1] !== ' '));
    } else if (!section && line.trim()) doc.intro.push(line.replace(/^- /, ''));
  }
  return doc;
}

/**
 * Struktur für die Ingame-Checkliste (/checkliste): { title, sections[{ title, groups[{ title, items[{ id, text, done, auto?, run? }] }] }] }.
 * Kennungen sind innerhalb der Liste eindeutig (Dubletten: Suffix -2, -3 …).
 */
export function checklistData(doc) {
  const seen = new Map();
  const uniq = (id) => {
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    return n === 1 ? id : `${id}-${n}`;
  };
  return {
    title: doc.title,
    sections: doc.sections.map((s) => ({
      title: s.title,
      groups: s.groups.map((g) => ({ title: g.title, items: g.items.map((it) => ({ ...it, id: uniq(it.id) })) })),
    })),
  };
}

/** Inhalt von src/server/devtools/checklist-data.ts */
export function renderDataModule(doc) {
  return `/* Erzeugt von scripts/gen-testcheckliste.mjs aus docs/TESTCHECKLISTE.md – nicht von Hand ändern. */
import type { ChecklistData } from './checklist-model';

export const CHECKLIST_DATA: ChecklistData = ${JSON.stringify(checklistData(doc), null, 1)};
`;
}

export function renderHtml(doc) {
  const sec = doc.sections
    .map((s, si) => {
      const groups = s.groups
        .map((g) => {
          const items = g.items
            .map(
              (it) =>
                `<label class="item${it.done ? ' fixed' : ''}" data-id="${it.id}"><input type="checkbox"${it.done ? ' checked disabled' : ''}><span class="box"></span><span class="txt">${inline(it.text)}</span></label>`,
            )
            .join('\n');
          return `<div class="group">${g.title ? `<h3>${inline(g.title)}</h3>` : ''}\n${items}\n</div>`;
        })
        .join('\n');
      return `<details class="sec" open data-sec="${si}"><summary><span class="st">${inline(s.title)}</span><span class="cnt"></span><span class="bar"><i></i></span></summary>\n${groups}\n</details>`;
    })
    .join('\n');
  const intro = doc.intro.map((l) => `<p>${inline(l)}</p>`).join('\n');
  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(doc.title)}</title>
<!-- Erzeugt von scripts/gen-testcheckliste.mjs aus docs/TESTCHECKLISTE.md – nicht von Hand ändern. -->
<style>
:root { --bg: #0b0f1a; --card: #141a2a; --line: #232c42; --txt: #e8ecf5; --mut: #8f9ab3; --acc: #4f8cff; --ok: #22c55e; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--txt); font: 15px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
header { position: sticky; top: 0; z-index: 5; background: rgba(11,15,26,.94); backdrop-filter: blur(6px); border-bottom: 1px solid var(--line); padding: 12px 16px; }
h1 { margin: 0 0 8px; font-size: 19px; }
.total { display: flex; align-items: center; gap: 10px; color: var(--mut); font-size: 13px; }
.total .bar { flex: 1; }
.tools { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
button, .tools label { background: var(--card); color: var(--txt); border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px; font: inherit; font-size: 13px; cursor: pointer; }
button:hover { border-color: var(--acc); }
.tools input[type=search] { flex: 1; min-width: 160px; background: var(--card); color: var(--txt); border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px; font: inherit; font-size: 13px; }
main { max-width: 980px; margin: 0 auto; padding: 14px 16px 60px; }
.intro { color: var(--mut); font-size: 13px; }
.intro p { margin: 4px 0; }
code { background: #1d2538; border-radius: 4px; padding: 0 4px; font-size: .92em; }
.sec { background: var(--card); border: 1px solid var(--line); border-radius: 12px; margin: 12px 0; overflow: hidden; }
summary { list-style: none; display: flex; align-items: center; gap: 12px; padding: 12px 14px; cursor: pointer; font-weight: 650; font-size: 16px; }
summary::-webkit-details-marker { display: none; }
summary::before { content: "▸"; color: var(--mut); transition: transform .15s; }
details[open] > summary::before { transform: rotate(90deg); }
.st { flex: 1; }
.cnt { color: var(--mut); font-weight: 500; font-size: 13px; white-space: nowrap; }
.bar { width: 110px; height: 6px; background: #232c42; border-radius: 3px; overflow: hidden; }
.bar i { display: block; height: 100%; width: 0; background: var(--acc); transition: width .2s; }
.sec.complete .bar i, .total.complete .bar i { background: var(--ok); }
.group { padding: 2px 14px 10px; }
h3 { margin: 10px 0 4px; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; color: var(--acc); }
.item { display: flex; gap: 10px; align-items: flex-start; padding: 7px 6px; border-radius: 8px; cursor: pointer; }
.item:hover { background: rgba(79,140,255,.08); }
.item input { position: absolute; opacity: 0; pointer-events: none; }
.box { flex: 0 0 20px; height: 20px; margin-top: 1px; border: 2px solid #3a4560; border-radius: 6px; display: flex; align-items: center; justify-content: center; }
.item input:checked + .box { background: var(--ok); border-color: var(--ok); }
.item input:checked + .box::after { content: "✓"; color: #08120b; font-weight: 800; font-size: 14px; }
.item input:checked ~ .txt { color: var(--mut); text-decoration: line-through; text-decoration-color: rgba(143,154,179,.5); }
.item.fixed { cursor: default; }
body.open-only .item.on, body.open-only .item.fixed { display: none; }
.item.hide { display: none; }
.toast { position: fixed; left: 50%; bottom: 18px; transform: translateX(-50%); background: var(--ok); color: #08120b; padding: 8px 14px; border-radius: 8px; font-weight: 600; opacity: 0; transition: opacity .2s; pointer-events: none; }
.toast.show { opacity: 1; }
</style>
</head>
<body>
<header>
<h1>${esc(doc.title)}</h1>
<div class="total"><span id="total"></span><span class="bar"><i id="totalBar"></i></span></div>
<div class="tools">
<input type="search" id="q" placeholder="Suchen …">
<label><input type="checkbox" id="openOnly"> nur offene</label>
<button id="copy">Erledigte kopieren</button>
<button id="fold">Alle zuklappen</button>
<button id="reset">Zurücksetzen</button>
</div>
</header>
<main>
<div class="intro">${intro}</div>
${sec}
</main>
<div class="toast" id="toast"></div>
<script>
(() => {
  const KEY = 'iv_testcheckliste_v1';
  const toast = (t) => { const el = document.getElementById('toast'); el.textContent = t; el.classList.add('show'); setTimeout(() => el.classList.remove('show'), 2200); };
  let state = {};
  try { state = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { state = {}; }
  let canStore = true;
  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { if (canStore) { canStore = false; toast('Speichern hier nicht möglich – Häkchen gehen beim Schließen verloren'); } }
  };
  const items = [...document.querySelectorAll('.item')];
  function refresh() {
    let all = 0, done = 0;
    for (const sec of document.querySelectorAll('.sec')) {
      const list = [...sec.querySelectorAll('.item:not(.fixed)')];
      const n = list.filter((i) => i.querySelector('input').checked).length;
      all += list.length; done += n;
      sec.querySelector('.cnt').textContent = list.length ? n + ' / ' + list.length : 'erledigt';
      sec.querySelector('.bar i').style.width = (list.length ? (n / list.length) * 100 : 100) + '%';
      sec.classList.toggle('complete', !list.length || n === list.length);
    }
    document.getElementById('total').textContent = done + ' von ' + all + ' Punkten getestet';
    document.getElementById('totalBar').style.width = (all ? (done / all) * 100 : 0) + '%';
    document.querySelector('.total').classList.toggle('complete', all > 0 && done === all);
  }
  for (const it of items) {
    if (it.classList.contains('fixed')) continue;
    const cb = it.querySelector('input');
    cb.checked = !!state[it.dataset.id];
    it.classList.toggle('on', cb.checked);
    cb.addEventListener('change', () => {
      if (cb.checked) state[it.dataset.id] = Date.now(); else delete state[it.dataset.id];
      it.classList.toggle('on', cb.checked);
      save(); refresh();
    });
  }
  document.getElementById('openOnly').addEventListener('change', (e) => document.body.classList.toggle('open-only', e.target.checked));
  document.getElementById('q').addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    for (const it of items) it.classList.toggle('hide', !!q && !it.textContent.toLowerCase().includes(q));
    if (q) for (const d of document.querySelectorAll('.sec')) d.open = true;
  });
  document.getElementById('fold').addEventListener('click', (e) => {
    const secs = [...document.querySelectorAll('.sec')];
    const open = secs.some((d) => d.open);
    for (const d of secs) d.open = !open;
    e.target.textContent = open ? 'Alle aufklappen' : 'Alle zuklappen';
  });
  document.getElementById('copy').addEventListener('click', async () => {
    const lines = [];
    for (const sec of document.querySelectorAll('.sec')) {
      const done = [...sec.querySelectorAll('.item.on')].map((i) => '- [x] ' + i.querySelector('.txt').textContent);
      if (done.length) lines.push(sec.querySelector('.st').textContent, ...done, '');
    }
    const text = lines.length ? 'Ingame getestet:\\n\\n' + lines.join('\\n') : '';
    if (!text) return toast('Noch nichts abgehakt');
    try { await navigator.clipboard.writeText(text); toast('Kopiert – einfach an Claude schicken'); }
    catch (e) { prompt('Zum Kopieren markieren:', text); }
  });
  document.getElementById('reset').addEventListener('click', () => {
    if (!confirm('Alle Häkchen auf dieser Seite entfernen?')) return;
    state = {}; save();
    for (const it of items) if (!it.classList.contains('fixed')) { it.querySelector('input').checked = false; it.classList.remove('on'); }
    refresh();
  });
  refresh();
})();
</script>
</body>
</html>
`;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const d = parseChecklist(readFileSync(SRC, 'utf8'));
  const html = renderHtml(d);
  const data = renderDataModule(d);
  if (process.argv.includes('--check')) {
    const current = (file, text) => (existsSync(file) ? readFileSync(file, 'utf8') : '').replace(/\r\n/g, '\n') === text;
    if (!current(OUT, html) || !current(DATA_OUT, data)) {
      console.error('docs/TESTCHECKLISTE.html oder src/server/devtools/checklist-data.ts ist veraltet – node scripts/gen-testcheckliste.mjs ausführen');
      process.exit(1);
    }
    console.log('Testcheckliste: HTML und Server-Daten aktuell');
  } else {
    writeFileSync(OUT, html);
    mkdirSync(dirname(DATA_OUT), { recursive: true });
    writeFileSync(DATA_OUT, data);
    const n = d.sections.reduce((a, s) => a + s.groups.reduce((b, g) => b + g.items.filter((i) => !i.done).length, 0), 0);
    console.log(`Testcheckliste: ${d.sections.length} Bereiche, ${n} offene Punkte → docs/TESTCHECKLISTE.html, src/server/devtools/checklist-data.ts`);
  }
}
