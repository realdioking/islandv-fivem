/**
 * Handy-Hintergründe (Server: phone/apps.ts WALLPAPER_COUNT = Länge dieser Liste).
 * 0 = Standard (Design „Neu“: Verlauf, „Alt“: bg1), danach die Bilder aus assets/window/Smartphone/bg.
 */
const FILES = ['bg1.png', 'bg2.jpg', 'bg3.jpg', 'bg4.jpg', 'bg5.png', 'bg6.png']

export const WALLPAPERS = [null, ...FILES.map((f) => require('@/assets/window/Smartphone/bg/' + f))]

/** CSS-Hintergrund für eine Auswahl; null = Standard des jeweiligen Designs */
export function wallpaperStyle(id) {
    const url = WALLPAPERS[id]
    return url ? { backgroundImage: 'url(' + url + ')', backgroundSize: 'cover', backgroundPosition: 'center' } : null
}
