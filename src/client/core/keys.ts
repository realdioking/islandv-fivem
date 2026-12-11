/**
 * Tastenbelegung (Ersatz für mp.keys.bind). Spieler können die Tasten in den
 * GTA-Einstellungen unter "FiveM" selbst ändern. Standardtasten entsprechen dem Bestand.
 * Taste gedrückt → "+name", losgelassen → "-name".
 */
export function bindKey(name: string, description: string, defaultKey: string, onDown?: () => void, onUp?: () => void, device = 'keyboard'): void {
  RegisterCommand(`+iv_${name}`, () => onDown?.(), false);
  RegisterCommand(`-iv_${name}`, () => onUp?.(), false);
  RegisterKeyMapping(`+iv_${name}`, description, device, defaultKey);
}
