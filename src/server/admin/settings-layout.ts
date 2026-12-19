/**
 * SETTINGS2 (Betreiberwunsch 16.12.2026: „/settings übersichtlicher, definierter“) – reine Gliederung des Panels ohne
 * Datenbank/FiveM, getestet in tests/settings-layout.test.ts.
 *
 * - Bereiche: Die rund 80 Kategorien stehen in der Seitenleiste nicht mehr als eine lange alphabetische Liste, sondern
 *   unter wenigen Hauptbereichen. Eine Kategorie, die hier (noch) fehlt, landet unter „Sonstiges“ – nichts geht verloren.
 * - Gruppen: Innerhalb einer Kategorie werden Einstellungen nach dem Präfix ihrer Bezeichnung gruppiert („Weed: …“,
 *   „Camper: …“). Die Bezeichnung erscheint dann ohne Präfix unter der Gruppenüberschrift. Einzelne Präfixe (nur eine
 *   Einstellung) bleiben ungekürzt in der Gruppe „Allgemein“.
 */
export interface SettingsArea {
  readonly name: string;
  /** Font-Awesome-Klasse für die Seitenleiste */
  readonly icon: string;
  readonly categories: readonly string[];
}

export const SETTINGS_AREAS: readonly SettingsArea[] = [
  { name: 'Server & Betrieb', icon: 'fa-server', categories: ['Server', 'Discord', 'Adminränge', 'Betrieb', 'Monitoring', 'Logs', 'Datenschutz', 'Testserver', 'Oberfläche', 'Chat', 'Moderation', 'Bilder-Upload'] },
  { name: 'Spieler & Charakter', icon: 'fa-user', categories: ['Charakter', 'Einsteiger', 'Spieler werben Spieler', 'Ziele', 'Aussehen', 'Tod', 'Inventar', 'Ehe & Scheidung'] },
  {
    name: 'Fraktionen & Staat',
    icon: 'fa-shield-alt',
    categories: ['Fraktionen', 'Ausrüstungsschrank', 'Fraktionsbank', 'Dienstzeiten', 'Dienstprotokoll', 'Polizei', 'FIB', 'Laptop', 'Haftbefehle', 'Akten', 'Justiz', 'Gefängnis', 'Strafzettel', 'Lizenzen', 'DMV', 'Rundmeldung', 'Funk', 'Voice'],
  },
  {
    name: 'Kriminalität',
    icon: 'fa-user-secret',
    categories: ['Kriminalität', 'Absturz', 'Auftragsbrett', 'Chip-Tuning', 'Dealer', 'Fahrzeugdiebstahl', 'Gebiete', 'Geldwäsche', 'Hauseinbruch', 'Heat', 'Hehler', 'Schmuggel', 'Szenarien', 'Türen', 'Waffen & Beweise', 'Waffenherstellung', 'Aktivität & Protokoll (Gangs/Unternehmen)'],
  },
  {
    name: 'Wirtschaft & Jobs',
    icon: 'fa-coins',
    categories: ['Wirtschaft', 'Überweisungen', 'Kredite', 'Staatslotterie', 'Casino', 'Läden', 'Händler', 'Marktplatz', 'Lifeinvader', 'Unternehmen', 'Weazel News', 'Immobilien', 'Jobs', 'Nebenjobs', 'Farming', 'Angeln', 'Jagd', 'Taxi', 'Wettbewerbe'],
  },
  { name: 'Fahrzeuge', icon: 'fa-car', categories: ['Fahrzeuge', 'Autohaus', 'Garagen', 'Tankstellen', 'Tuning & KFZ', 'Fahrzeug-Items', 'Fahrzeugwartung', 'Mietwagen'] },
  { name: 'Welt & Events', icon: 'fa-globe-europe', categories: ['Welt', 'Events', 'Saison', 'Rennen', 'Handy', 'IslaPic'] },
];
export const OTHER_AREA: SettingsArea = { name: 'Sonstiges', icon: 'fa-ellipsis-h', categories: [] };
/** Gruppe für Einstellungen ohne gemeinsames Präfix */
export const GENERAL_GROUP = 'Allgemein';

/** Bereich einer Kategorie (unbekannt → „Sonstiges“) */
export function areaOf(category: string): SettingsArea {
  return SETTINGS_AREAS.find((a) => a.categories.includes(category)) ?? OTHER_AREA;
}

/** Präfix einer Bezeichnung („Weed: Mindestabstand (m)“ → „Weed“), sonst null */
export function labelPrefix(label: string): string | null {
  const m = /^([^:]{2,40}): (.+)$/.exec(label);
  return m ? m[1]!.trim() : null;
}

export interface GroupedLabel {
  group: string;
  /** Bezeichnung unter der Gruppenüberschrift (ohne Präfix, wenn die Gruppe das Präfix ist) */
  short: string;
}

/**
 * Gruppen für die Bezeichnungen einer Kategorie (gleiche Reihenfolge wie die Eingabe). Präfixe, die mindestens zweimal
 * vorkommen, werden Gruppe; alles andere „Allgemein“ mit voller Bezeichnung. Hat die ganze Kategorie nur eine Gruppe,
 * bleibt es dabei (die Überschrift zeigt dann z. B. „Funk-HUD“).
 */
export function groupLabels(labels: readonly string[]): GroupedLabel[] {
  const counts = new Map<string, number>();
  for (const l of labels) {
    const p = labelPrefix(l);
    if (p) counts.set(p, (counts.get(p) ?? 0) + 1);
  }
  return labels.map((l) => {
    const p = labelPrefix(l);
    if (p && (counts.get(p) ?? 0) >= 2) return { group: p, short: l.slice(l.indexOf(': ') + 2) };
    return { group: GENERAL_GROUP, short: l };
  });
}

/** Sortierreihenfolge der Gruppen: „Allgemein“ zuerst, dann alphabetisch */
export function compareGroups(a: string, b: string): number {
  if (a === b) return 0;
  if (a === GENERAL_GROUP) return -1;
  if (b === GENERAL_GROUP) return 1;
  return a.localeCompare(b, 'de');
}
