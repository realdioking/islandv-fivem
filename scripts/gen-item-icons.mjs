/**
 * ICONFIX 15.12.2026: Verzeichnis aller Item-SVGs (ui/public/icons/items) für die Icon-Auflösung im UI
 * (ui/src/components/window/inventory/item-icon.js). Aufruf ohne Argument schreibt die Datei, mit --check prüft er nur.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ui = fileURLToPath(new URL('../ui/', import.meta.url));
const root = path.join(ui, 'public/icons/items');
const out = path.join(ui, 'src/components/window/inventory/item-icon-index.json');
const files = [];
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.svg')) files.push(path.relative(root, p).split(path.sep).join('/'));
  }
};
walk(root);
files.sort();
const text = JSON.stringify(files) + '\n';
if (process.argv.includes('--check')) {
  const cur = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  if (cur !== text) {
    console.error('item-icon-index.json veraltet – node scripts/gen-item-icons.mjs ausführen');
    process.exit(1);
  }
} else fs.writeFileSync(out, text);
console.log(`${files.length} Item-SVGs`);
