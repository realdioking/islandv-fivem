import { canSetDefcon } from '../fraction/defcon';
import { adminLevel } from '../core/permissions';
import { can } from '../core/rights';
import { Fraction, isGang } from '../../shared/fractions';
import { CHIEFS } from '../admin/commands/fraction-ranks';
import { RIGHT_CHIEF_ASSIGN, RIGHT_SERVICE_NUMBER_CMD } from '../laptop/management-rights';
import { JAIL_RIGHTS } from '../admin/commands/jail';
import { FRACTION_ADMIN_RIGHTS } from '../admin/commands/rights';
import { canManageCodenames, codenameUnitOf } from '../fraction/codename';
import { POLICE_FRACTIONS } from '../justice/common';
import { isStateAlertRecipient } from '../fraction/state-alerts';
import { CONTRACT_RIGHTS } from '../crime/contracts';
import { OPS_ERROR_RIGHTS } from '../ops/client-errors';
import { OPS_ECONOMY_RIGHTS } from '../ops/economy-report';
import type { CommandMeta } from './registry';
import { memberRight } from '../fraction/member-rights';
import { R_ARMY_TRAINING } from '../fraction/gameplay-rights';

/**
 * CMDS (14.12.2026) – Beschreibung und Zugangsbedingung aller Chat-Befehle an einer Stelle.
 *
 * Warum zentral statt in jeder Moduldatei: Die Befehle sind über ~60 Module verteilt, an denen parallel gearbeitet wird;
 * hier liegt die Liste geschlossen und der Test `tests/command-help.test.ts` erzwingt, dass jeder registrierte Befehl
 * einen Eintrag hat und jede Rechte-Angabe ein angemeldetes Recht ist (Tippfehler würden sonst nur Rang 8 durchlassen).
 * Ausnahme: die Testserver-Baubefehle beschreiben sich selbst in admin/commands/build.ts (dort entstehen sie dynamisch).
 *
 * Regeln für Einträge:
 * - `right`/`allow` geben exakt die ERSTE Hürde des Handlers wieder (oder eine schwächere notwendige Bedingung,
 *   z. B. Fraktion statt Fraktion + Dienst). Der Handler prüft danach weiter; das Register sperrt nur vorher.
 * - `denied` übernimmt die bisherige Ablehnungsmeldung des Handlers wörtlich (sonst wird geschwiegen wie bisher).
 * - Rechte-Schlüssel als Text, wo das Modul sein Rechte-Objekt nicht exportiert (Format `kategorie.name`, siehe core/rights).
 * - Fraktions-/Dienstbefehle werden auch außer Dienst angezeigt (Beschreibung nennt den Dienst); der Handler meldet es.
 */
const NB = 'Du hast keine Berechtigung für diesen Befehl!';
const RR = 'Deine Rechte reichen hierfür nicht aus.';
const FR = 'Dazu fehlt dir das Recht.';
const NP = 'Du hast keine Berechtigung diesen Befehl zu benutzen.';

