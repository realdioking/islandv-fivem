/**
 * Abweisungs-/Kick-Texte der Anmeldung (Verbinden in connect.ts, Login/Neuanlage in login.ts) – an einer Stelle,
 * damit Verbinden und Login dieselben Meldungen zeigen.
 */
export const AUTH_TEXT = {
  noLicense: 'Keine Rockstar-Lizenz gefunden. Bitte starte FiveM neu und melde dich bei Rockstar an.',
  discordMissing:
    'Kein Discord-Konto gefunden. Bitte starte die Discord-Desktop-App, verknüpfe Discord in FiveM (Einstellungen → Konten) und verbinde dich danach erneut.',
  licenseMismatch: 'Dieser Account ist mit einer anderen Rockstar-Lizenz verknüpft. Bitte wende dich an den Support.',
  discordMismatch: 'Dieser Account ist mit einem anderen Discord-Konto verknüpft. Bitte wende dich an den Support.',
  discordTaken: 'Dein Discord-Konto ist bereits mit einem anderen IslandV-Account verknüpft. Bitte wende dich an den Support.',
  discordAmbiguous: 'Dein Discord-Konto ist mit mehreren IslandV-Accounts verknüpft. Bitte wende dich an den Support.',
  discordOtherLicense: 'Dein Discord-Konto gehört zu einem Account mit einer anderen Rockstar-Lizenz. Bitte wende dich an den Support.',
  discordUnavailable: 'Discord-Prüfung gerade nicht möglich, bitte später erneut versuchen.',
  creationDisabled: 'Die Account-Erstellung ist gerade nicht möglich (Discord-Prüfung nicht eingerichtet). Bitte wende dich an den Support.',
  licenseTaken: 'Für deine Rockstar-Lizenz gibt es bereits einen Account. Bitte verbinde dich erneut.',
  /** Gesamtprüfung 13.12.2026: unerwarteter Serverfehler während der Anmeldung (statt Hängen bis zur Frist) */
  loginError: 'Bei der Anmeldung ist ein Serverfehler aufgetreten. Bitte verbinde dich erneut – besteht das Problem weiter, wende dich an den Support.',
  nameExhausted: 'Für deinen Discord-Namen wurde kein freier Accountname gefunden. Bitte wende dich an den Support.',
} as const;

export function notMemberText(invite: string, newAccount: boolean): string {
  const head = newAccount
    ? 'Für einen IslandV-Account musst du Mitglied im IslandV-Discord sein.'
    : 'Du musst Mitglied im IslandV-Discord sein, um spielen zu können.';
  return invite ? `${head} Tritt bei: ${invite} – und verbinde dich danach erneut.` : `${head} Tritt dem Discord bei und verbinde dich danach erneut.`;
}

/** RULESROLE 17.12.2026: Account-Erstellung nur mit Regelwerk-Rolle */
export const rulesMissingText = (link: string): string =>
  `Für einen IslandV-Account musst du zuerst unser Regelwerk im Discord annehmen: ${link} – reagiere auf die Nachricht und verbinde dich danach erneut (kann bis zu einer Minute dauern).`;

export const tooYoungText = (days: number): string =>
  `Dein Discord-Konto muss mindestens ${days} ${days === 1 ? 'Tag' : 'Tage'} alt sein, um einen IslandV-Account zu erstellen.`;

export const testServerCreatedText = (name: string): string =>
  `Dein Account „${name}“ wurde angelegt. Der Testserver ist nur für Teammitglieder – bitte im Team freischalten lassen.`;
