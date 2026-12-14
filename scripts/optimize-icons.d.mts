/** Typen für scripts/optimize-icons.mjs (Tests) */
export const SETTINGS_VERSION: number;
export const MIN_BYTES: number;
export const MIN_SAVING: number;
export const MIN_PSNR: number;
export const MAX_ALPHA_DIFF: number;
export const DEFAULT_EDGE: number;
export const RULES: { prefix: string; edge: number }[];
export function targetEdge(rel: string): number;
export function sha256(buf: Uint8Array): string;
export function compareRgba(a: Uint8Array, b: Uint8Array): { psnr: number; maxAlpha: number };
export function optimizePng(
  input: Buffer,
  edge: number,
): Promise<{ buf: Buffer; changed: boolean; reason: string; width?: number; height?: number; mode?: 'palette' | 'truecolor'; psnr?: number }>;
export function optimizeIcons(
  dir: string,
  opts?: { cacheDir?: string | null; dryRun?: boolean; log?: (msg: string) => void },
): Promise<{
  skipped: boolean;
  files: number;
  png: number;
  changed: number;
  cached: number;
  alreadyOptimized: number;
  failed: string[];
  before: number;
  after: number;
}>;
