import { createLogger } from './logger';

/**
 * Objects/Discord.cs – Webhook-Aufrufe. Die URLs stehen nicht mehr im Code, sondern in secrets.cfg
 * (islandv_webhook_*). Ohne konfigurierte URL wird nichts gesendet.
 */
const log = createLogger('discord');

export interface DiscordEmbed {
  title: string;
  description: string;
  color: string;
}

export function sendWebhook(url: string, username: string, embed: DiscordEmbed): void {
  if (!url) return;
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, embeds: [embed] }),
  })
    .then((r) => {
      if (!r.ok) log.warn(`Webhook antwortete mit ${r.status}`);
    })
    .catch((e) => log.error('Webhook fehlgeschlagen', e));
}
