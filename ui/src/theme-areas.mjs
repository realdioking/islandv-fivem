/**
 * UIAREA 16.12.2026 (Betreiberwunsch): Bereiche mit eigener Design-Einstellung (Smartphone, Tablet, Funkgerät, HUD,
 * Benachrichtigungen, Ankündigungen, Item-Icons) (Server ui/theme.ts, /settings → Oberfläche).
 * Ist ein Bereich auf „Neu“, setzt main.js am <body> die Klasse `theme-new-<bereich>`. Alle Styles des Bereichs –
 * generierte (scripts/gen-ui-theme.mjs), handgestaltete und die Blöcke in den Komponenten – hängen nur an dieser Klasse,
 * nicht an `theme-new` (Gesamtdesign). Ohne Bindung (pure Daten), damit auch der Generator (Node) die Liste lesen kann.
 *
 * Zuordnung über den Pfad unter ui/src/components (Ordner enden mit /).
 */
export const THEME_AREAS = {
  phone: ['window/Smartphone.vue', 'window/smartphoneApps/', 'hud/Smartphone.vue', 'hud/PhoneIsland.vue'],
  tablet: ['window/Laptop.vue', 'window/laptopApps/', 'hud/Laptop.vue', 'hud/LaptopApps/'],
  radio: ['window/Funk.vue', 'hud/FunkHud.vue'],
  hud: ['hud/Stats.vue'],
  // UIAREA2 16.12.2026: Benachrichtigungen (notify) und Ankündigungen (announce) ebenfalls einzeln
  notify: ['hud/Notification.vue'],
  announce: ['hud/Announce.vue'],
  // ICONALT 19.12.2026: Item-Icons (Inventar, Läden, Übersichten) – keine Styles, sondern ein anderes Bilder-Set
  // (inventory/item-icon.js: Alt = RageMP-Originale + scripts/gen-item-icons-alt.mjs, Neu = eigenes SVG-Set)
  items: [],
}

/** Stylesheets unter ui/src/style, die nicht über eine Komponente, sondern global eingebunden sind, aber nur einen Bereich betreffen */
export const THEME_AREA_STYLES = {
  'theme/laptop-apps.css': 'tablet',
}

/** Bereich einer Komponente (Pfad relativ zu ui/src/components, mit /) oder null */
export function areaOfComponent(rel) {
  for (const [area, list] of Object.entries(THEME_AREAS)) {
    if (list.some((p) => (p.endsWith('/') ? rel.startsWith(p) : rel === p))) return area
  }
  return null
}
