import { cleanText } from '../../shared/validation';

/**
 * IslaPic (Tablet-App, docs/specs/SOCIAL-app.md) – reine Logik ohne Datenbank/FiveM: Prüfung von Handle, Anzeigename,
 * Bio, Beitrags-/Kommentartext, Ort und Bildauswahl sowie die Drossel für Benachrichtigungen. Getestet in
 * tests/social.test.ts.
 */

/** Feste Schnittstellengrenzen (Spaltenbreiten der Migration V074); einstellbare Höchstlängen liegen darunter */
export const SOCIAL_LIMITS = {
  handleMin: 3,
  handleMax: 20,
  nameMin: 2,
  nameMax: 32,
  bioMax: 160,
  postColumnMax: 500,
  commentColumnMax: 300,
  locationMax: 100,
  zoneMax: 60,
  streetMax: 80,
  reasonMin: 3,
  reasonMax: 255,
  commentsShown: 100,
  activityShown: 30,
  activityDays: 14,
  reportsShown: 50,
} as const;

/**
 * Anzahl der festen Auswahlen – muss zu ui/src/components/window/laptopApps/social-media.js passen (Test prüft das).
 * Bild 0 = ohne Bild, 1–6 = vorhandene Handy-Hintergründe, 7–18 = Farbverlauf mit Sticker. Profilbild 0–15.
 */
export const SOCIAL_IMAGE_COUNT = 18;
export const SOCIAL_AVATAR_COUNT = 16;

/** Handles, die nach Team/Server aussehen und deshalb nicht vergeben werden */
const RESERVED = new Set(['admin', 'administrator', 'team', 'support', 'supporter', 'mod', 'moderator', 'islandv', 'islapic', 'official', 'offiziell', 'system', 'server', 'staff']);

const HANDLE_RE = /^[a-z0-9_.]+$/;

