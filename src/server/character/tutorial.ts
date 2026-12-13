import { arg } from '../../shared/validation';
import { command } from '../chat/registry';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer, Vec3 } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { every } from '../core/timers';
import { atmPositions } from '../economy/atm';
import { jobStartPoint } from '../economy/jobs';
import { CITYHALL, JOBS } from '../world/cityhall';
import { INSURANCE_DESK } from '../world/service-points';
import { characterOf, characters, type Character } from './character';
import { trackAchievement } from './achievements';

/**
 * Einsteiger-Tutorial für neue Charaktere (Betreiberwunsch 12.12.2026, neu – im RageMP-Bestand gab es nur das
 * Intro mit Kamerafahrt, character/creator.ts showIntro).
 *
 * Ablauf: Nach der Charaktererstellung (creator.ts → beginTutorialForNewCharacter) und dem Ende des Intros führt ein
 * kleines Hinweisfenster (hud/Tutorial.vue) in sieben Schritten über die Insel. Orte bekommen einen Wegpunkt
 * (player_setwaypoint, wie Laptop/Drogendealer). Ein Schritt ist erfüllt, wenn der Server den Spieler in Reichweite
 * des Ziels sieht (Prüfung alle CHECK_MS, nur für laufende Tutorials) oder der Spieler „Weiter“ wählt.
 *
 * Speicherung (characters.tutorialStep, TINYINT NULL – das ALTER liefert der Migrations-Helfer):
 * - NULL  nichts offen: Altbestand (gilt als fertig), abgeschlossen oder Belohnung ausgezahlt
 * - 0     übersprungen: /tutorial startet den ersten Durchlauf neu, die Startbelohnung ist noch offen
 * - 1–7   erster Durchlauf läuft, aktueller Schritt (nach Disconnect geht es beim nächsten Spawn dort weiter)
 * Wiederholung (/tutorial bei NULL) läuft nur im Speicher und zahlt nichts.
 *
 * Sicherheit: Fortschritt, Ziel und Entfernung bestimmt der Server; der Client meldet nur „Weiter“ für genau den
 * Schritt, den er anzeigt (sonst verworfen). Die Startbelohnung (Einstellung tutorial.reward) wird nur gezahlt, wenn
 * das bedingte UPDATE `tutorialStep` von „offen“ auf NULL setzt – je Charakter höchstens einmal, auch bei
 * gleichzeitigen Anfragen oder mehreren Servern auf derselben DB.
 */
const log = createLogger('tutorial');

export const TUTORIAL_STEP_COUNT = 7;
/** Abstand der Ortsprüfung (nur Spieler mit laufendem Tutorial) */
export const CHECK_MS = 2000;
/** Mindestanzeigedauer eines Schritts, bevor „Weiter“ zählt (Doppelklick, Makro) */
export const MIN_STEP_MS = 1500;
/** Wie lange nach dem Charakter-Abschluss auf das Ende des Intros gewartet wird */
export const INTRO_WAIT_MS = 15 * 60_000;
/** Spiegelt creator.ts INTRO_KEY (Intro läuft) */
const INTRO_KEY = 'introActive';

/** DMV – Tabelle `blips` (id 12, „DMV“), Stand 12.12.2026 */
export const DMV: Vec3 = { x: -802.9217, y: -1351.8602, z: 5.218 };

export const TUTORIAL_REWARD = defineSetting({
  key: 'tutorial.reward',
  label: 'Einsteiger-Tutorial: Startbelohnung ($)',
  category: 'Einsteiger',
  hint: 'Einmal je Charakter nach Abschluss des ersten Durchlaufs, aufs Bankkonto; 0 = keine',
  type: 'int',
  default: 500,
  min: 0,
  max: 100_000,
});

export interface StepTarget {
  pos: Vec3;
  /** Erreicht ab dieser Entfernung (m) */
  range: number;
  /** Ortsname im Hinweisfenster */
  label: string;
  /** false: nur Wegpunkt, Schritt endet nicht durch Ankunft (z. B. Job noch nicht angenommen) */
  completes: boolean;
}

export interface TutorialStep {
  id: string;
  title: string;
  /** Absätze; {reward} wird durch die eingestellte Belohnung ersetzt */
  text: (c: Character) => string[];
  /** Tasten für Schritt 1 */
  keys?: readonly (readonly [key: string, label: string])[];
  /** Ziel des Schritts (null = nur „Weiter“) */
  target: (p: IvPlayer, c: Character) => StepTarget | null;
}

