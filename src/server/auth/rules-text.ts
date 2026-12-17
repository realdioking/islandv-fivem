/**
 * Regelwerk des IslandV-Discords (Betreiber 17.12.2026: „ein vernünftiges Regelwerk … grob die gängigsten Discord-Regeln
 * sowie die gängigsten RP-Server-Regeln“). Abschnitt 8 übernimmt die bisherigen Regeln 6.1–6.3 des Betreibers.
 * Der Bot postet die Abschnitte als Embeds (Kästen mit Farbbalken, Betreiber: „schöner darstellen“), mehrere je Nachricht
 * (Discord: höchstens 10 Embeds und 6000 Zeichen je Nachricht); unter der letzten Nachricht steht der Button „Akzeptieren“ (`node dist/discord-bot.js post-rules`). Änderungen hier wirken erst beim nächsten
 * Posten; bereits gepostete Nachrichten bleiben unverändert.
 */
export interface RulesSection {
  /** Überschrift des Embeds */
  title: string;
  /** Inhalt (Discord-Markdown, höchstens 4096 Zeichen) */
  text: string;
}

export const RULES_SECTIONS: readonly RulesSection[] = [
  { title: '📜 Regelwerk – IslandV Roleplay', text: `Willkommen auf IslandV! Damit alle Spaß haben, gelten auf unserem Discord und auf dem Gameserver die folgenden Regeln. Mit dem Klick auf „Akzeptieren“ ganz unten bestätigst du, dass du sie gelesen hast und einhältst. Unwissenheit schützt nicht vor Strafe.` },

  { title: '📋 §1 Allgemeines', text: `**1.1.** Es gelten die Nutzungsbedingungen und Community-Richtlinien von Discord sowie die Regeln von Cfx.re/FiveM.
**1.2.** Das Mindestalter für IslandV beträgt 16 Jahre.
**1.3.** Den Anweisungen des Serverteams ist Folge zu leisten. Wer mit einer Entscheidung nicht einverstanden ist, klärt das sachlich per Ticket – nicht öffentlich im Chat oder ingame.
**1.4.** Lücken im Regelwerk sind kein Freifahrtschein. Im Zweifel gilt der Sinn der Regeln, entschieden wird vom Team.` },

  { title: '💬 §2 Discord & Umgang', text: `**2.1.** Respektvoller Umgang mit allen. Beleidigungen, Provokationen, Mobbing, Drohungen und Diskriminierung jeder Art (Herkunft, Religion, Geschlecht, Sexualität, Behinderung …) sind verboten.
**2.2.** Kein Spam: keine Nachrichtenfluten, keine Caps-Lock-Texte, kein unnötiges Markieren (Pings) von Personen oder Rollen, besonders nicht des Teams.
**2.3.** Keine NSFW-, gewaltverherrlichenden, extremistischen oder illegalen Inhalte – weder in Texten noch in Bildern, Namen, Profilbildern oder Statusmeldungen.
**2.4.** Keine Werbung für andere Server, Projekte oder Produkte ohne Erlaubnis des Teams – auch nicht per Privatnachricht.
**2.5.** Persönliche Daten anderer (Namen, Adressen, Bilder, Chatverläufe) werden nicht ohne Zustimmung veröffentlicht.
**2.6.** Nutze die Channels für ihren Zweck. Support gibt es ausschließlich über Tickets.
**2.7.** In Sprachkanälen: kein Soundboard, keine Stimmverzerrer, kein Schreien oder störende Hintergrundgeräusche.
**2.8.** Sich als Teammitglied auszugeben oder Teammitglieder zu imitieren ist verboten.` },

  { title: '🎭 §3 Grundlagen des Roleplays', text: `**3.1.** Spiele deinen Charakter jederzeit realistisch und glaubwürdig. Dein Charakter hat einen Lebenswert – handle so, als hinge sein Leben davon ab.
**3.2.** **IC/OOC trennen:** Was außerhalb des Spiels (OOC) passiert, hat im Spiel (IC) nichts zu suchen und umgekehrt. OOC-Gespräche ingame nur, wenn es unvermeidbar ist.
**3.3.** **Metagaming** ist verboten: Informationen, die dein Charakter nicht kennt (Discord, Streams, Absprachen außerhalb des Spiels), dürfen ingame nicht genutzt werden.
**3.4.** **Powergaming** ist verboten: Handlungen, die real unmöglich sind oder anderen keine Reaktionsmöglichkeit lassen, sowie das Erzwingen eines Ausgangs.
**3.5.** **Fail-RP** ist verboten: unrealistisches Verhalten, das das Roleplay zerstört (z. B. mit Waffe am Kopf weglaufen, nach Unfall einfach weiterfahren).
**3.6.** Kein **Streamsniping** und keine Nutzung von Livestreams anderer zu deinem Vorteil.
**3.7.** Das Rollenspiel wird nicht unterbrochen oder verlassen, um Konsequenzen zu entgehen. Ausloggen während einer laufenden Situation (**Combatlog**) ist verboten.
**3.8.** Ein Teammitglied darf ein Rollenspiel jederzeit unterbrechen oder beenden. Regelverstöße meldest du danach per Ticket – nicht durch Abbruch des RPs.` },

  { title: '⚔️ §4 Gewalt & Konflikte', text: `**4.1.** **RDM** (Random Deathmatch) ist verboten: Angriffe, Verletzungen oder Tötungen brauchen einen nachvollziehbaren IC-Grund und eine vorherige Interaktion.
**4.2.** **VDM** (Vehicle Deathmatch) ist verboten: Fahrzeuge sind keine Waffen. Absichtliches Überfahren oder Rammen ohne RP-Grund ist untersagt.
**4.3.** Vor einem Angriff muss eine klare, verständliche Ansage erfolgen, auf die reagiert werden kann.
**4.4.** **New-Life-Rule:** Wirst du für tot erklärt, vergisst dein Charakter die Situation, die zu seinem Tod geführt hat. Du kehrst nicht zum Ort des Geschehens zurück und rächst dich nicht.
**4.5.** Bei Überfällen, Geiselnahmen und Entführungen steht das Rollenspiel im Vordergrund – nicht der Gewinn. Geiseln dürfen nicht abgesprochen sein (keine „Fake-Geiseln“) und Forderungen müssen realistisch bleiben.
**4.6.** Krankenhäuser, Spawnpunkte und Behördengebäude sind keine Orte für Überfälle oder Schusswechsel, solange das Rollenspiel dort nicht entstanden ist.
**4.7.** **Cop-Baiting** ist verboten: Staatsfraktionen werden nicht grundlos provoziert, nur um eine Verfolgung oder einen Schusswechsel auszulösen.
**4.8.** Rettungskräfte im Einsatz werden nicht angegriffen, ausgeraubt oder entführt, außer das Rollenspiel hat sich nachvollziehbar dahin entwickelt.` },

  { title: '🏛️ §5 Fraktionen', text: `**5.1.** Fraktionsmitglieder halten sich an die internen Regeln ihrer Fraktion und an dieses Regelwerk. Die Fraktionsleitung ist für ihre Mitglieder mitverantwortlich.
**5.2.** Staatsfraktionen (Polizei, Rettungsdienst, Regierung, Justiz) handeln im Rahmen ihrer Aufgaben. Korruption ist nur in kleinem, glaubwürdigem Rahmen und nach Absprache mit dem Team erlaubt.
**5.3.** Informationen aus einer Fraktion (Funk, Akten, interne Absprachen) dürfen nicht OOC an andere weitergegeben werden.
**5.4.** Fraktionswechsel innerhalb kurzer Zeit, um Wissen mitzunehmen, sind verboten. Zwischen verfeindeten Fraktionen gilt eine Wartezeit, die das Team festlegt.
**5.5.** Gangwars, Gebietskämpfe und Fraktionskriege laufen nach den Vorgaben des Teams und der Spielmechanik. Absprachen zum Nachteil Dritter sind verboten.
**5.6.** Gruppen ohne offizielle Fraktion dürfen keine Fraktion vortäuschen und keine Fraktionsfahrzeuge, -kleidung oder -abzeichen nachahmen.` },

  { title: '🚗 §6 Fahrzeuge & Spielwelt', text: `**6.1.** Fahre realistisch: Sportwagen gehören nicht ins Gelände, nach schweren Unfällen fährt man nicht einfach weiter, und Fahrzeuge werden nicht als Rampe oder Stunt missbraucht.
**6.2.** Fahrzeuge oder Gegenstände werden nicht ohne RP-Grund gestohlen oder zerstört; Fahrzeuge der Staatsfraktionen nur in einer nachvollziehbaren RP-Situation.
**6.3.** Orte, die für den Charakter nicht erreichbar sind (Dächer ohne Zugang, Wände, Bereiche außerhalb der Karte), dürfen nicht genutzt werden.
**6.4.** Deine Namen und Kennzeichen müssen ins Roleplay passen. Keine Namen von Prominenten, keine anstößigen oder sinnlosen Namen.
**6.5.** Wer einen Charakter mit einem schweren Schicksal spielt (Tod, Gefängnis, Verlust), nimmt das als Teil der Geschichte an.` },

  { title: '🛡️ §7 Technik & Fairness', text: `**7.1.** Cheats, Mod-Menüs, Makros, Hacks und jegliche Software, die einen unfairen Vorteil verschafft, sind verboten – das führt zum permanenten Bann.
**7.2.** Bugs und Fehler dürfen nicht ausgenutzt werden. Wer einen findet, meldet ihn per Ticket. Durch Bugs erlangte Vorteile werden entfernt.
**7.3.** Ein funktionierendes Mikrofon in brauchbarer Qualität ist Pflicht. Voice-Changer sind nur erlaubt, wenn das Team zustimmt.
**7.4.** Externe Programme, die dir Informationen verschaffen, die dein Charakter nicht hätte (z. B. Radar-Overlays), sind verboten.
**7.5.** Echtgeldhandel mit Ingame-Geld, Gegenständen, Fahrzeugen, Immobilien oder Accounts ist verboten.
**7.6.** Grafikmods, die dir einen Vorteil verschaffen (z. B. das Entfernen von Bäumen, Nebel oder Dunkelheit), sind verboten.` },

  { title: '⚖️ §8 Accounts & Sanktionen', text: `**8.1.** Doppelaccounts sind verboten.
**8.2.** Das Serverteam kann jederzeit Regeln ergänzen oder anpassen.
**8.3.** Wer gegen die Regeln verstößt, muss mit Verwarnungen, Mutes, Kicks oder permanentem Bann rechnen.
**8.4.** Accounts werden nicht geteilt, verkauft oder verliehen. Du bist für alles verantwortlich, was mit deinem Account passiert.
**8.5.** Ein Bann gilt für die Person, nicht für den Account. Wer einen Bann umgeht, wird dauerhaft ausgeschlossen.
**8.6.** Einspruch gegen eine Strafe ist sachlich per Ticket möglich, möglichst mit Beweisen (z. B. Videoaufnahme).

Klicke auf **Akzeptieren**, um die Regelwerk-Rolle zu bekommen und dir auf dem IslandV-Server einen Account erstellen zu können.` },
];
