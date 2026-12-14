import { formatGermanDate, toDbDateTime, parseDbDate } from '../../shared/datetime';
import { command } from '../chat/registry';
import { db, type Queryable } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import { isConnected } from '../core/player';
import { every } from '../core/timers';
import type { ShopFight } from '../fraction/gangwar';
import { characterOf, characters, type Character } from './character';

/**
 * Erfolge / Achievements (Betreiberfreigabe 13.12.2026) – reine Langzeitmotivation, KEINE Belohnung in Geld oder Items.
 *
 * Aufbau:
 * - Jeder Erfolg hängt an einem Zähler (`stat`). Mehrere Stufen teilen sich einen Zähler (z. B. Ernten 100/1.000/10.000).
 * - Zähler-Erfolge werden über leichte Aufrufe an vorhandenen Stellen erhöht (`trackAchievement`): Routenjobs,
 *   Farming, Angeln, Payday, Autohaus, Tutorial, Lotto, Paintball. Gangwar-Siege kommen über den vorhandenen
 *   Listener `onShopFightEnd` (gangwar.ts bleibt unverändert; main.ts übergibt ihn an registerAchievements, damit
 *   die Systeme mit Zähler-Aufruf nicht über dieses Modul von gangwar.ts abhängen – keine neuen Importzyklen).
 * - Zustands-Erfolge (Sozialstufe, Lizenzen, eigenes Haus, Ehe) liest das Modul selbst vom Charakter: beim Laden und
 *   jede Minute für alle Online-Charaktere (reine Vergleiche ohne Datenbank). So müssen Haus-, Makler-, Hochzeits-
 *   und Führerscheincode nicht angefasst werden. Zustandswerte zählen nur nach oben (Scheidung/Hausverkauf nehmen
 *   einen erreichten Erfolg nicht weg).
 * - Persistenz in `character_achievements` (V053): eine Zeile je Charakter und Erfolg mit Fortschritt (auf den Zielwert
 *   begrenzt) und Freischaltzeit. Geschrieben wird gebündelt: geänderte Zeilen werden markiert und alle 60 s sowie beim
 *   Verlassen in EINER Anweisung je Charakter gespeichert – nie bei jedem Zähler-Inkrement.
 * - Der Zählerstand nach dem Laden ist das Maximum der gespeicherten Fortschritte seiner Erfolge (bei ausstehenden
 *   Stufen exakt; sind alle Stufen erreicht, wird nicht weiter geschrieben).
 * - ACH-Erweiterung (docs/specs/ACH-erfolge-erweiterung.md): Rennen, Wettbewerbe, Jagd, Wartung, Dienstzeit, IslaPic,
 *   Auftragsbrett; trackAchievementById für Abrechnungen mit Offline-Empfängern, Zustands-Lader anderer Systeme beim
 *   Laden (IslaPic-Likes/-Follower), Saison-Ziele (live, nur Anzeige), Abzeichen-Feld für IslaPic-Profile.
 * - CRIMEX (13.12.2026, docs/specs/CRIMEX-wertsachen-hehler.md): „Untergrund“ um Einbruch (crime/burglary.ts: nach
 *   erfolgreichem Aufbrechen und Betreten, einmal je Einbruch), Schmuggel (economy/smuggling.ts: nur Ergebnis
 *   „delivered“) und Geldwäsche (economy/laundering.ts: Schwarzgeld-Betrag erst nach erfolgreicher Gutschrift aufs
 *   Firmenkonto bzw. Abholung des sauberen Geldes) erweitert.
 * - Anzeige: Profil-App des Handys (Bereich „Erfolge“, Event achievements_request → smartphone_setAchievements) und
 *   Chatbefehl /erfolge (Kurzübersicht).
 */
const log = createLogger('achievements');

export type AchievementCategory = 'Einstieg' | 'Leben' | 'Besitz' | 'Arbeit' | 'Freizeit' | 'Sport' | 'Gemeinschaft' | 'Fraktion' | 'Untergrund';

export type AchievementStat =
  | 'tutorial'
  | 'level'
  | 'licenseCar'
  | 'licenses'
  | 'house'
  | 'married'
  | 'vehiclesBought'
  | 'paydays'
  | 'routeStops'
  // HOME2 14.12.2026: höchste Berufserfahrungs-Stufe in einem Routenjob (Zustandswert, economy/route-experience.ts)
  | 'routeLevel'
  | 'harvests'
  | 'fishCaught'
  | 'lotteryTickets'
  | 'paintballKills'
  | 'gangwarWins'
  // ACH-Erweiterung 13.12.2026 (docs/specs/ACH-erfolge-erweiterung.md)
  | 'racesFinished'
  | 'raceGroupWins'
  | 'raceWeeklyBests'
  | 'compPodiums'
  | 'compWeeklyWins'
  | 'compTournamentWins'
  | 'huntKills'
  | 'maintenanceJobs'
  | 'dutyMinutes'
  | 'socialPosts'
  | 'socialLikes'
  | 'socialFollowers'
  | 'contractsDone'
  // CRIMEX 13.12.2026 (docs/specs/CRIMEX-wertsachen-hehler.md): Einbruch, Schmuggel, Geldwäsche
  | 'burglaries'
  | 'smuggleDeliveries'
  | 'launderedAmount'
  // GOALS 14.12.2026 (docs/specs/GOALS-tages-wochenziele.md): erledigte Tages-/Wochenziele, erreichte Gemeinschaftsziele
  | 'dailyGoals'
  | 'weeklyGoals'
  | 'communityGoals';

export interface AchievementDef {
  /** dauerhafte ID (Spalte achievement_id) – nie umbenennen */
  id: string;
  title: string;
  description: string;
  category: AchievementCategory;
  stat: AchievementStat;
  /** Zielwert des Zählers */
  target: number;
  /** Font-Awesome-Klasse wie bei den Handy-App-Symbolen */
  icon: string;
}

const A = (id: string, title: string, description: string, category: AchievementCategory, stat: AchievementStat, target: number, icon: string): AchievementDef => ({
  id,
  title,
  description,
  category,
  stat,
  target,
  icon,
});

