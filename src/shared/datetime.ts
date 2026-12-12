/**
 * Datumswerte aus MySQL (mysql2 mit dateStrings: true → "YYYY-MM-DD HH:MM:SS", Serverzeit).
 * Ersetzt die DateTime/MySqlDateTime-Sonderfälle aus PlayerConnected.checkTimeBanned.
 */
export function parseDbDate(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const s = String(value).trim();
  if (!s || s.startsWith('0000-00-00') || s === '00.00.0000 00:00:00') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0));
  return Number.isNaN(d.getTime()) ? null : d;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Deutsches Anzeigeformat wie DateTime.ToString() auf einem de-DE-Server: "dd.MM.yyyy HH:mm:ss". */
export function formatGermanDateTime(d: Date): string {
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** MySQL-DATETIME-Literal in lokaler Zeit. */
export function toDbDateTime(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * Nur das Datum "dd.MM.yyyy" für die Anzeige (Betreiberwunsch 12.12.2026: Geburtstag in der Profil-App ohne Uhrzeit).
 * Nimmt DB-Werte ("YYYY-MM-DD HH:MM:SS"), deutsche Werte ("dd.MM.yyyy HH:mm:ss") und Date; sonst unverändert.
 */
export function formatGermanDate(value: unknown): string {
  const d = parseDbDate(value);
  if (d) return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
  const s = String(value ?? '').trim();
  const de = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(s);
  return de ? `${pad(Number(de[1]))}.${pad(Number(de[2]))}.${de[3]}` : s;
}
