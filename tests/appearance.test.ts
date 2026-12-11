import { describe, expect, it } from 'vitest';
import {
  applyCreatorPayload,
  bankIdFor,
  defaultAppearance,
  FACE_FEATURE_KEYS,
  makeOverlay,
  overlayColorType,
  phoneNumberFor,
  surgeryPrice,
  toCreatorData,
  type CreatorPayload,
} from '../src/shared/appearance';

describe('Aussehen (CharacterSkin)', () => {
  it('Standardwerte wie im CharacterSkin-Konstruktor', () => {
    const a = defaultAppearance(true);
    expect(a.faceFeature).toHaveLength(20);
    expect(Object.keys(a.headOverlay)).toHaveLength(13);
    expect(Object.keys(a.cloth).map(Number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(a.prop).toEqual({ 0: { drawable: -1, texture: -1 }, 1: { drawable: -1, texture: -1 }, 2: { drawable: -1, texture: -1 }, 6: { drawable: -1, texture: -1 }, 7: { drawable: -1, texture: -1 } });
  });

  it('Overlay mit Index 0 hat Deckkraft 0 (createChar_setHeadOverlay)', () => {
    expect(makeOverlay(0, 0.8, 3, 4).opacity).toBe(0);
    expect(makeOverlay(2, 0.8, 3, 4)).toEqual({ index: 2, opacity: 0.8, color: 3, secondaryColor: 4 });
    expect(makeOverlay(2, 5, 0, 0).opacity).toBe(1);
  });

  it('übernimmt Creator-Daten mit Faktor 0,01 (createChar_sendNewData)', () => {
    const payload: CreatorPayload = {
      appearance: { eyeColorSelected: 4, hairListSelected: 12, primaryColor: 5, secondaryColor: 6 },
      face: { noseWidth: 50, neckWidth: -100, browHeight: 20, browDepth: -30 },
      parents: { selectedMother: 21, selectedFather: 3, resemblace: 40, skinTone: 70 },
      marks: { blemishesSelected: 2, blemishesTransparency: 50, sunDamageSelected: 1, sunDamageTransparency: 10, frecklesSelected: 3, frecklesTransparency: 100 },
      makeup: { makeupSelected: 4, makeupTransparency: 60, makeupPrimary: 7, makeupSecondary: 8, lipstickSelected: 1, lipstickTransparency: 90, lipstickPrimary: 9, lipstickSecondary: 10 },
      age: { wrinkleSelected: 5, transparency: 30, primaryColor: 1, secondaryColor: 2 },
    };
    const a = applyCreatorPayload(defaultAppearance(), payload);
    expect(a.faceFeature[0]).toBeCloseTo(0.5);
    expect(a.faceFeature[6]).toBeCloseTo(0.2); // browHeight
    expect(a.faceFeature[7]).toBeCloseTo(-0.3); // browDepth
    expect(a.faceFeature[19]).toBeCloseTo(-1);
    expect(a.headOverlay[0]).toEqual({ index: 2, opacity: 0.5, color: 0, secondaryColor: 0 });
    expect(a.headOverlay[4]).toMatchObject({ index: 4, color: 7, secondaryColor: 8 });
    expect(a.headOverlay[8]!.opacity).toBeCloseTo(0.9);
    expect(a.cloth[2]).toEqual({ drawable: 12, texture: 0 });
    expect(a).toMatchObject({ eyeColor: 4, hairPrimary: 5, hairSecondary: 6, mother: 21, father: 3 });
    expect(a.shape).toBeCloseTo(0.4);
    expect(a.skin).toBeCloseTo(0.7);
  });

  it('verwirft ungültige Werte statt sie zu speichern', () => {
    const base = defaultAppearance();
    base.eyeColor = 3;
    const a = applyCreatorPayload(base, {
      appearance: { eyeColorSelected: 999, hairListSelected: -5, primaryColor: 'x' },
      face: { noseWidth: 1e9, eyeSize: Number.NaN },
      parents: { selectedMother: 400 },
      marks: { blemishesSelected: -1 },
      makeup: {},
      age: {},
    } as unknown as CreatorPayload);
    expect(a.eyeColor).toBe(3);
    expect(a.cloth[2]).toEqual({ drawable: 0, texture: 0 });
    expect(a.faceFeature[0]).toBe(1);
    expect(a.faceFeature[11]).toBe(0);
    expect(a.mother).toBe(0);
    expect(a.headOverlay[0]!.index).toBe(0);
    expect(base.faceFeature[0]).toBe(0); // Eingabe bleibt unverändert
  });

  it('Klinikdaten ergeben beim Zurückspielen dasselbe Aussehen (Bestand verlor Nachkommastellen)', () => {
    const a = defaultAppearance();
    FACE_FEATURE_KEYS.forEach((_k, i) => (a.faceFeature[i] = Math.round((i / 10 - 1) * 100) / 100));
    a.headOverlay[3] = { index: 2, opacity: 0.35, color: 1, secondaryColor: 2 };
    a.headOverlay[8] = { index: 1, opacity: 0.9, color: 9, secondaryColor: 10 };
    a.mother = 21;
    a.father = 3;
    a.shape = 0.4;
    a.skin = 0.65;
    a.cloth[2] = { drawable: 12, texture: 0 };
    // CreateChar.vue: setLoadedData legt facefeatures in this.face ab, change() sendet es als "face".
    const { facefeatures, ...rest } = toCreatorData(a);
    const back = applyCreatorPayload(defaultAppearance(), { ...rest, face: facefeatures } as unknown as CreatorPayload);
    back.faceFeature.forEach((v, i) => expect(v).toBeCloseTo(a.faceFeature[i]!));
    expect(back.headOverlay[3]!.opacity).toBeCloseTo(0.35);
    expect(back.headOverlay[8]).toMatchObject({ index: 1, color: 9, secondaryColor: 10 });
    expect(back.shape).toBeCloseTo(0.4);
    expect(back.skin).toBeCloseTo(0.65);
    expect(back.cloth[2]!.drawable).toBe(12);
  });

  it('Operationspreis nach Level, gedeckelt, Aktionstag 7. März', () => {
    const d = new Date(2026, 5, 1);
    expect(surgeryPrice(1, d)).toBe(2500);
    expect(surgeryPrice(5, d)).toBe(12500);
    expect(surgeryPrice(6, d)).toBe(30000);
    expect(surgeryPrice(10, d)).toBe(50000);
    expect(surgeryPrice(11, d)).toBe(88000);
    expect(surgeryPrice(80, d)).toBe(400000);
    expect(surgeryPrice(80, new Date(2026, 2, 7))).toBe(1);
  });

  it('Bank-ID, Telefonnummer und Overlay-Farbtyp', () => {
    expect(bankIdFor(42)).toBe('LS-100042');
    expect(phoneNumberFor(42)).toBe(557741);
    expect([1, 2, 10].map(overlayColorType)).toEqual([1, 1, 1]);
    expect([4, 5, 8].map(overlayColorType)).toEqual([2, 2, 2]);
    expect(overlayColorType(0)).toBe(0);
  });
});
