import { dirname, isAbsolute, join } from 'node:path';

/**
 * Liest Convars (`set`/`setr`/`sets`) aus FiveM-cfg-Dateien, damit der Bot-Dienst dieselbe Konfiguration wie der
 * Spielserver nutzt (server.cfg + per `exec` eingebundene secrets.cfg) – Bot-Token und Datenbank-URL stehen so weiter nur
 * in secrets.cfg, nirgends doppelt. Relative `exec`-Pfade gelten ab dem Ordner der ersten cfg (wie FXServer ab seinem
 * Arbeitsordner ~/fivem/data). Spätere Zeilen überschreiben frühere. Werte werden nie geloggt.
 */
export interface CfgResult {
  vars: Map<string, string>;
  /** Dateien, die per exec genannt wurden, aber nicht lesbar waren */
  missing: string[];
}

/** Eine cfg-Zeile in Wörter zerlegen (Anführungszeichen, Kommentare # und //) */
export function splitCfgLine(line: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < line.length) {
    const c = line[i]!;
    if (c === ' ' || c === '\t' || c === '\r') {
      i++;
      continue;
    }
    if (c === '#' || (c === '/' && line[i + 1] === '/')) break;
    if (c === '"') {
      const end = line.indexOf('"', i + 1);
      out.push(line.slice(i + 1, end < 0 ? line.length : end));
      i = end < 0 ? line.length : end + 1;
      continue;
    }
    let j = i;
    while (j < line.length && !/[\s"]/.test(line[j]!)) j++;
    out.push(line.slice(i, j));
    i = j;
  }
  return out;
}

export function readCfg(path: string, read: (p: string) => string): CfgResult {
  const vars = new Map<string, string>();
  const missing: string[] = [];
  const base = dirname(path);
  const seen = new Set<string>();

  function load(file: string, depth: number): boolean {
    if (depth > 8 || seen.has(file)) return true;
    seen.add(file);
    let text: string;
    try {
      text = read(file);
    } catch {
      return false;
    }
    for (const line of text.split('\n')) {
      const w = splitCfgLine(line);
      const cmd = w[0]?.toLowerCase();
      if ((cmd === 'set' || cmd === 'setr' || cmd === 'sets') && w.length >= 3) vars.set(w[1]!, w[2]!);
      else if (cmd === 'exec' && w[1]) {
        const target = isAbsolute(w[1]) ? w[1] : join(base, w[1]);
        if (!load(target, depth + 1)) missing.push(w[1]);
      }
    }
    return true;
  }

  if (!load(path, 0)) missing.push(path);
  return { vars, missing };
}
