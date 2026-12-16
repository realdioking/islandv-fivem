/**
 * Fahrzeugart für CreateVehicleServerSetter (FiveM verlangt sie beim rein serverseitigen Erzeugen).
 * RAGE brauchte keine Angabe. Quelle: `vehicles.vehicleType` (0 Auto, 1 LKW, 2 Boot, 3 Heli, 4 Flugzeug);
 * Motorräder/Fahrräder, Anhänger und Züge stecken im Bestand in Typ 0 und werden über den Modellnamen erkannt
 * (GTA-Fahrzeugklassen 8 Motorrad und 13 Fahrrad). Im Spiel zu prüfen: Dreiräder (chimera, stryder).
 */
export type SpawnType = 'automobile' | 'bike' | 'boat' | 'heli' | 'plane' | 'submarine' | 'trailer' | 'train';

const BIKES = new Set(
  (
    'akuma avarus bagger bati bati2 bf400 carbonrs chimera cliffhanger daemon daemon2 deathbike deathbike2 deathbike3 defiler diablous diablous2 ' +
    'double enduro esskey faggio faggio2 faggio3 fcr fcr2 gargoyle hakuchou hakuchou2 hexer innovation lectro manchez manchez2 nemesis nightblade ' +
    'oppressor oppressor2 pcj policeb ratbike reever rrocket ruffian sanchez sanchez2 sanctus shinobi shotaro sovereign stryder thrust vader ' +
    'vindicator vortex wolfsbane zombiea zombieb powersurge pizzaboy manchez3 policeb2 ' +
    // Fahrräder
    'bmx cruiser fixter scorcher tribike tribike2 tribike3 inductor inductor2'
  ).split(' '),
);
const TRAINS = new Set('freight freightcar freightcar2 freightcont1 freightcont2 freightgrain metrotrain tankercar freight2 freightcar3'.split(' '));
const TRAILERS = new Set('trailersmall2 trailers trailers2 trailers3 trailers4 trailerlogs trailerlarge tanker tanker2 boattrailer tvtrailer armytanker armytrailer armytrailer2 baletrailer docktrailer graintrailer proptrailer raketrailer tr2 tr3 tr4 trflat trailersmall boattrailer2 boattrailer3 trailers5 tvtrailer2'.split(' '));
const SUBMARINES = new Set('submersible submersible2 kosatka avisa'.split(' '));

/** GTA-Fahrzeugklassen mit Zweirad-Erzeugung */
export const BIKE_CLASSES: ReadonlySet<number> = new Set([8, 13]);
/**
 * ADDVEH 16.12.2026: eigene Zweiräder aus `vehicles.modelClass` (V111, gesetzt von /addvehicle). Die feste Liste oben
 * kennt nur Originalmodelle; ohne Eintrag hier würde ein eigenes Motorrad als Auto erzeugt.
 */
const extraBikes = new Set<string>();
export function setExtraBikes(models: Iterable<string>): void {
  extraBikes.clear();
  for (const m of models) extraBikes.add(m.toLowerCase());
}
export const addExtraBike = (model: string) => void extraBikes.add(model.toLowerCase());

export function spawnType(modelName: string, vehicleType: number): SpawnType {
  const m = modelName.toLowerCase();
  if (vehicleType === 2) return SUBMARINES.has(m) ? 'submarine' : 'boat';
  if (vehicleType === 3) return 'heli';
  if (vehicleType === 4) return 'plane';
  if (BIKES.has(m) || extraBikes.has(m)) return 'bike';
  if (TRAILERS.has(m)) return 'trailer';
  if (TRAINS.has(m)) return 'train';
  return 'automobile';
}