/** Tasten aus src/client/modules/keybinds.ts, chat.ts, interaction.ts (Standardbelegung, in FiveM änderbar) */
export const TUTORIAL_KEYS: readonly (readonly [string, string])[] = [
  ['E', 'Interagieren (Automat, Schalter, Tür, Menü)'],
  ['X', 'Interaktionsmenü (Person: Ausweis zeigen, Geld geben …)'],
  ['I', 'Inventar'],
  ['F2', 'Smartphone (Handy aus dem 24/7)'],
  ['F3', 'Laptop'],
  ['F4', 'Funkgerät'],
  ['F5 / N', 'Animationen'],
  ['F6', 'Mauszeiger ein/aus'],
  ['T', 'Chat'],
  ['Y', 'Sprachreichweite'],
  ['L / O', 'Fahrzeug auf-/abschließen / Motor'],
];

function nearestAtm(p: IvPlayer): Vec3 | null {
  let best: Vec3 | null = null;
  let bestDist = Infinity;
  for (const a of atmPositions()) {
    const d = p.distanceTo(a);
    if (d < bestDist) {
      best = { x: a.x, y: a.y, z: a.z };
      bestDist = d;
    }
  }
  return best;
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    id: 'welcome',
    title: 'Willkommen auf IslandV',
    text: () => [
      'Dieses kurze Tutorial zeigt dir die wichtigsten Orte. Jeder Ort bekommt einen Wegpunkt auf der Karte – sobald du dort bist, geht es automatisch weiter. Du kannst auch jederzeit „Weiter“ wählen.',
      'Zum Anklicken der Knöpfe schaltest du mit F6 den Mauszeiger ein. Alternativ: /tutorial weiter, /tutorial skip (überspringen) und /tutorial (erneut anzeigen oder wiederholen).',
      'Die wichtigsten Tasten (änderbar unter Einstellungen → Tastenbelegung → FiveM):',
    ],
    keys: TUTORIAL_KEYS,
    target: () => null,
  },
  {
    id: 'cityhall',
    title: 'Rathaus',
    text: () => [
      `In der Stadthalle drückst du E am Schalter: Dort suchst du dir einen Job (${JOBS.map((j) => j.title).join(', ')}) oder kündigst ihn wieder.`,
      'Deinen Personalausweis hast du schon dabei – du zeigst ihn einer Person über das Interaktionsmenü (X) oder aus dem Inventar (I).',
    ],
    target: () => ({ pos: CITYHALL, range: 8, label: 'Stadthalle', completes: true }),
  },
  {
    id: 'bank',
    title: 'Bank & Geldautomat',
    text: () => [
      'An jedem Geldautomaten (E) kannst du Geld abheben, einzahlen und an eine andere Kontonummer überweisen und deinen Kontoauszug ansehen.',
      'Tipp: Bargeld verlierst du, wenn du im Koma ins Krankenhaus kommst – größere Beträge sind auf dem Konto sicherer.',
    ],
    target: (p) => {
      const pos = nearestAtm(p);
      return pos ? { pos, range: 4, label: 'Geldautomat in deiner Nähe', completes: true } : null;
    },
  },
  {
    id: 'job',
    title: 'Dein erster Job',
    text: (c) =>
      jobStartPoint(c.jobId)
        ? [
            'Am Startpunkt deines Jobs drückst du E und wählst „Job starten“. Für Gärtner, Müllmann, Trucker, Lieferfahrer und Busfahrer bekommst du ein Jobfahrzeug.',
            'Fahre die markierten Arbeitspunkte ab. Dein Lohn wird gesammelt und mit dem Payday ausgezahlt.',
          ]
        : [
            'Du hast noch keinen Job. Nimm in der Stadthalle (E am Schalter → „Job suchen“) eine Stelle an – danach führt dich der Wegpunkt zum Startpunkt deines Jobs.',
            'Für Müllmann, Trucker und Busfahrer brauchst du eine LKW-Lizenz, als Lieferfahrer einen Führerschein. Mit „Weiter“ kannst du diesen Schritt auch später erledigen.',
          ],
    target: (_p, c) => {
      const job = jobStartPoint(c.jobId);
      if (job) return { pos: job.pos, range: 6, label: `Startpunkt ${job.name}`, completes: true };
      return { pos: CITYHALL, range: 8, label: 'Stadthalle (Job annehmen)', completes: false };
    },
  },
  {
    id: 'dmv',
    title: 'Führerschein & Autohaus',
    text: () => [
      'Beim DMV machst du deine Führerscheine und meldest deine Fahrzeuge an. Ohne Führerschein solltest du nicht selbst fahren.',
      'Autohändler gibt es überall auf der Insel – Tipp: Schau dir die Apps auf deinem Handy an. Beim Händler kannst du Fahrzeuge ansehen, Probe fahren und kaufen; das Angebot wechselt am 1. und 15. eines Monats.',
    ],
    target: () => ({ pos: DMV, range: 15, label: 'DMV', completes: true }),
  },
  {
    id: 'hospital',
    title: 'Krankenhaus & Krankenversicherung',
    text: () => [
      'Am Schalter der Krankenkasse (E) schließt du eine Krankenversicherung ab. Sie kostet 250 $ pro Gehaltsabrechnung (Payday).',
      'Wirst du bewusstlos und wachst im Krankenhaus auf: Mit Versicherung behältst du 50 % deines Bargelds und dein Handy. Ohne Versicherung ist das ganze Bargeld und das Handy weg.',
      'Dein übriges Inventar und deine Waffen verlierst du in beiden Fällen. Verletzt? Ruf über dein Handy einen Sanitäter.',
    ],
    target: () => ({ pos: INSURANCE_DESK, range: 6, label: 'Krankenkasse', completes: true }),
  },
  {
    id: 'support',
    title: 'Regeln & Support',
    text: () => [
      'Halte dich an die Serverregeln und spiele deine Rolle – Respekt gegenüber anderen Spielern geht immer vor.',
      'Du brauchst Hilfe oder möchtest etwas melden? Schreibe /support und dein Anliegen in den Chat (T) – das Team meldet sich bei dir. Bei einer Straftat im Spiel sendest du über das Handy einen Notruf an das Police Department.',
      'Mit „Abschließen“ beendest du das Tutorial. Mit /tutorial kannst du es jederzeit wiederholen.',
    ],
    target: () => null,
  },
];

