/**
 * CRIMEX (13.12.2026): Item-IDs der Wertsachen (Migration V080, item_list 720–723). Eigene Datei, damit Einbruch
 * (crime/burglary.ts, Beute) und Hehler (crime/fence.ts, Ankauf) sie ohne gegenseitigen Import nutzen.
 */
export const ITEM_NECKLACE = 720;
export const ITEM_RING = 721;
export const ITEM_WATCH = 722;
export const ITEM_LUXURY_WATCH = 723;
export const VALUABLE_ITEMS: readonly number[] = [ITEM_NECKLACE, ITEM_RING, ITEM_WATCH, ITEM_LUXURY_WATCH];
/** Goldbarren / Wertpapiere (Bestand, Gang-Hehler Dealer 7/8) */
export const ITEM_GOLD = 71;
export const ITEM_PAPERS = 72;
