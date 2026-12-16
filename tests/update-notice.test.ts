import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BUILDING_STALE_S,
  buildUpdateNotice,
  parseReleaseCommit,
  parseUpdateStatus,
  sameCommit,
} from '../src/shared/update-notice';

/** UPDATEHUD 16.12.2026 – HUD-Hinweis „Update verfügbar / wird installiert / installiert, bitte neustarten“ */
const SHA = '1bcf6248a0e5f0f1d2c3b4a5968778695a4b3c2d';
const file = (state: string, extra = '') => `state=${state}\ncommit=${SHA}\nsince=1000\nstep=Typprüfung und Tests\nsubject=SUFIT: Liste\n${extra}`;

describe('update-notice', () => {
  it('liest die Status-Datei und verwirft kaputte', () => {
    expect(parseUpdateStatus(file('building'))).toEqual({ state: 'building', commit: SHA, since: 1000, step: 'Typprüfung und Tests', subject: 'SUFIT: Liste' });
    expect(parseUpdateStatus('state=building\ncommit=xyz')).toBeNull();
    expect(parseUpdateStatus('state=kaputt\ncommit=' + SHA)).toBeNull();
    expect(parseUpdateStatus('')).toBeNull();
    // Gleichheitszeichen im Commit-Titel bleiben erhalten
    expect(parseUpdateStatus(`state=ready\ncommit=${SHA}\nsubject=a=b`)?.subject).toBe('a=b');
  });

  it('Release-Commit lesen und vergleichen', () => {
    expect(parseReleaseCommit(SHA + '\n')).toBe(SHA);
    expect(parseReleaseCommit(null)).toBe('');
    expect(parseReleaseCommit('kaputt')).toBe('');
    expect(sameCommit('1bcf6248a0e5', SHA)).toBe(true);
    expect(sameCommit('', SHA)).toBe(false);
  });

  it('LoadResourceFile statt Node-fs (FiveM-Sandbox), Release-Commit in jedem Release', () => {
    const srv = readFileSync('src/server/devtools/update-notice.ts', 'utf8');
    expect(srv).not.toMatch(/from 'node:fs/);
    expect(srv).toContain('g.LoadResourceFile(g.GetCurrentResourceName(), file)');
    expect(srv).toContain("syncRestart(status, buildUpdateNotice(status, running, nowS), nowS, running !== '');");
    const sh = readFileSync('deploy/server/update.sh', 'utf8');
    expect(sh).toContain('STATUS_FILE="$LINK/islandv/update-status.txt"');
    expect(sh).toMatch(/echo "\$target" >"\$STAGE\/islandv\/\$RELEASE_COMMIT_FILE"\nmv -T "\$STAGE" "\$RELEASES\/\$release"/);
  });

  it('Texte je Zustand; nichts, wenn der Stand schon läuft', () => {
    const run = 'aaaaaaaaaaaa';
    expect(buildUpdateNotice(parseUpdateStatus(file('available')), run, 1100)?.title).toBe('Update verfügbar');
    const b = buildUpdateNotice(parseUpdateStatus(file('building')), run, 1100);
    expect(b).toEqual({ kind: 'building', title: 'Update wird installiert', detail: 'Typprüfung und Tests · 1bcf624 – SUFIT: Liste', since: 1000 });
    expect(buildUpdateNotice(parseUpdateStatus(file('ready')), run, 1100)?.title).toBe('Update installiert, bitte neustarten');
    expect(buildUpdateNotice(parseUpdateStatus(file('failed')), run, 1100)?.kind).toBe('failed');
    // nach dem Neustart läuft der neue Stand -> kein Hinweis mehr
    expect(buildUpdateNotice(parseUpdateStatus(file('ready')), '1bcf6248a0e5', 1100)).toBeNull();
    // hängengebliebenes „wird installiert“ verschwindet
    expect(buildUpdateNotice(parseUpdateStatus(file('building')), run, 1000 + BUILDING_STALE_S + 1)).toBeNull();
    expect(buildUpdateNotice(null, run, 1100)).toBeNull();
  });

  it('UPDATERESTART: Countdown und Abbruch im Hinweis', () => {
    const st = parseUpdateStatus(file('ready'));
    const n = buildUpdateNotice(st, 'aaaaaaa', 1100, { restartAt: 1220, canceled: false });
    expect(n).toMatchObject({ kind: 'ready', title: 'Update installiert – Neustart in', restartAt: 1220 });
    expect(n?.detail).toContain('Abbrechen: /neustartstopp');
    const c = buildUpdateNotice(st, 'aaaaaaa', 1100, { restartAt: 0, canceled: true });
    expect(c).toMatchObject({ title: 'Update installiert, bitte neustarten' });
    expect(c?.detail).toContain('Automatischer Neustart abgebrochen');
    expect(c?.restartAt).toBeUndefined();
  });

  it('QUITFAIL: kein Neuplanen für einen abgelaufenen Stand, HUD meldet den gescheiterten Neustart', () => {
    const st = parseUpdateStatus(file('ready'));
    const q = buildUpdateNotice(st, 'aaaaaaa', 1100, { restartAt: 0, canceled: false, quitFailed: true });
    expect(q).toMatchObject({ kind: 'ready', title: 'Update installiert, bitte neustarten' });
    expect(q?.detail).toContain('in txAdmin neu starten');
    const srv = readFileSync('src/server/devtools/update-notice.ts', 'utf8');
    expect(srv).toContain('restart.done === readyCommit) return;');
    expect(srv).toContain('restart.done = restart.commit;');
  });

  it('UPDATERESTART: Server nutzt den bestehenden Neustart-Ablauf, Befehl mit Recht und Einstellungen', () => {
    const srv = readFileSync('src/server/devtools/update-notice.ts', 'utf8');
    expect(srv).toContain('restart.id = scheduleRestart(minutes);');
    expect(srv).toContain('cancelRestart(restart.id);');
    expect(srv).toContain("key: 'update.autoRestart'");
    expect(srv).toContain("key: 'update.restartMinutes'");
    expect(srv).toContain('if (!can(p, R.neustartstopp)) return;');
    expect(readFileSync('src/server/chat/command-catalog.ts', 'utf8')).toContain("'/neustartstopp': { group: 'Team'");
  });

  it('update.sh schreibt den Zustand an allen Stellen', () => {
    const sh = readFileSync('deploy/server/update.sh', 'utf8');
    expect(sh).toMatch(/log "Neuer Stand: .*\nset_status available/);
    expect(sh).toContain('[[ -n "${target:-}" ]] && set_status building "$title"');
    expect(sh).toContain('set_status failed "${FAIL_STEP:-Prüfung}"');
    expect(sh).toMatch(/rm -f "\$FAILED" "\$RETRY"\nset_status ready/);
    expect(sh).toContain('mv -f "$tmp" "$STATUS_FILE"');
  });

  it('nur Testserver, Hinweis über GlobalState, HUD-Komponente eingebunden', () => {
    const srv = readFileSync('src/server/devtools/update-notice.ts', 'utf8');
    expect(srv).toContain("if (!loadConfig().testServer || typeof GlobalState === 'undefined') return;");
    expect(readFileSync('src/server/modules.ts', 'utf8')).toContain("{ name: 'update-notice', register: () => registerUpdateNotice() }");
    expect(readFileSync('src/client/main.ts', 'utf8')).toContain('initUpdateNotice();');
    const hud = readFileSync('ui/src/components/hud/Hud.vue', 'utf8');
    expect(hud).toContain('import UpdateNotice from "./UpdateNotice"');
    expect(hud).toMatch(/ChecklistPins,\n\s+UpdateNotice,\n\s+Announce,/);
  });
});
