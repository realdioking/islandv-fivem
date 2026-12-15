/**
 * SETTOOLS 15.12.2026 (Betreiber: „/absturzadmin, /schmuggeladmin, /hehleradmin gerne in /settings mit rein“).
 * Verwaltungs-Werkzeuge im Einstellungs-Panel: je Kategorie Buttons (z. B. „MAZ jetzt auslösen“), Listen mit
 * Zeilen-Aktionen (Entfernen, Ziel hier setzen …) und Formulare (Name/Auswahl/Zahl, „an meiner Position hinzufügen“).
 *
 * Keine zweite Logik: jede Aktion ist eine Vorlage für den bestehenden Admin-Befehl und läuft über handleChat – also mit
 * derselben Zugangsprüfung, denselben Rechten (z. B. crash.manage), Prüfungen und Admin-Logs wie getippt. Der Client
 * schickt nur Werkzeug, Aktion und Feldwerte; der Server sucht die Aktion selbst, prüft jeden Wert streng (Auswahl aus
 * der Liste, Ganzzahl im Bereich, Text ohne Sonderzeichen) und baut daraus den Befehl.
 */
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
}

const tools = new Map<string, SettingTool>();

export function defineSettingTool(tool: SettingTool): void {
  tools.set(tool.key, tool);
}

/** Für panelData: Werkzeuge je Kategorie, ohne Befehlsvorlagen (bleiben auf dem Server) */
export function toolsByCategory(): Map<string, unknown[]> {
  const out = new Map<string, unknown[]>();
  const view = (a: ToolAction) => ({ id: a.id, label: a.label, fields: a.fields ?? [], confirm: a.confirm ?? '', danger: !!a.danger });
  for (const t of tools.values()) {
    const entry = {
      key: t.key,
      label: t.label,
      hint: t.hint ?? '',
      info: t.info?.() ?? '',
      actions: (t.actions?.() ?? []).map(view),
      listed: !!t.rows,
      rows: (t.rows?.() ?? []).map((r) => ({ label: r.label, actions: r.actions.map(view) })),
    };
    out.set(t.category, [...(out.get(t.category) ?? []), entry]);
  }
  return out;
}

const TEXT_OK = /^[\p{L}\p{N} .,'()\-–_/&]+$/u;

/** Feldwerte prüfen und Befehl bauen. Ergebnis: Befehl oder Fehlertext */
export function buildToolCommand(toolKey: string, actionId: string, values: Record<string, unknown>): { command: string } | { error: string } {
  const t = tools.get(toolKey);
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

/** Für Tests */
export function clearSettingTools(): void {
  tools.clear();
}
