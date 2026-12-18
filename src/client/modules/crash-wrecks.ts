/**
 * CRASH 15.12.2026 – Gegenstück zu server/crime/crash-events.ts. Wracks und Kisten erzeugt der Server mit dem State-Bag
 * `ivCrash` an einer ungefähren Höhe. Der Client, der das Objekt besitzt, setzt es einmal auf den Boden und friert es
 * ein. Kein Dauer-Tick: Abfrage alle 2 s, nur Objekte in Reichweite, jedes Objekt nur einmal.
 */
const SCAN_MS = 2000;
const RANGE = 400;
const grounded = new Set<number>();

function scan(): void {
  const [px, py] = GetEntityCoords(PlayerPedId(), true) as number[];
  for (const obj of GetGamePool('CObject') as number[]) {
    if (grounded.has(obj) || !NetworkGetEntityIsNetworked(obj)) continue;
    if (Entity(obj).state['ivCrash'] !== true) continue;
    const [x, y] = GetEntityCoords(obj, false) as number[];
    if (Math.hypot(x! - px!, y! - py!) > RANGE) continue;
    if (!NetworkHasControlOfEntity(obj)) continue;
    if (!HasCollisionLoadedAroundEntity(obj)) continue;
    // CRASHGROUND 18.12.2026 (Betreibermeldung „das MAZ ist unter der map gespawnt“): Der Server setzt das Wrack auf eine
    // ungefähre Höhe. Liegt der Boden höher, steckt das Objekt im Gelände – PlaceObjectOnGroundProperly sucht nur nach
    // unten und scheitert dann dauerhaft. Darum zuerst den Boden von oben suchen und das Objekt knapp darüber setzen.
    const [, , oz] = GetEntityCoords(obj, false) as number[];
    const [found, groundZ] = GetGroundZFor_3dCoord(x!, y!, oz! + 300, false) as unknown as [boolean, number];
    if (!found) continue; // Boden noch nicht gestreamt – nächster Durchlauf
    FreezeEntityPosition(obj, false);
    // MAZWRECK 18.12.2026: Modelle, deren Ursprung deutlich unter/über der Geometrie liegt (Arena-Frachtflugzeug: Umriss
    // beginnt 41,6 m über dem Ursprung), mit der Unterkante des Umrisses auf den Boden setzen, nicht mit dem Ursprung
    const [min] = GetModelDimensions(GetEntityModel(obj)) as unknown as [number[], number[]];
    const bottom = min?.[2] ?? 0;
    if (Math.abs(bottom) > 2) {
      // MAZPOS 18.12.2026: zusätzlich um die eingestellte Tiefe einsinken lassen (Server-State ivCrashSink, Meter),
      // damit auch die Räder des schräg liegenden Wracks den Boden berühren
      const sink = Number(Entity(obj).state['ivCrashSink']) || 0;
      SetEntityCoordsNoOffset(obj, x!, y!, groundZ - bottom - sink, false, false, false);
    } else {
      SetEntityCoordsNoOffset(obj, x!, y!, groundZ + 1, false, false, false);
      if (!PlaceObjectOnGroundProperly(obj)) SetEntityCoordsNoOffset(obj, x!, y!, groundZ, false, false, false);
    }
    FreezeEntityPosition(obj, true);
    grounded.add(obj);
  }
  for (const obj of grounded) if (!DoesEntityExist(obj)) grounded.delete(obj);
}

export function initCrashWrecks(): void {
  setInterval(scan, SCAN_MS);
}
