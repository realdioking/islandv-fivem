import { dispatchNuiMessage, NUI_TRIGGER_CALLBACK, type NuiMessage } from '../shared/nui-protocol';
import { installUiErrorReporter } from './error-report';

/**
 * Wird in der Vue-App als erstes importiert. Stellt `window.mp.trigger` bereit (wie RAGE-CEF),
 * sendet die Aufrufe per NUI-Callback an das Client-Skript und führt eingehende Nachrichten
 * auf dem globalen Komponentenregister aus.
 */
declare const GetParentResourceName: (() => string) | undefined;

type Registry = Record<string, Record<string, unknown> | undefined>;
const w = globalThis as unknown as { mp?: unknown; components?: Registry; addEventListener: (t: string, f: (e: { data: unknown }) => void) => void; document?: { body: { style: { display: string } } } };

function resourceName(): string {
  return typeof GetParentResourceName === 'function' ? GetParentResourceName() : 'islandv';
}

w.mp = {
  trigger(name: string, ...args: unknown[]): void {
    void fetch(`https://${resourceName()}/${NUI_TRIGGER_CALLBACK}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ name, args }),
    }).catch(() => undefined);
  },
};

// OPS 13.12.2026: Fehler der Oberfläche (window.onerror, unhandledrejection, Vue.config.errorHandler über
// window.ivReportError) gebündelt an das Client-Skript melden (error-report.ts, Client modules/ops.ts)
// Eventname wörtlich (Laufzeit-Abdeckungstest löst mp.trigger-Namen statisch auf); error-report.ts sendet nur ui_errorReport
installUiErrorReporter(w as unknown as Parameters<typeof installUiErrorReporter>[0], (_name, json) =>
  (w.mp as { trigger(n: string, ...a: unknown[]): void }).trigger('ui_errorReport', json),
);

w.addEventListener('message', (event) => {
  const msg = event.data as NuiMessage;
  if (!msg || typeof msg !== 'object' || !('type' in msg)) return;
  dispatchNuiMessage(msg, w.components ?? {}, w as unknown as Registry, (v) => {
    if (w.document) w.document.body.style.display = v ? '' : 'none';
  });
});

// Meldet dem Client-Skript, dass die Oberfläche geladen ist (Voraussetzung für den Login-Bildschirm).
(w as unknown as { mp: { trigger(n: string): void } }).mp.trigger('iv:nui:ready');
