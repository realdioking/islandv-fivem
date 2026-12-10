/** FiveM-Identifier ("license:abc…") in eine Struktur zerlegen. */
export interface PlayerIdentifiers {
  license?: string;
  license2?: string;
  discord?: string;
  fivem?: string;
  steam?: string;
  ip?: string;
  all: string[];
}

export function parseIdentifiers(list: readonly string[]): PlayerIdentifiers {
  const out: PlayerIdentifiers = { all: [...list] };
  for (const id of list) {
    const i = id.indexOf(':');
    if (i < 0) continue;
    const type = id.slice(0, i);
    const value = id.slice(i + 1);
    if (!value) continue;
    if (type === 'license' || type === 'license2' || type === 'discord' || type === 'fivem' || type === 'steam' || type === 'ip') {
      out[type] = value;
    }
  }
  return out;
}

/**
 * Bevorzugter Rockstar-Lizenz-Identifier. Laut Cfx.re-Doku ist license2 zu bevorzugen, wenn vorhanden.
 * Rückgabe inkl. Präfix, damit die Herkunft in der DB eindeutig bleibt.
 */
export function primaryLicense(ids: PlayerIdentifiers): string | null {
  if (ids.license2) return `license2:${ids.license2}`;
  if (ids.license) return `license:${ids.license}`;
  return null;
}
