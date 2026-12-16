/** Typen für scripts/gen-ui-theme.mjs (Tests) */
export function mapValue(value: string): string | null;
export function themeFor(source: string, cls?: string): string[];
export function injectThemeStyles(text: string, themed: Map<string, string[]>): string;
export function generate(): { files: Map<string, string>; components: Map<string, string>; themed: Map<string, string[]>; rules: number };
/** UIAREA: Body-Klasse des neuen Designs (Gesamtdesign oder Bereich) */
export function themeClass(area: string | null): string;
/** UIAREA: Stylesheet (relativ zu style/) → Bereich oder null */
export function styleAreas(): Map<string, string | null>;
