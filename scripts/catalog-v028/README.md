# Katalog-Generator für Migration V028

Erzeugt `src/server/migrations/data/v028-catalog.ts` (Kleidungskatalog, Ladenkategorien, fehlende Fahrzeugmodelle).
Die Eingaben sind **nicht** im Repo (externe Datendumps bzw. Live-DB-Auszug):

| Datei im Arbeitsordner | Quelle |
|---|---|
| `dl/cloth/*.json` | github.com/root-cause/v-clothingnames (Stand 15.07.2026) |
| `dl/veh/vehicles.json` | github.com/DurtyFree/gta-v-data-dumps (921 Modelle, bis DLC mp2025_02 = Build 3751) |
| `ci.json` | `SELECT id, component, drawable, texture, gender, accessoire FROM clothitem` (JSON) |
| `items.json` | `SELECT i.id, i.clothName, i.component c, i.accessoire a, i.gender g, i.price, i.notiz, GROUP_CONCAT(g.clothShopID) shops FROM clothitem i LEFT JOIN clothgoods g ON g.clothItemID = i.id GROUP BY i.id` |
| `vehall.json` | `SELECT * FROM vehicles` |

Ablauf im Arbeitsordner: `node gen.mjs .` → `out/v028-clothing.json`, `node veh.mjs` → `out/v028-vehicles.json`,
danach `node build-ts.mjs <Pfad zu src/server/migrations/data/v028-catalog.ts>`.

Regeln (Ausschlüsse, Kategoriezuordnung, Preise, deutsche Namen) stehen in `gen.mjs`, `de.mjs` und `veh.mjs`;
Begründung in `docs/STATUS.md` (V028).