/* ---------- Laufzeitstatus ---------- */

interface Running {
  c: Character;
  /** 1-basiert */
  step: number;
  /** Wiederholung: nichts speichern, keine Belohnung */
  replay: boolean;
  /** Wartet auf das Ende des Intros (Schritt noch nicht angezeigt) */
  waitIntro: boolean;
  waitUntil: number;
  shownAt: number;
  /** Ziel des angezeigten Schritts (bei Bank fest gewählt, bei Job je Prüfung neu) */
  target: StepTarget | null;
  /** Schlüssel des zuletzt gesendeten Ziels (Wegpunkt nur bei Änderung neu setzen) */
  targetKey: string;
}

/** Account-ID → laufendes Tutorial */
const running = new Map<number, Running>();

export const tutorialRunning = (c: Character): boolean => running.get(c.accountId)?.c === c;
export function resetTutorialState(): void {
  running.clear();
}

const stepAt = (n: number): TutorialStep | undefined => TUTORIAL_STEPS[n - 1];
const keyOf = (t: StepTarget | null) => (t ? `${t.label}|${Math.round(t.pos.x)}|${Math.round(t.pos.y)}` : '');

/** Persistiert den Schritt des ersten Durchlaufs (nur solange etwas offen ist; NULL bleibt NULL) */
async function persistStep(c: Character, value: number): Promise<void> {
  c.tutorialStep = value;
  try {
    await db().execute('UPDATE `characters` SET `tutorialStep` = ? WHERE `id` = ? AND `tutorialStep` IS NOT NULL', [value, c.characterId]);
  } catch (e) {
    log.error(`Tutorial-Schritt von Charakter ${c.characterId} nicht gespeichert`, e);
  }
}

/** Daten für hud/Tutorial.vue */
export function tutorialPayload(r: Running): string {
  const s = stepAt(r.step)!;
  const reward = TUTORIAL_REWARD.get();
  return JSON.stringify({
    step: r.step,
    total: TUTORIAL_STEP_COUNT,
    title: s.title,
    text: s.text(r.c),
    keys: s.keys ?? [],
    place: r.target?.label ?? '',
    last: r.step === TUTORIAL_STEP_COUNT,
    replay: r.replay,
    reward: r.replay ? 0 : reward,
  });
}

function show(r: Running): void {
  const p = r.c.player;
  const s = stepAt(r.step)!;
  r.waitIntro = false;
  r.shownAt = Date.now();
  r.target = s.target(p, r.c);
  r.targetKey = keyOf(r.target);
  p.triggerEvent('tutorial_update', tutorialPayload(r));
  if (r.target) p.triggerEvent('player_setwaypoint', r.target.pos.x, r.target.pos.y);
}

