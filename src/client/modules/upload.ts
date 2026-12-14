import { callRemote, onEvent } from '../core/events';
import { callComponent } from '../core/nui';

/**
 * Bild-Upload vom PC (UPLOAD 14.12.2026, docs/specs/UPLOAD-bilder.md) – Brücke NUI → Server.
 *
 * Die Oberfläche hat das Bild bereits per Canvas verkleinert und neu kodiert und schickt es als data:-URL über den
 * NUI-Callback (mp.trigger('upload_image', Komponente, Zweck, Anfrage-ID, Daten)). Der Client sendet es als LATENTES
 * Server-Event (TriggerLatentServerEvent) mit begrenzter Bandbreite – normale Events sind für große Daten nicht gedacht
 * und würden den Netzwerk-Kanal blockieren. Die Antwort (upload_image_result) geht an die anfragende Komponente.
 * Prüfungen hier sind nur Vorfilter (Typ, Länge, ein Upload gleichzeitig); maßgeblich prüft der Server
 * (server/uploads/uploads.ts).
 */

/** Komponenten, die Uploads anstoßen dürfen (Antworten gehen nur an diese) */
export const UPLOAD_COMPONENTS: ReadonlySet<string> = new Set(['SOCIAL']);
/** Bandbreite des latenten Events in Bytes/s (1 MB Bild ≈ 1,37 MB Base64 → ca. 7 s) */
export const UPLOAD_BPS = 200_000;
/** Obergrenze der Daten (wie server MAX_UPLOAD_CHARS: 3 MB + Metadaten-Spielraum als Base64) */
export const UPLOAD_MAX_CHARS = Math.ceil(((3072 + 512) * 1024 * 4) / 3) + 64;
/** Ohne Antwort (z. B. Ratenlimit des Servers) gilt der Upload nach dieser Zeit als fehlgeschlagen */
export const UPLOAD_TIMEOUT_MS = 90_000;

interface Pending {
  component: string;
  timer: ReturnType<typeof setTimeout>;
}
const pending = new Map<number, Pending>();

const answer = (component: string, requestId: number, payload: unknown) => callComponent(component, 'uploadResult', [requestId, JSON.stringify(payload)], true);

/** Upload aus der Oberfläche entgegennehmen und latent an den Server senden (exportiert für Tests) */
export function startUpload(component: unknown, purpose: unknown, requestId: unknown, data: unknown): void {
  if (typeof component !== 'string' || !UPLOAD_COMPONENTS.has(component)) return;
  const id = Number(requestId);
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) return;
  if (typeof purpose !== 'string' || !/^[a-z][a-z0-9_]{1,31}$/.test(purpose)) return answer(component, id, { ok: false, error: 'Unbekannter Upload.' });
  if (typeof data !== 'string' || data.length === 0 || data.length > UPLOAD_MAX_CHARS) return answer(component, id, { ok: false, error: 'Das Bild ist zu groß.' });
  if (pending.size > 0) return answer(component, id, { ok: false, error: 'Es läuft schon ein Upload – bitte warten.' });
  const timer = setTimeout(() => {
    if (!pending.delete(id)) return;
    answer(component, id, { ok: false, error: 'Keine Antwort vom Server – bitte erneut versuchen.' });
  }, UPLOAD_TIMEOUT_MS);
  pending.set(id, { component, timer });
  TriggerLatentServerEvent('upload_image', UPLOAD_BPS, purpose, id, data);
}

/** Antwort des Servers an die anfragende Komponente (exportiert für Tests) */
export function finishUpload(requestId: unknown, json: unknown): void {
  const id = Number(requestId);
  const p = pending.get(id);
  if (!p) return;
  pending.delete(id);
  clearTimeout(p.timer);
  callComponent(p.component, 'uploadResult', [id, typeof json === 'string' ? json : '{}'], true);
}

export function initUpload(): void {
  // nur lokal (von der NUI über callLocal) – kein onNet: der Server soll keine Uploads auslösen können
  on('upload_image', startUpload);
  onEvent('upload_image_result', finishUpload);
  // Team: Bild löschen (Recht prüft der Server)
  onEvent('upload_image_delete', (token: unknown, reason: unknown) => callRemote('upload_image_delete', token, reason));
  onEvent('upload_image_deleted', (token: unknown) => {
    for (const c of UPLOAD_COMPONENTS) callComponent(c, 'imageDeleted', [String(token ?? '')], true);
  });
}

/** Nur für Tests */
export function resetUploadClient(): void {
  for (const p of pending.values()) clearTimeout(p.timer);
  pending.clear();
}
