/** Typen für scripts/gen-ui-theme.mjs (Tests) */
export function mapValue(value: string): string | null;
export function themeFor(source: string): string[];
export function injectThemeStyles(text: string, themed: Map<string, string[]>): string;
export function generate(): { files: Map<string, string>; components: Map<string, string>; themed: Map<string, string[]>; rules: number };
