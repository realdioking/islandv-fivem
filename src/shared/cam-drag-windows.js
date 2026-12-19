/* eslint-disable */
/**
 * CAMDRAG 19.12.2026 (Betreiber: „im tuning menü oder auch im kleidungsmenü mit rechtsklick gedrückt halten und maus
 * bewegen außerhalb der ui seine kamera bewegen“): Fenster, in denen rechte Maustaste gedrückt halten auf freier Fläche
 * (nicht auf dem Fenster) die Spielkamera dreht. Gemeinsame Quelle für Client (core/nui.ts) und UI (window/Window.vue)
 * wie shared/walk-windows.js; Typen in cam-drag-windows.d.ts.
 * Tuning samt Lackierung, Neon, Scheinwerferfarbe, Kennzeichen; Kleidung (Laden, Umziehen, Kleidung an/aus), Friseur,
 * Tattoostudio. Nicht: Autohaus und Charakter-Editor (eigene Skript-Kamera).
 */
export const CAM_DRAG_WINDOW_NAMES = Object.freeze([
  'Tuning', 'Carpainting', 'NeonWindow', 'ColoredHeadlights', 'Carplates',
  'ClothShop', 'ClothChange', 'CharacterClothMenu', 'Barber', 'Tattoostudio',
]);
