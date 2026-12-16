/* eslint-disable */
/**
 * 13.12.2026 – Ingame-Testcheckliste (/checkliste): Anzeige- und Exportlogik des Fensters ui/src/components/window/
 * TestChecklist.vue. Bewusst reines JavaScript ohne neuere Syntax (kein Optional Chaining, kein Nullish Coalescing), damit der Vue-2-Build (webpack 4)
 * sie importieren kann – wie shared/walk-windows.js. Geprüft und gespeichert wird ausschließlich auf dem Server
 * (server/devtools/checklist.ts).
 *
 * Status je Punkt: „offen“, „ok“, „fehler“ (gespeichert) und „doku“ = in docs/TESTCHECKLISTE.md bereits mit [x]
 * markiert und ingame noch nicht anders gesetzt („erledigt (Doku)“).
 *
 * CHECKAUTO 14.12.2026: „auto“ = vom Server automatisch erkannt (Befehl/Event/Hook ausgelöst), manuell noch nicht
 * gesetzt.
 *
 * CHECKLIST2 16.12.2026 (Betreiber: „wenn … vom Server erkannt wurde, dass es funktioniert, kann es raus aus der Liste“):
 * „auto“ zählt jetzt als erledigt – wie auf dem Server (checklist.ts isCompleted, Pins lösen sich dabei schon). Die
 * Standardansicht „Zu testen“ zeigt nur offene Punkte und Fehler; erledigte (ok, Doku, automatisch erkannt) stehen unter
 * „Erledigt“ und bleiben dort änderbar (z. B. auf Fehler setzen, wenn die Erkennung täuscht).
 */

export const STATUS_LABELS = { offen: 'offen', ok: 'ok', fehler: 'Fehler', doku: 'erledigt (Doku)', auto: 'vom Server erkannt' };
export const FILTERS = [
  ['offen', 'Zu testen'],
  ['fehler', 'Fehler'],
  ['erledigt', 'Erledigt'],
  ['alle', 'Alle'],
];
/** CHECKLIST2: Standardansicht beim Öffnen */
export const DEFAULT_FILTER = 'offen';

/** CHECKLIST2: Punkt gilt als erledigt (ok, Doku oder automatisch erkannt) */
export function isDoneStatus(status) {
  return status === 'ok' || status === 'doku' || status === 'auto';
}

/** Wirksamer Status eines Punkts: gespeicherter Status, sonst Markierung aus der Doku, sonst automatisch erkannt (CHECKAUTO) */
export function effectiveStatus(item, entry, auto) {
  if (entry && entry.status !== 'offen') return entry.status;
  if (item.done) return 'doku';
  return auto ? 'auto' : 'offen';
}

/**
 * Passt der Status zum Filter? CHECKLIST2: „Zu testen“ = offen und Fehler (Fehler muss erneut getestet werden),
 * „Erledigt“ = ok, Doku und automatisch erkannt. „ok“ und „auto“ bleiben als Einzelfilter erhalten.
 */
export function matchesFilter(status, filter) {
  if (filter === 'offen') return status === 'offen' || status === 'fehler';
  if (filter === 'erledigt') return isDoneStatus(status);
  if (filter === 'auto') return status === 'auto';
  if (filter === 'ok') return status === 'ok' || status === 'doku';
  if (filter === 'fehler') return status === 'fehler';
  return true;
}

/**
 * Zählung für eine Liste von Punkten: { total, ok, fehler, offen, auto } – ok = erledigt („doku“ und, seit CHECKLIST2,
 * „auto“ zählen als ok; „auto“ zusätzlich unter auto)
 */
export function countItems(items, states, autos) {
  const r = { total: 0, ok: 0, fehler: 0, offen: 0, auto: 0 };
  for (let i = 0; i < items.length; i++) {
    const s = effectiveStatus(items[i], states[items[i].id], autos ? autos[items[i].id] : undefined);
    r.total++;
    if (isDoneStatus(s)) r.ok++;
    else if (s === 'fehler') r.fehler++;
    else r.offen++;
    if (s === 'auto') r.auto++;
  }
  return r;
}

/** Alle Punkte eines Bereichs */
export function sectionItems(section) {
  const out = [];
  for (let g = 0; g < section.groups.length; g++) for (let i = 0; i < section.groups[g].items.length; i++) out.push(section.groups[g].items[i]);
  return out;
}

