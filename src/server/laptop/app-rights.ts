import { defineFractionRight } from '../fraction/member-rights';
import { S_SEARCH_REQUEST_MIN_RANK } from '../justice/settings';
import { Fraction, PUBLIC_SERVICE_FRACTIONS, STATE_FRACTIONS } from '../../shared/fractions';

/**
 * FRAKRECHTE 16.12.2026 – delegierbare Rechte der Laptop-Apps, Akten, Leitstelle, Funk und Justiz (Betreiber: „alles was
 * Fraktionsmitglieder können“ wird Einzelrecht bzw. „ab Rang X“ im Reiter „Rangrechte“). Die Vorgaben entsprechen genau
 * den bisherigen festen Rangschwellen; Bedingungen außerhalb des Rangs (Dienst, Fraktion, Suspendierung, Chief-Rollen)
 * prüfen die Aufrufer unverändert.
 *
 * Hier stehen nur Rechte, deren Vorgabe eine feste Zahl oder eine Einstellung aus einem Blatt-Modul ist. Rechte mit
 * Einstellungen aus dem eigenen Modul stehen dort (sonst Import-Zyklus): Dienstprotokoll/Dienstzeiten
 * (fraction/service-log.ts), Fremdeinsicht der Staats-Apps (laptop/state-cross.ts), Akten-Fälle (laptop/akte.ts), DEFCON
 * (fraction/defcon.ts), Army-Streifenfreigabe (fraction/army-patrol.ts), Special Units (fraction/special-unit.ts,
 * fraction/codename.ts), Suspendieren (fraction/suspension.ts), Scheidung (world/wedding.ts).
 */

/** FRAKRECHTE 16.12.2026: Behörden mit Akten-Zugriff (laptop/akte.ts isAuthority: SAPD, FIB, DOJ, Army) */
export const AKTE_FRACTIONS: readonly number[] = STATE_FRACTIONS;
/** FRAKRECHTE 16.12.2026: Dienstfraktionen 1–10 (Dienst/Streifendienst wie laptop/streifen.ts inStreifenService) */
const isServiceFraction = (fid: number): boolean => fid >= 1 && fid <= 10;

const AKTE = 'Laptop & Akten';
const EINSATZ = 'Einsatz & Leitstelle';
const JUSTIZ = 'Justiz';
const VERWALTUNG = 'Verwaltung';

