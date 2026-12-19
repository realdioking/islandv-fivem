/** Typen für ui/src/theme-areas.mjs (Tests) */
export type ThemeAreaName = 'phone' | 'tablet' | 'radio' | 'hud' | 'notify' | 'announce' | 'items';
export const THEME_AREAS: Record<ThemeAreaName, string[]>;
export const THEME_AREA_STYLES: Record<string, ThemeAreaName>;
export function areaOfComponent(rel: string): ThemeAreaName | null;
