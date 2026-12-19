import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CAM_DRAG_WINDOW_NAMES } from '../../src/shared/cam-drag-windows.js';

/**
 * CAMDRAG 19.12.2026: Rechtsklick gedrückt halten auf freier Fläche dreht in Tuning-/Kleidungsfenstern die Kamera.
 * Prüft die Client-Logik (core/nui.ts setCamDrag) mit nachgebildeten Natives. Ob die Kamera ingame wirklich der Maus
 * folgt, ist nur im Spiel prüfbar.
 */
const keepInput: boolean[] = [];
const ticks = new Map<number, () => void>();
const enabled: number[] = [];
const pressed = new Set<number>();
let disabledAll = 0;
let nextTick = 1;
Object.assign(globalThis, {
  onNet: () => undefined,
  on: () => undefined,
  emit: () => undefined,
  emitNet: () => undefined,
  SendNuiMessage: () => undefined,
  RegisterNuiCallback: () => undefined,
  SetNuiFocus: () => undefined,
  SetNuiFocusKeepInput: (v: boolean) => keepInput.push(v),
  DisableAllControlActions: () => disabledAll++,
  EnableControlAction: (_g: number, c: number) => enabled.push(c),
  DisableControlAction: () => undefined,
  IsDisabledControlPressed: (_g: number, c: number) => pressed.has(c),
  IsPauseMenuActive: () => false,
  DisplayRadar: () => undefined,
  setTick: (f: () => void) => {
    const id = nextTick++;
    ticks.set(id, f);
    return id;
  },
  clearTick: (id: number) => ticks.delete(id),
});

let W: typeof import('../../src/client/core/nui');
beforeAll(async () => {
  W = await import('../../src/client/core/nui');
});
beforeEach(() => {
  W.setCamDrag(false);
  W.setCursor(true);
  W.windows.window = 'Tuning';
  keepInput.length = 0;
  enabled.length = 0;
  pressed.clear();
  disabledAll = 0;
});
const runTicks = () => [...ticks.values()].forEach((f) => f());

describe('CAMDRAG Client', () => {
  it('gemeinsame Fensterliste: Tuning und Kleidung, nicht Autohaus/Editor', () => {
    for (const n of ['Tuning', 'ClothShop', 'ClothChange', 'CharacterClothMenu', 'Barber']) expect(CAM_DRAG_WINDOW_NAMES).toContain(n);
    for (const n of ['Vehicleshop', 'CreateChar', 'Inventory', 'Smartphone']) expect(CAM_DRAG_WINDOW_NAMES).not.toContain(n);
  });
  it('Start gibt dem Spiel nur die Blicksteuerung, Ende stellt den Fokus wieder her', () => {
    const before = ticks.size;
    W.setCamDrag(true);
    expect(W.camDragging()).toBe(true);
    expect(keepInput.at(-1)).toBe(true);
    expect(ticks.size).toBe(before + 1);
    runTicks();
    expect(disabledAll).toBe(1);
    expect(enabled).toEqual([1, 2]);
    W.setCamDrag(false);
    expect(W.camDragging()).toBe(false);
    expect(keepInput.at(-1)).toBe(false); // Tuning ist kein Lauf-Fenster
    expect(ticks.size).toBe(before); // kein Dauer-Tick
  });
  it('nur in freigegebenen Fenstern und mit Mauszeiger', () => {
    W.windows.window = 'Inventory';
    W.setCamDrag(true);
    expect(W.camDragging()).toBe(false);
    W.windows.window = 'ClothShop';
    W.setCursor(false);
    W.setCamDrag(true);
    expect(W.camDragging()).toBe(false);
  });
  it('Fenster geschlossen oder rechte Maustaste losgelassen (Rückfall) → Ende', () => {
    W.setCamDrag(true);
    W.windows.window = '';
    runTicks();
    expect(W.camDragging()).toBe(false);
    W.windows.window = 'Tuning';
    W.setCamDrag(true);
    runTicks(); // Taste noch nie gesehen → läuft weiter (Ende kommt von der Oberfläche)
    expect(W.camDragging()).toBe(true);
    pressed.add(25);
    runTicks();
    pressed.clear();
    runTicks();
    expect(W.camDragging()).toBe(false);
  });
  it('UI meldet Beginn/Ende nur bei Rechtsklick auf freier Fläche', () => {
    const vue = readFileSync('ui/src/components/window/Window.vue', 'utf8');
    expect(vue).toContain('import { CAM_DRAG_WINDOW_NAMES } from "../../../../src/shared/cam-drag-windows.js"');
    expect(vue).toMatch(/event\.button !== 2 \|\| !CAM_DRAG_WINDOW_NAMES\.includes\(this\.window\) \|\| hitsWindow\(event\.target\)/);
    expect(vue).toContain('mp.trigger("ui_camDrag", true)');
    expect(vue).toContain('mp.trigger("ui_camDrag", false)');
    expect(vue).toContain('window.addEventListener("blur", this.stopCamDrag)');
  });
});
