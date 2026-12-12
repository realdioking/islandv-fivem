import { readFileSync, writeFileSync } from 'node:fs';
const dump = JSON.parse(readFileSync('dl/veh/vehicles.json', 'utf8'));
const rows = JSON.parse(readFileSync('vehall.json', 'utf8'));
const by = new Map(dump.map((x) => [x.Name.toLowerCase(), x]));
const have = new Set(rows.map((r) => r.vehicleName.toLowerCase()));
// Klassenwerte aus dem Bestand (Median kaufbarer Fahrzeuge; nicht kaufbar = Preis 10.000.000)
const groups = {};
for (const r of rows) { const d = by.get(r.vehicleName.toLowerCase()); if (d) (groups[d.Class] ??= []).push(r); }
const med = (a, f) => { const s = a.map((r) => Number(r[f])).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const NOT_FOR_SALE = 10_000_000;
const ELECTRIC = new Set(['buffalo5', 'omnisegt', 'virtue', 'cyclone2', 'powersurge']);
const score = (x) => (x.MaxSpeed ?? 0) + (x.Acceleration ?? 0) * 200 + (x.MaxTraction ?? 0) * 5;
const classScores = {};
for (const x of dump) (classScores[x.Class] ??= []).push(score(x));
for (const k in classScores) classScores[k].sort((a, b) => a - b);
function priceByPerformance(d, buyable) {
  const prices = buyable.map((r) => Number(r.price)).sort((a, b) => a - b);
  if (!prices.length) return 0;
  const sc = classScores[d.Class];
  const pct = sc.length > 1 ? sc.filter((v) => v < score(d)).length / (sc.length - 1) : 0.5;
  let p = prices[Math.min(prices.length - 1, Math.round(pct * (prices.length - 1)))];
  // Untergrenze: 10-%-Quantil der Klasse (Ausreißer der Leistungswerte, z. B. Elektro-Hypercar oder Camper)
  if (!['CYCLE', 'MOTORCYCLE'].includes(d.Class)) p = Math.max(p, prices[Math.floor(prices.length * 0.1)]);
  return Math.max(1000, Math.round(p / 1000) * 1000);
}
const out = [];
for (const d of dump) {
  const name = d.Name.toLowerCase();
  if (have.has(name)) continue;
  const statsClass = d.Class === 'UTILITY' && d.Type === 'CAR' ? 'VAN' : d.Class;
  const g = groups[statsClass] ?? [];
  const buyable = g.filter((r) => Number(r.price) < NOT_FOR_SALE);
  const type = d.Type === 'HELI' ? 3 : d.Type === 'PLANE' ? 4 : d.Type === 'BOAT' || d.Type === 'SUBMARINE' ? 2 : d.Type === 'TRAILER' || ['COMMERCIAL'].includes(d.Class) ? 1 : 0;
  let fuelType = type >= 3 ? 3 : d.Class === 'COMMERCIAL' || d.Class === 'BOAT' ? 1 : 2;
  if (ELECTRIC.has(name)) fuelType = 0;
  // Nicht kaufbar: Einsatz-/Militärfahrzeuge, bewaffnete Varianten, Züge, Anhänger, Dienst-/Industriefahrzeuge (Bestandskonvention)
  const notForSale = ['EMERGENCY', 'MILITARY', 'RAIL', 'SERVICE', 'INDUSTRIAL', 'OPEN_WHEEL'].includes(d.Class) || d.Type === 'TRAILER' || d.Type === 'TRAIN' || (d.Weapons?.length ?? 0) > 0 || d.HasSirens;
  const price = notForSale ? NOT_FOR_SALE : priceByPerformance({ ...d, Class: statsClass === d.Class ? d.Class : d.Class }, buyable.length ? buyable : g);
  const cycle = d.Type === 'BICYCLE';
  const hex = '0x' + (d.Hash >>> 0).toString(16).toUpperCase().padStart(8, '0');
  const maker = d.ManufacturerDisplayName?.English;
  const label = d.DisplayName?.English ?? d.Name;
  const display = (maker && maker !== 'NULL' ? `${maker} ${label}` : label).slice(0, 255);
  out.push({
    vehicleName: name, vehicleHash: hex, displayName: display, price,
    fuelMax: cycle ? 0 : med(g, 'fuelMax'), fuelKm: cycle ? 0 : med(g, 'fuelKm'), fuelType, vehicleType: type,
    vehiclePayment: notForSale ? 0 : Math.round((price / 10000) * 100) / 100, maxWeight: cycle ? 0 : med(g, 'maxWeight'),
    deactivated: type === 4 ? 1 : 0,
    cls: d.Class,
  });
}
writeFileSync('out/v028-vehicles.json', JSON.stringify(out));
console.log(out.length);
for (const v of out) console.log(Object.values(v).join(' | '));
