/** Einheitliches Konsolen-Logging mit Bereich (ersetzt NAPI.Util.ConsoleOutput). */
type Level = 'info' | 'warn' | 'error' | 'debug';
const colors: Record<Level, string> = { info: '^7', warn: '^3', error: '^1', debug: '^5' };
let debugEnabled = false;
export function setDebug(on: boolean): void {
  debugEnabled = on;
}
function write(level: Level, scope: string, msg: string, err?: unknown): void {
  if (level === 'debug' && !debugEnabled) return;
  const line = `${colors[level]}[IslandV:${scope}] ${msg}^7`;
  if (level === 'error') console.error(line, err ?? '');
  else console.log(line);
}
export const createLogger = (scope: string) => ({
  info: (m: string) => write('info', scope, m),
  warn: (m: string) => write('warn', scope, m),
  error: (m: string, e?: unknown) => write('error', scope, m, e),
  debug: (m: string) => write('debug', scope, m),
});
export type Logger = ReturnType<typeof createLogger>;
