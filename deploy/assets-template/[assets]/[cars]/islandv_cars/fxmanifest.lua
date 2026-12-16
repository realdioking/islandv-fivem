-- IslandV – eigene Fahrzeuge (Vorlage, ASSETS 16.12.2026, Anleitung docs/ASSETS.md)
-- stream/ : Modelle (.yft, _hi.yft, .ytd)   data/ : Meta-Dateien je Fahrzeug oder zusammengefasst
-- Spawnname = <modelName> aus vehicles.meta; in der Datenbank `vehicles.vehicleName`. Prüfen: /veh <modell>, /assetcheck
fx_version 'cerulean'
game 'gta5'

name 'islandv_cars'
description 'IslandV – eigene Fahrzeuge'

files {
  'data/**/*.meta',
}

-- Alle Meta-Dateien unter data/ (auch Unterordner je Fahrzeug). Nicht vorhandene Arten einfach leer lassen.
data_file 'HANDLING_FILE'          'data/**/handling*.meta'
data_file 'VEHICLE_METADATA_FILE'  'data/**/vehicles*.meta'
data_file 'CARCOLS_FILE'           'data/**/carcols*.meta'
data_file 'VEHICLE_VARIATION_FILE' 'data/**/carvariations*.meta'
data_file 'VEHICLE_LAYOUTS_FILE'   'data/**/vehiclelayouts*.meta'
