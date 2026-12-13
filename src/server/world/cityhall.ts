import { characterOf, type Character } from '../character/character';
import { expectCallback, onClient } from '../core/events';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { onPressE } from '../keypress/press-e';
import { stopJob } from '../economy/jobs';
import { buyAtCityhall, LOTTERY_MENU, rearmLotteryMenu, sendLotteryMenu, showLotteryInfo } from '../economy/lottery';

/**
 * WRL-07 Rathaus / Stadthalle (PressEEvent „Stadthalle“, Objects/NativeUI.getData "S",
 * RemoteEvent/NativeUI/Cityhall/NativeUICityhallEvent.cs).
 *
 * E am Rathaus öffnet das NativeUI-Menü „Stadthalle“: Job kündigen (Arbeitslosengeld) oder Job suchen
 * (Gärtner 1, Müllmann 2 mit LKW-Lizenz, Mechaniker 3, Makler 4, Taxifahrer 5, Priester 6; neu 12.12.2026: Trucker 7 und
 * Busfahrer 9 mit LKW-Lizenz, Lieferfahrer 8 mit Führerschein – economy/route-jobs.ts).
 *
 * Abweichung mit Grund (SEC-55): Im Original waren alle Menü-Events jederzeit und von überall aufrufbar – ein Job
 * ließ sich ohne Rathausbesuch annehmen. Jetzt gibt der Server die Einträge nur frei, wenn er das Menü am Rathaus
 * geöffnet hat, und prüft beim Auslösen die Entfernung.
 *
 * Neu 13.12.2026: Menüpunkt „Staatslotterie“ (Lose kaufen, Jackpot/Ziehung ansehen) – Ablauf in economy/lottery.ts;
 * die Untermenü-Ereignisse werden hier mit derselben Rathaus-Freigabe und Entfernungsprüfung registriert.
 */
export const CITYHALL: Vec3 = { x: -698.7243, y: 271.2017, z: 83.10873 };
const RANGE = 4;
/** etwas Spielraum für Bewegung, während das Menü offen ist */
const ACTION_RANGE = 8;
const TTL = 10 * 60_000;

interface Job {
  id: number;
  title: string;
  event: string;
  name: string;
  needsTruck?: boolean;
  /** 12.12.2026: Führerschein (PKW) nötig – Lieferfahrer */
  needsCar?: boolean;
  /** Personenbeförderungsschein (Spalte transport) – Betreiber 13.12.2026: Busfahrer */
  needsTransport?: boolean;
}
export const JOBS: Job[] = [
  { id: 1, title: 'Gärtner', event: 'nativeUI_takeJob_gardener', name: 'Gärtner' },
  { id: 2, title: 'Müllmann', event: 'nativeUI_takeJob_garbageman', name: 'Müllmann', needsTruck: true },
  { id: 3, title: 'Mechaniker', event: 'nativeUI_takeJob_mechanic', name: 'Mechaniker' },
  { id: 4, title: 'Makler', event: 'nativeUI_takeJob_makler', name: 'Makler' },
  { id: 5, title: 'Taxifahrer', event: 'nativeUI_takeJob_taxidriver', name: 'Taxifahrer' },
  { id: 6, title: 'Priester', event: 'nativeUI_takeJob_priest', name: 'Priester' },
  // 12.12.2026 (Betreiber „Ja gerne“): Routenjobs, Ablauf in economy/route-jobs.ts
  { id: 7, title: 'Trucker', event: 'nativeUI_takeJob_trucker', name: 'Trucker', needsTruck: true },
  { id: 8, title: 'Lieferfahrer', event: 'nativeUI_takeJob_deliverydriver', name: 'Lieferfahrer', needsCar: true },
  { id: 9, title: 'Busfahrer', event: 'nativeUI_takeJob_busdriver', name: 'Busfahrer', needsTransport: true },
];

const near = (p: IvPlayer, range: number) => p.distanceTo(CITYHALL) <= range;

