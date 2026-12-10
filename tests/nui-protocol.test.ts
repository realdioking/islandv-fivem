import { describe, expect, it, vi } from 'vitest';
import { dispatchNuiMessage } from '../src/shared/nui-protocol';

describe('NUI-Protokoll (Ersatz für browser.execute)', () => {
  it('ruft Methoden im Komponentenregister auf', () => {
    const show = vi.fn();
    const ok = dispatchNuiMessage({ type: 'call', target: 'Windows', method: 'show', args: ['Login'] }, { Windows: { show } }, {}, () => {});
    expect(ok).toBe(true);
    expect(show).toHaveBeenCalledWith('Login');
  });
  it('fällt auf globale Objekte zurück (fuelStation, license, eject)', () => {
    const setData = vi.fn();
    dispatchNuiMessage({ type: 'call', target: 'fuelStation', method: 'setData', args: [1] }, {}, { fuelStation: { setData } }, () => {});
    expect(setData).toHaveBeenCalledWith(1);
  });
  it('ignoriert optionale Aufrufe auf nicht vorhandene Komponenten ohne Fehler', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(dispatchNuiMessage({ type: 'call', target: 'FIB', method: 'x', args: [], optional: true }, {}, {}, () => {})).toBe(false);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
  it('bindet this an die Komponente', () => {
    const comp = { value: 1, get(this: { value: number }) { return this.value; } };
    const spy = vi.spyOn(comp, 'get');
    dispatchNuiMessage({ type: 'call', target: 'C', method: 'get', args: [] }, { C: comp }, {}, () => {});
    expect(spy.mock.contexts[0]).toBe(comp);
  });
  it('setzt die Sichtbarkeit', () => {
    const set = vi.fn();
    dispatchNuiMessage({ type: 'visibility', visible: false }, {}, {}, set);
    expect(set).toHaveBeenCalledWith(false);
  });
});