/** Alle Erfolge (Reihenfolge = Anzeige-Reihenfolge) */
export const ACHIEVEMENTS: readonly AchievementDef[] = Object.freeze([
  A('tutorial_done', 'Willkommen auf IslandV', 'Schließe das Einsteiger-Tutorial ab.', 'Einstieg', 'tutorial', 1, 'fas fa-graduation-cap'),
  A('license_car', 'Freie Fahrt', 'Erhalte den PKW-Führerschein.', 'Einstieg', 'licenseCar', 1, 'fas fa-id-card'),
  A('licenses_all', 'Lizenzsammler', 'Besitze alle 7 Lizenzen der Fahrschule.', 'Einstieg', 'licenses', 7, 'fas fa-certificate'),
  A('level_5', 'Angekommen', 'Erreiche Sozialstufe 5.', 'Leben', 'level', 5, 'fas fa-star'),
  A('level_10', 'Bekanntes Gesicht', 'Erreiche Sozialstufe 10.', 'Leben', 'level', 10, 'fas fa-star'),
  A('level_25', 'Urgestein', 'Erreiche Sozialstufe 25.', 'Leben', 'level', 25, 'fas fa-star'),
  A('payday_10', 'Erste Gehälter', 'Erhalte 10 Paydays.', 'Leben', 'paydays', 10, 'fas fa-money-check-alt'),
  A('payday_100', 'Dauerbrenner', 'Erhalte 100 Paydays.', 'Leben', 'paydays', 100, 'fas fa-money-check-alt'),
  A('payday_500', 'Inventar der Insel', 'Erhalte 500 Paydays.', 'Leben', 'paydays', 500, 'fas fa-money-check-alt'),
  A('married', 'Ja, ich will!', 'Heirate auf IslandV.', 'Leben', 'married', 1, 'fas fa-ring'),
  A('house_owner', 'Eigene vier Wände', 'Besitze ein eigenes Haus.', 'Besitz', 'house', 1, 'fas fa-home'),
  A('vehicle_1', 'Neuwagen', 'Kaufe dein erstes Fahrzeug beim Autohaus.', 'Besitz', 'vehiclesBought', 1, 'fas fa-car'),
  A('vehicle_5', 'Fuhrpark', 'Kaufe 5 Fahrzeuge beim Autohaus.', 'Besitz', 'vehiclesBought', 5, 'fas fa-car'),
  A('route_1', 'Erster Auftrag', 'Erledige einen Auftrag als Trucker, Lieferfahrer oder Busfahrer.', 'Arbeit', 'routeStops', 1, 'fas fa-truck'),
  A('route_100', 'Fleißige Fahrerin, fleißiger Fahrer', 'Erledige 100 Routenjob-Aufträge.', 'Arbeit', 'routeStops', 100, 'fas fa-truck'),
  A('route_500', 'König der Straße', 'Erledige 500 Routenjob-Aufträge.', 'Arbeit', 'routeStops', 500, 'fas fa-truck'),
  // HOME2 14.12.2026: Berufserfahrung der Routenjobs (Stufe aus vollständig abgeschlossenen Touren, economy/route-experience.ts)
  A('route_exp_2', 'Eingearbeitet', 'Erreiche als Trucker, Lieferfahrer oder Busfahrer Berufserfahrung Stufe 2.', 'Arbeit', 'routeLevel', 2, 'fas fa-route'),
  A('route_exp_3', 'Routinier', 'Erreiche in einem Routenjob Berufserfahrung Stufe 3.', 'Arbeit', 'routeLevel', 3, 'fas fa-route'),
  A('route_exp_5', 'Alter Hase der Landstraße', 'Erreiche in einem Routenjob die höchste Berufserfahrungs-Stufe 5.', 'Arbeit', 'routeLevel', 5, 'fas fa-route'),
  A('harvest_100', 'Grüner Daumen', 'Ernte 100-mal auf den Feldern.', 'Arbeit', 'harvests', 100, 'fas fa-seedling'),
  A('harvest_1000', 'Landwirt', 'Ernte 1.000-mal auf den Feldern.', 'Arbeit', 'harvests', 1000, 'fas fa-seedling'),
  A('harvest_10000', 'Großgrundbesitzer', 'Ernte 10.000-mal auf den Feldern.', 'Arbeit', 'harvests', 10000, 'fas fa-seedling'),
  A('fish_1', 'Petri Heil', 'Fange deinen ersten Fang beim Angeln.', 'Freizeit', 'fishCaught', 1, 'fas fa-fish'),
  A('fish_100', 'Angler', 'Fange 100-mal etwas beim Angeln.', 'Freizeit', 'fishCaught', 100, 'fas fa-fish'),
  A('fish_500', 'Alter Seebär', 'Fange 500-mal etwas beim Angeln.', 'Freizeit', 'fishCaught', 500, 'fas fa-fish'),
  A('lottery_1', 'Glücksspieler', 'Kaufe dein erstes Los der Staatslotterie.', 'Freizeit', 'lotteryTickets', 1, 'fas fa-ticket-alt'),
  A('lottery_50', 'Stammkunde der Lotterie', 'Kaufe insgesamt 50 Lose der Staatslotterie.', 'Freizeit', 'lotteryTickets', 50, 'fas fa-ticket-alt'),
  A('paintball_10', 'Farbklecks', 'Erziele 10 Treffer-Kills beim Paintball.', 'Freizeit', 'paintballKills', 10, 'fas fa-crosshairs'),
  A('paintball_100', 'Paintball-Profi', 'Erziele 100 Treffer-Kills beim Paintball.', 'Freizeit', 'paintballKills', 100, 'fas fa-crosshairs'),
  A('gangwar_1', 'Revier verteidigt', 'Gewinne einen Schutzgeld-Kampf mit deiner Fraktion.', 'Fraktion', 'gangwarWins', 1, 'fas fa-flag'),
  A('gangwar_10', 'Herrscher der Straße', 'Gewinne 10 Schutzgeld-Kämpfe mit deiner Fraktion.', 'Fraktion', 'gangwarWins', 10, 'fas fa-flag'),
  // ---- ACH-Erweiterung 13.12.2026: Rennen, Wettbewerbe, Jagd, Wartung, Dienstzeit, IslaPic, Auftragsbrett ----
  A('hunt_1', 'Waidmannsheil', 'Erlege ein Tier mit Jagdschein und nimm es aus.', 'Freizeit', 'huntKills', 1, 'fas fa-paw'),
  A('hunt_50', 'Jägerin, Jäger', 'Erlege 50 Tiere mit Jagdschein und nimm sie aus.', 'Freizeit', 'huntKills', 50, 'fas fa-paw'),
  A('hunt_250', 'Meister der Wildnis', 'Erlege 250 Tiere mit Jagdschein und nimm sie aus.', 'Freizeit', 'huntKills', 250, 'fas fa-paw'),
  A('race_1', 'Ziellinie', 'Beende dein erstes Rennen auf einer Rennstrecke.', 'Sport', 'racesFinished', 1, 'fas fa-flag-checkered'),
  A('race_25', 'Rennfahrerin, Rennfahrer', 'Beende 25 Rennen auf den Rennstrecken.', 'Sport', 'racesFinished', 25, 'fas fa-flag-checkered'),
  A('race_100', 'Streckenkenner', 'Beende 100 Rennen auf den Rennstrecken.', 'Sport', 'racesFinished', 100, 'fas fa-flag-checkered'),
  A('race_win_1', 'Erster im Ziel', 'Gewinne ein Gruppenrennen.', 'Sport', 'raceGroupWins', 1, 'fas fa-trophy'),
  A('race_win_10', 'Rennsieger', 'Gewinne 10 Gruppenrennen.', 'Sport', 'raceGroupWins', 10, 'fas fa-trophy'),
  A('race_win_50', 'Champion der Insel', 'Gewinne 50 Gruppenrennen.', 'Sport', 'raceGroupWins', 50, 'fas fa-trophy'),
  A('race_week_1', 'Wochenbestzeit', 'Hole dir die schnellste Zeit der Woche auf einer Strecke.', 'Sport', 'raceWeeklyBests', 1, 'fas fa-stopwatch'),
  A('race_week_10', 'Rekordjäger', 'Hole dir 10-mal die schnellste Zeit der Woche auf einer Strecke.', 'Sport', 'raceWeeklyBests', 10, 'fas fa-stopwatch'),
  A('comp_podium_1', 'Auf dem Treppchen', 'Belege in einer Wochenwertung (Angeln/Jagd) einen der ersten drei Plätze.', 'Sport', 'compPodiums', 1, 'fas fa-medal'),
  A('comp_podium_10', 'Stammgast auf dem Podest', 'Belege 10-mal einen der ersten drei Plätze einer Wochenwertung.', 'Sport', 'compPodiums', 10, 'fas fa-medal'),
  A('comp_win_1', 'Wochensieger', 'Gewinne eine Wochenwertung beim Angeln oder Jagen.', 'Sport', 'compWeeklyWins', 1, 'fas fa-award'),
  A('comp_win_10', 'Seriensieger', 'Gewinne 10 Wochenwertungen beim Angeln oder Jagen.', 'Sport', 'compWeeklyWins', 10, 'fas fa-award'),
  A('tournament_1', 'Turniersieger', 'Gewinne ein Angel- oder Jagdturnier.', 'Sport', 'compTournamentWins', 1, 'fas fa-crown'),
  A('tournament_5', 'Turnier-Champion', 'Gewinne 5 Angel- oder Jagdturniere.', 'Sport', 'compTournamentWins', 5, 'fas fa-crown'),
  A('mechanic_1', 'Ölfinger', 'Führe als Mechaniker eine bezahlte Wartung an einem fremden Fahrzeug durch.', 'Arbeit', 'maintenanceJobs', 1, 'fas fa-wrench'),
  A('mechanic_50', 'Schrauber', 'Führe als Mechaniker 50 bezahlte Wartungen an fremden Fahrzeugen durch.', 'Arbeit', 'maintenanceJobs', 50, 'fas fa-wrench'),
  A('mechanic_250', 'Meister der Werkstatt', 'Führe als Mechaniker 250 bezahlte Wartungen an fremden Fahrzeugen durch.', 'Arbeit', 'maintenanceJobs', 250, 'fas fa-wrench'),
  A('duty_10h', 'Im Dienst', 'Leiste 10 Stunden aktiven Dienst in einer Staatsfraktion.', 'Fraktion', 'dutyMinutes', 600, 'fas fa-user-shield'),
  A('duty_100h', 'Pflichtbewusst', 'Leiste 100 Stunden aktiven Dienst in einer Staatsfraktion.', 'Fraktion', 'dutyMinutes', 6000, 'fas fa-user-shield'),
  A('duty_500h', 'Säule des Staates', 'Leiste 500 Stunden aktiven Dienst in einer Staatsfraktion.', 'Fraktion', 'dutyMinutes', 30000, 'fas fa-user-shield'),
  A('social_post_1', 'Hallo IslaPic', 'Veröffentliche deinen ersten Beitrag auf IslaPic.', 'Gemeinschaft', 'socialPosts', 1, 'fas fa-camera'),
  A('social_post_50', 'Fleißig am Posten', 'Veröffentliche 50 Beiträge auf IslaPic.', 'Gemeinschaft', 'socialPosts', 50, 'fas fa-camera'),
  A('social_likes_10', 'Gefällt mir', 'Erhalte insgesamt 10 Likes anderer auf deine IslaPic-Beiträge.', 'Gemeinschaft', 'socialLikes', 10, 'fas fa-heart'),
  A('social_likes_100', 'Beliebt', 'Erhalte insgesamt 100 Likes anderer auf deine IslaPic-Beiträge.', 'Gemeinschaft', 'socialLikes', 100, 'fas fa-heart'),
  A('social_likes_500', 'Publikumsliebling', 'Erhalte insgesamt 500 Likes anderer auf deine IslaPic-Beiträge.', 'Gemeinschaft', 'socialLikes', 500, 'fas fa-heart'),
  A('social_followers_10', 'Bekanntes Profil', 'Habe 10 Follower auf IslaPic.', 'Gemeinschaft', 'socialFollowers', 10, 'fas fa-users'),
  A('social_followers_50', 'Influencer', 'Habe 50 Follower auf IslaPic.', 'Gemeinschaft', 'socialFollowers', 50, 'fas fa-users'),
  A('contract_1', 'Auftrag erledigt', 'Schließe einen Auftrag vom Auftragsbrett als Auftragnehmer ab.', 'Untergrund', 'contractsDone', 1, 'fas fa-handshake'),
  A('contract_10', 'Verlässlicher Partner', 'Schließe 10 Aufträge vom Auftragsbrett als Auftragnehmer ab.', 'Untergrund', 'contractsDone', 10, 'fas fa-handshake'),
  A('contract_50', 'Diskreter Profi', 'Schließe 50 Aufträge vom Auftragsbrett als Auftragnehmer ab.', 'Untergrund', 'contractsDone', 50, 'fas fa-handshake'),
  // ---- CRIMEX 13.12.2026: Einbruch (je erfolgreich aufgebrochenem Haus), Schmuggel (nur abgelieferte Ware), Geldwäsche ($) ----
  A('burglary_1', 'Langfinger', 'Brich erfolgreich in ein Haus ein.', 'Untergrund', 'burglaries', 1, 'fas fa-key'),
  A('burglary_10', 'Fassadenkünstler', 'Brich erfolgreich in 10 Häuser ein.', 'Untergrund', 'burglaries', 10, 'fas fa-key'),
  A('burglary_50', 'Meisterdieb', 'Brich erfolgreich in 50 Häuser ein.', 'Untergrund', 'burglaries', 50, 'fas fa-key'),
  A('smuggle_1', 'Ware ist angekommen', 'Liefere eine Schmuggelkiste erfolgreich ab.', 'Untergrund', 'smuggleDeliveries', 1, 'fas fa-box'),
  A('smuggle_10', 'Schmugglerin, Schmuggler', 'Liefere 10 Schmuggelkisten erfolgreich ab.', 'Untergrund', 'smuggleDeliveries', 10, 'fas fa-box'),
  A('smuggle_50', 'König der Schmugglerrouten', 'Liefere 50 Schmuggelkisten erfolgreich ab.', 'Untergrund', 'smuggleDeliveries', 50, 'fas fa-box'),
  A('launder_10k', 'Saubere Sache', 'Wasche insgesamt 10.000 $ Schwarzgeld.', 'Untergrund', 'launderedAmount', 10_000, 'fas fa-tint'),
  A('launder_100k', 'Waschsalon', 'Wasche insgesamt 100.000 $ Schwarzgeld.', 'Untergrund', 'launderedAmount', 100_000, 'fas fa-tint'),
  A('launder_1m', 'Weiße Weste', 'Wasche insgesamt 1.000.000 $ Schwarzgeld.', 'Untergrund', 'launderedAmount', 1_000_000, 'fas fa-tint'),
  // ---- GOALS 14.12.2026: Tages-/Wochenziele (character/goals.ts), Gemeinschaftsziel (events/community-goal.ts) ----
  A('daily_goals_10', 'Zielstrebig', 'Erledige 10 Tagesziele.', 'Leben', 'dailyGoals', 10, 'fas fa-bullseye'),
  A('daily_goals_100', 'Gewohnheitstier', 'Erledige 100 Tagesziele.', 'Leben', 'dailyGoals', 100, 'fas fa-bullseye'),
  A('weekly_goals_10', 'Wochenplaner', 'Erledige 10 Wochenziele.', 'Leben', 'weeklyGoals', 10, 'fas fa-calendar-week'),
  A('community_goal_1', 'Teil des Ganzen', 'Trage zu einem erreichten Gemeinschaftsziel des Servers bei.', 'Gemeinschaft', 'communityGoals', 1, 'fas fa-hands-helping'),
  A('community_goal_10', 'Gemeinschaftsgeist', 'Trage zu 10 erreichten Gemeinschaftszielen des Servers bei.', 'Gemeinschaft', 'communityGoals', 10, 'fas fa-hands-helping'),
]);

