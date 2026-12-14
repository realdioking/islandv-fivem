import { callRemote, onEvent } from '../core/events';
import { callComponent } from '../core/nui';
import { isCategoryHidden, onBlipVisibilityChange } from './world';

/**
 * ECO-01/02 Client (module/window/atm, module/window/paymentSelection): Eingaben aus den Fenstern an den Server.
 * Die „…_paid“-Rückrufe des Bestands (Server → Client → Server) entfallen: der Server führt sie nach der
 * Zahlung selbst aus (SEC-39).
 */
const FORWARD = ['atm_transfer', 'atm_withdraw', 'atm_deposit', 'paymentSelection_trigger', 'shop_buy'] as const;
/** ECO2 14.12.2026: Kontoauszug (economy/bank-statement.ts) und sicherer Tausch (economy/trade.ts) */
const FORWARD_ECO2 = ['bank_statement', 'trade_setItem', 'trade_setCash', 'trade_ready', 'trade_confirm', 'trade_cancel'] as const;

/* ---------- Betreiberwunsch 13.12.2026 (nächster Geldautomat) ---------- */

/** Grünes Dollarzeichen („Dollar Sign“), Farbe Grün, moderat groß */
export const ATM_BLIP_SPRITE = 108;
export const ATM_BLIP_COLOR = 2;
export const ATM_BLIP_SCALE = 0.8;
export const ATM_BLIP_NAME = 'Geldautomat';
/** Prüfabstand – kein Tick pro Frame */
export const ATM_BLIP_INTERVAL_MS = 3000;

type AtmPos = readonly [x: number, y: number, z: number];

let atmList: AtmPos[] = [];
let atmEnabled = false;
let atmBlip: number | null = null;
let atmTimer: ReturnType<typeof setInterval> | null = null;
let shownIndex = -1;

/** Serverliste [[x, y, z], …] prüfen: nur endliche Zahlentripel, alles andere wird verworfen */
export function parseAtmList(raw: unknown): AtmPos[] {
  let data: unknown;
  try {
    data = JSON.parse(String(raw ?? '[]'));
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const out: AtmPos[] = [];
  for (const e of data) {
    if (!Array.isArray(e) || e.length !== 3) continue;
    const [x, y, z] = e.map(Number) as [number, number, number];
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) out.push([x, y, z]);
  }
  return out;
}

/** Index des nächstgelegenen Automaten nach 2D-Distanz (x/y), -1 bei leerer Liste */
export function nearestAtmIndex(list: readonly AtmPos[], x: number, y: number): number {
  let best = -1;
  let bestDist = Infinity;
  for (let i = 0; i < list.length; i++) {
    const a = list[i]!;
    const d = (a[0] - x) ** 2 + (a[1] - y) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

/** Nächsten Automaten bestimmen; Blip einmal anlegen, danach nur umsetzen (SetBlipCoords) */
function updateAtmBlip(): void {
  const [px, py] = GetEntityCoords(PlayerPedId(), false) as number[];
  const idx = nearestAtmIndex(atmList, Number(px), Number(py));
  if (idx < 0) return;
  if (atmBlip !== null && !DoesBlipExist(atmBlip)) {
    atmBlip = null;
    shownIndex = -1;
  }
  const [x, y, z] = atmList[idx]!;
  if (atmBlip === null) {
    const b = AddBlipForCoord(x, y, z);
    SetBlipSprite(b, ATM_BLIP_SPRITE);
    SetBlipColour(b, ATM_BLIP_COLOR);
    SetBlipScale(b, ATM_BLIP_SCALE);
    SetBlipAsShortRange(b, true);
    BeginTextCommandSetBlipName('STRING');
    AddTextComponentSubstringPlayerName(ATM_BLIP_NAME);
    EndTextCommandSetBlipName(b);
    atmBlip = b;
  } else if (idx !== shownIndex) {
    SetBlipCoords(atmBlip, x, y, z);
  }
  shownIndex = idx;
}

/** Blip entfernen und Intervall stoppen (Abschalten, Ausblenden, Logout/Charakterwechsel) */
export function clearAtmBlip(): void {
  if (atmTimer !== null) clearInterval(atmTimer);
  atmTimer = null;
  if (atmBlip !== null && DoesBlipExist(atmBlip)) RemoveBlip(atmBlip);
  atmBlip = null;
  shownIndex = -1;
}

/** Anzeige gemäß Serverschalter, Liste und Spieleroption (Handy → Einstellungen → Blips) starten oder beenden */
function refreshAtmBlip(): void {
  const active = atmEnabled && atmList.length > 0 && !isCategoryHidden('atm');
  if (!active) {
    clearAtmBlip();
    return;
  }
  // Neue Liste: Index kann auf einen anderen Automaten zeigen – beim nächsten Durchlauf sicher umsetzen
  shownIndex = -1;
  updateAtmBlip();
  if (atmTimer === null) atmTimer = setInterval(updateAtmBlip, ATM_BLIP_INTERVAL_MS);
}

/** Serverliste übernehmen (Event atm_blipList) */
export function setAtmBlipList(enabled: unknown, raw: unknown): void {
  atmEnabled = enabled === true;
  atmList = atmEnabled ? parseAtmList(raw) : [];
  refreshAtmBlip();
}

export function initEconomy(): void {
  for (const name of FORWARD) onEvent(name, (...args: unknown[]) => callRemote(name, ...args));
  for (const name of FORWARD_ECO2) onEvent(name, (...args: unknown[]) => callRemote(name, ...args));
  // Kontoauszug-Seite an die anfragende Ansicht (Handy-Banking oder Geldautomat)
  onEvent('bank_statementResult', (source: unknown, data: unknown) => callComponent(source === 'atm' ? 'Atm' : 'banking', 'setStatement', [String(data ?? '')], true));
  onEvent('trade_update', (data: unknown) => callComponent('Trade', 'setData', [String(data ?? '')], true));
  onEvent('atm_blipList', (enabled: unknown, raw: unknown) => setAtmBlipList(enabled, raw));
  // Zurück zum Login (Charakterwechsel/Logout): kein Blip und kein Intervall des alten Charakters
  onEvent('iv:auth:loggedIn', () => {
    atmEnabled = false;
    atmList = [];
    clearAtmBlip();
  });
  onBlipVisibilityChange(refreshAtmBlip);
}
