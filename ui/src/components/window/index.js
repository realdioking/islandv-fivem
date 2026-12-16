import Windows from "../windows.js"
import ColorPicker from "./creator/ColorPicker.vue"

/**
 * Phase 3 – Creator-Funktionen (ROADMAP „Charakter-Creator – Funktion“): Kamera-Bereiche, Ziehen zum Drehen und
 * Mausrad-Zoom (Client modules/creator.ts), Zufall und Zurücksetzen je Bereich, Rückgängig (bis UNDO_MAX Schritte).
 * Jede Änderung läuft weiter über die bestehenden set*-Methoden (Server prüft wie bisher jeden Wert).
 */
const FACE_KEYS = ["noseWidth", "noseBottomHeight", "noseTipLength", "noseBridgeDepth", "noseTipHeight", "noseBroken", "browHeight", "browDepth", "cheekboneHeight", "cheekboneWidth", "cheekboneDepth", "eyeSize", "lipThickness", "jawWidth", "jawShape", "chinHeight", "chinDepth", "chinWidth", "chinIndent", "neckWidth"]
const STATE_KEYS = ["parents", "selected", "face", "appearance", "hairy", "makeup", "marks", "age", "cloth"]
const AREA_KEYS = { parents: ["parents", "selected"], appearance: ["appearance"], face: ["face"], hairy: ["hairy"], makeup: ["makeup"], marks: ["marks"], age: ["age"], cloth: ["cloth"] }
const UNDO_MAX = 50

/*
 * Phase 4 – neue Creator-Oberfläche (ROADMAP „Charakter-Creator neu“, nur Design „Neu“; „Alt“ bleibt unverändert).
 * Gleiche Daten und Setter wie die alte Oberfläche – hier nur die Beschreibung der Bereiche für die Vorlage.
 */
const SECTIONS = [
    { key: "parents", label: "Eltern", icon: "fa-users" },
    { key: "appearance", label: "Aussehen", icon: "fa-eye" },
    { key: "face", label: "Gesicht", icon: "fa-smile" },
    { key: "hairy", label: "Behaarung", icon: "fa-cut" },
    { key: "makeup", label: "Makeup", icon: "fa-paint-brush" },
    { key: "marks", label: "Merkmale", icon: "fa-star" },
    { key: "age", label: "Alter", icon: "fa-hourglass-half" },
    { key: "cloth", label: "Kleidung", icon: "fa-tshirt" },
]
/** Gesichtsregler: [Gruppe, Beschriftung, ID für createChar_setFace, Feld] – wie in der alten Vorlage */
const FACE_SLIDERS = [
    ["Nase", "Breite", 0, "noseWidth"], ["Nase", "Höhe", 1, "noseBottomHeight"], ["Nase", "Länge", 2, "noseTipLength"],
    ["Nase", "Rücken", 3, "noseBridgeDepth"], ["Nase", "Spitze", 4, "noseTipHeight"], ["Nase", "Verschiebung", 5, "noseBroken"],
    ["Augenbrauen", "Höhe", 6, "browHeight"], ["Augenbrauen", "Breite", 7, "browDepth"],
    ["Wangen", "Knochen Höhe", 8, "cheekboneHeight"], ["Wangen", "Knochen Breite", 9, "cheekboneWidth"], ["Wangen", "Breite", 10, "cheekboneDepth"],
    ["Augen", "Größe", 11, "eyeSize"], ["Lippen", "Dicke", 12, "lipThickness"],
    ["Kiefer", "Breite", 13, "jawWidth"], ["Kiefer", "Höhe", 14, "jawShape"],
    ["Kinn", "Länge", 15, "chinHeight"], ["Kinn", "Position", 16, "chinDepth"], ["Kinn", "Breite", 17, "chinWidth"], ["Kinn", "Form", 18, "chinIndent"],
    ["Nacken", "Breite", 19, "neckWidth"],
]
/** Overlays: Liste in output, Overlay-ID, Felder (Auswahl, Farben, Deckkraft), Palette – wie in der alten Vorlage */
const OVERLAYS = {
    eyebrows: { label: "Augenbrauen", id: 2, list: "eyebrows", group: "hairy", sel: "eyebrowsSelected", primary: "eyebrowsPrimary", secondary: "eyebrowsSecondary", opacity: "eyebrowsTransparency", palette: "hair" },
    beard: { label: "Bart", id: 1, list: "beard", group: "hairy", sel: "beardSelected", primary: "beardPrimary", secondary: "beardSecondary", opacity: "beardTransparency", palette: "hair", male: true },
    makeup: { label: "Makeup", id: 4, list: "makeup", group: "makeup", sel: "makeupSelected", primary: "makeupPrimary", secondary: "makeupSecondary", opacity: "makeupTransparency", palette: "makeup" },
    lipstick: { label: "Lippenstift", id: 8, list: "lipstick", group: "makeup", sel: "lipstickSelected", primary: "lipstickPrimary", secondary: "lipstickSecondary", opacity: "lipstickTransparency", palette: "makeup" },
    blemishes: { label: "Hautunreinheiten", id: 0, list: "blemishes", group: "marks", sel: "blemishesSelected", opacity: "blemishesTransparency" },
    freckles: { label: "Sommersprossen", id: 9, list: "freckles", group: "marks", sel: "frecklesSelected", opacity: "frecklesTransparency" },
    sunDamage: { label: "Sonnenschäden", id: 7, list: "sunDamage", group: "marks", sel: "sunDamageSelected", opacity: "sunDamageTransparency" },
    age: { label: "Falten", id: 3, list: "wrinkle", group: "age", sel: "wrinkleSelected", primary: "primaryColor", secondary: "secondaryColor", opacity: "transparency" },
}
const OVERLAYS_BY_SECTION = { hairy: ["eyebrows", "beard"], makeup: ["makeup", "lipstick"], marks: ["blemishes", "freckles", "sunDamage"], age: ["age"] }
/** Elternporträts aus dem Spiel (Texturwörterbuch char_creator_portraits, Client lädt es) */
function portraitName(id) {
    if (id <= 20) return "male_" + id
    if (id <= 41) return "female_" + (id - 21)
    if (id <= 44) return "special_male_" + (id - 42)
    return "special_female_" + (id - 45)
}
const rnd = (n) => Math.floor(Math.random() * n)
const between = (a, b) => a + rnd(b - a + 1)
const chance = (p) => Math.random() < p

/** CREATORBART 16.12.2026: Server-Geschlecht (1 = Mann, 0 = Frau) → Listenindex des Editors (0 = Mann, 1 = Frau) */
export function editorGender(serverGender) {
    return Number(serverGender) == 1 ? 0 : 1
}