/** Anzeige-Einheit für Zähler, die intern feiner zählen (Dienstzeit in Minuten → Anzeige in Stunden) */
const STAT_UNIT: Partial<Record<AchievementStat, { divisor: number; label: string }>> = {
  dutyMinutes: { divisor: 60, label: 'Std.' },
  // CRIMEX 13.12.2026: gewaschene Summe zählt in $ (Anzeige mit Einheit)
  launderedAmount: { divisor: 1, label: '$' },
};

/**
 * Saison-Ziele (nur Anzeige): Fortschritt wird beim Öffnen der Profil-App live aus der laufenden Kalender-Saison
 * berechnet (Anbieter aus economy/competitions.ts) – nicht gespeichert, nicht in der Gesamtzahl, keine Meldung.
 * Grund: Saisons wechseln; eine Speicherung je Saison würde dynamische Erfolgs-IDs im festen Schema V053 erfordern.
 */
export const SEASON_GOALS: readonly { id: string; title: string; description: string; target: number; icon: string }[] = Object.freeze([
  { id: 'season_10', title: 'Saisonstarter', description: 'Lass in dieser Saison 10 Fänge oder Jagden für die Wettbewerbe werten.', target: 10, icon: 'fas fa-calendar-check' },
  { id: 'season_50', title: 'Saisonstammgast', description: 'Lass in dieser Saison 50 Fänge oder Jagden für die Wettbewerbe werten.', target: 50, icon: 'fas fa-calendar-check' },
  { id: 'season_150', title: 'Saisonlegende', description: 'Lass in dieser Saison 150 Fänge oder Jagden für die Wettbewerbe werten.', target: 150, icon: 'fas fa-calendar-check' },
]);
export interface SeasonProgress {
  name: string;
  /** Zeitraum "dd.MM.yyyy – dd.MM.yyyy" */
  label: string;
  daysLeft: number;
  /** gewertete Wettbewerbs-Einträge des Charakters in der Saison */
  entries: number;
}
let seasonProvider: ((characterId: number) => Promise<SeasonProgress | null>) | null = null;
/** Anbieter der Saison-Ziele (economy/competitions.ts registerCompetitions) */
export function setAchievementSeasonProvider(fn: ((characterId: number) => Promise<SeasonProgress | null>) | null): void {
  seasonProvider = fn;
}

