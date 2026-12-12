/**
 * Konfiguration über Convars (server.cfg / secrets.cfg) statt mysql_config.json und Klartext im Code.
 * Geheimnisse (DB-Passwort, Webhooks) stehen ausschließlich in secrets.cfg, die nicht ins Repository gehört.
 */
export interface ServerConfig {
  mysqlUrl: string;
  mysqlLspdUrl: string;
  testServer: boolean;
  debug: boolean;
  /** Discord-Webhooks nach Zweck (ersetzt Objects/Discord.cs-Konstanten). */
  webhooks: Record<'restart' | 'anticheat' | 'events' | 'admin' | 'support' | 'vehicleRequest' | 'gangwar', string>;
}

export function loadConfig(get: (name: string, fallback: string) => string = GetConvar): ServerConfig {
  return {
    mysqlUrl: get('islandv_mysql', ''),
    mysqlLspdUrl: get('islandv_mysql_lspd', ''),
    testServer: get('islandv_testserver', 'false') === 'true',
    debug: get('islandv_debug', 'false') === 'true',
    webhooks: {
      restart: get('islandv_webhook_restart', ''),
      anticheat: get('islandv_webhook_anticheat', ''),
      events: get('islandv_webhook_events', ''),
      admin: get('islandv_webhook_admin', ''),
      support: get('islandv_webhook_support', ''),
      vehicleRequest: get('islandv_webhook_vehicle_request', ''),
      gangwar: get('islandv_webhook_gangwar', ''),
    },
  };
}
