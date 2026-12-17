import { defineSetting } from '../core/server-settings';
import { SYNC_SETTING_DEFAULTS } from '../discord-bot/sync-db';

/**
 * DISCORDSYNC 17.12.2026: Einstellungen des Rollen-Abgleichs Spiel → Discord. Angezeigt in /settings → Discord; gelesen
 * vom Bot-Dienst direkt aus `server_setting` (discord-bot/sync-db.ts loadSyncSettings) – Änderungen wirken beim nächsten
 * Abgleich (spätestens nach „Abstand“ Sekunden), ohne Neustart.
 */
export const discordSyncLive = defineSetting({
  key: 'discord.syncLive',
  label: 'Rollen-Abgleich scharf (sonst Probelauf)',
  category: 'Discord',
  type: 'bool',
  default: SYNC_SETTING_DEFAULTS['discord.syncLive'],
  hint: 'Aus: der Bot schreibt nur ins Journal (journalctl -u islandv-discord-bot), was er ändern würde. An: Rollen vergeben/entziehen, Fraktionsbereiche anlegen, kicken, einladen.',
});
export const discordSyncSeconds = defineSetting({
  key: 'discord.syncSeconds',
  label: 'Abgleich: Abstand (Sekunden)',
  category: 'Discord',
  type: 'int',
  default: SYNC_SETTING_DEFAULTS['discord.syncSeconds'],
  min: 15,
  max: 3600,
  hint: 'Wie oft der Bot Spiel und Discord abgleicht. Beitritte in einen Discord werden sofort abgeglichen.',
});
export const discordExemptAdminLevel = defineSetting({
  key: 'discord.exemptAdminLevel',
  label: 'Fraktions-Discord: ohne Fraktion bleiben ab Adminrang',
  category: 'Discord',
  type: 'int',
  default: SYNC_SETTING_DEFAULTS['discord.exemptAdminLevel'],
  min: 1,
  max: 8,
  hint: 'Ab diesem Rang (6 = Superadministrator) und mit Fraktionsverwaltung wird niemand vom Fraktions-Discord gekickt.',
});
export const discordInviteDays = defineSetting({
  key: 'discord.inviteDays',
  label: 'Einladung erneut nach (Tagen)',
  category: 'Discord',
  type: 'int',
  default: SYNC_SETTING_DEFAULTS['discord.inviteDays'],
  min: 1,
  max: 30,
  hint: 'Wer nicht beitritt, bekommt nach so vielen Tagen eine neue Einladung per DM (Link gilt höchstens 7 Tage).',
});