const BY_ID = new Map(ACHIEVEMENTS.map((a) => [a.id, a]));
const BY_STAT = new Map<AchievementStat, AchievementDef[]>();
for (const a of ACHIEVEMENTS) {
  const list = BY_STAT.get(a.stat) ?? [];
  list.push(a);
  BY_STAT.set(a.stat, list);
}
export const achievementById = (id: string): AchievementDef | undefined => BY_ID.get(id);

/** Lizenzen der Fahrschule (laptop/driving.ts DMV_LICENSES, Spalten in `characters`) */
const LICENSE_FIELDS = ['car', 'truck', 'bike', 'boat', 'planeA', 'planeB', 'transport'] as const;

const SAVE_MS = 60_000;
const STATE_CHECK_MS = 60_000;
/** Mehr gleichzeitige Freischaltungen (z. B. erster Login nach Einführung) → eine Sammelmeldung */
const MAX_SINGLE_NOTIFICATIONS = 2;

interface Row {
  progress: number;
  unlockedAt: Date | null;
  dirty: boolean;
}
interface Entry {
  characterId: number;
  stats: Map<AchievementStat, number>;
  rows: Map<string, Row>;
}

const entries = new Map<number, Entry>(); // Charakter-ID

const newEntry = (characterId: number): Entry => ({ characterId, stats: new Map(), rows: new Map() });

