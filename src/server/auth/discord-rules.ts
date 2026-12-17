import { createLogger } from '../core/logger';
import { defineSetting } from '../core/server-settings';
import { discordAuthConfig, discordCheckConfigured } from './discord-guild';
import { loadRulesConfig, postRulesButton, rulesConfigured, rulesLink, type RulesConfig } from './discord-bot-core';

export * from './discord-bot-core';

/**
 * RULESROLE (Betreiber 17.12.2026): Regelwerk-Rolle im Spielserver. Nur mit dieser Rolle lässt sich ein IslandV-Account
 * erstellen (login.ts createAndEnter). Die Rolle vergibt der eigenständige Bot-Prozess auf dem VPS, wenn im Discord auf
 * „Akzeptieren“ geklickt wird (src/server/discord-bot/main.ts, Kern in discord-bot-core.ts). Der Spielserver selbst hält
 * keine Gateway-Verbindung mehr (Betreiber 17.12.2026: „Der Button soll immer funktionieren“ – im FXServer war der Bot bei
 * jedem Neustart offline).
 *
 * Konfiguration (Convars, keine Geheimnisse – Standard sind die IDs des IslandV-Discords):
 *   islandv_discord_rules_channel   Channel des Regelwerks (dorthin postet der Button)
 *   islandv_discord_rules_message   Regelwerk-Nachricht (nur für den Link in der Abweisungsmeldung)
 *   islandv_discord_rules_role      Rolle, die vergeben und bei der Account-Erstellung verlangt wird
 * Der Bot-Prozess liest dieselben Convars aus server.cfg/secrets.cfg.
 */
const log = createLogger('auth:rules');

export const rulesRoleRequired = defineSetting({
  key: 'auth.rulesRoleRequired',
  label: 'Account-Erstellung nur mit Regelwerk-Rolle (Discord)',
  category: 'Server',
  type: 'bool',
  default: true,
  hint: 'Die Rolle vergibt der Discord-Bot (eigener Dienst auf dem VPS), wenn im Discord unter dem Regelwerk auf „Akzeptieren“ geklickt wird.',
});

let rulesCfg: RulesConfig | null = null;
export function rulesConfig(): RulesConfig {
  rulesCfg ??= loadRulesConfig(GetConvar);
  return rulesCfg;
}
/** Für Tests: eigene Konfiguration (null = beim nächsten Zugriff neu aus Convars) */
export function setRulesConfig(cfg: RulesConfig | null): void {
  rulesCfg = cfg;
}

/**
 * Konsolenbefehl `islandv_regelwerk_button` (nur Server-Konsole/txAdmin, source 0): postet die Button-Nachricht in
 * den Regelwerk-Channel. Gleichwertig auf dem VPS: `node …/dist/discord-bot.js post-button`. Einmal ausführen; erneut
 * nur, wenn die Nachricht gelöscht wurde (sonst stehen zwei Buttons da – beide funktionieren).
 */
export function registerRulesButtonCommand(): void {
  RegisterCommand(
    'islandv_regelwerk_button',
    (src: number) => {
      if (Number(src) !== 0) return;
      const auth = discordAuthConfig();
      const rules = rulesConfig();
      if (!discordCheckConfigured(auth) || !rulesConfigured(rules)) {
        log.warn('Regelwerk-Button: Bot oder Regelwerk-IDs nicht eingerichtet – nichts gepostet');
        return;
      }
      postRulesButton(auth, rules)
        .then((r) =>
          r.ok
            ? log.info(`Regelwerk-Button gepostet: ${rulesLink(auth.guildId, { ...rules, messageId: r.messageId })}`)
            : log.warn(`Regelwerk-Button nicht gepostet: ${r.detail}`),
        )
        .catch((e: unknown) => log.error('Regelwerk-Button nicht gepostet', e));
    },
    true,
  );
}
