/**
 * Welt-IPLs, die der Port beim Clientstart selbst setzt, weil FiveM sie – anders als die RageMP-Umgebung des
 * Bestands – nicht von sich aus lädt (13.12.2026, Betreibermeldung „Erdgeschoss des FIB HQ hat auch kein interior“).
 *
 * Beleg FIB-Lobby: Die Bestands-Datenbank führt die FIB-Jumppoints 2 und 12 (Fraktion 3 „Federal Investigation
 * Bureau“) mit Startpunkt im Erdgeschoss der FIB-Lobby (138,8 / -763,1 / 45,75 bzw. 136,0 / -761,7 / 45,75 → Etage
 * 242 bzw. Tiefgarage). Unter RageMP war die Lobby also begehbar. Der Bestandscode (Client, Backend, client_packages)
 * fordert „FIBlobby“ nirgends an – die RageMP-Umgebung hatte das Interior bereits geladen. Unter FiveM ist ohne
 * Anforderung nur die Attrappe „FIBlobbyfake“ aktiv (Glasfront ohne begehbares Interior).
 *
 * Reihenfolge: zuerst Attrappe entfernen, dann Interior anfordern (beide Zustände gleichzeitig überlagern sich).
 */
export interface WorldIplFix {
  /** zu entfernende Attrappen/Platzhalter */
  remove: readonly string[];
  /** anzufordernde echte Interiors */
  request: readonly string[];
  /** Ort/Zweck für Protokoll und Bericht */
  label: string;
}

export const WORLD_IPL_FIXES: readonly WorldIplFix[] = [
  { label: 'FIB HQ Lobby (Erdgeschoss)', remove: ['FIBlobbyfake'], request: ['FIBlobby'] },
];

/** Herkunftskennung in core/ipls.ts (→ /mapdiag-Spalte „source“) */
export const WORLD_IPL_SOURCE = 'world';
