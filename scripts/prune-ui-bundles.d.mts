/** Typen für scripts/prune-ui-bundles.mjs (Tests) */
export const HASHED: RegExp;
export const HASHED_ASSET: RegExp;
export function planPrune(
  html: string,
  fs?: { readdirSync(dir: string): string[]; readFileSync(file: string, enc: 'utf8'): string; existsSync(p: string): boolean },
): { bundles: string[]; assets: string[] };
