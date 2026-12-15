import { rpLabel } from '../../character/lookup';
import { command } from '../../chat/registry';
import { emitTo, expectCallback, onClient } from '../../core/events';
import { createLogger } from '../../core/logger';
import { notify } from '../../core/notify';
import { can, defineRights } from '../../core/rights';
import { arg } from '../../../shared/validation';
import { assessMapDiag, IPL_NAME, MAPDIAG_MAX_JSON, sanitizeMapDiag, summarizeMapDiag } from '../../../shared/map-diag';
import { MANSION_IPLS, PDM_IPLS, WESTON_ESTATE_CANDIDATES } from '../../../shared/world-ipls';
import { logAdmin } from '../log';

/**
 * /mapdiag (13.12.2026, Betreibermeldung „Der unsichtbare Berg ist immer noch da, man fällt immer noch durch“).
 * Die Ursache ist ohne Messung im Spiel nicht belegbar (der Fix vom 12.12.2026 – vier Heist-IPLs nicht mehr entfernen –
 * ist ausgeliefert und hat das Problem nicht behoben). Der Befehl misst an der Position des Admins, was das Spiel dort
 * geladen hat (Client: modules/map-diag.ts), und wertet es aus.
 *   /mapdiag                       – Diagnose an der aktuellen Position
 *   /mapdiag ipl <Name> an|aus     – IPL nur beim eigenen Client laden/entfernen (Prüfschritt), danach Diagnose
 *   /mapdiag weston an|aus         – Kandidaten Weston-Anwesen/Tongva Estate (shared/world-ipls.ts) nur beim eigenen
 *                                    Client laden/entfernen, danach Diagnose
 *   /mapdiag mansions an|aus       – (14.12.2026) alle drei Anwesen „A Safehouse in the Hills“ (Vinewood Residence,
 *                                    Richman Villa, Tongva) ebenso
 *   /mapdiag pdm [an|aus]          – (14.12.2026) Premium Deluxe Motorsport: IPLs ebenso, bei „an“ (Standard) zusätzlich
 *                                    die Interior-Entity-Sets neu setzen, danach Diagnose
 * Ergebnis: Benachrichtigung an den Admin, vollständiger Bericht im Serverlog und im Admin-Log (Wert „nachher“) sowie in
 * der F8-Konsole des Admins.
 */
const log = createLogger('mapdiag');

const R = defineRights('Welt', {
  mapdiag: { label: '/mapdiag – Kartendiagnose (Kollision, Boden, IPLs) an der eigenen Position', minRank: 4 },
});

const RESULT_EVENT = 'mapdiag_result';
/** Antwortfenster des Clients (Kollision laden bis 2 s + Puffer) */
const RESULT_TTL_MS = 30_000;
const COLOR = 'orange';

/** 14.12.2026: schaltbare IPL-Gruppen (Client: modules/map-diag.ts MAPDIAG_TOGGLE_GROUPS, gleiche Schlüssel). */
const GROUPS: Readonly<Record<string, { label: string; count: number; optionalMode?: boolean }>> = {
  weston: { label: 'die Weston-Kandidaten', count: WESTON_ESTATE_CANDIDATES.length },
  mansions: { label: 'die Anwesen-IPLs (Vinewood Residence, Richman Villa, Tongva)', count: MANSION_IPLS.length },
  pdm: { label: 'die PDM-IPLs samt Entity-Sets', count: PDM_IPLS.length, optionalMode: true },
};

export function registerMapDiagCommands(): void {
  command('/mapdiag', ({ p, c, words, check }) => {
    if (!can(p, R.mapdiag)) return;
    if (check[1] === 'ipl') {
      const name = words[2] ?? '';
      const mode = check[3];
      if (!IPL_NAME.test(name) || (mode !== 'an' && mode !== 'aus')) {
        notify(p, COLOR, 'Mapdiag', 'Benutzung: /mapdiag ipl [Name] an|aus', 10);
        return;
      }
      expectCallback(p, RESULT_EVENT, RESULT_TTL_MS);
      emitTo([p], 'iv:mapdiag', 'ipl', name, mode === 'an');
      logAdmin(p, 'Mapdiag', `${rpLabel(c)} hat die IPL ${name} für sich ${mode === 'an' ? 'geladen' : 'entfernt'} (nur eigener Client).`);
      return;
    }
    const group = check[1] !== undefined && Object.prototype.hasOwnProperty.call(GROUPS, check[1]) ? GROUPS[check[1]] : undefined;
    if (group && check[1]) {
      // 14.12.2026: weston (Bestand), mansions und pdm über dieselbe Gruppenlogik; pdm ohne Modus = an
      const mode = check[2] ?? (group.optionalMode ? 'an' : undefined);
      if (mode !== 'an' && mode !== 'aus') {
        notify(p, COLOR, 'Mapdiag', `Benutzung: /mapdiag ${check[1]} ${group.optionalMode ? '[an|aus]' : 'an|aus'}`, 10);
        return;
      }
      expectCallback(p, RESULT_EVENT, RESULT_TTL_MS);
      emitTo([p], 'iv:mapdiag', check[1], '', mode === 'an');
      logAdmin(p, 'Mapdiag', `${rpLabel(c)} hat ${group.label} (${group.count} IPLs) für sich ${mode === 'an' ? 'geladen' : 'entfernt'} (nur eigener Client).`);
      return;
    }
    expectCallback(p, RESULT_EVENT, RESULT_TTL_MS);
    emitTo([p], 'iv:mapdiag', 'run');
  });

  onClient(
    RESULT_EVENT,
    [arg.str(MAPDIAG_MAX_JSON, 2)] as const,
    (p, json) => {
      if (!can(p, R.mapdiag)) return;
      let raw: unknown;
      try {
        raw = JSON.parse(json);
      } catch {
        log.warn(`Ungültiger Mapdiag-Bericht von Spieler ${p.id} (kein JSON)`);
        return;
      }
      const report = sanitizeMapDiag(raw);
      if (!report) {
        log.warn(`Ungültiger Mapdiag-Bericht von Spieler ${p.id} (Felder)`);
        return;
      }
      const summary = summarizeMapDiag(report);
      const hints = assessMapDiag(report);
      notify(p, COLOR, 'Mapdiag', summary, 60);
      for (const h of hints) notify(p, COLOR, 'Mapdiag', h, 60);
      log.info(`${p.accountName ?? p.id}: ${summary} | ${hints.join(' | ')} | ${JSON.stringify(report)}`);
      logAdmin(p, 'Mapdiag', `${summary} | ${hints.join(' | ')}`, false, { after: report });
    },
    { requireExpectation: true },
  );
}
