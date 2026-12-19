/**
 * ICONS 15.12.2026 (Betreiber): einheitliches SVG-Icon-Set für alle Items in beiden Designs (ui/public/icons/items/…).
 *
 * ICONFIX 15.12.2026: Die Pfade in item_list.image passen oft nicht zu den Dateien (Ordner „weapons/“ statt „weapon/“,
 * „ressource/“ statt „ressources/“, „ressource/fish/“ statt „fish/“, andere Groß-/Kleinschreibung, andere Dateinamen wie
 * „drink/waterBottle“ ↔ „drink/water“, Platzhalter „SOON“). Auf dem Linux-Server zählt die Schreibweise, im Spiel fehlten
 * die Icons. Die Datenbank bleibt unverändert; aufgelöst wird hier gegen das Verzeichnis aller SVGs
 * (item-icon-index.json, erzeugt von scripts/gen-item-icons.mjs):
 *   1. Pfad genau  2. ohne Groß-/Kleinschreibung  3. Ordner-Alias  4. Dateiname eindeutig in irgendeinem Ordner
 *   5. Namens-Alias (ALIAS)  6. Item-ID (BY_ID, für Platzhalter „SOON“/„Essen“/„Trinken“)  7. leeres Feld.
 */
import INDEX from './item-icon-index.json'
import ALT_INDEX from './item-icon-alt-index.json'

var BASE = 'icons/items/'
var lower = {}
var byName = {}
INDEX.forEach(function (f) {
    lower[f.toLowerCase()] = f
    var n = f.split('/').pop().toLowerCase()
    byName[n] = byName[n] === undefined ? f : null // null = mehrdeutig
})

var FOLDER = { weapons: 'weapon', ressource: 'ressources', 'ressource/fish': 'fish' }

