/**
 * SETTOOLS 15.12.2026 (Betreiber: „/absturzadmin, /schmuggeladmin, /hehleradmin gerne in /settings mit rein“).
 * Verwaltungs-Werkzeuge im Einstellungs-Panel: je Kategorie Buttons (z. B. „MAZ jetzt auslösen“), Listen mit
 * Zeilen-Aktionen (Entfernen, Ziel hier setzen …) und Formulare (Name/Auswahl/Zahl, „an meiner Position hinzufügen“).
 *
 * Keine zweite Logik: jede Aktion ist eine Vorlage für den bestehenden Admin-Befehl und läuft über handleChat – also mit
 * derselben Zugangsprüfung, denselben Rechten (z. B. crash.manage), Prüfungen und Admin-Logs wie getippt. Der Client
 * schickt nur Werkzeug, Aktion und Feldwerte; der Server sucht die Aktion selbst, prüft jeden Wert streng (Auswahl aus
 * der Liste, Ganzzahl im Bereich, Text ohne Sonderzeichen) und baut daraus den Befehl.
 *
 * ACP 17.12.2026 (ADR-049): Werkzeuge mit `run` gehen auch im Web-ACP. `run` bekommt denselben Befehl (gleiche Vorlage,
 * gleiche Prüfung) und führt ihn mit derselben Logik wie der Chat-Befehl aus, nur mit einem Account statt einer Spielfigur.
 * Werkzeuge ohne `run` (z. B. „an meiner Position“) bleiben ingame.
 */
import type { AdminActor } from './actor';

export interface ToolResult {
  ok: boolean;
  text: string;
}
export interface ToolField {
  name: string;
  label: string;
  type: 'text' | 'choice' | 'int';
  choices?: readonly (readonly [string, string])[];
  min?: number;
  max?: number;
}
export interface ToolAction {
  id: string;
  label: string;
  /** Befehl mit Platzhaltern {feld}, z. B. '/absturzadmin ort add {kind} {name}' */
  command: string;
  fields?: readonly ToolField[];
  /** Rückfrage vor dem Ausführen */
  confirm?: string;
  danger?: boolean;
}
export interface ToolRow {
  label: string;
  actions: readonly ToolAction[];
}
export interface SettingTool {
  key: string;
  category: string;
  label: string;
  hint?: string;
  info?: () => string;
  actions?: () => readonly ToolAction[];
  rows?: () => readonly ToolRow[];
  /** ACP: Befehl ohne Spielfigur ausführen (prüft selbst die Rechte, schreibt selbst ins Admin-Log) */
  run?: (a: AdminActor, words: string[]) => Promise<ToolResult>;
}

const tools = new Map<string, SettingTool>();
/**
 * WAFFEN2 19.12.2026: Werkzeuge, deren Anzahl erst zur Laufzeit feststeht (z. B. ein Ausrüstungsschrank je Fraktion –
 * die Fraktionen laden erst nach der Registrierung). Der Anbieter liefert bei jedem Aufruf die aktuelle Liste.
 */
const providers: (() => readonly SettingTool[])[] = [];

export function defineSettingTool(tool: SettingTool): void {
  tools.set(tool.key, tool);
}
export function defineSettingToolProvider(fn: () => readonly SettingTool[]): void {
  providers.push(fn);
}
function allTools(): SettingTool[] {
  return [...tools.values(), ...providers.flatMap((fn) => fn())];
}
const findTool = (key: string): SettingTool | undefined => tools.get(key) ?? providers.flatMap((fn) => fn()).find((t) => t.key === key);

/** Für panelData: Werkzeuge je Kategorie, ohne Befehlsvorlagen (bleiben auf dem Server) */
export function toolsByCategory(): Map<string, unknown[]> {
  const out = new Map<string, unknown[]>();
  const view = (a: ToolAction) => ({ id: a.id, label: a.label, fields: a.fields ?? [], confirm: a.confirm ?? '', danger: !!a.danger });
  for (const t of allTools()) {
    const entry = {
      key: t.key,
      label: t.label,
      hint: t.hint ?? '',
      info: t.info?.() ?? '',
      actions: (t.actions?.() ?? []).map(view),
      listed: !!t.rows,
      web: !!t.run,
      rows: (t.rows?.() ?? []).map((r) => ({ label: r.label, actions: r.actions.map(view) })),
    };
    out.set(t.category, [...(out.get(t.category) ?? []), entry]);
  }
  return out;
}

const TEXT_OK = /^[\p{L}\p{N} .,'()\-–_/&]+$/u;

/** Feldwerte prüfen und Befehl bauen. Ergebnis: Befehl oder Fehlertext */
export function buildToolCommand(toolKey: string, actionId: string, values: Record<string, unknown>): { command: string } | { error: string } {
  const t = findTool(toolKey);
  if (!t) return { error: 'Unbekanntes Werkzeug – bitte /settings neu öffnen.' };
  const all = [...(t.actions?.() ?? []), ...(t.rows?.() ?? []).flatMap((r) => r.actions)];
  const a = all.find((x) => x.id === actionId);
  if (!a) return { error: 'Diese Aktion gibt es nicht mehr – bitte /settings neu öffnen.' };
  let cmd = a.command;
  for (const f of a.fields ?? []) {
    const raw = String(values[f.name] ?? '').trim();
    let v: string;
    if (f.type === 'choice') {
      if (!(f.choices ?? []).some(([k]) => k === raw)) return { error: `${f.label}: ungültige Auswahl.` };
      v = raw;
    } else if (f.type === 'int') {
      const n = Number(raw);
      if (!/^-?\d+$/.test(raw) || n < (f.min ?? -1e9) || n > (f.max ?? 1e9)) return { error: `${f.label}: ganze Zahl ${f.min ?? ''}–${f.max ?? ''} nötig.` };
      v = String(n);
    } else {
      v = raw.replace(/\s+/g, ' ').slice(0, 40);
      if (!v || !TEXT_OK.test(v)) return { error: `${f.label}: bitte einen Namen ohne Sonderzeichen eingeben.` };
    }
    cmd = cmd.split(`{${f.name}}`).join(v);
  }
  return { command: cmd };
}

/** ACP: Werkzeug-Aktion für einen Account (gleiche Vorlage und Prüfung wie /settings) */
export async function runToolAs(a: AdminActor, toolKey: string, actionId: string, values: Record<string, unknown>): Promise<ToolResult> {
  const t = findTool(toolKey);
  if (t && !t.run) return { ok: false, text: 'Dieses Werkzeug geht nur ingame (/settings).' };
  const res = buildToolCommand(toolKey, actionId, values);
  if ('error' in res) return { ok: false, text: res.error };
  return t!.run!(a, res.command.split(' ').filter((w) => w !== ''));
}

/** Für Tests */
export function clearSettingTools(): void {
  tools.clear();
  providers.length = 0;
}
