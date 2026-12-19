import { PUBLIC_SERVICE_FRACTIONS } from '../../shared/fractions';
import { defineFractionRight, isLeader, memberRight } from './member-rights';

/**
 * RANKACCESS 19.12.2026 (Betreiber: „in staatsfrak sollen R0 kein zugriff auf türen oder jumppoints haben bzw das sollen
 * leader einstellen können ob R0 aufwärts oder R1 aufwärts zugriff haben darf, das soll auch bei garagen so sein das die
 * Leader es entscheiden können ob ab R1 oder doch ab R0“). Zwei Fraktionsrechte für den öffentlichen Dienst (SAMD, SAPD,
 * FIB, DMV, GOV, Army), Vorgabe ab Rang 1. Die Leitung ändert die Schwelle im Fraktions-Laptop unter „Rangrechte“
 * (oder vergibt das Recht einzeln). Andere Fraktionen (Gangs, News …) sind davon nicht betroffen.
 * Eigene Datei ohne weitere Abhängigkeiten, damit doors/places/garage sie ohne Import-Zyklus nutzen können.
 */
const publicService = (fid: number): boolean => PUBLIC_SERVICE_FRACTIONS.includes(fid);

export const RIGHT_LOCKS = defineFractionRight({
  key: 'locks',
  label: 'Türen und Jumppoints auf-/abschließen',
  group: 'Zugang',
  fractions: publicService,
  minRank: 1,
});

export const RIGHT_FRACTION_GARAGE = defineFractionRight({
  key: 'fractionGarage',
  label: 'Fraktionsgaragen nutzen',
  group: 'Zugang',
  fractions: publicService,
  minRank: 1,
});

type Member = { characterId: number; fracRank: number; fractionId: number };
/** Rangschwelle für Schlösser erreicht? Außerhalb des öffentlichen Dienstes immer ja. */
export const lockRankOk = (c: Member): boolean => !publicService(c.fractionId) || memberRight(c, RIGHT_LOCKS);
/** Rangschwelle für Fraktionsgaragen erreicht? Außerhalb des öffentlichen Dienstes immer ja. */
export const garageRankOk = (c: Member): boolean => !publicService(c.fractionId) || memberRight(c, RIGHT_FRACTION_GARAGE);
/** Leitung (Rang ≥ 10) – für LOCK_LEADER_ACCESS (FIB-Türen) */
export { isLeader };