/** Punkttext in Abschnitte zerlegen: `code` und **fett** – ohne v-html, Vue escaped jeden Abschnitt */
export function inlineParts(text) {
  const parts = [];
  const re = /`([^`]+)`|\*\*([^*]+)\*\*/g;
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push({ kind: 'text', text: text.slice(last, m.index) });
    parts.push(m[1] !== undefined ? { kind: 'code', text: m[1] } : { kind: 'bold', text: m[2] });
    last = re.lastIndex;
  }
  if (last < text.length) parts.push({ kind: 'text', text: text.slice(last) });
  return parts;
}

const pad = (n) => (n < 10 ? '0' : '') + n;
/** Zeitpunkt (ms) als TT.MM.JJJJ HH:MM in Ortszeit; leer bei 0 */
export function formatTime(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

/** Passt der Punkt zur Suche (Punkttext, Notiz, Name; ohne Groß-/Kleinschreibung)? */
export function matchesSearch(item, entry, query) {
  if (!query) return true;
  const hay = (item.text + ' ' + (entry ? entry.note + ' ' + entry.by : '')).toLowerCase();
  return hay.indexOf(query) !== -1;
}

/**
 * Ergebnistext für „Ergebnisse kopieren“: alle ingame gesetzten Punkte (ok/Fehler) und alle Punkte mit Notiz, nach
 * Bereich und Unterbereich, mit Status, Notiz und wer/wann. Leerer Text, wenn nichts gesetzt ist.
 * CHECKAUTO: Punkte, die nur automatisch erkannt sind, erscheinen als „[AUTO]“ (CHECKLIST2: zählen als erledigt).
 */
export function exportText(doc, states, autos) {
  const lines = [];
  let ok = 0;
  let fehler = 0;
  let auto = 0;
  for (let s = 0; s < doc.sections.length; s++) {
    const section = doc.sections[s];
    let sectionDone = false;
    for (let g = 0; g < section.groups.length; g++) {
      const group = section.groups[g];
      let groupDone = false;
      for (let i = 0; i < group.items.length; i++) {
        const item = group.items[i];
        const e = states[item.id];
        const a = autos && !item.done && (!e || e.status === 'offen') ? autos[item.id] : undefined;
        if (!a && (!e || (e.status === 'offen' && !e.note))) continue;
        if (!sectionDone) {
          lines.push('', '## ' + section.title);
          sectionDone = true;
        }
        if (!groupDone && group.title) {
          lines.push('### ' + group.title);
          groupDone = true;
        }
        if (a) {
          auto++;
          const note = e && e.note ? ' – Notiz: ' + e.note : '';
          lines.push('- [AUTO] ' + item.text + note + ' (automatisch erkannt: ' + a.by + (a.at ? ', ' + formatTime(a.at) : '') + ')');
          continue;
        }
        if (e.status === 'ok') ok++;
        if (e.status === 'fehler') fehler++;
        const mark = e.status === 'ok' ? '[x]' : e.status === 'fehler' ? '[FEHLER]' : '[ ]';
        const who = e.by ? ' (' + e.by + (e.at ? ', ' + formatTime(e.at) : '') + ')' : '';
        lines.push('- ' + mark + ' ' + item.text + (e.note ? ' – Notiz: ' + e.note : '') + who);
      }
    }
  }
  if (!lines.length) return '';
  return 'Testcheckliste ingame – ' + ok + ' ok, ' + fehler + ' Fehler' + (auto ? ', ' + auto + ' automatisch erkannt' : '') + lines.join('\n') + '\n';
}

/*
 * CHECKAUTO 14.12.2026: Befehle aus der Checkliste ausführen. Die Bausteine (tokens) zerlegt der Server
 * (checklist-model.ts parseRunTemplate); hier nur Startwerte und Übertragung. Geprüft wird ausschließlich auf dem Server.
 */

/** Startwerte der Eingaben einer Vorlage: ID → eigene Server-ID, Auswahl → erste Option, Wort → leer */
export function initialRunValues(tokens, selfId) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.kind === 'id') out.push(selfId ? String(selfId) : '');
    else if (t.kind === 'choice') out.push(t.options[0]);
    else if (t.kind === 'word') out.push('');
  }
  return out;
}

/** Werte für das Client-Event checklist_run (Trennzeichen \n, wie RUN_VALUE_SEPARATOR auf dem Server) */
export function joinRunValues(values) {
  const out = [];
  for (let i = 0; i < values.length; i++) out.push(String(values[i] == null ? '' : values[i]).trim());
  return out.join('\n');
}

/** Vorschau der Chatzeile mit den aktuellen Werten (nur Anzeige) */
export function previewRun(tokens, values) {
  const out = [];
  let v = 0;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.kind === 'text') out.push(t.text);
    else {
      const val = String(values[v] == null ? '' : values[v]).trim();
      out.push(val || '<' + (t.name || '…') + '>');
      v++;
    }
  }
  return out.join(' ');
}