/** Zähler auf `value` setzen (nur nach oben) und betroffene Erfolge aktualisieren; liefert neu freigeschaltete */
function applyStat(e: Entry, stat: AchievementStat, value: number, now: Date): AchievementDef[] {
  const before = e.stats.get(stat) ?? 0;
  if (!(value > before)) return [];
  e.stats.set(stat, value);
  const unlocked: AchievementDef[] = [];
  for (const a of BY_STAT.get(stat) ?? []) {
    let r = e.rows.get(a.id);
    if (r?.unlockedAt) continue;
    const progress = Math.min(value, a.target);
    if (!r) e.rows.set(a.id, (r = { progress: 0, unlockedAt: null, dirty: false }));
    if (progress === r.progress) continue;
    r.progress = progress;
    r.dirty = true;
    if (progress >= a.target) {
      r.unlockedAt = now;
      unlocked.push(a);
    }
  }
  return unlocked;
}

function announce(c: Character, unlocked: AchievementDef[]): void {
  if (!unlocked.length || !c.online || !isConnected(c.player)) return;
  if (unlocked.length > MAX_SINGLE_NOTIFICATIONS) {
    notify(c.player, 'green', 'Erfolge', `${unlocked.length} Erfolge freigeschaltet: ${unlocked.map((a) => a.title).join(', ')}. Details in der Profil-App.`, 15);
  } else {
    for (const a of unlocked) notify(c.player, 'green', 'Erfolg freigeschaltet', `${a.title} – ${a.description}`, 10);
  }
  c.player.triggerEvent('sound_play', 'notification', 20, false);
  for (const a of unlocked) log.info(`${c.fullName} (#${c.characterId}) hat den Erfolg ${a.id} freigeschaltet`);
}

/**
 * GOALS 14.12.2026 (docs/specs/GOALS-tages-wochenziele.md): Zuhörer auf gültige Zähler-Ereignisse. Tages-/Wochenziele und
 * das Gemeinschaftsziel zählen über dieselben Erfolgsstellen mit – kein zweiter Aufruf in den Systemen, also keine
 * Doppelzählung und keine abweichende Bedingung. Aufgerufen genau einmal je trackAchievement/trackAchievementById
 * (nach der Eingabeprüfung, auch wenn der Erfolgsstand selbst nicht geladen ist). Fehler eines Zuhörers stören weder
 * die Erfolge noch das aufrufende System.
 */
export type AchievementProgressListener = (characterId: number, stat: AchievementStat, amount: number) => void;
const progressListeners = new Map<string, AchievementProgressListener>();
export function onAchievementProgress(name: string, fn: AchievementProgressListener): void {
  progressListeners.set(name, fn);
}
function emitProgress(characterId: number, stat: AchievementStat, amount: number): void {
  for (const [name, fn] of progressListeners) {
    try {
      fn(characterId, stat, amount);
    } catch (err) {
      log.error(`Fortschritts-Zuhörer „${name}“ (${stat}, Charakter ${characterId})`, err);
    }
  }
}

/**
 * Zähler-Ereignis an einer vorhandenen Stelle (Aufruf als einzelne additive Zeile im jeweiligen System).
 * Nur ganze positive Schritte; Fehler werden geloggt und stören das aufrufende System nie.
 */
export function trackAchievement(c: Character | undefined, stat: AchievementStat, amount = 1): void {
  try {
    if (!c || !c.loaded || !Number.isInteger(amount) || amount < 1) return;
    emitProgress(c.characterId, stat, amount); // GOALS 14.12.2026: Tages-/Wochen-/Gemeinschaftsziele zählen mit (ein Ereignis, eine Zählung)
    const e = entries.get(c.characterId);
    if (!e) return; // noch nicht geladen (Ladefehler) – kein Fortschritt ohne Grundlage
    announce(c, applyStat(e, stat, (e.stats.get(stat) ?? 0) + amount, new Date()));
  } catch (err) {
    log.error(`Erfolgszähler ${stat} für ${c?.characterId}`, err);
  }
}

/**
 * Zustandswert aus einem anderen System setzen (z. B. IslaPic-Follower): zählt nur nach oben, wie die übrigen
 * Zustands-Erfolge. Ohne geladenen Stand ohne Wirkung (der Stand wird dann beim nächsten Laden über den
 * Zustands-Lader des Systems nachgezogen, siehe addAchievementStateLoader).
 */
