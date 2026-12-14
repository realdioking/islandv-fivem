/** Typen für scripts/png-recompress.mjs (Tests) */
export function crc32(buf: Uint8Array): number;
export function parseChunks(buf: Buffer): { type: string; data: Buffer }[] | null;
export function recompressPng(buf: Buffer): { buf: Buffer; before: number; after: number; skipped?: string };
