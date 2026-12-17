/**
 * REGELWERK2 18.12.2026 (Betreiber: „Auf der Regelwerk-Seite sollen die Regeln kategorisiert werden: Ingame-Regelwerk,
 * Discord-Regelwerk, Allgemeines Regelwerk, Fraktions-Regelwerk – die gängigsten Regeln, um den Feinschliff kümmern wir
 * uns später“).
 *
 * Grundlage sind die Abschnitte aus auth/rules-text.ts (§1–§8), ergänzt um gängige Regeln deutscher GTA-RP-Server, mit
 * eigenen Formulierungen. Das ist das Regelwerk der Website. Die Discord-Nachricht (auth/rules-text.ts) bleibt vorerst
 * unverändert. Sobald die Website öffentlich erreichbar ist, zeigt sie nur noch einen Link hierher und den Knopf
 * „Akzeptieren“ (Betreiber).
 * Formatierung: **fett**, Zeilen = einzelne Regeln. Nummern entstehen aus der Reihenfolge (z. B. I-2.3).
 */
export interface RuleSection {
  title: string;
  rules: readonly string[];
}
export interface RuleCategory {
  id: string;
  /** Kürzel für die Nummerierung (A, D, I, F) */
  short: string;
  title: string;
  intro: string;
  sections: readonly RuleSection[];
}

