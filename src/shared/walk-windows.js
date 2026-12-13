/* eslint-disable */
/**
 * Fenster, mit denen man weiterlaufen kann (Betreiberwunsch 12.12.2026): Handy, Tablet, Funk, Animationen, Kleidung an/aus.
 * Gemeinsame Quelle (13.12.2026) für Client (core/nui.ts: Tastatur im Spiel, Laufsperre) und UI (window/Window.vue: kein
 * player_freeze beim Öffnen). Bewusst reines JavaScript, damit der Vue-2-Build (Babel, ohne TypeScript) sie importieren kann
 * – wie shared/laptop-permissions.js; Typen in walk-windows.d.ts.
 */
export const WALK_WINDOW_NAMES = Object.freeze(['Smartphone', 'Laptop', 'Funk', 'Animation', 'CharacterClothMenu']);
