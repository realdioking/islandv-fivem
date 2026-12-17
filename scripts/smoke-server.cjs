// Rauchtest: lädt das Server-Bundle mit nachgebildeten FiveM-Globals und prüft, dass der Start
// ohne Datenbank sauber mit einer Fehlermeldung endet (kein Absturz beim Laden).
const handlers = {};
const logs = [];
Object.assign(globalThis, {
  on: (n, f) => { (handlers[n] ||= []).push(f); },
  onNet: (n, f) => { (handlers[n] ||= []).push(f); },
  emitNet: () => {},
  GetConvar: (_n, fb) => fb,
  GetCurrentResourceName: () => 'islandv',
  RegisterCommand: () => {},
  source: 0,
});
const origLog = console.log, origErr = console.error;
console.log = (...a) => logs.push(a.join(' '));
console.error = (...a) => logs.push(a.map(String).join(' '));
require(require('path').resolve('resources/[islandv]/islandv/dist/server.js'));
handlers.onResourceStart.forEach((f) => f('islandv'));
setTimeout(() => {
  console.log = origLog; console.error = origErr;
  console.log(logs.join('\n'));
  const ok = logs.some((l) => l.includes('Start fehlgeschlagen')) && logs.some((l) => l.includes('islandv_mysql'));
  console.log(ok ? 'SMOKE OK' : 'SMOKE FAIL');
  process.exit(ok ? 0 : 1);
}, 300);
