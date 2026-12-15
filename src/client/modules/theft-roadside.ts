import { callRemote, onEvent } from '../core/events';

/**
 * THEFTSPAWN 15.12.2026 – Gegenstück zu server/vehicles/theft-spawns.ts. Der Server kennt das Straßennetz nicht und
 * bittet einen Client um einen Punkt am Straßenrand in minDist–maxDist Entfernung. Der Client liefert nur den Punkt;
 * Modell, Anzahl, Besitz und die Prüfung des Abstands macht der Server. Kein Dauer-Tick: einmal je Anfrage.
 */
const TRIES = 8;

export function findRoadside(minDist: number, maxDist: number, random: () => number = Math.random): [number, number, number, number] | null {
  const [px, py, pz] = GetEntityCoords(PlayerPedId(), true) as number[];
  for (let i = 0; i < TRIES; i++) {
    const a = random() * Math.PI * 2;
    const d = minDist + random() * Math.max(0, maxDist - minDist);
    const tx = px! + Math.cos(a) * d;
    const ty = py! + Math.sin(a) * d;
    // nodeFlags 1 = nur befahrbare Straßen (keine Wege/Gelände), Höhe um die Spielerhöhe
    const [ok, node, heading] = GetClosestVehicleNodeWithHeading(tx, ty, pz!, 1, 3, 0);
    if (!ok) continue;
    const [side, edge] = GetPointOnRoadSide(node[0]!, node[1]!, node[2]!, -1);
    const p = side ? edge : node;
    const dist = Math.hypot(p[0]! - px!, p[1]! - py!);
    if (dist < minDist * 0.8 || dist > maxDist * 1.2) continue;
    return [p[0]!, p[1]!, p[2]!, heading];
  }
  return null;
}

export function initTheftRoadside(): void {
  onEvent('theft:findRoadside', (minDist: number, maxDist: number) => {
    const r = findRoadside(Number(minDist) || 150, Number(maxDist) || 400);
    if (r) callRemote('theft_roadside', r[0], r[1], r[2], r[3]);
  });
}
