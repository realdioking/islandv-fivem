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
  sendWebhookEmbeds(url, username, [embed]);
}

/** Mehrere Einträge in einer Nachricht (Discord: höchstens 10 Embeds je Nachricht) */
export function sendWebhookEmbeds(url: string, username: string, embeds: readonly DiscordEmbed[]): void {
  if (!url || embeds.length === 0) return;
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // Farbe als Zahl senden (Discord erwartet einen Integer; Bestand übergab Zahlen-Text)
    body: JSON.stringify({ username, embeds: embeds.slice(0, 10).map((e) => ({ ...e, color: Number(e.color) || undefined })) }),
  })
    .then((r) => {
      if (!r.ok) log.warn(`Webhook antwortete mit ${r.status}`);
    })
    .catch((e) => log.error('Webhook fehlgeschlagen', e));
}
