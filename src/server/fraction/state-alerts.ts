import { characters, type Character } from '../character/character';
import { notify } from '../core/notify';
import { isConnected } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { Fraction } from '../../shared/fractions';
import { isArmyPatrolResponder } from './army-patrol';

/**
 * ARMYPAT (Betreiberauftrag 14.12.2026, docs/specs/ARMYPAT-streifenfreigabe.md) – zentrales Routing von Meldungen an
 * den Staat. Eine Stelle entscheidet, wer eine Meldung bekommt; die Klassifizierung je Meldungsstelle steht in der Spec.
 *
 * - 'pd'  (PD-Aufgaben, Notrufe): Bestandsempfänger (siehe `PdAudience`) und zusätzlich die Army im Dienst, solange
 *   die Streifendienst-Freigabe aktiv ist (fraction/army-patrol.ts).
 * - 'fib' (FIB-Aufgaben): zuerst das FIB im Dienst. Sind weniger als `fib.minOnDutyForSolo` (Standard 2) FIB-Agenten im
 *   Dienst, zusätzlich SAPD im Dienst und – bei Freigabe – die Army im Dienst („FIB nicht genug“, Betreiberwunsch).
 *
 * Empfänger sind immer geladen und verbunden. Das FIB wird ohne Admindienst gezählt (wer im Admindienst ist, kann den
 * Einsatz nicht übernehmen); empfangen bleibt wie im Bestand unabhängig vom Admindienst.
 */
const S_FIB_SOLO = defineSetting({
  key: 'fib.minOnDutyForSolo',
  label: 'FIB-Aufgaben: FIB allein ab so vielen Agenten im Dienst',
  category: 'Fraktionen',
  type: 'int',
  default: 2,
  min: 1,
  max: 50,
  hint: 'Sind weniger FIB-Agenten im Dienst, gehen FIB-Meldungen zusätzlich an SAPD und – bei Streifendienst-Freigabe – an die Army.',
});
export const fibSoloMin = (): number => S_FIB_SOLO.get();

export type StateAlertTarget = 'pd' | 'fib';
/**
 * Bestandsempfänger der PD-Meldungen (unverändert je Stelle):
 * - 'police':   SAPD und FIB im Dienst (Heat, Einbruch, Schutzgeld)
 * - 'dispatch': SAPD/FIB/DOJ im Dienst oder Spezialdienst (Handy-Notruf, Fahrzeugaufbruch – Leitstellen-Hinweis)
 */
export type PdAudience = 'police' | 'dispatch';

const reachable = (c: Character): boolean => c.loaded && isConnected(c.player);
const isPolice = (c: Pick<Character, 'fractionId' | 'duty'>) => (c.fractionId === Fraction.SAPD || c.fractionId === Fraction.FIB) && c.duty;
const isDispatch = (c: Pick<Character, 'fractionId' | 'duty' | 'specialduty'>) =>
  ((c.fractionId === Fraction.SAPD || c.fractionId === Fraction.FIB || c.fractionId === Fraction.DOJ) && c.duty) || c.specialduty;

/** FIB-Agenten im Dienst (ohne Admindienst) */
export const fibOnDutyCount = (): number => {
  let n = 0;
  for (const c of characters.values()) if (c.fractionId === Fraction.FIB && c.duty && !c.aduty && reachable(c)) n++;
  return n;
};
/** Zu wenig FIB im Dienst → FIB-Meldungen zusätzlich an SAPD und Army (mit Freigabe) */
export const fibNeedsSupport = (): boolean => fibOnDutyCount() < fibSoloMin();

/** Empfängt `c` eine Meldung dieser Art? `support` vorberechnen, wenn viele Charaktere geprüft werden. */
export function isStateAlertRecipient(target: StateAlertTarget, c: Character, audience: PdAudience = 'police', support?: boolean): boolean {
  if (!reachable(c)) return false;
  if (target === 'pd') return (audience === 'dispatch' ? isDispatch(c) : isPolice(c)) || isArmyPatrolResponder(c);
  if (c.fractionId === Fraction.FIB && c.duty) return true;
  if (!(support ?? fibNeedsSupport())) return false;
  return (c.fractionId === Fraction.SAPD && c.duty) || isArmyPatrolResponder(c);
}

export function stateAlertRecipients(target: StateAlertTarget, audience: PdAudience = 'police'): Character[] {
  const support = target === 'fib' ? fibNeedsSupport() : false;
  return [...characters.values()].filter((c) => isStateAlertRecipient(target, c, audience, support));
}

export interface StateAlert {
  header: string;
  text: string;
  /** notify-Farbe (Standard gelb) */
  color?: string;
  /** Anzeigedauer in Sekunden (Standard 15) */
  seconds?: number;
  /** Hinweiston wie beim Handy-Notruf */
  sound?: boolean;
  /** Bestandsempfänger bei 'pd' (Standard 'police') */
  audience?: PdAudience;
  /** zusätzliche Aktion je Empfänger (z. B. Kreis auf der Karte) */
  each?: (c: Character) => void;
}

/** Meldung an den Staat senden; liefert die Empfänger (für Tests/Protokoll) */
export function alertState(target: StateAlertTarget, a: StateAlert): Character[] {
  const list = stateAlertRecipients(target, a.audience ?? 'police');
  for (const c of list) {
    notify(c.player, a.color ?? 'yellow', a.header, a.text, a.seconds ?? 15);
    if (a.sound) c.player.triggerEvent('sound_play', 'notification', 30, false);
    a.each?.(c);
  }
  return list;
}
