/**
 * ICONS 15.12.2026 (Betreiber): einheitliches SVG-Icon-Set für alle Items in beiden Designs. Die Datenbank (item_list.image)
 * nennt weiter die PNG-Datei; neben jeder PNG liegt eine gleichnamige SVG (ui/public/icons/items/…). Die PNGs bleiben
 * als Original erhalten.
 */
export function itemIconPath(image) {
    var img = String(image || 'blank.png');
    return 'icons/items/' + img.replace(/\.png$/i, '.svg');
}