function hide(p: IvPlayer): void {
  p.triggerEvent('tutorial_hide');
}

/** Startet bzw. setzt fort (Schritt 1–7) */
export function startTutorial(c: Character, step: number, opts: { replay?: boolean; waitIntro?: boolean } = {}): void {
  const r: Running = {
    c,
    step: Math.min(Math.max(1, Math.trunc(step)), TUTORIAL_STEP_COUNT),
    replay: opts.replay ?? false,
    waitIntro: opts.waitIntro ?? false,
    waitUntil: Date.now() + INTRO_WAIT_MS,
    shownAt: 0,
    target: null,
    targetKey: '',
  };
  running.set(c.accountId, r);
  if (!r.waitIntro) show(r);
}

/**
 * Aufruf aus creator.ts nach erfolgreichem Speichern eines neuen Charakters: ersten Durchlauf öffnen (Schritt 1
 * speichern, damit ein Disconnect im Intro nichts verliert) und nach dem Intro anzeigen.
 */
export function beginTutorialForNewCharacter(c: Character): void {
  c.tutorialStep = 1;
  // Neu angelegte Zeilen haben NULL – hier bewusst ohne „IS NOT NULL“-Bedingung
  db()
    .execute('UPDATE `characters` SET `tutorialStep` = 1 WHERE `id` = ?', [c.characterId])
    .catch((e) => log.error(`Tutorial für Charakter ${c.characterId} nicht gespeichert (Spalte tutorialStep vorhanden?)`, e));
  if (c.online) startTutorial(c, 1, { waitIntro: true });
}

/** Schritt erfüllt → nächster Schritt bzw. Abschluss */
export async function advance(r: Running, reason: 'place' | 'next'): Promise<void> {
  const p = r.c.player;
  if (reason === 'place' && r.target) notify(p, 'green', 'Tutorial', `${r.target.label} erreicht!`, 5);
  if (r.step >= TUTORIAL_STEP_COUNT) return finishTutorial(r);
  r.step++;
  r.target = null; // 13.12.2026: altes Ziel sofort entfernen, sonst löst der Orts-Timer während des Speicherns erneut aus
  if (!r.replay) await persistStep(r.c, r.step);
  if (running.get(r.c.accountId) !== r) return; // inzwischen beendet/übersprungen
  show(r);
}

/** Abschluss: einmalige Startbelohnung über das bedingte UPDATE */
export async function finishTutorial(r: Running): Promise<void> {
  const c = r.c;
  const p = c.player;
  if (running.get(c.accountId) === r) running.delete(c.accountId);
  hide(p);
  trackAchievement(c, 'tutorial'); // Erfolge: Tutorial abgeschlossen (13.12.2026)
  if (r.replay) {
    notify(p, 'green', 'Tutorial', 'Tutorial abgeschlossen. Viel Spaß auf IslandV!');
    return;
  }
  c.tutorialStep = null;
  let paid = false;
  try {
    const res = await db().execute('UPDATE `characters` SET `tutorialStep` = NULL WHERE `id` = ? AND `tutorialStep` IS NOT NULL', [c.characterId]);
    paid = res.affectedRows === 1;
  } catch (e) {
    log.error(`Tutorial-Abschluss von Charakter ${c.characterId} nicht gespeichert – keine Belohnung`, e);
  }
  const reward = Math.trunc(TUTORIAL_REWARD.get());
  if (paid && reward > 0 && characters.get(c.accountId) === c && c.online) {
    c.bankTransaction('Einsteiger-Tutorial', reward);
    notify(p, 'green', 'Tutorial', `Tutorial abgeschlossen! Als Startbelohnung wurden dir ${reward} $ auf dein Konto überwiesen. Viel Spaß auf IslandV!`, 20);
    log.info(`Tutorial-Belohnung ${reward} $ an Charakter ${c.characterId}`);
    return;
  }
  notify(p, 'green', 'Tutorial', 'Tutorial abgeschlossen. Viel Spaß auf IslandV!');
}

/** Überspringen: erster Durchlauf merkt sich 0 (Belohnung bleibt offen), Wiederholung endet einfach */
export async function skipTutorial(c: Character): Promise<boolean> {
  const r = running.get(c.accountId);
  if (!r || r.c !== c) return false;
  running.delete(c.accountId);
  hide(c.player);
  if (r.replay) {
    notify(c.player, 'yellow', 'Tutorial', 'Tutorial beendet. Mit /tutorial kannst du es jederzeit wiederholen.');
    return true;
  }
  await persistStep(c, 0);
  notify(c.player, 'yellow', 'Tutorial', 'Tutorial übersprungen. Mit /tutorial startest du es jederzeit neu – die Startbelohnung gibt es nach dem Abschluss.', 15);
  return true;
}

