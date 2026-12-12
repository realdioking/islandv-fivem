/**
 * Protokoll zwischen Client-Skript und NUI (Vue-App).
 * Ersetzt browser.execute("components.X.method(…)") durch strukturierte Nachrichten ohne eval.
 */
export interface NuiCallMessage {
  type: 'call';
  /** Komponentenname aus dem globalen Komponentenregister (z.B. "Windows", "Hud", "LSPD"). */
  target: string;
  method: string;
  args: unknown[];
  /** true: stillschweigend ignorieren, wenn Ziel/Methode fehlt (Bestand: "if (typeof components !== 'undefined' && …)"). */
  optional?: boolean;
  /** Unterkomponente über $refs (z.B. ['akteComponent'] = components.LSPD.$refs.akteComponent) */
  refs?: string[];
  /** Methode an der Hauptkomponente, falls die Unterkomponente/Methode fehlt (akte.js: execToAkteComponentOrFallback) */
  fallbackMethod?: string;
}
export interface NuiVisibilityMessage {
  type: 'visibility';
  visible: boolean;
}
export type NuiMessage = NuiCallMessage | NuiVisibilityMessage;

/** Name des einzigen NUI-Callbacks, über den die UI ihre mp.trigger-Aufrufe sendet. */
export const NUI_TRIGGER_CALLBACK = 'mp_trigger';
export interface NuiTriggerPayload {
  name: string;
  args: unknown[];
}

type Registry = Record<string, Record<string, unknown> | undefined>;

/**
 * Führt eine NUI-Nachricht in der UI aus. Liefert false, wenn das Ziel nicht existiert.
 * Sucht zuerst im Komponentenregister, dann in globalen Objekten (Bestand nutzt z.B. `fuelStation`, `license`, `eject`).
 */
export function dispatchNuiMessage(msg: NuiMessage, components: Registry, globals: Registry, setVisible: (v: boolean) => void): boolean {
  if (msg.type === 'visibility') {
    setVisible(msg.visible);
    return true;
  }
  const root = components[msg.target] ?? globals[msg.target];
  let target: Record<string, unknown> | undefined = root;
  for (const r of msg.refs ?? []) target = (target?.$refs as Record<string, Record<string, unknown> | undefined> | undefined)?.[r];
  let fn = target?.[msg.method];
  if (typeof fn !== 'function' && msg.fallbackMethod && root) {
    target = root;
    fn = root[msg.fallbackMethod];
  }
  if (typeof fn !== 'function') {
    if (!msg.optional) console.warn(`[NUI] Ziel nicht gefunden: ${msg.target}.${msg.method}`);
    return false;
  }
  (fn as (...a: unknown[]) => unknown).apply(target, msg.args);
  return true;
}