/** DB-Pfad (klein, ohne Endung) → vorhandene SVG */
export var ALIAS = {
    'weapons/bat': 'weapon/baseballbat.svg',
    'weapons/pdw': 'weapon/combatpdw.svg',
    'weapons/flashlight': 'weapon/taschenlampe.svg',
    'weapons/wrench': 'weapon/rohrzange.svg',
    'weapons/bottle': 'weapon/flasche.svg',
    'weapons/knife': 'weapon/m9knife.svg',
    'weapons/assaultriflemk2': 'weapon/assaultmk2.svg',
    'weapons/carbineriflemk2': 'weapon/carbinriflemk2.svg',
    'ammunation/assaultriflebullet': 'ammunation/assaultriflemunition.svg',
    'ammunation/advancedriflebullet': 'ammunation/assaultriflemunition.svg',
    'ammunation/assaultriflemk2bullet': 'ammunation/assaultriflemunition.svg',
    'ammunation/bullpupriflebullet': 'ammunation/assaultriflemunition.svg',
    'ammunation/bullpupriflemk2bullet': 'ammunation/assaultriflemunition.svg',
    'ammunation/compactriflebullet': 'ammunation/assaultriflemunition.svg',
    'ammunation/carbineriflebullet': 'ammunation/assaultriflemunition.svg',
    'ammunation/carbineriflemk2bullet': 'ammunation/assaultriflemunition.svg',
    'ammunation/gusenbergbullet': 'ammunation/assaultriflemunition.svg',
    'ammunation/machinegunbullet': 'ammunation/assaultriflemunition.svg',
    'ammunation/pistolbullet': 'ammunation/pistolmunition.svg',
    'ammunation/combatpistolbullet': 'ammunation/pistolmunition.svg',
    'ammunation/heavypistolbullet': 'ammunation/pistolmunition.svg',
    'ammunation/pistol50bullet': 'ammunation/pistolmunition.svg',
    'ammunation/vintagepistolbullet': 'ammunation/pistolmunition.svg',
    'ammunation/revolverbullet': 'ammunation/pistolmunition.svg',
    'ammunation/pumpshotgunbullet': 'ammunation/pumpshotgunmunition.svg',
    'ammunation/pumpshotgunmk2bullet': 'ammunation/pumpshotgunmunition.svg',
    'ammunation/combatpdwbullet': 'ammunation/smgmunition.svg',
    'ammunation/smgbullet': 'ammunation/smgmunition.svg',
    'ammunation/minismgbullet': 'ammunation/smgmunition.svg',
    'ammunation/assaultsmgbullet': 'ammunation/smgmunition.svg',
    'ammunation/sniperbullet': 'ammunation/snipermunition.svg',
    'ressource/aramidfaser': 'ressources/aramidfiber.svg',
    'ressource/besen': 'ressources/Hexenbesen.svg',
    'ressource/bone': 'ressources/Knochen.svg',
    'ressource/portemonnaie_small': 'consumable/portemonnaie.svg',
    'ressource/scubatank': 'consumable/o2bottle.svg',
    'ressource/schmuck': 'valuables/necklace.svg',
    'ressource/fish/schuh': 'fish/schuhe.svg',
    'ressource/fish/blob': 'fish/blobfisch.svg',
    'ressource/fish/dolphin': 'fish/delfin.svg',
    'ressource/fish/lantern': 'fish/laternenfisch.svg',
    'ressource/fish/nil_tilapia': 'fish/tilapia.svg',
    'ressource/fish/octopus': 'fish/oktopus.svg',
    'ressource/fish/seadevil': 'fish/seeteufel.svg',
    'ressource/fish/seahorse': 'fish/seepferd.svg',
    'ressource/fish/shark': 'fish/hai.svg',
    'ressource/fish/turtle': 'fish/schildkrote.svg',
    'drink/waterbottle': 'drink/water.svg',
    'drink/whine': 'ressources/wine.svg',
    'drink/shot': 'drink/shotrum.svg',
    'drink/lychee': 'drink/lycheesaft.svg',
    'drink/chai': 'drink/chaitee.svg',
    'drink/mango': 'drink/mangosaft.svg',
    'drink/osaft': 'ressources/orangejuice.svg',
    'drink/pacifico': 'drink/beer.svg',
    'drink/gluhwein': 'drink/gluehwein.svg',
    'eat/ramennoodle': 'eat/ramen.svg',
    'eat/vanille': 'eat/vanillekipferl.svg',
    'tools/bait': 'ressources/worm.svg',
    'tools/voucher10': 'redeem/voucher.svg',
    'tools/voucher30': 'redeem/voucher.svg',
    'tools/voucher50': 'redeem/voucher.svg',
    'tools/labor': 'tools/laboreq.svg',
    'tools/gas': 'ressources/gascanister.svg',
    'tools/parts': 'ressources/weaponpart.svg',
    'tools/christmas_backpack': 'backpack/event.svg',
    'tools/hacking': 'tools/hackingtool.svg',
    'tools/pilon': 'objects/cone.svg',
    'tools/light': 'objects/workinglight.svg',
    'tools/backpack_4': 'backpack/big.svg',
    'tools/spikes': 'objects/stinger.svg',
    'tools/paperbag': 'consumable/bag.svg',
    'tools/key_99': 'tools/keycard.svg',
    'consumable/cevlar_pd': 'consumable/duty_armor.svg',
    'consumable/jointmedical': 'consumable/medicalweed.svg',
}

/** Items mit Platzhalter statt Bildpfad */
export var BY_ID = {
    148: 'eat/chickengongbao.svg',
    150: 'eat/phosuppe.svg',
    155: 'eat/satay.svg',
    171: 'fish/kugelfisch.svg',
    319: 'case/present.svg',
}
var PLACEHOLDER = { essen: 'eat/burger.svg', trinken: 'drink/water.svg' }

/** Auflösung ohne Präfix; null = kein Icon vorhanden */
export function resolveItemIcon(image, itemId) {
    var raw = String(image || '').trim()
    var svg = raw.replace(/\.png$/i, '.svg')
    var key = svg.toLowerCase()
    if (lower[key]) return lower[key]
    var stem = key.replace(/\.svg$/, '')
    if (ALIAS[stem]) return ALIAS[stem]
    var parts = key.split('/')
    var file = parts.pop()
    var dir = FOLDER[parts.join('/')]
    if (dir && lower[dir + '/' + file]) return lower[dir + '/' + file]
    if (file && /\.svg$/.test(file) && byName[file]) return byName[file]
    if (itemId != null && BY_ID[itemId]) return BY_ID[itemId]
    if (PLACEHOLDER[stem]) return PLACEHOLDER[stem]
    return null
}