export function setAchievementState(c: Character | undefined, stat: AchievementStat, value: number): void {
  try {
    if (!c || !c.loaded || !Number.isFinite(value)) return;
    const e = entries.get(c.characterId);
    if (!e) return;
    announce(c, applyStat(e, stat, Math.max(0, Math.trunc(value)), new Date()));
  } catch (err) {
    log.error(`Erfolgszustand ${stat} für ${c?.characterId}`, err);
  }
}

const onlineByCharacterId = (characterId: number): Character | undefined => {
  for (const c of characters.values()) if (c.characterId === characterId && c.loaded) return c;
  return undefined;
};

/** Offline-Schreibvorgänge je Charakter nacheinander (Lesen → Erhöhen → Schreiben darf sich nicht überholen) */
const offlineChains = new Map<number, Promise<void>>();

/**
 * Zähler-Ereignis für einen Charakter, der gerade offline sein kann (Wettbewerbs-Abrechnung, Auftragsbrett-Auszahlung,
 * Mechaniker nach dem Ausloggen). Online mit geladenem Stand → wie trackAchievement (mit Meldung). Sonst wird der Stand
 * aus der DB gelesen, erhöht und sofort geschrieben (GREATEST/COALESCE im Upsert – nie ein Rückschritt); die
 * Freischaltung sieht der Spieler dann in der Profil-App. Fehler werden geloggt und stören den Aufrufer nie.
 */
export function trackAchievementById(characterId: number, stat: AchievementStat, amount = 1, q: Queryable = db()): Promise<void> {
  if (!Number.isInteger(characterId) || characterId <= 0 || !Number.isInteger(amount) || amount < 1) return Promise.resolve();
  emitProgress(characterId, stat, amount); // GOALS 14.12.2026: wie trackAchievement (Empfänger darf offline sein)
  return inCharacterChain(characterId, `Erfolgszähler ${stat} für Charakter ${characterId} (offline)`, async () => {
    const c = onlineByCharacterId(characterId);
    const loaded = entries.get(characterId);
    if (loaded) {
      // geladen (online oder noch nicht gespeicherter Stand nach dem Verlassen): im Speicher, der Speicherlauf schreibt
      const unlocked = applyStat(loaded, stat, (loaded.stats.get(stat) ?? 0) + amount, new Date());
      if (c) announce(c, unlocked);
      return;
    }
    const e = await readEntry(characterId, q);
    applyStat(e, stat, (e.stats.get(stat) ?? 0) + amount, new Date());
    await writeEntry(e, q);
  });
}

/**
 * Arbeit in die Kette des Charakters einreihen (nach allen laufenden, vor allen späteren). Gesamtprüfung 13.12.2026: auch
 * das Laden beim Einloggen läuft hier durch – vorher konnte der Login den Stand lesen, bevor ein laufender Offline-Zähler
 * geschrieben war (das Inkrement fehlte im geladenen Stand und ging beim nächsten Erhöhen verloren), und ein während des
 * Ladens eintreffendes trackAchievementById lief am Laden vorbei über den Offline-Weg. Jetzt wartet das Laden auf die
 * Kette, und spätere Zähler-Ereignisse warten auf das Laden und landen dann im geladenen Stand.
 */
function inCharacterChain(characterId: number, label: string, fn: () => Promise<void>): Promise<void> {
  const prev = offlineChains.get(characterId) ?? Promise.resolve();
  const next = prev.then(fn).catch((err: unknown) => log.error(label, err));
  offlineChains.set(characterId, next);
  void next.then(() => {
    if (offlineChains.get(characterId) === next) offlineChains.delete(characterId);
  });
  return next;
}

/**
 * Stand beim Einloggen laden (über die Kette des Charakters, siehe inCharacterChain). Ein ungespeicherter Stand eines
 * vorherigen Ladevorgangs desselben Charakters wird zuerst geschrieben.
 */
export function loadAchievementsOnLogin(characterId: number, q: Queryable = db()): Promise<void> {
  return inCharacterChain(characterId, `Erfolge von Charakter ${characterId} nicht geladen`, async () => {
    if (entries.has(characterId)) await saveAchievements(characterId, q).catch((err) => log.error('Erfolge vor dem Neuladen speichern', err));
    await loadAchievements(characterId, q);
  });
}

/**
 * Zustands-Lader anderer Systeme: liefern beim Laden des Charakters Zustandswerte aus ihrer eigenen Datenbasis
 * (z. B. IslaPic: erhaltene Likes und Follower). So zählt auch, was passiert ist, während der Spieler offline war.
 */
type StateLoader = (characterId: number) => Promise<[AchievementStat, number][]>;
const stateLoaders = new Map<string, StateLoader>();
export function addAchievementStateLoader(name: string, fn: StateLoader): void {
  stateLoaders.set(name, fn);
}

async function runStateLoaders(c: Character): Promise<AchievementDef[]> {
  const e = entries.get(c.characterId);
  if (!e) return [];
  const unlocked: AchievementDef[] = [];
  for (const [name, fn] of stateLoaders) {
    try {
      for (const [stat, value] of await fn(c.characterId)) {
        if (Number.isFinite(value)) unlocked.push(...applyStat(e, stat, Math.max(0, Math.trunc(value)), new Date()));
      }
    } catch (err) {
      log.error(`Erfolgs-Zustände „${name}“ für Charakter ${c.characterId} nicht geladen`, err);
    }
  }
  return unlocked;
}

/** Zustandswerte des Charakters (Sozialstufe, Lizenzen, Haus, Ehe) */
export function stateStats(c: Character): [AchievementStat, number][] {
  const licenses = LICENSE_FIELDS.reduce((n, f) => n + (c[f] ? 1 : 0), 0);
  return [
    ['level', Math.max(0, Math.trunc(c.level))],
    ['licenseCar', c.car ? 1 : 0],
    ['licenses', licenses],
    ['house', c.ownHouse > 0 ? 1 : 0],
    ['married', c.marriedCharacterId !== 0 ? 1 : 0],
  ];
}

