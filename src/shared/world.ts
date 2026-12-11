/**
 * Netzwerkformat für weltweite Blips und Marker (Ersatz für NAPI.Blip.CreateBlip / NAPI.Marker.CreateMarker,
 * die in RAGE serverseitig für alle Spieler existierten). Der Server führt die Liste, die Clients zeichnen.
 */
export interface WorldBlip {
  id: number;
  kind: 'blip';
  sprite: number;
  x: number;
  y: number;
  z: number;
  scale: number;
  color: number;
  name: string;
  alpha: number;
  shortRange: boolean;
}

export interface WorldMarker {
  id: number;
  kind: 'marker';
  type: number;
  x: number;
  y: number;
  z: number;
  scale: number;
  r: number;
  g: number;
  b: number;
  a: number;
  /** Zeichenabstand in Metern */
  drawDistance: number;
}

export type WorldItem = WorldBlip | WorldMarker;
