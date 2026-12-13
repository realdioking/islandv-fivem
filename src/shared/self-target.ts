/**
 * 13.12.2026 – Testserver „Aktionen an sich selbst“ (Server: core/self-target.ts).
 * Global-State-Bag-Schlüssel, über den der Server den Schalter an die Clients verteilt. Nur der Server schreibt
 * GlobalState; der Client nutzt ihn ausschließlich für die Bedienung (X-Menü auf sich selbst).
 */
export const SELF_TARGET_STATE_KEY = 'ivSelfTarget';