/** „Weiter“ aus dem Fenster/Chat: nur für den angezeigten Schritt und nach der Mindestanzeigedauer */
export async function nextStep(c: Character, shownStep: number, now = Date.now()): Promise<boolean> {
  const r = running.get(c.accountId);
  if (!r || r.c !== c || r.waitIntro || r.step !== shownStep) return false;
  if (now - r.shownAt < MIN_STEP_MS) return false;
  r.shownAt = now; // gegen doppelte Auslösung, bis advance gespeichert hat
  await advance(r, 'next');
  return true;
}

/** /tutorial: anzeigen (läuft), neu starten (übersprungen), fortsetzen (offen) oder wiederholen (fertig/Altbestand) */
export function openTutorial(c: Character): void {
  const r = running.get(c.accountId);
  if (r && r.c === c) {
    if (r.waitIntro) return;
    show(r);
    return;
  }
  if (c.tutorialStep === 0) {
    void persistStep(c, 1);
    startTutorial(c, 1);
  } else if (c.tutorialStep !== null && c.tutorialStep >= 1) {
    startTutorial(c, c.tutorialStep);
  } else {
    startTutorial(c, 1, { replay: true });
  }
}

/** Gesperrte Zustände: kein Fortschritt durch Ankunft (Koma, Knast, Bearbeitung) */
const paused = (c: Character, p: IvPlayer) => c.dead || c.adminJail || c.cpjail || c.inPrison || p.data.has('appearanceEdit');

/** Periodische Prüfung aller laufenden Tutorials (exportiert für Tests) */
export async function checkTutorials(now = Date.now()): Promise<void> {
  for (const [accId, r] of [...running]) {
    const c = r.c;
    const p = c.player;
    if (characters.get(accId) !== c || !c.online) {
      running.delete(accId);
      continue;
    }
    if (r.waitIntro) {
      if (p.dimension === 0 && !p.data.get(INTRO_KEY) && !p.data.has('appearanceEdit')) show(r);
      else if (now > r.waitUntil) running.delete(accId); // Intro hängt: beim nächsten Spawn geht es weiter
      continue;
    }
    if (paused(c, p) || p.dimension !== 0) continue;
    const s = stepAt(r.step);
    if (!s) continue;
    // Job-Schritt: Ziel ändert sich, sobald ein Job angenommen ist
    if (s.id === 'job') {
      const t = s.target(p, c);
      if (keyOf(t) !== r.targetKey) {
        show(r);
        continue;
      }
    }
    const t = r.target;
    if (t && t.completes && p.distanceTo(t.pos) <= t.range) {
      try {
        await advance(r, 'place');
      } catch (e) {
        log.error(`Tutorial von Charakter ${c.characterId} konnte nicht fortgesetzt werden`, e);
      }
    }
  }
}

export function registerTutorial(): void {
  // Offener erster Durchlauf nach Disconnect/Neustart: beim Spawn fortsetzen
  hooks.characterSpawned.add('tutorial', (p) => {
    const c = characterOf(p);
    if (!c || c.tutorialStep === null || c.tutorialStep < 1 || tutorialRunning(c)) return;
    startTutorial(c, c.tutorialStep);
  });
  hooks.playerLeaving.add('tutorial', (p) => {
    if (p.accountId !== null) running.delete(p.accountId);
  });

  onClient('tutorial_next', [arg.int(1, TUTORIAL_STEP_COUNT)] as const, async (p, step) => {
    const c = characterOf(p);
    if (c) await nextStep(c, step);
  });
  onClient('tutorial_skip', [], async (p) => {
    const c = characterOf(p);
    if (c) await skipTutorial(c);
  });

  // /tutorial [weiter|skip]
  command('/tutorial', async ({ p, c, check }) => {
    const sub = check[1] ?? '';
    if (sub === 'skip' || sub === 'überspringen') {
      if (!(await skipTutorial(c))) notify(p, 'red', 'Tutorial', 'Es läuft gerade kein Tutorial.');
      return;
    }
    if (sub === 'weiter' || sub === 'next') {
      const r = running.get(c.accountId);
      if (!r || r.c !== c || r.waitIntro) notify(p, 'red', 'Tutorial', 'Es läuft gerade kein Tutorial.');
      else await nextStep(c, r.step);
      return;
    }
    openTutorial(c);
  });

  every('tutorial', CHECK_MS, () => checkTutorials());
}