/** Zustands-Erfolge prüfen (beim Laden, minütlich, nach dem Payday) */
export function checkStateAchievements(c: Character, now = new Date()): void {
  const e = entries.get(c.characterId);
  if (!e || !c.loaded) return;
  const unlocked: AchievementDef[] = [];
  for (const [stat, value] of stateStats(c)) unlocked.push(...applyStat(e, stat, value, now));
  announce(c, unlocked);
}

/** Payday-Hook (eine Zeile in payday.ts): Payday zählen und die Sozialstufe sofort prüfen */
export function trackPayday(c: Character): void {
  trackAchievement(c, 'paydays');
  checkStateAchievements(c);
}

/* ---------- Laden / Speichern ---------- */

export async function loadAchievements(characterId: number, q: Queryable = db()): Promise<Entry> {
  const e = await readEntry(characterId, q);
  entries.set(characterId, e);
  return e;
}

/** Stand aus der DB lesen, ohne ihn als geladen einzutragen */
async function readEntry(characterId: number, q: Queryable): Promise<Entry> {
  const rows = await q.query<{ achievement_id: string; progress: number; unlocked_at: unknown }>(
    'SELECT `achievement_id`, `progress`, `unlocked_at` FROM `character_achievements` WHERE `character_id` = ?',
    [characterId],
  );
  const e = newEntry(characterId);
  for (const r of rows) {
    const def = BY_ID.get(String(r.achievement_id));
    if (!def) continue; // entfernte/umbenannte Definition: Zeile bleibt in der DB unangetastet
    const progress = Math.max(0, Math.min(def.target, Math.trunc(Number(r.progress) || 0)));
    const unlockedAt = parseDbDate(r.unlocked_at);
    e.rows.set(def.id, { progress: unlockedAt ? def.target : progress, unlockedAt, dirty: false });
    const v = unlockedAt ? def.target : progress;
    if (v > (e.stats.get(def.stat) ?? 0)) e.stats.set(def.stat, v);
  }
  return e;
}

/** Geänderte Zeilen eines Charakters in einer Anweisung schreiben */
export async function saveAchievements(characterId: number, q: Queryable = db()): Promise<number> {
  const e = entries.get(characterId);
  if (!e) return 0;
  return writeEntry(e, q);
}

async function writeEntry(e: Entry, q: Queryable): Promise<number> {
  const characterId = e.characterId;
  const changed = [...e.rows.entries()].filter(([, r]) => r.dirty);
  if (!changed.length) return 0;
  for (const [, r] of changed) r.dirty = false;
  try {
    await q.execute(
      `INSERT INTO \`character_achievements\` (\`character_id\`, \`achievement_id\`, \`progress\`, \`unlocked_at\`) VALUES ${changed.map(() => '(?, ?, ?, ?)').join(', ')}
       ON DUPLICATE KEY UPDATE \`progress\` = GREATEST(\`progress\`, VALUES(\`progress\`)), \`unlocked_at\` = COALESCE(\`unlocked_at\`, VALUES(\`unlocked_at\`))`,
      changed.flatMap(([id, r]) => [characterId, id, r.progress, r.unlockedAt ? toDbDateTime(r.unlockedAt) : null]),
    );
  } catch (err) {
    for (const [, r] of changed) r.dirty = true; // beim nächsten Durchlauf erneut versuchen
    throw err;
  }
  return changed.length;
}

/** Alle geänderten Stände schreiben; Einträge ohne geladenen Charakter danach verwerfen */
export async function saveAllAchievements(q: Queryable = db()): Promise<void> {
  const online = new Set([...characters.values()].map((c) => c.characterId));
  for (const id of [...entries.keys()]) {
    try {
      await saveAchievements(id, q);
      if (!online.has(id)) entries.delete(id);
    } catch (err) {
      log.error(`Erfolge von Charakter ${id} nicht gespeichert`, err);
    }
  }
}

/* ---------- Anzeige ---------- */

export interface AchievementView {
  id: string;
  title: string;
  description: string;
  category: AchievementCategory;
  icon: string;
  progress: number;
  target: number;
  unlocked: boolean;
  /** Freischaltdatum dd.MM.yyyy oder '' */
  unlockedAt: string;
  /** Anzeige-Einheit (z. B. 'Std.'), sonst '' – progress/target sind dann bereits umgerechnet */
  unit: string;
}

export function achievementList(c: Character): { unlocked: number; total: number; list: AchievementView[] } {
  const e = entries.get(c.characterId);
  const list = ACHIEVEMENTS.map((a): AchievementView => {
    const r = e?.rows.get(a.id);
    const stat = e?.stats.get(a.stat) ?? 0;
    const unlocked = !!r?.unlockedAt;
    const unit = STAT_UNIT[a.stat];
    const raw = unlocked ? a.target : Math.min(a.target, Math.max(r?.progress ?? 0, stat));
    return {
      id: a.id,
      title: a.title,
      description: a.description,
      category: a.category,
      icon: a.icon,
      progress: unit ? Math.floor(raw / unit.divisor) : raw,
      target: unit ? a.target / unit.divisor : a.target,
      unlocked,
      unlockedAt: r?.unlockedAt ? formatGermanDate(r.unlockedAt) : '',
      unit: unit?.label ?? '',
    };
  });
  return { unlocked: list.filter((x) => x.unlocked).length, total: list.length, list };
}

export interface SeasonView {
  name: string;
  label: string;
  daysLeft: number;
  goals: { id: string; title: string; description: string; icon: string; progress: number; target: number; unlocked: boolean }[];
}

/** Saison-Ziele des Charakters (live, nur Anzeige) oder null ohne laufende Saison/Anbieter */
export async function seasonView(characterId: number): Promise<SeasonView | null> {
  if (!seasonProvider) return null;
  const s = await seasonProvider(characterId);
  if (!s) return null;
  const n = Math.max(0, Math.trunc(s.entries) || 0);
  return {
    name: s.name,
    label: s.label,
    daysLeft: s.daysLeft,
    goals: SEASON_GOALS.map((g) => ({ ...g, progress: Math.min(n, g.target), unlocked: n >= g.target })),
  };
}

