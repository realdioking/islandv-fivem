// Schreibt die generierten Daten als TypeScript-Modul (Strings, damit tsc den großen Datensatz nicht typisiert).
import { readFileSync, writeFileSync } from 'node:fs';
const target = process.argv[2];
if (!target) throw new Error('Aufruf: node build-ts.mjs <Zieldatei>');
const c = JSON.parse(readFileSync('out/v028-clothing.json', 'utf8'));
const v = JSON.parse(readFileSync('out/v028-vehicles.json', 'utf8')).map((x) => [x.vehicleName, x.vehicleHash, x.displayName, x.price, x.fuelMax, x.fuelKm, x.fuelType, x.vehicleType, x.vehiclePayment, x.maxWeight, x.deactivated]);
const head = readFileSync(target, 'utf8').split('export const')[0];
writeFileSync(target, head + 'export const CLOTHING_ADD_JSON = ' + JSON.stringify(JSON.stringify(c.add)) + ';\nexport const CLOTHING_KEEP_JSON = ' + JSON.stringify(JSON.stringify(c.keep)) + ';\nexport const VEHICLES_JSON = ' + JSON.stringify(JSON.stringify(v)) + ';\n');