/**
 * WAFFEN2 19.12.2026 (Betreiber: Waffenbilder „aus dem Spiel laden“): der Client meldet je Item-ID ein Bild aus den
 * GTA-Texturen (https://nui-img/<txd>/<txn>, client/modules/game-icons.ts). Der Speicher ist in main.js reaktiv
 * (Vue.observable), damit offene Fenster nachziehen. Ohne Treffer bleibt das eigene SVG.
 */
var GAME = { map: {} }
export function useGameIconStore(store) {
    GAME = store
}
export function setGameIcons(map) {
    var clean = {}
    Object.keys(map || {}).forEach(function (k) {
        var v = map[k]
        if (/^\d+$/.test(k) && typeof v === 'string' && /^https:\/\/nui-img\/[\w-]+\/[\w-]+$/.test(v)) clean[k] = v
    })
    GAME.map = clean
}
/**
 * ICONALT 19.12.2026 (Betreiber: passende Icons auch für das alte Design, in /settings umstellbar): Das eigene SVG-Set
 * ist im Stil des neuen Designs gezeichnet. Steht der Bereich „items“ (/settings → Oberfläche: Design Item-Icons bzw.
 * Gesamtdesign) auf Alt, zeigt das UI das RageMP-Original (PNG neben der SVG) bzw. – für Items ohne Original – die
 * Fassung im alten Stil unter icons/items-alt/ (scripts/gen-item-icons-alt.mjs, Verzeichnis item-icon-alt-index.json).
 */
var HAS_PNG = {}
var HAS_ALT = {}
ALT_INDEX.png.forEach(function (p) { HAS_PNG[p] = true })
ALT_INDEX.alt.forEach(function (p) { HAS_ALT[p] = true })
var ALT_BASE = 'icons/items-alt/'
var THEME = { areas: { items: 'old' } }
export function useIconTheme(theme) {
    THEME = theme
}
export function iconStyleOld() {
    return !(THEME.areas && THEME.areas.items === 'new')
}
/** Bild-Pfad zum aufgelösten SVG-Pfad (rel unter icons/items) je nach Icon-Stil */
export function styledIconPath(rel) {
    if (iconStyleOld()) {
        if (HAS_PNG[rel]) return BASE + rel.replace(/\.svg$/, '.png')
        if (HAS_ALT[rel]) return ALT_BASE + rel
    }
    return BASE + rel
}
/** eigenes Bild (auch Rückfall, wenn das Spielbild nicht lädt) */
export function itemSvgPath(image, itemId) {
    return styledIconPath(resolveItemIcon(image, itemId) || 'blank.svg')
}

/**
 * Zentrale Bild-Ersatzkette für Item-Icons (Capture-Listener in main.js, gilt für alle Fenster):
 * items-alt/X.svg → items/X.svg; items/X.png → items/X.svg; items/X.svg → items/X.png; danach leeres Feld.
 * Jede Stufe nur einmal (data-iv-tried), damit nichts in einer Schleife lädt.
 */
export function itemIconFallback(e) {
    var el = e && e.target
    if (!el || el.tagName !== 'IMG') return
    var src = el.getAttribute('src') || ''
    var m = /(?:^|\/)icons\/(items|items-alt)\/(.+)\.(svg|png)(?:\?.*)?$/i.exec(src)
    if (!m) return
    var tried = (el.dataset.ivTried || '').split('|')
    var stem = m[2]
    var next = m[1] === 'items-alt' ? BASE + stem + '.svg' : m[3].toLowerCase() === 'png' ? BASE + stem + '.svg' : BASE + stem + '.png'
    if (tried.indexOf(next) !== -1 || /^blank$/i.test(stem)) next = /blank\.svg$/i.test(src) ? null : BASE + 'blank.svg'
    if (!next || tried.indexOf(next) !== -1) return
    tried.push(src)
    el.dataset.ivTried = tried.join('|')
    el.setAttribute('src', next)
}
export function itemIconPath(image, itemId) {
    var game = GAME.map[itemId]
    return game || itemSvgPath(image, itemId)
}

/** WAFFEN2 19.12.2026: Beamtenwaffen/-munition (Name „Beamten …“, Typ Waffe/Munition) bekommen das Beamtensiegel */
export function isOfficerItem(item) {
    return !!item && typeof item.name === 'string' && item.name.indexOf('Beamten') === 0
}
