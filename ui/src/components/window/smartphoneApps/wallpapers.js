/**
 * Handy-Hintergründe (Server: phone/apps.ts WALLPAPER_COUNT = Länge dieser Liste).
 * 0 = Standard (Design „Neu“: Verlauf, „Alt“: bg1), danach die Bilder aus assets/window/Smartphone/bg.
 *
 * Vue-3-Migration Schritt 1 (14.12.2026): statt des dynamischen webpack-`require('@/assets/…/bg/' + f)` feste Imports
 * (Vite kennt kein `require`). Reihenfolge unverändert (bg1 … bg6 = Auswahl 1 … 6); jeder Import liefert wie vorher die
 * URL der gehashten Bilddatei.
 */
import bg1 from '@/assets/window/Smartphone/bg/bg1.webp'
import bg2 from '@/assets/window/Smartphone/bg/bg2.jpg'
import bg3 from '@/assets/window/Smartphone/bg/bg3.jpg'
import bg4 from '@/assets/window/Smartphone/bg/bg4.jpg'
import bg5 from '@/assets/window/Smartphone/bg/bg5.webp'
import bg6 from '@/assets/window/Smartphone/bg/bg6.webp'
// WALLPAPER2 18.12.2026: Bilder des Betreibers (Auswahl 7 … 14)
import bg7 from '@/assets/window/Smartphone/bg/bg7.webp'
import bg8 from '@/assets/window/Smartphone/bg/bg8.webp'
import bg9 from '@/assets/window/Smartphone/bg/bg9.webp'
import bg10 from '@/assets/window/Smartphone/bg/bg10.webp'
import bg11 from '@/assets/window/Smartphone/bg/bg11.webp'
import bg12 from '@/assets/window/Smartphone/bg/bg12.webp'
import bg13 from '@/assets/window/Smartphone/bg/bg13.webp'
import bg14 from '@/assets/window/Smartphone/bg/bg14.webp'

export const WALLPAPERS = [null, bg1, bg2, bg3, bg4, bg5, bg6, bg7, bg8, bg9, bg10, bg11, bg12, bg13, bg14]

/** CSS-Hintergrund für eine Auswahl; null = Standard des jeweiligen Designs */
export function wallpaperStyle(id) {
    const url = WALLPAPERS[id]
    return url ? { backgroundImage: 'url(' + url + ')', backgroundSize: 'cover', backgroundPosition: 'center' } : null
}
