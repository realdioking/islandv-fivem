import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * DEALERSELL 15.12.2026: Sperre während des Dealer-Verkaufs (player_actionLock). Prüft den Quelltext, weil die
 * Steuerungssperre nur im Spiel wirkt (DisableControlAction je Frame). Ersetzt keinen Ingame-Test.
 */
describe('actionLock', () => {
  it('sperrt Bewegung, Fahrzeug und Laufen mit offenem Telefon/Tablet/Funk', () => {
    const ctl = readFileSync('src/client/modules/controls.ts', 'utf8');
    // mit offenem Fenster kein Laufen (erste Bedingung), sonst Sperrzweig mit Bewegung und Fahrzeugsteuerung
    expect(ctl).toMatch(/walkingWithWindow\(\) \|\| animMenuOpen\(\)\) && !\([^)]*p\.actionLock/);
    expect(ctl).toContain('if (p.working || p.jobfreeze || p.actionLock || p.dead');
    expect(ctl).toContain('if (p.jobfreeze || p.actionLock || p.voiceOff || blockingWindow) {');
  });
  it('nur der Server setzt und löst sie – Fensterschließen (dismiss) nicht', async () => {
    const { localPlayer } = await import('../../src/client/core/player-state');
    expect(localPlayer.actionLock).toBe(false);
    const ui = readFileSync('ui/src/components/windows.js', 'utf8');
    expect(ui).not.toContain('actionLock');
    const state = readFileSync('src/client/core/player-state.ts', 'utf8');
    expect(state).toContain("onEvent('player_actionLock'");
  });
});