function openCityhall(p: IvPlayer): boolean {
  if (!near(p, RANGE)) return false;
  expectCallback(p, 'nativeUI_getSocialpay', TTL);
  expectCallback(p, 'nativeUI_getJoblist', TTL);
  expectCallback(p, LOTTERY_MENU.open, TTL);
  p.triggerEvent(
    'window_show',
    'NativeUI',
    JSON.stringify({
      windowTitle: 'Stadthalle',
      options: [
        { id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' },
        { id: 1, title: 'Job Kündigen', description: 'Du kannst dein Arbeitslosengeld beantragen', function: 'nativeUI_getSocialpay' },
        { id: 2, title: 'Job suchen', description: 'Hier kannst du dir einen Job suchen', function: 'nativeUI_getJoblist' },
        { id: 3, title: 'Staatslotterie', description: 'Lose kaufen, Jackpot und Ziehung ansehen', function: LOTTERY_MENU.open },
      ],
    }),
  );
  return true;
}

export function sendJoblist(p: IvPlayer): void {
  for (const j of JOBS) expectCallback(p, j.event, TTL);
  p.triggerEvent(
    'nativeUI_sendData',
    JSON.stringify({
      windowTitle: 'Jobsuche',
      options: [
        { id: 0, title: 'Exit', description: 'Fenster schließen', function: 'nativeUI_close' },
        ...JOBS.map((j) => ({ id: j.id, title: j.title, description: `Die Stelle als ${j.title} annehmen`, function: j.event })),
      ],
    }),
  );
}

/** Fenster bleibt offen: die Jobliste muss weiter anklickbar sein */
const rearm = (p: IvPlayer) => {
  for (const j of JOBS) expectCallback(p, j.event, TTL);
};

/** nativeUI_getSocialpay: Job kündigen */
export function quitJob(p: IvPlayer, c: Character): void {
  // SEC-55: laufenden Job sauber beenden (Jobfahrzeug, Checkpoint) – Bestand setzte nur die Flags zurück
  if (c.inJob) stopJob(p, c);
  c.inJob = false;
  c.jobId = 0;
  notify(p, 'yellow', 'Job', 'Du hast den Job gekündigt!');
  p.triggerEvent('window_close', 'NativeUI');
}

/** nativeUI_takeJob_*: Fenster bleibt im Original bei Müllmann ohne Lizenz und bei Müllmann/Mechaniker mit Job offen */
export function takeJob(p: IvPlayer, c: Character, job: Job): void {
  const keepOpen = job.id === 2 || job.id === 3;
  if (c.jobId !== 0) {
    notify(p, 'red', 'Job', 'Du hast bereits einen Job!');
  } else if (job.needsTruck && !c.truck) {
    notify(p, 'red', 'Job', 'Du brauchst eine LKW Lizenz!');
    rearm(p);
    return;
  } else if (job.needsTransport && !c.transport) {
    notify(p, 'red', 'Job', 'Du brauchst einen Personenbeförderungsschein!');
    rearm(p);
    return;
  } else if (job.needsCar && !c.car) {
    notify(p, 'red', 'Job', 'Du brauchst einen Führerschein!');
    rearm(p);
    return;
  } else {
    c.jobId = job.id;
    notify(p, 'green', 'Job', `Du hast den Job als ${job.name} angenommen!`);
    p.triggerEvent('window_close', 'NativeUI');
    return;
  }
  if (keepOpen) rearm(p);
  else p.triggerEvent('window_close', 'NativeUI');
}

export function registerCityhall(): void {
  const guarded = (fn: (p: IvPlayer, c: Character) => void | Promise<void>) => async (p: IvPlayer) => {
    const c = characterOf(p);
    if (c && near(p, ACTION_RANGE)) await fn(p, c);
  };
  onPressE('cityhall', openCityhall);
  onClient('nativeUI_getSocialpay', [], guarded(quitJob), { requireExpectation: true });
  onClient('nativeUI_getJoblist', [], guarded((p) => sendJoblist(p)), { requireExpectation: true });
  for (const j of JOBS) onClient(j.event, [], guarded((p, c) => takeJob(p, c, j)), { requireExpectation: true });
  // 13.12.2026: Staatslotterie (economy/lottery.ts)
  onClient(LOTTERY_MENU.open, [], guarded((p) => sendLotteryMenu(p)), { requireExpectation: true });
  onClient(
    LOTTERY_MENU.info,
    [],
    guarded((p, c) => {
      rearmLotteryMenu(p); // Menü bleibt offen
      return showLotteryInfo(c);
    }),
    { requireExpectation: true },
  );
  onClient(LOTTERY_MENU.buy1, [], guarded((p, c) => {
    rearmLotteryMenu(p); // bei Ablehnung (Höchstzahl) bleibt das Menü bedienbar
    return buyAtCityhall(c, 1);
  }), { requireExpectation: true });
  onClient(LOTTERY_MENU.buy5, [], guarded((p, c) => {
    rearmLotteryMenu(p); // bei Ablehnung (Höchstzahl) bleibt das Menü bedienbar
    return buyAtCityhall(c, 5);
  }), { requireExpectation: true });
}