export const COMMAND_CATALOG: Readonly<Record<string, CommandMeta>> = {
  /* ---------- Allgemein ---------- */
  '/changepw': { group: 'Allgemein', usage: '/changepw <neues Passwort> <wiederholen>', desc: 'Passwort deines Accounts ändern' },
  '/refreshped': { group: 'Allgemein', desc: 'eigenes Ped-Modell neu laden' },
  '/dropmoney': { group: 'Allgemein', usage: '/dropmoney <Betrag>', desc: 'Bargeld verbrennen' },
  '/support': { group: 'Allgemein', usage: '/support <Text>', desc: 'Support-Ticket an das Team senden' },
  '/ticket': { group: 'Allgemein', usage: '/ticket [Nr] [Text]', desc: 'eigene Support-Tickets ansehen bzw. ergänzen' },
  '/ooc': { group: 'Allgemein', usage: '/ooc <Text>', desc: 'OOC-Nachricht an Spieler im Umkreis von 10 m' },
  '/erfolge': { group: 'Allgemein', desc: 'Stand deiner Erfolge' },
  '/tutorial': { group: 'Allgemein', usage: '/tutorial [weiter|skip]', desc: 'Tutorial öffnen, weiterblättern oder überspringen' },
  '/design': { group: 'Allgemein', usage: '/design [neu|alt|standard]', desc: 'Oberflächen-Design anzeigen; wählen nur, wenn in /settings erlaubt' },
  '/note': { group: 'Allgemein', usage: '/note <Text>', desc: 'Notiz (max. 10 Zeichen) am Fahrzeug, verbraucht einen Notizblock' },
  '/jailtime': { group: 'Allgemein', desc: 'restliche Haftzeit anzeigen', allow: (_p, c) => c.inPrison },
  '/kaution': { group: 'Allgemein', desc: 'eigene Kaution bezahlen' },
  '/scheidung': { group: 'Allgemein', usage: '/scheidung <Vorname Nachname|Accountname> [einseitig]', desc: 'Scheidung einreichen' },
  '/kredit': { group: 'Allgemein', usage: '/kredit [tilgen fahrzeug|haus [Betrag] | automatisch an|aus]', desc: 'Kredite ansehen und tilgen' },
  '/lotto': { group: 'Allgemein', desc: 'Infos zur aktuellen Lotto-Ziehung' },
  '/redeem': { group: 'Allgemein', usage: '/redeem <Code>', desc: 'Gutscheincode einlösen' },
  '/gebiete': { group: 'Allgemein', desc: 'Gebietsübersicht der Gangs' },
  '/rob': { group: 'Allgemein', desc: 'Laden in der Nähe überfallen' },
  '/waschen': { group: 'Allgemein', usage: '/waschen [Betrag|abholen]', desc: 'Schwarzgeld waschen bzw. Stand ansehen' },
  '/schmuggel': { group: 'Allgemein', usage: '/schmuggel [start|abbrechen]', desc: 'Schmuggel-Lieferung starten, abbrechen oder Stand ansehen' },
  '/wettbewerb': { group: 'Allgemein', desc: 'Wochenstand der Wettbewerbe' },
  '/kalender': {
    group: 'Allgemein',
    desc: 'nächste Termine und Saison',
    variants: [{ usage: '/kalender löschen <ID>', desc: 'Kalendertermin löschen', right: 'events.calendar' }],
  },
  '/att': { group: 'Allgemein', hidden: true, desc: 'Test-Befehl des Bestands (Objekt an die Hand)' },

  /* ---------- Firma & Jobs ---------- */
  '/firmenverleih': { group: 'Firma & Jobs', desc: 'Firmenfahrzeug-Verleih verwalten (Inhaber/Mitinhaber)' },
  '/taxameter': { group: 'Firma & Jobs', usage: '/taxameter [Sitz] | /taxameter abbrechen', desc: 'Taxameter starten, beenden oder abbrechen (Taxidienst)' },

  /* ---------- Events ---------- */
  '/eventjoin': { group: 'Events', desc: 'beim laufenden Event anmelden' },
  '/eventleave': { group: 'Events', desc: 'vom Event abmelden' },
  '/eventtop': { group: 'Events', desc: 'Rangliste des laufenden Events' },
  '/quitarena': { group: 'Events', desc: 'Paintball-Arena verlassen', allow: (_p, c) => c.inPaintball, denied: 'Du bist in keiner Paintball Arena!' },
  '/saison': { group: 'Events', desc: 'Stand der Saison-Wertung' },
  '/rennen': { group: 'Events', usage: '/rennen [abbrechen]', desc: 'Rennstand anzeigen oder Rennen/Lobby verlassen' },
  '/turnier': {
    group: 'Events',
    desc: 'Stand des Angel-/Jagdturniers',
    variants: [
      { usage: '/turnier start <fisch|anzahl|jagd> <Minuten> [Titel]', desc: 'Turnier starten', right: 'wettbewerbe.tournament' },
      { usage: '/turnier ende | abbrechen', desc: 'Turnier werten oder abbrechen', right: 'wettbewerbe.tournament' },
    ],
  },
  '/ev': { group: 'Events', usage: '/ev create|open|close|tp|back|points|reward|end', right: 'events.manage', desc: 'Admin-Event anlegen und leiten' },
  '/event': { group: 'Events', usage: '/event start|stop|additem|location|zone|result <Name>', right: 'events.event' },
  '/infect': { group: 'Events', usage: '/infect [Vorname Nachname|Accountname]', right: 'events.infect' },
  '/strecke': {
    group: 'Events',
    usage: '/strecke neu|cp|zurück|runden|klasse|fertig|abbrechen|liste|an|aus|löschen …',
    right: ['events.races', 'events.raceTimes'],
    desc: 'Rennstrecken verwalten',
    variants: [{ usage: '/strecke zeit <Zeit-ID> | zeiten <Strecken-ID>', desc: 'Rennzeiten ansehen/ungültig erklären', right: 'events.raceTimes' }],
  },

  /* ---------- Fraktion ---------- */
  // FRAKRECHTE 16.12.2026: gleiche Prüfung wie der Befehl (Recht armyTraining, Vorgabe Rang 10)
  '/gwd': { group: 'Fraktion', desc: 'Army-Ausbildung starten/beenden (Army ab Rang 10 oder mit Einzelrecht)', allow: (_p, c) => c.fractionId === Fraction.ARMY && memberRight(c, R_ARMY_TRAINING) },
  '/defcon': {
    group: 'Fraktion',
    usage: '/defcon <1-5>',
    desc: 'DEFCON-Stufe ausrufen (SAPD, FIB, Regierung, Army ab Rang 10; einstellbar defcon.laptopMinRank)',
    allow: (_p, c) => canSetDefcon(c),
    denied: ['DEFCON', 'Du hast keine Berechtigung, die DEFCON-Stufe zu ändern.'],
  },
  '/dienstnummer': {
    group: 'Fraktion',
    usage: '/dienstnummer [Vorname Nachname|Accountname] <Nummer|none>',
    desc: 'Dienstnummer vergeben (ab Rang 9 oder mit Recht)',
    allow: (_p, c) => c.fractionId >= 1 && c.fractionId <= 10 && memberRight(c, RIGHT_SERVICE_NUMBER_CMD),
    denied: NP,
  },
  '/chief': {
    group: 'Fraktion',
    usage: '/chief [Vorname Nachname|Accountname] | /chief none',
    desc: 'Chief der Sondereinheit ernennen/absetzen (ab Rang 12 oder mit Recht)',
    allow: (_p, c) => memberRight(c, RIGHT_CHIEF_ASSIGN) && CHIEFS[c.fractionId] !== undefined,
    denied: NP,
  },
  '/codename': {
    group: 'Fraktion',
    usage: '/codename [Vorname Nachname|Accountname] <Codename|none>',
    desc: 'Codename der Sondereinheit vergeben',
    allow: (_p, c) => codenameUnitOf(c.fractionId) !== undefined && canManageCodenames(c),
    denied: NP,
  },
  '/leitstelle': { group: 'Fraktion', desc: 'Leitstelle übernehmen/abgeben (im Dienst)', allow: (_p, c) => c.fractionId >= 1 && c.fractionId <= 10, denied: NP },
  // ARMYPAT 14.12.2026: auch SAPD/Army, solange sie die FIB-Tipps erhalten (zu wenig FIB im Dienst, Army mit Streifendienst-Freigabe)
  '/findhint': {
    group: 'Fraktion',
    desc: 'Hinweis auf Drogendealer suchen (FIB im Dienst; bei zu wenig FIB auch SAPD/Army mit Freigabe)',
    allow: (_p, c) => c.fractionId === Fraction.FIB || isStateAlertRecipient('fib', c),
    denied: 'Diesen Befehl dürfen nur Polizeibeamte im Dienst nutzen.',
  },
  '/beschluss': { group: 'Fraktion', desc: 'Fahrzeug mit Durchsuchungsbeschluss öffnen (Polizei im Dienst)', allow: (_p, c) => POLICE_FRACTIONS.includes(c.fractionId), denied: ['Government', 'Du bist dazu nicht berechtigt!'] },
  '/schutzgeld': { group: 'Fraktion', desc: 'Schutzgeld am Laden im eigenen Gebiet kassieren', allow: (_p, c) => isGang(c.fractionId), denied: ['Schutzgeld', 'Nur Gangs kassieren Schutzgeld.'] },
  '/abfangen': { group: 'Fraktion', usage: '/abfangen <Radar-ID>', desc: 'Radarkontakt abfangen (mit Radarsicht)', allow: (_p, c) => c.fractionId > 0, denied: ['Abfangen', 'Abfangen ist nur für Fraktionen möglich.'] },
  '/tuerlog': {
    group: 'Fraktion',
    usage: '/tuerlog [Anzahl] [Fraktions-ID]',
    desc: 'Zugangsprotokoll der Fraktionstüren (Leitung; Team: jede Fraktion)',
    allow: (p, c) => can(p, 'tueren.protokoll') || memberRight(c, 'doorLog'), // FRAKRECHTE 16.12.2026
    denied: ['Türprotokoll', 'Nur die Fraktionsleitung kann das Türprotokoll einsehen.'],
  },

  /* ---------- Team: Admindienst, Chat, Teleport ---------- */
  '/aduty': { group: 'Team', right: 'admindienst.aduty', desc: 'Admindienst an/aus (wie F12)' },
  '/spy': { group: 'Team', right: 'admindienst.aduty', desc: 'unsichtbar als Affe (im Admindienst)' },
  '/t': { group: 'Team', usage: '/t <Text>', right: 'teamchat.t' },
  '/a': { group: 'Team', usage: '/a <Text>', right: 'teamchat.a' },
  '/togglechat': { group: 'Team', right: 'teamchat.togglechat' },
  '/announce': { group: 'Team', usage: '/announce <Text> [Farbe]', right: 'teamchat.announce' },
  '/w': { group: 'Team', usage: '/w <Vorname Nachname|Accountname> <Text>', right: 'teamchat.w' },
  '/showmsg': { group: 'Team', desc: 'Admin-Log im Spiel ein-/ausblenden (nur Rang 7)', allow: (p) => adminLevel(p) === 7 },
  '/ai': { group: 'Team', right: 'teleport.ai' },
  '/back': { group: 'Team', right: 'teleport.back' },
  '/gethere': { group: 'Team', usage: '/gethere <Vorname Nachname|Accountname>', right: 'teleport.gethere', desc: 'Spieler zu sich holen (im Admindienst)' },
  '/goto': { group: 'Team', usage: '/goto <Vorname Nachname|Accountname>', right: 'teleport.goto', desc: 'zu einem Spieler teleportieren (im Admindienst)' },
  '/gotopos': { group: 'Team', usage: '/gotopos <x> <y> <z>', right: 'teleport.gotopos' },
  '/stp': { group: 'Team', usage: '/stp <Vorname Nachname|Accountname>', right: 'teleport.stp', desc: 'Silent Teleport zu einem Spieler (im Admindienst)' },
  '/setdim': { group: 'Team', usage: '/setdim [Vorname Nachname|Accountname] <Dimension>', right: 'teleport.setdim' },
  '/loc': { group: 'Team', usage: '/loc [Text]', right: 'teleport.loc' },
  '/gotohouse': { group: 'Team', usage: '/gotohouse <Haus-ID>', right: 'immobilien.gotohouse' },
  '/gotostorage': { group: 'Team', usage: '/gotostorage <Lager-ID>', right: 'immobilien.gotostorage' },
  '/tphouse': { group: 'Testserver', usage: '/tphouse <Haus-ID>', right: 'immobilien.tphouse', testServerOnly: true },

  /* ---------- Team: Spieler ---------- */
  '/heal': { group: 'Team', usage: '/heal [Vorname Nachname|Accountname]', right: 'spieler.heal' },
  '/healall': { group: 'Team', right: 'spieler.healall' },
  '/armor': { group: 'Team', usage: '/armor [Vorname Nachname|Accountname]', right: 'spieler.armor' },
  '/kill': { group: 'Team', usage: '/kill [Vorname Nachname|Accountname]', right: 'spieler.kill' },
  '/setped': { group: 'Team', usage: '/setped <Hash> [Vorname Nachname|Accountname]', right: 'spieler.setped' },
  '/remped': { group: 'Team', usage: '/remped [Vorname Nachname|Accountname]', right: 'spieler.remped' },
  '/revive': { group: 'Team', usage: '/revive [Vorname Nachname|Accountname]', right: 'spieler.revive' },
  '/reviveall': { group: 'Team', usage: '/reviveall <Vorname> <Nachname>', right: 'spieler.reviveall' },
  '/uncuff': { group: 'Team', usage: '/uncuff [Vorname Nachname|Accountname]', right: 'spieler.uncuff', desc: 'Handschellen eines Spielers lösen (im Admindienst)' },
  '/cc': { group: 'Team', usage: '/cc <Komponente> <Drawable> <Textur>', right: 'spieler.kleidung', desc: 'eigene Kleidung dauerhaft setzen' },
  '/cp': { group: 'Team', usage: '/cp <Prop> <Drawable> <Textur>', right: 'spieler.kleidung', desc: 'eigene Accessoires dauerhaft setzen' },
  '/recreatechar': { group: 'Team', usage: '/recreatechar <Vorname Nachname|Accountname>', right: 'charakter.recreatechar', denied: NB },
  '/restorechar': { group: 'Team', usage: '/restorechar <Vorname Nachname|Accountname>', right: 'charakter.restorechar', denied: NB },
  '/afreeze': { group: 'Team', usage: '/afreeze <Vorname Nachname|Accountname>', right: 'moderation.afreeze' },

  /* ---------- Team: Moderation ---------- */
  '/kick': { group: 'Team', usage: '/kick <Vorname Nachname|Accountname> <Grund>', right: 'moderation.kick' },
  '/ban': { group: 'Team', usage: '/ban <Vorname Nachname|Accountname> <Grund>', right: 'moderation.ban' },
  '/unban': { group: 'Team', usage: '/unban <Vorname Nachname|Accountname>', right: 'moderation.unban' },
  '/warn': { group: 'Team', usage: '/warn <Vorname Nachname|Accountname> <Grund>', right: 'moderation.warn', denied: NB },
  '/warns': { group: 'Team', usage: '/warns <Vorname Nachname|Accountname>', right: 'moderation.warns', denied: NB },
  '/unwarn': { group: 'Team', usage: '/unwarn <ID>', right: 'moderation.unwarn', denied: NB },
  '/tban': { group: 'Team', usage: '/tban <Vorname Nachname|Accountname> <Stunden> <Grund>', right: 'moderation.tban', denied: NB },
  '/ajail': { group: 'Team', usage: '/ajail <Vorname Nachname|Accountname> <Minuten> <Grund>', right: JAIL_RIGHTS.ajail, denied: NB },
  '/uajail': { group: 'Team', usage: '/uajail <Vorname Nachname|Accountname>', right: JAIL_RIGHTS.uajail, denied: NB },
  '/cpjail': { group: 'Team', usage: '/cpjail <Vorname Nachname|Accountname> <Checkpoints> <Grund>', right: JAIL_RIGHTS.cpjail, denied: NB },
  '/ucpjail': { group: 'Team', usage: '/ucpjail <Vorname Nachname|Accountname>', right: JAIL_RIGHTS.ucpjail, denied: NB },
  '/remnews': { group: 'Team', usage: '/remnews <ID>', right: 'welt.remnews' },
  '/acinfo': { group: 'Team', usage: '/acinfo <Vorname Nachname|Accountname>', right: 'anticheat.acinfo', denied: NB },
  '/acnote': { group: 'Team', usage: '/acnote <Vorname Nachname|Accountname> <Text>', right: 'anticheat.acnote', denied: NB },
  '/acpardon': { group: 'Team', usage: '/acpardon <Vorname Nachname|Accountname>', right: 'anticheat.acpardon', denied: NB },
  '/acrelease': { group: 'Team', usage: '/acrelease <Vorname Nachname|Accountname>', right: 'anticheat.acrelease', denied: NB },
  '/acstats': { group: 'Team', usage: '/acstats [Tage]', right: 'anticheat.acstats', denied: NB },
  '/acset': { group: 'Team', usage: '/acset <Schlüssel> <Wert>', right: 'anticheat.acset', denied: NB },
  '/auftrag': { group: 'Team', usage: '/auftrag <ID> [auszahlen|erstatten|entfernen|geprüft] <Grund>', right: CONTRACT_RIGHTS.manage, desc: 'Streitfall am Auftragsbrett entscheiden' },
  '/auftragsmeldungen': { group: 'Team', right: CONTRACT_RIGHTS.manage, desc: 'offene Meldungen zum Auftragsbrett' },

  /* ---------- Team: Rechte und Fraktionen ---------- */
  '/sa': { group: 'Team', usage: '/sa <Vorname Nachname|Accountname> <Level>', right: 'team.setRank', denied: RR },
  '/settv': { group: 'Team', usage: '/settv <Vorname Nachname|Accountname> <0/1>', right: 'team.setTeamVer' },
  '/setfv': { group: 'Team', usage: '/setfv <Vorname Nachname|Accountname> <0/1>', right: 'team.setFrakVer', denied: RR },
  '/rechte': { group: 'Team', desc: 'Rechte-Panel je Adminrang (nur Projektleitung)', allow: (p) => adminLevel(p) >= 8, denied: 'Nur der Projektleiter kann Rechte verwalten!' },
  '/settings': { group: 'Team', right: 'einstellungen.settings', denied: FR },
  '/setfs': { group: 'Team', usage: '/setfs [Vorname Nachname|Accountname] <Tage>', right: FRACTION_ADMIN_RIGHTS.setfs, denied: NB },
  '/remfs': { group: 'Team', usage: '/remfs [Vorname Nachname|Accountname]', right: FRACTION_ADMIN_RIGHTS.remfs, denied: NB, desc: 'Fraktionssperre aufheben' },
  '/dienst': { group: 'Team', usage: '/dienst [Vorname Nachname|Accountname]', right: FRACTION_ADMIN_RIGHTS.duty, denied: NB, desc: 'Dienst für dich oder andere setzen' },
  '/specialdienst': { group: 'Team', usage: '/specialdienst [Vorname Nachname|Accountname]', right: FRACTION_ADMIN_RIGHTS.duty, denied: NB, desc: 'Spezialdienst für dich oder andere setzen' },
  '/sf': { group: 'Team', usage: '/sf [Vorname Nachname|Accountname|Spieler-ID] <Fraktion> <Rang>', right: FRACTION_ADMIN_RIGHTS.setFraction },
  '/unsuspend': { group: 'Team', usage: '/unsuspend [Vorname Nachname|Accountname]', right: FRACTION_ADMIN_RIGHTS.unsuspend, denied: NB },
  '/szenariocap': {
    group: 'Team',
    right: 'szenarien.capInfo',
    denied: NB,
    variants: [{ usage: '/szenariocap reset <Fraktions-ID>', desc: 'Szenario-Bilanz einer Fraktion zurücksetzen', right: 'szenarien.capReset' }],
  },
  '/gebiet': { group: 'Team', usage: '/gebiet setzen <Gebiet-ID> <Fraktions-ID|0>', right: 'gebiete.setOwner', desc: 'Gebietsbesitz setzen' },
  '/heat': { group: 'Team', right: 'heat.view', desc: 'Heat-Werte ansehen' },
  '/radarstation': { group: 'Team', usage: '/radarstation add <Radius> <Name> | list | remove <ID>', right: 'radar.manage' },

  /* ---------- Team: Fahrzeuge ---------- */
  '/aveh': { group: 'Team', right: 'fahrzeuge.aveh' },
  '/veh': { group: 'Team', usage: '/veh <Modell>', right: 'fahrzeuge.veh' },
  '/fixveh': { group: 'Team', right: 'fahrzeuge.fixveh' },
  '/getveh': { group: 'Team', usage: '/getveh <ID>', right: 'fahrzeuge.getveh' },
  '/gotoveh': { group: 'Team', usage: '/gotoveh <ID>', right: 'fahrzeuge.gotoveh' },
  '/mveh': { group: 'Team', usage: '/mveh <Modell>', right: 'fahrzeuge.mveh' },
  '/dvm': { group: 'Team', right: 'fahrzeuge.dvm' },
  '/dv': { group: 'Team', usage: '/dv [ID]', right: 'fahrzeuge.dv' },
  '/dvr': { group: 'Team', usage: '/dvr <Radius>', right: 'fahrzeuge.dvr' },
  '/addvehicle': { group: 'Team', usage: '/addvehicle <Spawnname> <Preis> [Anzeigename]', right: 'fahrzeuge.addvehicle', desc: 'neues Fahrzeugmodell eintragen (prüft das Modell im Spiel, Werte automatisch)' },
  '/addvehicleshop': { group: 'Team', usage: '/addvehicleshop <Spawnname|Fahrzeug-ID> <Autohaus-ID> [Bestand]', right: 'fahrzeuge.addvehicleshop', desc: 'Fahrzeugmodell in ein Autohaus aufnehmen' },
  '/addcloth': { group: 'Team', usage: '/addcloth <m|w|b> <Slot> <Drawable> <Textur|von-bis|alle> <Preis> <Ziel> <Name>', right: 'welt.addcloth', desc: 'Kleidung eintragen (prüft im Spiel) und Laden/Kategorie/Fraktion zuordnen' },
  '/sfv': { group: 'Team', usage: '/sfv <Fraktion> <Garage> <Fahrzeugtyp> <Anzahl> <Primär> <Sekundär>', right: 'fahrzeuge.sfv' },
  '/fraktionsfahrzeuge': { group: 'Team', right: 'fahrzeuge.fvPanel', denied: FR },
  '/refreshveh': { group: 'Team', desc: 'Autohaus-Angebote neu laden (nur Rang 7)', allow: (p) => adminLevel(p) === 7 },
  '/tune': { group: 'Team', right: 'tuning.tune' },
  '/mod': { group: 'Testserver', usage: '/mod <Typ> <Wert>', right: 'fahrzeuge.mod', testServerOnly: true },

  /* ---------- Team: Items, Welt, Server ---------- */
  '/giveitem': { group: 'Team', usage: '/giveitem [Vorname Nachname|Accountname] <ItemID> <Anzahl>', right: 'items.giveitem', denied: RR },
  '/giveall': { group: 'Team', usage: '/giveall <ItemID> <Anzahl>', right: 'items.giveall' },
  '/rocket': { group: 'Team', right: 'items.rocket' },
  '/rocketall': { group: 'Team', right: 'items.rocketall' },
  '/weather': { group: 'Team', usage: '/weather <Wettertyp>', right: 'welt.weather' },
  '/nuke': { group: 'Team', usage: '/nuke [Vorname Nachname|Accountname]', desc: 'Spieler 200 m in die Luft versetzen (nur Rang 7)', allow: (p) => adminLevel(p) === 7 },
  '/restart': { group: 'Team', usage: '/restart <Minuten>', right: 'welt.restart' },
  '/neustartstopp': { group: 'Team', usage: '/neustartstopp', right: 'welt.neustartstopp', desc: 'Automatischen Neustart nach einem Update abbrechen (nur Testserver)' },
  '/voicediag': { group: 'Team', usage: '/voicediag [ID]', right: 'welt.voicediag' },
  '/assetcheck': { group: 'Team', usage: '/assetcheck', right: 'welt.assetcheck', desc: 'prüft, ob alle Fahrzeugmodelle und Kleidungsstücke der Datenbank im Spiel vorhanden sind (eigene Packs aus [assets])' },
  '/mapdiag': { group: 'Team', usage: '/mapdiag [ipl <Name> an|aus | weston an|aus | mansions an|aus | pdm [an|aus]]', right: 'welt.mapdiag' },
  '/remobj': { group: 'Team', right: 'welt.remobj' },
  '/checkweed': { group: 'Team', right: 'drogen.checkweed' },
  '/remweed': { group: 'Team', right: 'drogen.remweed' },
  '/sethousegarage': { group: 'Team', usage: '/sethousegarage <Haus-ID>', right: 'immobilien.sethousegarage' },
  '/sethousegarageamount': { group: 'Team', usage: '/sethousegarageamount <Haus-ID> <Anzahl>', right: 'immobilien.sethousegarageamount' },
  '/boomboxsender': { group: 'Team', usage: '/boomboxsender list|add|remove …', right: 'boombox.senders' },
  '/fixdb': { group: 'Team', usage: '/fixdb <Tabelle> <Feld> <Schlüssel>', right: 'server.fixdb' },
  '/monitor': { group: 'Team', right: 'server.monitor', desc: 'Server-Kennzahlen' },
  '/fehler': { group: 'Team', usage: '/fehler [Stunden] | /fehler info <Kennung>', right: OPS_ERROR_RIGHTS.clientErrors },
  '/wirtschaft': { group: 'Team', usage: '/wirtschaft [neu]', right: OPS_ECONOMY_RIGHTS.economyReport },
  '/givepayday': { group: 'Team', right: 'wirtschaft.givepayday' },
  '/hypotheken': { group: 'Team', usage: '/hypotheken [Kredit-ID]', right: 'kredite.hypotheken' },
  '/hypothekverlaengern': { group: 'Team', usage: '/hypothekverlaengern <Kredit-ID> <Tage> <Grund>', right: 'kredite.hypothekverlaengern' },
  '/hehleradmin': { group: 'Team', usage: '/hehleradmin punkt add <Name> | …', right: 'fence.manage' },
  '/adminwaffe': { group: 'Team', usage: '/adminwaffe <Waffe> <Munition> [Vorname Nachname | Accountname | alle]', right: 'adminweapon.give' }, // WAFFEN2 19.12.2026
  '/adminwaffeweg': { group: 'Team', usage: '/adminwaffeweg <Waffe | alle> [Vorname Nachname | Accountname | alle]', right: 'adminweapon.take' }, // WAFFEN2 19.12.2026
  '/schrank': { group: 'Team', usage: '/schrank add <Fraktion> <ItemID> <Rang> <Preis> <alle|gtf|medic> <ja|nein> | bearbeiten <ID> <Rang> <Preis> | haken <ID> <ja|nein> | remove <ID>', right: 'fraction.lockerManage' }, // WAFFEN2 19.12.2026
  '/waffenicons': { group: 'Team', usage: '/waffenicons', right: 'weapons.iconCheck' }, // WAFFEN2 19.12.2026
  '/chiphaendler': { group: 'Team', usage: '/chiphaendler punkt add <Name> | punkt remove <ID> | punkt list', right: 'chiptuning.manage' }, // CHIPTUNE 19.12.2026
  '/adminrang': {
    group: 'Team',
    usage: '/adminrang liste | anlegen <Stufe 1–7> <Farbe> <Name> | umbenennen <ID> <Name> | farbe <ID> <Farbe> | archivieren|wiederherstellen <ID>',
    right: 'admin.ranks',
    desc: 'Adminränge verwalten (auch /settings → Adminränge); vergeben mit /sa <Name> <Rang-ID>',
  },
  '/fraktionadmin': {
    group: 'Team',
    usage: '/fraktionadmin liste | anlegen <staat|gang|waffengang> <Farbe> <Name> | umbenennen <ID> <Name> | farbe <ID> <Farbe>',
    right: 'fraction.manage',
    desc: 'Fraktionen anlegen und bearbeiten (auch /settings → Fraktionen)',
    variants: [{ usage: '/fraktionadmin archivieren|wiederherstellen <ID>', desc: 'Fraktion stilllegen (Mitglieder raus, Daten bleiben) oder wiederherstellen', right: 'fraction.archive' }],
  },
  '/waschadmin': { group: 'Team', usage: '/waschadmin firma|punkt …', right: 'laundering.manage' },
  '/absturzadmin': { group: 'Team', usage: '/absturzadmin ort add|remove|list | start maz|heli | plan | kiste', right: 'crash.manage' },
  '/aufzug': { group: 'Team', usage: '/aufzug nah | koppeln <ID> <ID> … | loesen <ID> | name <Stockwerk> | liste', right: 'places.elevator' },
  '/jumppoint': { group: 'Team', usage: '/jumppoint nah | fahrzeug <ID> an|aus | richtung <ID> [aus] | aufbrechen <ID> dietrich|schweissbrenner|aus [Sekunden] | liste', right: 'places.jumppoint', desc: 'Jumppoints für Fahrzeuge freigeben, Aufbrechen einstellen' },
  '/asservatenadmin': { group: 'Team', usage: '/asservatenadmin punkt <sapd|fib|army|humane> | list | bestand', right: 'evidence.manage' },
  '/schmuggeladmin': { group: 'Team', usage: '/schmuggeladmin route|zone …', right: 'smuggling.manage' },
  '/balance': { group: 'Team', right: 'balance.open', denied: NB },
  '/balanceundo': { group: 'Team', right: ['balance.weapons', 'balance.vehicles'], denied: NB, desc: 'letzte Balancing-Änderung zurücknehmen' },
  '/checkliste': { group: 'Testserver', desc: 'Testcheckliste öffnen', testServerOnly: true, denied: ['Testcheckliste', 'Nur auf dem Testserver verfügbar.'] },
};
