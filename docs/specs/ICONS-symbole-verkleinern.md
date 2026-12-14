# ICONS – NUI-Symbole als Build-Schritt verkleinern

Stand 14.12.2026 (Betreiberauftrag „löse es durch deine Empfehlung“). Code: `scripts/optimize-icons.mjs` (+ Typen
`scripts/optimize-icons.d.mts`), eingebunden als `postbuild` in `ui/package.json` (nach `prune-ui-bundles.mjs`).
Tests: `tests/optimize-icons.test.ts`. Begründung, Anzeigegrößen und Messung: `docs/reviews/2026-12-14-bilder.md`,
Abschnitt „Umsetzung ICONS“.

Status: Code implementiert, Typen geprüft, Tests erfolgreich, auf einer Kopie der Build-Ausgabe gemessen
(37,77 → 2,90 MB). **Ingame nicht getestet.**

## 1. Ziel
`ui/public/icons/**` (aus RageMP, nicht im Git, ~39 MB) lädt jeder Spieler beim Verbinden. Die Symbole werden mit
höchstens wenigen vh angezeigt, liegen aber meist in 512 × 512 px vor. Ziel: Download stark verkleinern, ohne sichtbaren
Qualitätsverlust, ohne Verweisänderungen und ohne die Originale anzufassen.

## 2. Ablauf
1. `npm --prefix ui run build` (lokal und über `npm run build:ui` in `deploy/server/update.sh`) kopiert `ui/public` nach
   `resources/[islandv]/islandv/html/`.
2. `postbuild`: `prune-ui-bundles.mjs`, danach `optimize-icons.mjs` auf `html/icons`.
3. Je PNG ≥ 10 KB: Zielkante je Ordner (Tabelle im Review) → verkleinern (nie vergrößern), Palette nur bei PSNR ≥ 40 dB und
   Alpha-Abweichung ≤ 48, sonst verlustfrei; ersetzen nur bei ≥ 15 % Ersparnis. Name und Endung bleiben.
4. Zwischenspeicher `.tmp/optimize-icons/` (Manifest Eingabe-Hash + Zielkante → Ergebnis-Hash, Ergebnisdateien):
   Folgeläufe < 1 s, bytegleich; bereits optimierte Dateien werden erkannt (idempotent). Nicht mehr benötigte
   Ergebnisse werden entfernt. `SETTINGS_VERSION` erhöhen, wenn sich Verfahren oder Parameter ändern.

## 3. Fehlerverhalten
- `html/icons` fehlt → Meldung „übersprungen“, Build läuft weiter.
- Skriptfehler (z. B. sharp nicht installiert) → Build schlägt sichtbar fehl (Update übernimmt den Stand nicht).
- Einzelne nicht lesbare PNG → `WARNUNG …`, Datei wird unverändert ausgeliefert (wie bisher).

## 4. Aufruf von Hand
`node scripts/optimize-icons.mjs [Ordner] [--dry-run] [--no-cache] [--verbose]`

## 5. Nicht umgesetzt (bewusst)
- Bytegleiche Doppel (44 überzählige Kopien) bleiben: Pfade sind dynamisch (Item-Daten/DB, App-Listen).
- Kein Formatwechsel (WebP) – würde Verweisänderungen erfordern; PNG-Palette erreicht bereits −92 %.
