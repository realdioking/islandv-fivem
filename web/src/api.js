// WEBSITE: kleine Hilfen für das Backend (gleiche Herkunft, Cookies HttpOnly)
export async function getJson(path) {
  const r = await fetch(path, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
  if (!r.ok) throw await httpError(r);
  return r.json();
}

/** Fehler mit Status und Meldung des Servers ({ error }) */
async function httpError(r) {
  const data = await r.json().catch(() => ({}));
  const e = new Error(typeof data.error === 'string' ? data.error : `HTTP ${r.status}`);
  e.status = r.status;
  return e;
}

export async function postJson(path, body = {}) {
  const r = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw await httpError(r);
  return r.json();
}

/** Discord-Markdown des Regelwerks sicher darstellen: erst escapen, dann **fett** und Zeilenumbrüche */
export function rulesHtml(text) {
  const esc = String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  return esc.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>');
}

export const money = (n) => `${Number(n || 0).toLocaleString('de-DE')} $`;
export const date = (s) => {
  if (!s || String(s).startsWith('0000')) return '–';
  const d = new Date(String(s).replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? '–' : d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
};