/** Handle prüfen (ohne „@“, klein geschrieben). Liefert den bereinigten Handle oder einen Fehlertext. */
export function validateHandle(raw: string): { handle: string } | { error: string } {
  const handle = String(raw ?? '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
  const { handleMin, handleMax } = SOCIAL_LIMITS;
  if (handle.length < handleMin || handle.length > handleMax) return { error: `Der Name (@) muss ${handleMin}–${handleMax} Zeichen lang sein.` };
  if (!HANDLE_RE.test(handle)) return { error: 'Der Name (@) darf nur a–z, 0–9, Punkt und Unterstrich enthalten.' };
  if (handle.startsWith('.') || handle.endsWith('.') || handle.includes('..')) return { error: 'Der Name (@) darf nicht mit einem Punkt beginnen/enden und keine zwei Punkte hintereinander enthalten.' };
  if (/^\d+$/.test(handle)) return { error: 'Der Name (@) darf nicht nur aus Ziffern bestehen.' };
  const base = handle.replace(/[_.\d]/g, '');
  if (RESERVED.has(handle) || RESERVED.has(base)) return { error: 'Dieser Name (@) ist reserviert.' };
  return { handle };
}

export interface ProfileInput {
  handle: string;
  displayName: string;
  bio: string;
  avatar: number;
  notify: boolean;
}

/** Profil-Eingaben prüfen; liefert bereinigte Werte oder einen Fehlertext */
export function validateProfile(handleRaw: string, nameRaw: string, bioRaw: string, avatar: number, notify: boolean): ProfileInput | string {
  const h = validateHandle(handleRaw);
  if ('error' in h) return h.error;
  const displayName = cleanText(nameRaw, SOCIAL_LIMITS.nameMax);
  if (displayName.length < SOCIAL_LIMITS.nameMin) return `Der Anzeigename muss ${SOCIAL_LIMITS.nameMin}–${SOCIAL_LIMITS.nameMax} Zeichen lang sein.`;
  const bio = cleanText(bioRaw, SOCIAL_LIMITS.bioMax);
  if (!Number.isInteger(avatar) || avatar < 0 || avatar >= SOCIAL_AVATAR_COUNT) return 'Bitte ein Profilbild aus der Auswahl wählen.';
  return { handle: h.handle, displayName, bio, avatar, notify: notify === true };
}

/**
 * Beitragstext prüfen: Text oder Bild ist Pflicht; Text höchstens `maxLength` Zeichen (Einstellung).
 * UPLOAD 14.12.2026: `hasPhoto` = eigenes hochgeladenes Foto (docs/specs/UPLOAD-bilder.md) – zählt als Bild; eigenes
 * Foto und Bild aus der Auswahl schließen sich aus.
 */
export function validatePost(textRaw: string, image: number, maxLength: number, hasPhoto = false): { text: string; image: number } | string {
  if (!Number.isInteger(image) || image < 0 || image > SOCIAL_IMAGE_COUNT) return 'Bitte ein Bild aus der Auswahl wählen.';
  if (hasPhoto && image !== 0) return 'Bitte entweder ein eigenes Foto oder ein Bild aus der Auswahl wählen.';
  const max = Math.min(Math.max(1, Math.floor(maxLength)), SOCIAL_LIMITS.postColumnMax);
  const raw = typeof textRaw === 'string' ? textRaw : '';
  // erst die Länge des Rohtexts nach Bereinigung ohne Kürzung prüfen – nichts stillschweigend abschneiden
  const full = cleanText(raw, SOCIAL_LIMITS.postColumnMax * 4);
  if (full.length > max) return `Der Text darf höchstens ${max} Zeichen lang sein.`;
  if (!full && image === 0 && !hasPhoto) return 'Schreib etwas oder wähle ein Bild.';
  return { text: full, image };
}

/** Kommentartext prüfen (1 bis `maxLength` Zeichen) */
export function validateComment(textRaw: string, maxLength: number): { text: string } | string {
  const max = Math.min(Math.max(1, Math.floor(maxLength)), SOCIAL_LIMITS.commentColumnMax);
  const full = cleanText(typeof textRaw === 'string' ? textRaw : '', SOCIAL_LIMITS.commentColumnMax * 4);
  if (!full) return 'Der Kommentar ist leer.';
  if (full.length > max) return `Der Kommentar darf höchstens ${max} Zeichen lang sein.`;
  return { text: full };
}

/**
 * Ort-Tag aus den vom Client gemeldeten Namen (Gebiet und Straße wie beim Support-Kontext). Der Client kann hier
 * beliebigen Text senden – deshalb nur bereinigt und gekürzt, angezeigt wird er ausschließlich als Text.
 */
export function locationTag(zoneRaw: string, streetRaw: string): string {
  const zone = cleanText(zoneRaw, SOCIAL_LIMITS.zoneMax);
  const street = cleanText(streetRaw, SOCIAL_LIMITS.streetMax);
  const tag = street && zone ? `${street}, ${zone}` : street || zone;
  return tag.slice(0, SOCIAL_LIMITS.locationMax).trim();
}

/** Grund für Meldung/Moderation; Fehlertext oder bereinigter Grund */
export function validateReason(raw: string): { reason: string } | string {
  const reason = cleanText(raw, SOCIAL_LIMITS.reasonMax);
  if (reason.length < SOCIAL_LIMITS.reasonMin) return 'Bitte einen Grund angeben (mind. 3 Zeichen).';
  return { reason };
}

/**
 * Drossel für Benachrichtigungen je Empfänger: höchstens eine Meldung je `cooldownMs`; was dazwischen passiert, wird
 * gezählt und in der nächsten Meldung als „+N weitere“ genannt. Kein Timer – abgelaufene Einträge werden beim Zugriff
 * bzw. ab 512 Einträgen aufgeräumt.
 */
export class NotifyThrottle {
  private readonly state = new Map<number, { last: number; suppressed: number }>();

  /** Liefert die Anzahl zusätzlich unterdrückter Ereignisse, wenn jetzt gemeldet werden darf, sonst null */
  take(recipient: number, cooldownMs: number, now = Date.now()): number | null {
    const s = this.state.get(recipient);
    if (s && now - s.last < cooldownMs) {
      s.suppressed++;
      return null;
    }
    const extra = s?.suppressed ?? 0;
    this.state.set(recipient, { last: now, suppressed: 0 });
    if (this.state.size > 512) this.prune(cooldownMs, now);
    return extra;
  }

  prune(cooldownMs: number, now = Date.now()): void {
    for (const [id, s] of this.state) if (now - s.last >= cooldownMs) this.state.delete(id);
  }

  forget(recipient: number): void {
    this.state.delete(recipient);
  }

  clear(): void {
    this.state.clear();
  }

  get size(): number {
    return this.state.size;
  }
}

/** Abstand zwischen zwei Aktionen je Charakter (Beiträge, Kommentare); Restsekunden oder 0 */
export class Cooldown {
  private readonly last = new Map<number, number>();

  left(id: number, ms: number, now = Date.now()): number {
    const t = this.last.get(id);
    if (t === undefined) return 0;
    if (t + ms <= now) {
      this.last.delete(id);
      return 0;
    }
    return Math.ceil((t + ms - now) / 1000);
  }

  /** Abstand reservieren; liefert eine Funktion, die den vorherigen Stand wiederherstellt (bei Ablehnung/Fehler) */
  reserve(id: number, ms: number, now = Date.now()): () => void {
    const prev = this.last.get(id);
    if (this.last.size > 256) for (const [k, t] of this.last) if (t + ms <= now) this.last.delete(k);
    this.last.set(id, now);
    return () => (prev === undefined ? this.last.delete(id) : this.last.set(id, prev));
  }

  clear(): void {
    this.last.clear();
  }
}