export default Windows.register({
    name: "CreateChar",
    components: { ColorPicker },
    props: {
        data: String,
    },
    data() {
        return {
            window: "parents",
            parents: {
                selectedMother: 21,
                selectedFather: 0,
                resemblace: 50,
                skinTone: 50,
            },
            face: {
                noseWidth: 0,
                noseBottomHeight: 0,
                noseTipLength: 0,
                noseBridgeDepth: 0,
                noseTipHeight: 0,
                noseBroken: 0,
                browHeight: 0,
                browDepth: 0,
                cheekboneHeight: 0,
                cheekboneWidth: 0,
                cheekboneDepth: 0,
                eyeSize: 0,
                lipThickness: 0,
                jawWidth: 0,
                jawShape: 0,
                chinHeight: 0,
                chinDepth: 0,
                chinWidth: 0,
                chinIndent: 0,
                neckWidth: 0,
            },
            appearance: {
                eyeColorSelected: 0,
                hairListSelected: 0,
                primaryColor: 0,
                secondaryColor: 0,
            },
            hairy: {
                eyebrowsSelected: 0,
                eyebrowsPrimary: 0,
                eyebrowsSecondary: 0,
                eyebrowsTransparency: 100,
                beardSelected: 0,
                beardPrimary: 0,
                beardSecondary: 0,
                beardTransparency: 100,
            },
            cloth: {
                topSelected: 0,
                legSelected: 0,
                shoeSelected: 0,
            },
            age: {
                wrinkleSelected: 0,
                primaryColor: 0,
                secondaryColor: 0,
                transparency: 100,
            },
            makeup: {
                makeupSelected: 0,
                makeupPrimary: 0,
                makeupSecondary: 0,
                makeupTransparency: 100,
                lipstickSelected: 0,
                lipstickPrimary: 0,
                lipstickSecondary: 0,
                lipstickTransparency: 100,
            },
            marks: {
                frecklesSelected: 0,
                frecklesTransparency: 100,
                blemishesSelected: 0,
                blemishesTransparency: 100,
                sunDamageSelected: 0,
                sunDamageTransparency: 100,
            },
            selected: {
                selectedMother: 0,
                selectedFather: 0,
                hairListSelected: 0,
            },
            beautifyCharakter: false,
            recreate: false,
            output: {
                fathers: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 42, 43, 44],
                mothers: [21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 45],
                fatherNames: ["Benjamin", "Daniel", "Joshua", "Noah", "Andrew", "Juan", "Alex", "Isaac", "Evan", "Ethan", "Vincent", "Angel", "Diego", "Adrian", "Gabriel", "Michael", "Santiago", "Kevin", "Louis", "Samuel", "Anthony", "Claude", "Niko", "John"],
                motherNames: ["Hannah", "Aubrey", "Jasmine", "Gisele", "Amelia", "Isabella", "Zoe", "Ava", "Camila", "Violet", "Sophia", "Evelyn", "Nicole", "Ashley", "Gracie", "Brianna", "Natalie", "Olivia", "Elizabeth", "Charlotte", "Emma", "Misty"],
                hairList: [
                    // male
                    [{
                            ID: 0,
                            Name: "Close Shave",
                            Collection: "mpbeach_overlays",
                            Overlay: "FM_Hair_Fuzz"
                        },
                        {
                            ID: 1,
                            Name: "Buzzcut",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_M_Hair_001"
                        },
                        {
                            ID: 2,
                            Name: "Faux Hawk",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_M_Hair_002"
                        },
                        {
                            ID: 3,
                            Name: "Hipster",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_M_Hair_003"
                        },
                        {
                            ID: 4,
                            Name: "Side Parting",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_M_Hair_004"
                        },
                        {
                            ID: 5,
                            Name: "Shorter Cut",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_M_Hair_005"
                        },
                        {
                            ID: 6,
                            Name: "Biker",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_M_Hair_006"
                        },
                        {
                            ID: 7,
                            Name: "Ponytail",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_M_Hair_007"
                        },
                        {
                            ID: 8,
                            Name: "Cornrows",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_M_Hair_008"
                        },
                        {
                            ID: 9,
                            Name: "Slicked",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_M_Hair_009"
                        },
                        {
                            ID: 10,
                            Name: "Short Brushed",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_M_Hair_013"
                        },
                        {
                            ID: 11,
                            Name: "Spikey",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_M_Hair_002"
                        },
                        {
                            ID: 12,
                            Name: "Caesar",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_M_Hair_011"
                        },
                        {
                            ID: 13,
                            Name: "Chopped",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_M_Hair_012"
                        },
                        {
                            ID: 14,
                            Name: "Dreads",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_M_Hair_014"
                        },
                        {
                            ID: 15,
                            Name: "Long Hair",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_M_Hair_015"
                        },
                        {
                            ID: 16,
                            Name: "Shaggy Curls",
                            Collection: "multiplayer_overlays",
                            Overlay: "NGBea_M_Hair_000"
                        },
                        {
                            ID: 17,
                            Name: "Surfer Dude",
                            Collection: "multiplayer_overlays",
                            Overlay: "NGBea_M_Hair_001"
                        },
                        {
                            ID: 18,
                            Name: "Short Side Part",
                            Collection: "multiplayer_overlays",
                            Overlay: "NGBus_M_Hair_000"
                        },
                        {
                            ID: 19,
                            Name: "High Slicked Sides",
                            Collection: "multiplayer_overlays",
                            Overlay: "NGBus_M_Hair_001"
                        },
                        {
                            ID: 20,
                            Name: "Long Slicked",
                            Collection: "multiplayer_overlays",
                            Overlay: "NGHip_M_Hair_000"
                        },
                        {
                            ID: 21,
                            Name: "Hipster Youth",
                            Collection: "multiplayer_overlays",
                            Overlay: "NGHip_M_Hair_001"
                        },
                        {
                            ID: 22,
                            Name: "Mullet",
                            Collection: "multiplayer_overlays",
                            Overlay: "NGInd_M_Hair_000"
                        },
                        {
                            ID: 24,
                            Name: "Classic Cornrows",
                            Collection: "mplowrider_overlays",
                            Overlay: "LR_M_Hair_000"
                        },
                        {
                            ID: 25,
                            Name: "Palm Cornrows",
                            Collection: "mplowrider_overlays",
                            Overlay: "LR_M_Hair_001"
                        },
                        {
                            ID: 26,
                            Name: "Lightning Cornrows",
                            Collection: "mplowrider_overlays",
                            Overlay: "LR_M_Hair_002"
                        },
                        {
                            ID: 27,
                            Name: "Whipped Cornrows",
                            Collection: "mplowrider_overlays",
                            Overlay: "LR_M_Hair_003"
                        },
                        {
                            ID: 28,
                            Name: "Zig Zag Cornrows",
                            Collection: "mplowrider2_overlays",
                            Overlay: "LR_M_Hair_004"
                        },
                        {
                            ID: 29,
                            Name: "Snail Cornrows",
                            Collection: "mplowrider2_overlays",
                            Overlay: "LR_M_Hair_005"
                        },
                        {
                            ID: 30,
                            Name: "Hightop",
                            Collection: "mplowrider2_overlays",
                            Overlay: "LR_M_Hair_006"
                        },
                        {
                            ID: 31,
                            Name: "Loose Swept Back",
                            Collection: "mpbiker_overlays",
                            Overlay: "MP_Biker_Hair_000_M"
                        },
                        {
                            ID: 32,
                            Name: "Undercut Swept Back",
                            Collection: "mpbiker_overlays",
                            Overlay: "MP_Biker_Hair_001_M"
                        },
                        {
                            ID: 33,
                            Name: "Undercut Swept Side",
                            Collection: "mpbiker_overlays",
                            Overlay: "MP_Biker_Hair_002_M"
                        },
                        {
                            ID: 34,
                            Name: "Spiked Mohawk",
                            Collection: "mpbiker_overlays",
                            Overlay: "MP_Biker_Hair_003_M"
                        },
                        {
                            ID: 35,
                            Name: "Mod",
                            Collection: "mpbiker_overlays",
                            Overlay: "MP_Biker_Hair_004_M"
                        },
                        {
                            ID: 36,
                            Name: "Layered Mod",
                            Collection: "mpbiker_overlays",
                            Overlay: "MP_Biker_Hair_005_M"
                        },
                        {
                            ID: 72,
                            Name: "Flattop",
                            Collection: "mpgunrunning_overlays",
                            Overlay: "MP_Gunrunning_Hair_M_000_M"
                        },
                        {
                            ID: 73,
                            Name: "Military Buzzcut",
                            Collection: "mpgunrunning_overlays",
                            Overlay: "MP_Gunrunning_Hair_M_001_M"
                        },
                        {
                            ID: 74,
                            Name: "Elvis Cut",
                            Collection: "mpgunrunning_overlays",
                            Overlay: "MP_Gunrunning_Hair_M_001_M"
                        }
                    ],
                    // female
                    [{
                            ID: 0,
                            Name: "Close Shave",
                            Collection: "mpbeach_overlays",
                            Overlay: "FM_Hair_Fuzz"
                        },
                        {
                            ID: 1,
                            Name: "Short",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_F_Hair_001"
                        },
                        {
                            ID: 2,
                            Name: "Layered Bob",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_F_Hair_002"
                        },
                        {
                            ID: 3,
                            Name: "Pigtails",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_F_Hair_003"
                        },
                        {
                            ID: 4,
                            Name: "Ponytail",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_F_Hair_004"
                        },
                        {
                            ID: 5,
                            Name: "Braided Mohawk",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_F_Hair_005"
                        },
                        {
                            ID: 6,
                            Name: "Braids",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_F_Hair_006"
                        },
                        {
                            ID: 7,
                            Name: "Bob",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_F_Hair_007"
                        },
                        {
                            ID: 8,
                            Name: "Faux Hawk",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_F_Hair_008"
                        },
                        {
                            ID: 9,
                            Name: "French Twist",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_F_Hair_009"
                        },
                        {
                            ID: 10,
                            Name: "Long Bob",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_F_Hair_010"
                        },
                        {
                            ID: 11,
                            Name: "Loose Tied",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_F_Hair_011"
                        },
                        {
                            ID: 12,
                            Name: "Pixie",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_F_Hair_012"
                        },
                        {
                            ID: 13,
                            Name: "Shaved Bangs",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_F_Hair_013"
                        },
                        {
                            ID: 14,
                            Name: "Top Knot",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_M_Hair_014"
                        },
                        {
                            ID: 15,
                            Name: "Wavy Bob",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_M_Hair_015"
                        },
                        {
                            ID: 16,
                            Name: "Messy Bun",
                            Collection: "multiplayer_overlays",
                            Overlay: "NGBea_F_Hair_000"
                        },
                        {
                            ID: 17,
                            Name: "Pin Up Girl",
                            Collection: "multiplayer_overlays",
                            Overlay: "NGBea_F_Hair_001"
                        },
                        {
                            ID: 18,
                            Name: "Tight Bun",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_F_Hair_007"
                        },
                        {
                            ID: 19,
                            Name: "Twisted Bob",
                            Collection: "multiplayer_overlays",
                            Overlay: "NGBus_F_Hair_000"
                        },
                        {
                            ID: 20,
                            Name: "Flapper Bob",
                            Collection: "multiplayer_overlays",
                            Overlay: "NGBus_F_Hair_001"
                        },
                        {
                            ID: 21,
                            Name: "Big Bangs",
                            Collection: "multiplayer_overlays",
                            Overlay: "NGBea_F_Hair_001"
                        },
                        {
                            ID: 22,
                            Name: "Braided Top Knot",
                            Collection: "multiplayer_overlays",
                            Overlay: "NGHip_F_Hair_000"
                        },
                        {
                            ID: 23,
                            Name: "Mullet",
                            Collection: "multiplayer_overlays",
                            Overlay: "NGInd_F_Hair_000"
                        },
                        {
                            ID: 25,
                            Name: "Pinched Cornrows",
                            Collection: "mplowrider_overlays",
                            Overlay: "LR_F_Hair_000"
                        },
                        {
                            ID: 26,
                            Name: "Leaf Cornrows",
                            Collection: "mplowrider_overlays",
                            Overlay: "LR_F_Hair_001"
                        },
                        {
                            ID: 27,
                            Name: "Zig Zag Cornrows",
                            Collection: "mplowrider_overlays",
                            Overlay: "LR_F_Hair_002"
                        },
                        {
                            ID: 28,
                            Name: "Pigtail Bangs",
                            Collection: "mplowrider2_overlays",
                            Overlay: "LR_F_Hair_003"
                        },
                        {
                            ID: 29,
                            Name: "Wave Braids",
                            Collection: "mplowrider2_overlays",
                            Overlay: "LR_F_Hair_003"
                        },
                        {
                            ID: 30,
                            Name: "Coil Braids",
                            Collection: "mplowrider2_overlays",
                            Overlay: "LR_F_Hair_004"
                        },
                        {
                            ID: 31,
                            Name: "Rolled Quiff",
                            Collection: "mplowrider2_overlays",
                            Overlay: "LR_F_Hair_006"
                        },
                        {
                            ID: 32,
                            Name: "Loose Swept Back",
                            Collection: "mpbiker_overlays",
                            Overlay: "MP_Biker_Hair_000_F"
                        },
                        {
                            ID: 33,
                            Name: "Undercut Swept Back",
                            Collection: "mpbiker_overlays",
                            Overlay: "MP_Biker_Hair_001_F"
                        },
                        {
                            ID: 34,
                            Name: "Undercut Swept Side",
                            Collection: "mpbiker_overlays",
                            Overlay: "MP_Biker_Hair_002_F"
                        },
                        {
                            ID: 35,
                            Name: "Spiked Mohawk",
                            Collection: "mpbiker_overlays",
                            Overlay: "MP_Biker_Hair_003_F"
                        },
                        {
                            ID: 36,
                            Name: "Bandana and Braid",
                            Collection: "multiplayer_overlays",
                            Overlay: "NG_F_Hair_003"
                        },
                        {
                            ID: 37,
                            Name: "Layered Mod",
                            Collection: "mpbiker_overlays",
                            Overlay: "MP_Biker_Hair_006_F"
                        },
                        {
                            ID: 38,
                            Name: "Skinbyrd",
                            Collection: "mpbiker_overlays",
                            Overlay: "MP_Biker_Hair_004_F"
                        },
                        {
                            ID: 76,
                            Name: "Neat Bun",
                            Collection: "mpgunrunning_overlays",
                            Overlay: "MP_Gunrunning_Hair_F_000_F"
                        },
                        {
                            ID: 77,
                            Name: "Short Bob",
                            Collection: "mpgunrunning_overlays",
                            Overlay: "MP_Gunrunning_Hair_F_001_F"
                        }
                    ]
                ],
                eyeColor: ["Green", "Emerald", "Light Blue", "Ocean Blue", "Light Brown", "Dark Brown", "Hazel", "Dark Gray", "Light Gray", "Pink", "Yellow", "Purple", "Blackout", "Shades of Gray", "Tequila Sunrise", "Atomic", "Warp", "ECola", "Space Ranger", "Ying Yang", "Bullseye", "Lizard", "Dragon", "Extra Terrestrial", "Goat", "Smiley", "Possessed", "Demon", "Infected", "Alien", "Undead", "Zombie"],
                eyebrows: ["None", "Balanced", "Fashion", "Cleopatra", "Quizzical", "Femme", "Seductive", "Pinched", "Chola", "Triomphe", "Carefree", "Curvaceous", "Rodent", "Double Tram", "Thin", "Penciled", "Mother Plucker", "Straight and Narrow", "Natural", "Fuzzy", "Unkempt", "Caterpillar", "Regular", "Mediterranean", "Groomed", "Bushels", "Feathered", "Prickly", "Monobrow", "Winged", "Triple Tram", "Arched Tram", "Cutouts", "Fade Away", "Solo Tram"],
                beard: ["None", "Light Stubble", "Balbo", "Circle Beard", "Goatee", "Chin", "Chin Fuzz", "Pencil Chin Strap", "Scruffy", "Musketeer", "Mustache", "Trimmed Beard", "Stubble", "Thin Circle Beard", "Horseshoe", "Pencil and 'Chops", "Chin Strap Beard", "Balbo and Sideburns", "Mutton Chops", "Scruffy Beard", "Curly", "Curly & Deep Stranger", "Handlebar", "Faustic", "Otto & Patch", "Otto & Full Stranger", "Light Franz", "The Hampstead", "The Ambrose", "Lincoln Curtain"],
                tops: [
                    [{
                        name: "T-Shirt weiß",
                        id: 0
                    }, ],
                    [{
                        name: "T-Shirt weiß",
                        id: 0
                    }, ]
                ],
                legs: [
                    [{
                            name: "Skinny Jeans Schwarz",
                            id: 4
                        },
                        {
                            name: "Jogger kurz braun",
                            id: 80
                        },
                        {
                            name: "Kurze Hose schwarz",
                            id: 12
                        },
                    ],
                    [{
                            name: "Enge Jeans blau",
                            id: 0
                        },
                        {
                            name: "Jogger kurz dunkelbraun",
                            id: 82
                        },
                        {
                            name: "Falten Rock Karo",
                            id: 12
                        },
                    ]
                ],
                shoes: [
                    [{
                            name: "Turnschuhe schwarz - weiß",
                            id: 1
                        },
                        {
                            name: "Retro Sneaker weiß",
                            id: 9
                        },
                        {
                            name: "Timberland Boots braun",
                            id: 65
                        },
                    ],
                    [{
                            name: "Turnschuh weiß/grau",
                            id: 1
                        },
                        {
                            name: "Ballerina schwarz",
                            id: 13
                        },
                        {
                            name: "Stöckelschuhe schwarz",
                            id: 0
                        },
                    ]
                ],
                wrinkle: ["None", "Crow's Feet", "First Signs", "Middle Aged", "Worry Lines", "Depression", "Distinguished", "Aged", "Weathered", "Wrinkled", "Sagging", "Tough Life", "Vintage", "Retired", "Junkie", "Geriatric"],
                makeup: ["None", "Smoky Black", "Bronze", "Soft Gray", "Retro Glam", "Natural Look", "Cat Eyes", "Chola", "Vamp", "Vinewood Glamour", "Bubblegum", "Aqua Dream", "Pin Up", "Purple Passion", "Smoky Cat Eye", "Smoldering Ruby", "Pop Princess"],
                lipstick: ["None", "Color Matte", "Color Gloss", "Lined Matte", "Lined Gloss", "Heavy Lined Matte", "Heavy Lined Gloss", "Lined Nude Matte", "Liner Nude Gloss", "Smudged", "Geisha"],
                sunDamage: ["None", "Uneven", "Sandpaper", "Patchy", "Rough", "Leathery", "Textured", "Coarse", "Rugged", "Creased", "Cracked", "Gritty"],
                freckles: ["None", "Cherub", "All Over", "Irregular", "Dot Dash", "Over the Bridge", "Baby Doll", "Pixie", "Sun Kissed", "Beauty Marks", "Line Up", "Modelesque", "Occasional", "Speckled", "Rain Drops", "Double Dip", "One Sided", "Pairs", "Growth"],
                blemishes: ["None", "Measles", "Pimples", "Spots", "Break Out", "Blackheads", "Build Up", "Pustules", "Zits", "Full Acne", "Acne", "Cheek Rash", "Face Rash", "Picker", "Puberty", "Eyesore", "Chin Rash", "Two Face", "T Zone", "Greasy", "Marked", "Acne Scarring", "Full Acne Scarring", "Cold Sores", "Impetigo"],
            },
            gender: 0,
            camArea: "face",
            undoStack: [],
            lastState: null,
            initial: null,
            restoring: false,
            pushPending: false,
            dragX: null,
            dragRest: 0,
            // Phase 4 – neue Oberfläche
            visited: ["parents"],
            palettes: { hair: [], makeup: [] },
            confirmFinish: false,
            hairSearch: "",
            portraitFailed: {},
        }
    },
    computed: {
        /** Bereiche der neuen Oberfläche (Klinik ohne Behaarung/Kleidung, Neuerstellung ohne Kleidung) */
        sections: function () {
            return SECTIONS.filter((s) => this.areaVisible(s.key))
        },
        progress: function () {
            const keys = this.sections.map((s) => s.key)
            return Math.round((keys.filter((k) => this.visited.includes(k)).length / keys.length) * 100)
        },
        missing: function () {
            return this.sections.filter((s) => !this.visited.includes(s.key))
        },
        faceGroups: function () {
            const groups = []
            for (const [group, label, id, key] of FACE_SLIDERS) {
                let g = groups.find((x) => x.name === group)
                if (!g) groups.push((g = { name: group, sliders: [] }))
                g.sliders.push({ label, id, key })
            }
            return groups
        },
        sectionOverlays: function () {
            return (OVERLAYS_BY_SECTION[this.window] || []).map((k) => Object.assign({ key: k }, OVERLAYS[k])).filter((o) => !o.male || this.gender == 0)
        },
        hairOptions: function () {
            const q = this.hairSearch.trim().toLowerCase()
            return (this.output.hairList[this.gender] || []).map((h, i) => ({ i, name: h.Name })).filter((h) => !q || h.name.toLowerCase().includes(q))
        },
        sectionLabel: function () {
            const s = SECTIONS.find((x) => x.key === this.window)
            return s ? s.label : ""
        },
    },
    methods: {
        /* ---------- Phase 4: neue Oberfläche ---------- */
        open: function (key) {
            if (!this.visited.includes(key)) this.visited.push(key)
            this.confirmFinish = false
            this.tab(key)
        },
        /** Auswahl aus einer Liste – gleiche Wirkung wie die Pfeile der alten Oberfläche (right/left) */
        choose: function (side, i) {
            if (side == "mother") {
                this.selected.selectedMother = i
                this.parents.selectedMother = this.output.mothers[i]
                this.setParents()
            } else if (side == "father") {
                this.selected.selectedFather = i
                this.parents.selectedFather = this.output.fathers[i]
                this.setParents()
            } else if (side == "eyeColor") {
                this.appearance.eyeColorSelected = i
                this.setEye()
            } else if (side == "hair") {
                this.appearance.hairListSelected = i
                this.setCloth(2, this.output.hairList[this.gender][i].ID)
            } else if (side == "tops") {
                this.cloth.topSelected = i
                this.setCloth(11, this.output.tops[this.gender][i].id)
            } else if (side == "legs") {
                this.cloth.legSelected = i
                this.setCloth(4, this.output.legs[this.gender][i].id)
            } else if (side == "shoes") {
                this.cloth.shoeSelected = i
                this.setCloth(6, this.output.shoes[this.gender][i].id)
            }
        },
        /** Overlay anwenden (Auswahl, Farben, Deckkraft wie setHeadOverlay der alten Oberfläche) */
        applyOverlay: function (o) {
            const g = this[o.group]
            this.setHeadOverlay(o.id, g[o.sel], o.primary ? g[o.primary] : 0, o.secondary ? g[o.secondary] : 0, g[o.opacity])
        },
        chooseOverlay: function (o, i) {
            this[o.group][o.sel] = i
            this.applyOverlay(o)
        },
        /** Live-Vorschau beim Ziehen ohne eigenen Rückgängig-Schritt; beim Loslassen zählt die Änderung einmal */
        live: function (fn) {
            const was = this.restoring
            this.restoring = true
            try { fn() } finally { this.restoring = was }
        },
        setFaceLive: function (s, value, done) {
            this.face[s.key] = Number(value)
            if (done) this.setFace(s.id, this.face[s.key])
            else this.live(() => this.setFace(s.id, this.face[s.key]))
        },
        setParentsLive: function (field, value, done) {
            this.parents[field] = Number(value)
            if (done) this.setParents()
            else this.live(() => this.setParents())
        },
        setOverlayValue: function (o, field, value, done) {
            this[o.group][field] = Number(value)
            if (done) this.applyOverlay(o)
            else this.live(() => this.applyOverlay(o))
        },
        setHairColorIndex: function (which, i) {
            this.appearance[which] = i
            this.setHairColor(this.appearance.primaryColor, this.appearance.secondaryColor)
        },
        setOverlayColor: function (o, which, i) {
            this[o.group][o[which]] = i
            this.applyOverlay(o)
        },
        /** Farbe einer Palette (vom Client aus dem Spiel gelesen); bis dahin Graustufe */
        swatch: function (palette, i) {
            const c = this.palettes[palette] && this.palettes[palette][i]
            return c ? "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")" : "hsl(0,0%," + (20 + (i % 8) * 8) + "%)"
        },
        /** CREATORFARBE 16.12.2026: Palette als CSS-Farben für die Farbauswahl */
        paletteCss: function (palette) {
            return Array.from({ length: 64 }, (_, i) => this.swatch(palette, i))
        },
        pickHairColor: function (which, i) {
            this.setHairColorIndex(which ? "secondaryColor" : "primaryColor", i)
        },
        /** altes Design: Farbe eines Overlays (Augenbrauen, Bart, Makeup, Lippenstift) */
        pickOldOverlay: function (key, which, i) {
            const o = OVERLAYS[key]
            this.setOverlayColor(o, which ? "secondary" : "primary", i)
        },
        setPalettes: function (json) {
            try {
                const p = JSON.parse(json)
                this.palettes = { hair: p.hair || [], makeup: p.makeup || [] }
            } catch (e) { /* bleibt Graustufe */ }
        },
        portrait: function (id) {
            return "https://nui-img/char_creator_portraits/" + portraitName(id)
        },
        /** „Fertig“-Prüfung: noch nicht angesehene Bereiche nennen, zweiter Klick bestätigt */
        finish: function () {
            if (this.missing.length && !this.confirmFinish) {
                this.confirmFinish = true
                return
            }
            this.confirmFinish = false
            if (this.beautifyCharakter) this.change()
            else this.complete()
        },
        turn: function (side) {
            if (side == "right") {
                mp.trigger('createChar_rightCam');
            } else if (side == "left") {
                mp.trigger('createChar_leftCam');
            }
        },
        tab: function (name) {
            this.window = name
            this.camArea = name == "cloth" ? "body" : "face"
            if (name == "cloth") {
                mp.trigger("cloth")
            } else {
                mp.trigger("face")
            }
        },
        /* ---------- Kamera ---------- */
        cam: function (area) {
            this.camArea = area
            mp.trigger("createChar_camArea", area)
        },
        dragStart: function (e) { this.dragX = e.clientX; this.dragRest = 0 },
        dragMove: function (e) {
            if (this.dragX === null || !(e.buttons & 1)) { this.dragX = null; return }
            this.dragRest += e.clientX - this.dragX
            this.dragX = e.clientX
            // gebündelt, damit nicht jede Mausbewegung ein Event ist
            if (Math.abs(this.dragRest) >= 6) { mp.trigger("createChar_camRotate", this.dragRest); this.dragRest = 0 }
        },
        dragEnd: function () { this.dragX = null },
        wheel: function (e) { mp.trigger("createChar_camZoom", e.deltaY < 0 ? 1 : -1) },
        /* ---------- Rückgängig / Zurücksetzen / Zufall ---------- */
        snapshot: function () {
            const o = {}
            for (const k of STATE_KEYS) o[k] = this[k]
            return JSON.stringify(o)
        },
        /** vor jeder Änderung: alten Stand merken (mehrere Aufrufe im selben Takt = ein Schritt) */
        record: function () {
            if (this.restoring) return
            if (!this.pushPending) {
                this.pushPending = true
                if (this.lastState) {
                    this.undoStack.push(this.lastState)
                    if (this.undoStack.length > UNDO_MAX) this.undoStack.shift()
                }
                this.$nextTick(() => { this.pushPending = false; this.lastState = this.snapshot() })
            }
        },
        resetHistory: function () {
            this.undoStack = []
            this.lastState = this.snapshot()
            this.initial = this.lastState
        },
        restore: function (json, keys) {
            const o = JSON.parse(json)
            for (const k of keys || STATE_KEYS) if (o[k]) this[k] = Object.assign({}, this[k], o[k])
        },
        /** Änderung ohne eigenen Rückgängig-Schritt anwenden (Rückgängig/Zufall/Zurücksetzen erledigen das selbst) */
        silently: function (fn) {
            this.restoring = true
            try { fn() } finally { this.restoring = false }
            this.lastState = this.snapshot()
        },
        undo: function () {
            const prev = this.undoStack.pop()
            if (!prev) return
            this.silently(() => {
                this.restore(prev)
                for (const area of this.areas()) this.applyArea(area)
            })
        },
        areas: function () {
            return Object.keys(AREA_KEYS).filter((a) => this.areaVisible(a))
        },
        areaVisible: function (area) {
            if (area == "hairy") return !this.beautifyCharakter
            if (area == "cloth") return !this.beautifyCharakter && !this.recreate
            return true
        },
        /** Bereich auf den Startwert (Ersterstellung: Standard; Neuerstellung/Klinik: Aussehen beim Öffnen) */
        resetArea: function () {
            if (!this.initial || !AREA_KEYS[this.window]) return
            const before = this.snapshot()
            this.silently(() => {
                this.restore(this.initial, AREA_KEYS[this.window])
                this.applyArea(this.window)
            })
            if (before != this.lastState) this.pushUndo(before)
        },
        randomArea: function (all) {
            const list = all ? this.areas() : [this.window]
            const before = this.snapshot()
            this.silently(() => {
                for (const area of list) {
                    if (!this.areaVisible(area)) continue
                    this.randomize(area)
                    this.applyArea(area)
                }
            })
            this.pushUndo(before)
        },
        pushUndo: function (state) {
            this.undoStack.push(state)
            if (this.undoStack.length > UNDO_MAX) this.undoStack.shift()
        },
        randomize: function (area) {
            const o = this.output
            if (area == "parents") {
                this.selected.selectedMother = rnd(o.motherNames.length)
                this.selected.selectedFather = rnd(o.fatherNames.length)
                this.parents.selectedMother = o.mothers[this.selected.selectedMother]
                this.parents.selectedFather = o.fathers[this.selected.selectedFather]
                this.parents.resemblace = rnd(101)
                this.parents.skinTone = rnd(101)
            } else if (area == "appearance") {
                this.appearance.eyeColorSelected = rnd(9) // natürliche Augenfarben
                if (!this.beautifyCharakter) this.appearance.hairListSelected = rnd(o.hairList[this.gender].length)
                this.appearance.primaryColor = rnd(19) // natürliche Haarfarben
                this.appearance.secondaryColor = rnd(19)
            } else if (area == "face") {
                for (const k of FACE_KEYS) this.face[k] = Math.round((Math.random() + Math.random() - 1) * 60)
            } else if (area == "hairy") {
                this.hairy.eyebrowsSelected = between(1, o.eyebrows.length - 1)
                this.hairy.eyebrowsPrimary = this.appearance.primaryColor
                this.hairy.eyebrowsSecondary = this.appearance.secondaryColor
                this.hairy.eyebrowsTransparency = between(60, 100)
                if (this.gender == 0) {
                    this.hairy.beardSelected = chance(0.3) ? 0 : between(1, o.beard.length - 1)
                    this.hairy.beardPrimary = this.appearance.primaryColor
                    this.hairy.beardSecondary = this.appearance.secondaryColor
                    this.hairy.beardTransparency = between(50, 100)
                }
            } else if (area == "makeup") {
                const p = this.gender == 1 ? 0.5 : 0.1
                this.makeup.makeupSelected = chance(p) ? between(1, o.makeup.length - 1) : 0
                this.makeup.makeupPrimary = rnd(64)
                this.makeup.makeupSecondary = rnd(64)
                this.makeup.makeupTransparency = between(40, 100)
                this.makeup.lipstickSelected = chance(p) ? between(1, o.lipstick.length - 1) : 0
                this.makeup.lipstickPrimary = rnd(64)
                this.makeup.lipstickSecondary = rnd(64)
                this.makeup.lipstickTransparency = between(40, 100)
            } else if (area == "marks") {
                this.marks.frecklesSelected = chance(0.35) ? between(1, o.freckles.length - 1) : 0
                this.marks.frecklesTransparency = between(20, 80)
                this.marks.blemishesSelected = chance(0.2) ? between(1, o.blemishes.length - 1) : 0
                this.marks.blemishesTransparency = between(20, 80)
                this.marks.sunDamageSelected = chance(0.2) ? between(1, o.sunDamage.length - 1) : 0
                this.marks.sunDamageTransparency = between(20, 80)
            } else if (area == "age") {
                this.age.wrinkleSelected = chance(0.5) ? between(1, o.wrinkle.length - 1) : 0
                this.age.transparency = between(20, 80)
            } else if (area == "cloth") {
                this.cloth.topSelected = rnd(o.tops[this.gender].length)
                this.cloth.legSelected = rnd(o.legs[this.gender].length)
                this.cloth.shoeSelected = rnd(o.shoes[this.gender].length)
            }
        },
        /** aktuellen Stand eines Bereichs auf den Ped anwenden (über die bestehenden set*-Methoden) */
        applyArea: function (area) {
            const h = this.hairy, m = this.makeup, k = this.marks, o = this.output
            if (area == "parents") this.setParents()
            else if (area == "appearance") {
                this.setEye()
                this.setHairColor(this.appearance.primaryColor, this.appearance.secondaryColor)
                if (!this.beautifyCharakter) {
                    const hair = o.hairList[this.gender][this.appearance.hairListSelected]
                    if (hair) this.setCloth(2, hair.ID)
                }
            } else if (area == "face") FACE_KEYS.forEach((key, i) => this.setFace(i, Number(this.face[key]) || 0))
            else if (area == "hairy") {
                this.setHeadOverlay(2, h.eyebrowsSelected, h.eyebrowsPrimary, h.eyebrowsSecondary, h.eyebrowsTransparency)
                if (this.gender == 0) this.setHeadOverlay(1, h.beardSelected, h.beardPrimary, h.beardSecondary, h.beardTransparency)
            } else if (area == "makeup") {
                this.setHeadOverlay(4, m.makeupSelected, m.makeupPrimary, m.makeupSecondary, m.makeupTransparency)
                this.setHeadOverlay(8, m.lipstickSelected, m.lipstickPrimary, m.lipstickSecondary, m.lipstickTransparency)
            } else if (area == "marks") {
                this.setHeadOverlay(0, k.blemishesSelected, 0, 0, k.blemishesTransparency)
                this.setHeadOverlay(9, k.frecklesSelected, 0, 0, k.frecklesTransparency)
                this.setHeadOverlay(7, k.sunDamageSelected, 0, 0, k.sunDamageTransparency)
            } else if (area == "age") this.setHeadOverlay(3, this.age.wrinkleSelected, this.age.primaryColor, this.age.secondaryColor, this.age.transparency)
            else if (area == "cloth" && this.areaVisible("cloth")) {
                this.setCloth(6, o.shoes[this.gender][this.cloth.shoeSelected].id)
                this.setCloth(4, o.legs[this.gender][this.cloth.legSelected].id)
                this.setCloth(11, o.tops[this.gender][this.cloth.topSelected].id)
            }
        },
        complete: function () {
            if(!this.beautifyCharakter){
                // Neuerstellung durch das Team: Kleidung bleibt, nur die Frisur kommt aus dem Creator
                if(!this.recreate){
                    this.setCloth(6, this.output.shoes[this.gender][this.cloth.shoeSelected].id)
                    this.setCloth(4, this.output.legs[this.gender][this.cloth.legSelected].id)
                    this.setCloth(11, this.output.tops[this.gender][this.cloth.topSelected].id)
                }
                this.setCloth(2, this.output.hairList[this.gender][this.appearance.hairListSelected].ID)
            }
            mp.trigger('createChar_complete')
            mp.trigger('mouse_set', false)
            this.dismiss()
        },
        right: function (side) {
            if (side == "mother") {
                if (this.selected.selectedMother == this.output.motherNames.length - 1) {
                    this.selected.selectedMother = 0
                } else {
                    this.selected.selectedMother++;
                }
                this.parents.selectedMother = this.output.mothers[this.selected.selectedMother]
                this.setParents()
            } else if (side == "father") {
                if (this.selected.selectedFather == this.output.fatherNames.length - 1) {
                    this.selected.selectedFather = 0
                } else {
                    this.selected.selectedFather++;
                }
                this.parents.selectedFather = this.output.fathers[this.selected.selectedFather]
                this.setParents()
            } else if (side == "eyeColor") {
                if (this.appearance.eyeColorSelected == this.output.eyeColor.length - 1) {
                    this.appearance.eyeColorSelected = 0
                } else {
                    this.appearance.eyeColorSelected++;
                }
                this.setEye()
            } else if (side == "hair") {
                if (this.appearance.hairListSelected == this.output.hairList[this.gender].length - 1) {
                    this.appearance.hairListSelected = 0
                } else {
                    this.appearance.hairListSelected++;
                }
                this.setCloth(2, this.output.hairList[this.gender][this.appearance.hairListSelected].ID)
            } else if (side == "eyebrows") {
                if (this.hairy.eyebrowsSelected == this.output.eyebrows.length - 1) {
                    this.hairy.eyebrowsSelected = 0
                } else {
                    this.hairy.eyebrowsSelected++;
                }
                this.setHeadOverlay(2, this.hairy.eyebrowsSelected, this.hairy.eyebrowsPrimary, this.hairy.eyebrowsSecondary, this.hairy.eyebrowsTransparency)
            } else if (side == "beard") {
                if (this.hairy.beardSelected == this.output.beard.length - 1) {
                    this.hairy.beardSelected = 0
                } else {
                    this.hairy.beardSelected++;
                }
                this.setHeadOverlay(1, this.hairy.beardSelected, this.hairy.beardPrimary, this.hairy.beardSecondary, this.hairy.beardTransparency)
            } else if (side == "tops") {
                if (this.cloth.topSelected == this.output.tops[this.gender].length - 1) {
                    this.cloth.topSelected = 0
                } else {
                    this.cloth.topSelected++;
                }
                this.setCloth(11, this.output.tops[this.gender][this.cloth.topSelected].id)
            } else if (side == "legs") {
                if (this.cloth.legSelected == this.output.legs[this.gender].length - 1) {
                    this.cloth.legSelected = 0
                } else {
                    this.cloth.legSelected++;
                }
                this.setCloth(4, this.output.legs[this.gender][this.cloth.legSelected].id)
            } else if (side == "shoes") {
                if (this.cloth.shoeSelected == this.output.shoes[this.gender].length - 1) {
                    this.cloth.shoeSelected = 0
                } else {
                    this.cloth.shoeSelected++;
                }
                this.setCloth(6, this.output.shoes[this.gender][this.cloth.shoeSelected].id)
            } else if (side == "age") {
                if (this.age.wrinkleSelected == this.output.wrinkle.length - 1) {
                    this.age.wrinkleSelected = 0
                } else {
                    this.age.wrinkleSelected++;
                }
                this.setHeadOverlay(3, this.age.wrinkleSelected, this.age.primaryColor, this.age.secondaryColor, this.age.transparency)
            } else if (side == "makeup") {
                if (this.makeup.makeupSelected == this.output.makeup.length - 1) {
                    this.makeup.makeupSelected = 0
                } else {
                    this.makeup.makeupSelected++;
                }
                this.setHeadOverlay(4, this.makeup.makeupSelected, this.makeup.makeupPrimary, this.makeup.makeupSecondary, this.makeup.makeupTransparency)
            } else if (side == "lipstick") {
                if (this.makeup.lipstickSelected == this.output.lipstick.length - 1) {
                    this.makeup.lipstickSelected = 0
                } else {
                    this.makeup.lipstickSelected++;
                }
                this.setHeadOverlay(8, this.makeup.lipstickSelected, this.makeup.lipstickPrimary, this.makeup.lipstickSecondary, this.makeup.lipstickTransparency)
            } else if (side == "freckles") {
                if (this.marks.frecklesSelected == this.output.freckles.length - 1) {
                    this.marks.frecklesSelected = 0
                } else {
                    this.marks.frecklesSelected++;
                }
                this.setHeadOverlay(9, this.marks.frecklesSelected, 0, 0, this.marks.frecklesTransparency)
            } else if (side == "blemishes") {
                if (this.marks.blemishesSelected == this.output.blemishes.length - 1) {
                    this.marks.blemishesSelected = 0
                } else {
                    this.marks.blemishesSelected++;
                }
                this.setHeadOverlay(0, this.marks.blemishesSelected, 0, 0, this.marks.blemishesTransparency)
            } else if (side == "sunDamage") {
                if (this.marks.sunDamageSelected == this.output.sunDamage.length - 1) {
                    this.marks.sunDamageSelected = 0
                } else {
                    this.marks.sunDamageSelected++;
                }
                this.setHeadOverlay(7, this.marks.sunDamageSelected, 0, 0, this.marks.sunDamageTransparency)
            }
        },
        left: function (side) {
            if (side == "mother") {
                if (this.selected.selectedMother == 0) {
                    this.selected.selectedMother = this.output.motherNames.length - 1
                } else {
                    this.selected.selectedMother--;
                }
                this.parents.selectedMother = this.output.mothers[this.selected.selectedMother]
                this.setParents()
            } else if (side == "father") {
                if (this.selected.selectedFather == 0) {
                    this.selected.selectedFather = this.output.fatherNames.length - 1
                } else {
                    this.selected.selectedFather--;
                }
                this.parents.selectedFather = this.output.fathers[this.selected.selectedFather]
                this.setParents()
            } else if (side == "eyeColor") {
                if (this.appearance.eyeColorSelected == 0) {
                    this.appearance.eyeColorSelected = this.output.eyeColor.length - 1
                } else {
                    this.appearance.eyeColorSelected--;
                }
                this.setEye()
            } else if (side == "hair") {
                if (this.appearance.hairListSelected == 0) {
                    this.appearance.hairListSelected = this.output.hairList[this.gender].length - 1
                } else {
                    this.appearance.hairListSelected--;
                }
                this.setCloth(2, this.output.hairList[this.gender][this.appearance.hairListSelected].ID)
            } else if (side == "eyebrows") {
                if (this.hairy.eyebrowsSelected == 0) {
                    this.hairy.eyebrowsSelected = this.output.eyebrows.length - 1
                } else {
                    this.hairy.eyebrowsSelected--;
                }
                this.setHeadOverlay(2, this.hairy.eyebrowsSelected, this.hairy.eyebrowsPrimary, this.hairy.eyebrowsSecondary, this.hairy.eyebrowsTransparency)
            } else if (side == "beard") {
                if (this.hairy.beardSelected == 0) {
                    this.hairy.beardSelected = this.output.beard.length - 1
                } else {
                    this.hairy.beardSelected--;
                }
                this.setHeadOverlay(1, this.hairy.beardSelected, this.hairy.beardPrimary, this.hairy.beardSecondary, this.hairy.beardTransparency)
            } else if (side == "tops") {
                if (this.cloth.topSelected == 0) {
                    this.cloth.topSelected = this.output.tops[this.gender].length - 1
                } else {
                    this.cloth.topSelected--;
                }
                this.setCloth(11, this.output.tops[this.gender][this.cloth.topSelected].id)
            } else if (side == "legs") {
                if (this.cloth.legSelected == 0) {
                    this.cloth.legSelected = this.output.legs[this.gender].length - 1
                } else {
                    this.cloth.legSelected--;
                }
                this.setCloth(4, this.output.legs[this.gender][this.cloth.legSelected].id)
            } else if (side == "shoes") {
                if (this.cloth.shoeSelected == 0) {
                    this.cloth.shoeSelected = this.output.shoes[this.gender].length - 1
                } else {
                    this.cloth.shoeSelected--;
                }
                this.setCloth(6, this.output.shoes[this.gender][this.cloth.shoeSelected].id)
            } else if (side == "age") {
                if (this.age.wrinkleSelected == 0) {
                    this.age.wrinkleSelected = this.output.wrinkle.length - 1
                } else {
                    this.age.wrinkleSelected--;
                }
                this.setHeadOverlay(3, this.age.wrinkleSelected, this.age.primaryColor, this.age.secondaryColor, this.age.transparency)
            } else if (side == "makeup") {
                if (this.makeup.makeupSelected == 0) {
                    this.makeup.makeupSelected = this.output.makeup.length - 1
                } else {
                    this.makeup.makeupSelected--;
                }
                this.setHeadOverlay(4, this.makeup.makeupSelected, this.makeup.makeupPrimary, this.makeup.makeupSecondary, this.makeup.makeupTransparency)
            } else if (side == "lipstick") {
                if (this.makeup.lipstickSelected == 0) {
                    this.makeup.lipstickSelected = this.output.lipstick.length - 1
                } else {
                    this.makeup.lipstickSelected--;
                }
                this.setHeadOverlay(8, this.makeup.lipstickSelected, this.makeup.lipstickPrimary, this.makeup.lipstickSecondary, this.makeup.lipstickTransparency)
            } else if (side == "freckles") {
                if (this.marks.frecklesSelected == 0) {
                    this.marks.frecklesSelected = this.output.freckles.length - 1
                } else {
                    this.marks.frecklesSelected--;
                }
                this.setHeadOverlay(9, this.marks.frecklesSelected, 0, 0, this.marks.frecklesTransparency)
            } else if (side == "blemishes") {
                if (this.marks.blemishesSelected == 0) {
                    this.marks.blemishesSelected = this.output.blemishes.length - 1
                } else {
                    this.marks.blemishesSelected--;
                }
                this.setHeadOverlay(0, this.marks.blemishesSelected, 0, 0, this.marks.blemishesTransparency)
            } else if (side == "sunDamage") {
                if (this.marks.sunDamageSelected == 0) {
                    this.marks.sunDamageSelected = this.output.sunDamage.length - 1
                } else {
                    this.marks.sunDamageSelected--;
                }
                this.setHeadOverlay(7, this.marks.sunDamageSelected, 0, 0, this.marks.sunDamageTransparency)
            }
        },
        setFace: function (id, value) {
            this.record()
            mp.trigger("createChar_setFace", id, (value * 0.01))
        },
        setParents: function () {
            this.record()
            mp.trigger("createChar_setParents", this.parents.selectedMother, this.parents.selectedFather, (this.parents.resemblace * 0.01), (this.parents.skinTone * 0.01))
        },
        setEye: function () {
            this.record()
            mp.trigger("createChar_setEye", this.appearance.eyeColorSelected)
        },
        setHairColor: function (primary, secondary) {
            this.record()
            mp.trigger("createChar_setHaircolor", primary, secondary)
        },
        setCloth: function (id, cloth) {
            this.record()
            mp.trigger("createChar_setCloth", id, cloth, 0)
        },
        beautifyChar: function () {
            this.beautifyCharakter = true
        },
        setHeadOverlay: function (id, index, primary, secondary, transparency) {
            this.record()
            mp.trigger("createChar_setHeadOverlay", id, index, (transparency * 0.01), primary, secondary)
        },
        change: function() {
            mp.trigger("createChar_sendNewData", JSON.stringify(this.appearance), JSON.stringify(this.face), JSON.stringify(this.parents), JSON.stringify(this.marks), JSON.stringify(this.makeup), JSON.stringify(this.age));
            mp.trigger('mouse_set', false);
            this.dismiss()
        },
        exit: function() {
            mp.trigger("createChar_exit");
            mp.trigger('mouse_set', false);
            this.dismiss()
        },
        setLoadedData: function (value) {
            var temp = JSON.parse(value)
            this.appearance = temp.appearance
            this.face = temp.facefeatures
            this.parents = temp.parents
            this.marks = temp.marks
            this.makeup = temp.makeup
            this.age = temp.age

            this.beautifyCharakter = true
            this.$nextTick(() => this.resetHistory())
        },
        setRecreateData: function (value) {
            var temp = JSON.parse(value)
            this.recreate = true
            this.beautifyCharakter = false
            this.gender = editorGender(temp.gender)
            this.appearance = Object.assign({}, this.appearance, temp.appearance)
            this.face = Object.assign({}, this.face, temp.facefeatures)
            this.parents = Object.assign({}, this.parents, temp.parents)
            this.marks = Object.assign({}, this.marks, temp.marks)
            this.makeup = Object.assign({}, this.makeup, temp.makeup)
            this.age = Object.assign({}, this.age, temp.age)
            // Server liefert die Haar-Komponente (Drawable), die Liste braucht den Index
            var list = this.output.hairList[this.gender] || []
            var drawable = temp.appearance.hairListSelected
            var idx = list.findIndex(function (h) { return h.ID == drawable })
            this.appearance.hairListSelected = idx >= 0 ? idx : 0
            if (idx >= 0) this.setCloth(2, list[idx].ID)
            this.$nextTick(() => this.resetHistory())
        },
        setGender: function (gender) {
            // CREATORBART 16.12.2026: Server schickt 1 = Mann (characters.gender), die Listen des Editors sind [0] = Mann,
            // [1] = Frau. Der Fix OPEN-07/BUG-15 hatte 1 direkt übernommen → Männer bekamen Frauenfrisuren und keinen Bart.
            this.gender = editorGender(gender)
            if(!this.beautifyCharakter && !this.recreate){
                // Unterhemd „keins“: Mann 15, Frau 14 (Bestand)
                mp.trigger("createChar_setCloth", 8, this.gender == 0 ? 15 : 14, 0)
                // CREATORELTERN 16.12.2026: Ähnlichkeit/Hautton 50/50 gleich auf den Ped (sonst erst nach dem ersten Regler)
                this.setParents()

                this.setCloth(6, this.output.shoes[this.gender][this.cloth.shoeSelected].id)
                this.setCloth(2, this.output.hairList[this.gender][this.appearance.hairListSelected].ID)
                this.setCloth(4, this.output.legs[this.gender][this.cloth.legSelected].id)
                this.setCloth(11, this.output.tops[this.gender][this.cloth.topSelected].id)
            }
            this.$nextTick(() => this.resetHistory())
        },
    },
    mounted: function () {
        mp.trigger('createChar_requestGender');
        mp.trigger('createChar_requestPalettes');
        mp.trigger('mouse_set', true);
        this.resetHistory()
        window.addEventListener("mouseup", this.dragEnd)
    },
    beforeDestroy: function () {
        window.removeEventListener("mouseup", this.dragEnd)
    }
})