/** Daten der Profil-App (Erfolge + Saison-Ziele); Saisonfehler blenden nur den Saisonbereich aus */
export async function achievementData(c: Character): Promise<ReturnType<typeof achievementList> & { season: SeasonView | null }> {
  const season = await seasonView(c.characterId).catch((err: unknown) => {
    log.error(`Saison-Ziele für Charakter ${c.characterId}`, err);
    return null;
  });
  return { ...achievementList(c), season };
}

export interface AchievementBadge {
  unlocked: number;
  total: number;
  /** bis zu 3 zuletzt freigeschaltete Titel, neueste zuerst */
  recent: string[];
}

/**
 * Abzeichen-Feld für fremde Profile (IslaPic): Anzahl freigeschalteter Erfolge und die letzten drei Titel.
 * Geladener Stand (auch noch nicht gespeicherte Freischaltungen) hat Vorrang, sonst ein Lesezugriff auf die DB.
 */
export async function achievementBadge(characterId: number, q: Queryable = db()): Promise<AchievementBadge> {
  const unlocked: { title: string; at: number }[] = [];
  const e = entries.get(characterId);
  if (e) {
    for (const a of ACHIEVEMENTS) {
      const at = e.rows.get(a.id)?.unlockedAt;
      if (at) unlocked.push({ title: a.title, at: at.getTime() });
    }
  } else {
    const rows = await q.query<{ achievement_id: unknown; unlocked_at: unknown }>(
      'SELECT `achievement_id`, `unlocked_at` FROM `character_achievements` WHERE `character_id` = ? AND `unlocked_at` IS NOT NULL',
      [characterId],
    );
    for (const r of rows) {
      const def = BY_ID.get(String(r.achievement_id));
      const at = parseDbDate(r.unlocked_at);
      if (def && at) unlocked.push({ title: def.title, at: at.getTime() });
    }
  }
  unlocked.sort((a, b) => b.at - a.at);
  return { unlocked: unlocked.length, total: ACHIEVEMENTS.length, recent: unlocked.slice(0, 3).map((x) => x.title) };
}

const fmt = (n: number) => n.toLocaleString('de-DE');

/** Kurzübersicht für /erfolge: Anzahl, die letzten Freischaltungen, die nächsten Ziele */
export function achievementSummary(c: Character): string {
  const { unlocked, total, list } = achievementList(c);
  const e = entries.get(c.characterId);
  const recent = ACHIEVEMENTS.filter((a) => e?.rows.get(a.id)?.unlockedAt)
    .sort((a, b) => e!.rows.get(b.id)!.unlockedAt!.getTime() - e!.rows.get(a.id)!.unlockedAt!.getTime())
    .slice(0, 3)
    .map((a) => a.title);
  const next = list
    .filter((x) => !x.unlocked && x.progress > 0)
    .sort((a, b) => b.progress / b.target - a.progress / a.target)
    .slice(0, 3)
    .map((x) => `${x.title} ${fmt(x.progress)}/${fmt(x.target)}${x.unit ? ` ${x.unit}` : ''}`);
  let text = `${unlocked} von ${total} Erfolgen freigeschaltet.`;
  if (recent.length) text += ` Zuletzt: ${recent.join(', ')}.`;
  if (next.length) text += ` Als Nächstes: ${next.join(' · ')}.`;
  return `${text} Alle Erfolge findest du in der Profil-App deines Handys.`;
}

/* ---------- Gangwar (vorhandener Listener, gangwar.ts bleibt unverändert) ---------- */

export function handleShopFightEnd(fight: ShopFight, winnerId: number): void {
  const ids = winnerId === fight.ownerId ? fight.defenders : winnerId === fight.attackerId ? fight.attackers : null;
  if (!ids) return;
  for (const c of characters.values()) {
    // nur Teilnehmer, die noch in der Siegerfraktion sind
    if (ids.has(c.characterId) && c.fractionId === winnerId) trackAchievement(c, 'gangwarWins');
  }
}

/* ---------- Anmeldung ---------- */

/** Anmeldung; `subscribeShopFightEnd` = gangwar.onShopFightEnd (aus main.ts, siehe Kopfkommentar) */
export function registerAchievements(subscribeShopFightEnd?: (fn: (fight: ShopFight, winnerId: number) => void) => void): void {
  hooks.characterLoaded.add('achievements', async (p) => {
    const c = characterOf(p);
    if (!c) return;
    // Gesamtprüfung 13.12.2026: über die Kette des Charakters (wartet auf laufende Offline-Zähler, siehe inCharacterChain)
    await loadAchievementsOnLogin(c.characterId);
    checkStateAchievements(c);
    announce(c, await runStateLoaders(c));
  });
  hooks.playerLeaving.add('achievements', async (p) => {
    const c = characterOf(p);
    if (!c) return;
    checkStateAchievements(c);
    // Gesamtprüfung 13.12.2026: ebenfalls über die Kette – ein Zähler-Ereignis zwischen Speichern und Verwerfen ging sonst
    // verloren. Bei einem Fehler bleibt der Eintrag; der 60-s-Speicherlauf versucht es erneut und verwirft ihn danach.
    const id = c.characterId;
    await inCharacterChain(id, `Erfolge von Charakter ${id} beim Verlassen nicht gespeichert`, async () => {
      await saveAchievements(id);
      entries.delete(id);
    });
  });
  every('achievementsState', STATE_CHECK_MS, () => {
    for (const c of characters.values()) if (c.online) checkStateAchievements(c);
  });
  every('achievementsSave', SAVE_MS, () => saveAllAchievements());
  subscribeShopFightEnd?.(handleShopFightEnd);

  onClient('achievements_request', [], async (p) => {
    const c = characterOf(p);
    if (c) p.triggerEvent('smartphone_setAchievements', JSON.stringify(await achievementData(c)));
  });
  command('/erfolge', ({ p, c }) => notify(p, 'yellow', 'Erfolge', achievementSummary(c), 20));
}

/** Für Tests */
export function resetAchievementsForTests(): void {
  entries.clear();
  offlineChains.clear();
  stateLoaders.clear();
  progressListeners.clear(); // GOALS 14.12.2026
  seasonProvider = null;
}
export function achievementEntryForTests(characterId: number): Entry | undefined {
  return entries.get(characterId);
}
