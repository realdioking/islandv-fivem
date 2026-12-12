/**
 * Tastenbelegung (Ersatz für mp.keys.bind). Spieler können die Tasten in den
 * GTA-Einstellungen unter "FiveM" selbst ändern. Standardtasten entsprechen dem Bestand.
 * Taste gedrückt → "+name", losgelassen → "-name".
 */
/**
 * Im GTA-Pausenmenü (ESC: Karte, Einstellungen) wirkt keine IslandV-Taste – sonst schalteten z. B. die Pfeiltasten
 * beim Blättern im Menü den Funk um (Ingame-Meldung 12.12.2026). Loslassen läuft weiter, damit gehaltene Tasten
 * (Funk-PTT) sauber enden, wenn das Menü währenddessen geöffnet wurde.
 */
export function bindKey(name: string, description: string, defaultKey: string, onDown?: () => void, onUp?: () => void, device = 'keyboard'): void {
  RegisterCommand(`+iv_${name}`, () => {
    if (IsPauseMenuActive()) return;
    onDown?.();
  }, false);
  RegisterCommand(`-iv_${name}`, () => onUp?.(), false);
  RegisterKeyMapping(`+iv_${name}`, description, device, defaultKey);
}