export const RULEBOOK: readonly RuleCategory[] = [
  {
    id: 'allgemein',
    short: 'A',
    title: 'Allgemeines Regelwerk',
    intro: 'Gilt überall: im Discord, auf dem Gameserver, im Forum und auf der Website.',
    sections: [
      {
        title: 'Grundsätze',
        rules: [
          'Es gelten die Nutzungsbedingungen und Community-Richtlinien von Discord sowie die Regeln von Cfx.re/FiveM und Rockstar Games.',
          'Das Mindestalter für IslandV beträgt **16 Jahre**.',
          'Den Anweisungen des Serverteams ist Folge zu leisten. Wer mit einer Entscheidung nicht einverstanden ist, klärt das sachlich per Ticket – nicht öffentlich.',
          'Lücken im Regelwerk sind kein Freifahrtschein. Im Zweifel gilt der Sinn der Regeln, entschieden wird vom Team.',
          'Das Serverteam kann das Regelwerk jederzeit ergänzen oder anpassen. Änderungen werden angekündigt; Unwissenheit schützt nicht vor Strafe.',
        ],
      },
      {
        title: 'Accounts',
        rules: [
          'Jede Person darf **nur einen Account** besitzen. Doppel- und Zweitaccounts sind verboten.',
          'Accounts werden nicht geteilt, verkauft oder verliehen. Du bist für alles verantwortlich, was mit deinem Account passiert.',
          'Dein Discord-Konto ist mit deinem IslandV-Account verknüpft. Ein Wechsel des Discord-Kontos geht nur über ein Ticket.',
          'Echtgeldhandel mit Ingame-Geld, Gegenständen, Fahrzeugen, Immobilien oder Accounts ist verboten.',
        ],
      },
      {
        title: 'Strafen und Einspruch',
        rules: [
          'Bei Verstößen sind Verwarnungen, Mutes, Admin-Knast, Kicks, Zeitbanns und permanente Banns möglich. Die Höhe richtet sich nach Schwere und Wiederholung.',
          'Ein Bann gilt für die Person, nicht nur für den Account. Wer einen Bann umgeht, wird dauerhaft ausgeschlossen.',
          'Einspruch gegen eine Strafe ist sachlich per Ticket möglich, möglichst mit Beweisen (z. B. Videoaufnahme). Clips werden nicht öffentlich gepostet, um andere vorzuführen.',
          'Falschmeldungen und bewusst falsche Angaben gegenüber dem Team werden selbst bestraft.',
        ],
      },
    ],
  },
  {
    id: 'discord',
    short: 'D',
    title: 'Discord-Regelwerk',
    intro: 'Für unseren Discord-Server, alle Text- und Sprachkanäle und Privatnachrichten an Mitglieder.',
    sections: [
      {
        title: 'Umgang',
        rules: [
          'Respektvoller Umgang mit allen. Beleidigungen, Provokationen, Mobbing, Drohungen und Diskriminierung jeder Art (Herkunft, Religion, Geschlecht, Sexualität, Behinderung …) sind verboten.',
          'Sich als Teammitglied auszugeben oder Teammitglieder zu imitieren ist verboten.',
          'Persönliche Daten anderer (Namen, Adressen, Bilder, Chatverläufe) werden nicht ohne Zustimmung veröffentlicht.',
        ],
      },
      {
        title: 'Inhalte und Kanäle',
        rules: [
          'Kein Spam: keine Nachrichtenfluten, keine Caps-Lock-Texte, kein unnötiges Markieren von Personen oder Rollen, besonders nicht des Teams.',
          'Keine NSFW-, gewaltverherrlichenden, extremistischen oder illegalen Inhalte – weder in Texten noch in Bildern, Namen, Profilbildern oder Statusmeldungen.',
          'Keine Werbung für andere Server, Projekte oder Produkte ohne Erlaubnis des Teams – auch nicht per Privatnachricht.',
          'Nutze die Kanäle für ihren Zweck. Support gibt es ausschließlich über Tickets.',
          'Dein Discord-Name soll erkennen lassen, wer du bist. Anstößige oder irreführende Namen und Profilbilder werden geändert oder entfernt.',
        ],
      },
      {
        title: 'Sprachkanäle',
        rules: [
          'Kein Soundboard, keine Stimmverzerrer, kein Schreien und keine störenden Hintergrundgeräusche.',
          'Aufnahmen von Gesprächen nur, wenn alle Anwesenden zustimmen.',
          'Im Support-Wartebereich wartest du, bis ein Teammitglied dich holt. Teammitglieder werden nicht privat angeschrieben, um Wartezeiten zu umgehen.',
        ],
      },
    ],
  },
  {
    id: 'ingame',
    short: 'I',
    title: 'Ingame-Regelwerk',
    intro: 'Für den Gameserver. Roleplay steht im Mittelpunkt – spiele so, dass alle Beteiligten Spaß an der Geschichte haben.',
    sections: [
      {
        title: 'Grundlagen des Roleplays',
        rules: [
          'Spiele deinen Charakter jederzeit realistisch und glaubwürdig. Dein Charakter hat einen Lebenswert – handle so, als hinge sein Leben davon ab.',
          '**IC/OOC trennen:** Was außerhalb des Spiels (OOC) passiert, hat im Spiel (IC) nichts zu suchen und umgekehrt. OOC-Gespräche ingame nur, wenn es unvermeidbar ist.',
          '**Metagaming** ist verboten: Informationen, die dein Charakter nicht kennt (Discord, Streams, Absprachen außerhalb des Spiels), dürfen ingame nicht genutzt werden.',
          '**Powergaming** ist verboten: Handlungen, die real unmöglich sind oder anderen keine Reaktionsmöglichkeit lassen, sowie das Erzwingen eines Ausgangs.',
          '**Fail-RP** ist verboten: unrealistisches Verhalten, das das Roleplay zerstört (z. B. mit Waffe am Kopf weglaufen, nach einem Unfall einfach weiterfahren).',
          'Kein **Streamsniping** und keine Nutzung von Livestreams anderer zu deinem Vorteil.',
          'Das Rollenspiel wird nicht verlassen, um Konsequenzen zu entgehen. Ausloggen während einer laufenden Situation (**Combatlog**) ist verboten.',
          'Ein Teammitglied darf ein Rollenspiel jederzeit unterbrechen oder beenden. Regelverstöße meldest du danach per Ticket – nicht durch Abbruch des RPs.',
        ],
      },
      {
        title: 'Charakter',
        rules: [
          'Vor- und Nachname müssen ins Roleplay passen. Keine Namen von Prominenten, keine anstößigen oder sinnlosen Namen.',
          'Dein Charakter ist mindestens 18 Jahre alt.',
          'Ein schweres Schicksal (Tod, Gefängnis, Verlust) nimmst du als Teil der Geschichte an.',
          'Der **Charaktertod** (CK) geschieht nur mit Zustimmung des Spielers oder nach Freigabe durch das Team.',
        ],
      },
      {
        title: 'Gewalt und Konflikte',
        rules: [
          '**RDM** (Random Deathmatch) ist verboten: Angriffe, Verletzungen oder Tötungen brauchen einen nachvollziehbaren IC-Grund und eine vorherige Interaktion.',
          '**VDM** (Vehicle Deathmatch) ist verboten: Fahrzeuge sind keine Waffen. Absichtliches Überfahren oder Rammen ohne RP-Grund ist untersagt.',
          'Vor einem Angriff muss eine klare, verständliche Ansage erfolgen, auf die reagiert werden kann.',
          '**New-Life-Rule:** Wirst du für tot erklärt, vergisst dein Charakter die Situation, die zu seinem Tod geführt hat. Du kehrst nicht zum Ort des Geschehens zurück und rächst dich nicht.',
          'Bei Überfällen, Geiselnahmen und Entführungen steht das Rollenspiel im Vordergrund – nicht der Gewinn. Keine abgesprochenen Geiseln, Forderungen bleiben realistisch.',
          'Krankenhäuser, Spawnpunkte und Behördengebäude sind **Safezones**: keine Überfälle oder Schusswechsel, solange das Rollenspiel dort nicht entstanden ist.',
          '**Cop-Baiting** ist verboten: Staatsfraktionen werden nicht grundlos provoziert, nur um eine Verfolgung oder einen Schusswechsel auszulösen.',
          'Rettungskräfte im Einsatz werden nicht angegriffen, ausgeraubt oder entführt, außer das Rollenspiel hat sich nachvollziehbar dahin entwickelt.',
        ],
      },
      {
        title: 'Fahrzeuge und Spielwelt',
        rules: [
          'Fahre realistisch: Sportwagen gehören nicht ins Gelände, nach schweren Unfällen fährt man nicht einfach weiter, Fahrzeuge sind keine Rampen.',
          'Fahrzeuge oder Gegenstände werden nicht ohne RP-Grund gestohlen oder zerstört; Fahrzeuge der Staatsfraktionen nur in einer nachvollziehbaren RP-Situation.',
          'Orte, die für den Charakter nicht erreichbar sind (Dächer ohne Zugang, Wände, Bereiche außerhalb der Karte), dürfen nicht genutzt werden.',
          'Kennzeichen und Fahrzeugnamen müssen ins Roleplay passen.',
        ],
      },
      {
        title: 'Technik und Fairness',
        rules: [
          'Cheats, Mod-Menüs, Makros, Hacks und jegliche Software, die einen unfairen Vorteil verschafft, sind verboten – das führt zum permanenten Bann.',
          'Bugs und Fehler dürfen nicht ausgenutzt werden. Wer einen findet, meldet ihn per Ticket. Durch Bugs erlangte Vorteile werden entfernt.',
          'Ein funktionierendes Mikrofon in brauchbarer Qualität ist Pflicht. Stimmverzerrer nur mit Zustimmung des Teams.',
          'Externe Programme und Grafikmods, die dir einen Vorteil verschaffen (z. B. Radar-Overlays, Entfernen von Bäumen, Nebel oder Dunkelheit), sind verboten.',
        ],
      },
    ],
  },
  {
    id: 'fraktionen',
    short: 'F',
    title: 'Fraktions-Regelwerk',
    intro: 'Für alle Mitglieder staatlicher und nicht staatlicher Fraktionen. Interne Regeln der Fraktionen gelten zusätzlich.',
    sections: [
      {
        title: 'Allgemein',
        rules: [
          'Fraktionsmitglieder halten sich an die internen Regeln ihrer Fraktion und an dieses Regelwerk. Die Fraktionsleitung ist für ihre Mitglieder mitverantwortlich.',
          'Informationen aus einer Fraktion (Funk, Akten, interne Absprachen) dürfen nicht OOC an andere weitergegeben werden.',
          'Fraktionswechsel innerhalb kurzer Zeit, um Wissen mitzunehmen, sind verboten. Zwischen verfeindeten Fraktionen gilt eine Wartezeit, die das Team festlegt.',
          'Fraktionsausrüstung, -fahrzeuge und -gelder dienen nur der Fraktion. Weitergabe an Außenstehende ist verboten.',
          'Gruppen ohne offizielle Fraktion dürfen keine Fraktion vortäuschen und keine Fraktionsfahrzeuge, -kleidung oder -abzeichen nachahmen.',
        ],
      },
      {
        title: 'Staatsfraktionen',
        rules: [
          'Polizei, Rettungsdienst, Regierung, Justiz und Armee handeln im Rahmen ihrer Aufgaben und nach geltendem Ingame-Recht.',
          'Korruption ist nur in kleinem, glaubwürdigem Rahmen und nach Absprache mit dem Team erlaubt.',
          'Dienstfahrzeuge, Dienstwaffen und Dienstkleidung werden nur im Dienst genutzt.',
          'Wer im Dienst ist, ist im Funk erreichbar und reagiert auf Einsätze. Abmeldung aus dem Dienst über das Dienstsystem.',
        ],
      },
      {
        title: 'Gangs und Organisationen',
        rules: [
          'Gangwars, Gebietskämpfe und Fraktionskriege laufen nach den Vorgaben des Teams und der Spielmechanik. Absprachen zum Nachteil Dritter sind verboten.',
          'Angriffe auf andere Gruppen brauchen einen nachvollziehbaren RP-Grund. Kriege werden beim Team angemeldet.',
          'Unbeteiligte Zivilisten werden nicht ohne RP-Grund in Konflikte hineingezogen.',
          'Bündnisse zwischen verfeindeten Gruppen, nur um Spielmechaniken auszunutzen, sind verboten.',
        ],
      },
    ],
  },
];