export const APP_RIGHTS = {
  /* ---------- Akten (laptop/akte.ts) ---------- */
  // Bestand: Rekruten (Rang 0) dürfen keine Akteneinträge/Fälle löschen, ab Rang 1 schon
  akteDelete: defineFractionRight({ key: 'akteDelete', label: 'Akteneinträge und eigene Fälle löschen', group: AKTE, fractions: AKTE_FRACTIONS, minRank: 1 }),
  // Bestand LICENSE_RANK_REMOVE = 3: entziehen, Sperre verhängen und verlängern
  licenseBan: defineFractionRight({ key: 'licenseBan', label: 'Lizenzen entziehen und sperren', group: AKTE, fractions: AKTE_FRACTIONS, minRank: 3 }),
  // Bestand LICENSE_RANK_LIFT = 10
  licenseBanLift: defineFractionRight({ key: 'licenseBanLift', label: 'Lizenzsperren aufheben', group: AKTE, fractions: AKTE_FRACTIONS, minRank: 10 }),

  /* ---------- Rundmeldungen und Sperrzonen (laptop/rundmeldung.ts) ---------- */
  broadcast: defineFractionRight({ key: 'broadcast', label: 'Rundmeldungen senden', group: EINSATZ, fractions: PUBLIC_SERVICE_FRACTIONS, minRank: 7 }),
  broadcastScenario: defineFractionRight({ key: 'broadcastScenario', label: 'Szenario-Ansagen senden (Banküberfall, Warentransport …)', group: EINSATZ, fractions: PUBLIC_SERVICE_FRACTIONS, minRank: 8 }),
  zones: defineFractionRight({ key: 'zones', label: 'Sperrzonen ausrufen, aufheben und einsehen', group: EINSATZ, fractions: PUBLIC_SERVICE_FRACTIONS, minRank: 8 }),

  /* ---------- Laptop-Apps (laptop/core.ts) ---------- */
  // Bestand: SAPD, GOV und Army ab Rang 12 sehen im Dienst die Apps FIB, GOV bzw. U.S.ARMY der anderen Staatsfraktionen
  stateAppsChief: defineFractionRight({
    key: 'stateAppsChief',
    label: 'Apps FIB, GOV und U.S.ARMY der anderen Staatsfraktionen öffnen',
    group: AKTE,
    fractions: [Fraction.SAPD, Fraction.DOJ, Fraction.ARMY],
    minRank: 12,
  }),

  /* ---------- FIB-Laptop (laptop/fib.ts) ---------- */
  // Bestand: FIB ab Rang 9 sieht zusätzlich die Notrufe von SAMD, GOV, Army und DMV
  fibAllCalls: defineFractionRight({ key: 'fibAllCalls', label: 'Notrufe aller Behörden im FIB-Laptop sehen', group: EINSATZ, fractions: [Fraction.FIB], minRank: 9 }),
  // Bestand: FIB in jedem Rang, SAPD ab Rang 12 (jeweils im Dienst)
  locatePerson: defineFractionRight({
    key: 'locatePerson',
    label: 'Personen orten (FIB-Laptop)',
    group: EINSATZ,
    fractions: [Fraction.FIB, Fraction.SAPD],
    minRankFor: (fid) => (fid === Fraction.FIB ? 0 : 12),
  }),
  // Bestand: FIB-Leitung (Rang 10) erlaubt/entzieht Mitgliedern den Zivildienst
  civilDuty: defineFractionRight({ key: 'civilDuty', label: 'Zivildienst erlauben/entziehen', group: VERWALTUNG, fractions: [Fraction.FIB], minRank: 10 }),

  /* ---------- Leitstelle, Streifen-Übersicht, Funk ---------- */
  // Bestand fraction/leitstelle.ts: Leitstelle oder ab Rang 9 (im Dienst)
  vehicleBlips: defineFractionRight({ key: 'vehicleBlips', label: 'Streifenfahrzeuge der eigenen Behörde auf der Karte sehen', group: EINSATZ, fractions: isServiceFraction, minRank: 9 }),
  // Bestand laptop/streifen-overview.ts: Leitung (Rang 10) sieht die Dienstzahl FIB, PD/FIB/GOV/Army-Leitung auch Special Units
  overviewHiddenCounts: defineFractionRight({
    key: 'overviewHiddenCounts',
    label: 'Streifen-Übersicht: Dienstzahl von FIB/Special Units sehen',
    group: EINSATZ,
    fractions: (fid) => isServiceFraction(fid) && fid !== Fraction.FIB,
    minRank: 10,
  }),
  // Bestand voice/index.ts: Staatsfraktionen ab Rang 10 (auch außer Dienst) in den Funknetzen von SAMD, SAPD, GOV und
  // Army; das FIB im Dienst darf dort unabhängig davon immer
  stateRadioNets: defineFractionRight({ key: 'stateRadioNets', label: 'Funkkanäle der anderen Staatsfraktionen betreten', group: EINSATZ, fractions: STATE_FRACTIONS, minRank: 10 }),

  /* ---------- Justiz ---------- */
  searchRequest: defineFractionRight({
    key: 'searchRequest',
    label: 'Durchsuchungsbeschlüsse beantragen',
    group: JUSTIZ,
    fractions: [Fraction.SAPD, Fraction.FIB],
    minRankSetting: S_SEARCH_REQUEST_MIN_RANK,
  }),

  /* ---------- Verwaltung ---------- */
  // Bestand world/door-access-log.ts: /tuerlog für die Leitung (isLeader, Rang 10) der eigenen Fraktion
  doorLog: defineFractionRight({ key: 'doorLog', label: 'Türprotokoll der Fraktion einsehen (/tuerlog)', group: VERWALTUNG, fractions: (fid) => fid > 0, minRank: 10 }),
};
