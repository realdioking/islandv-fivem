/**
 * IslaPic (13.12.2026): feste Bild- und Profilbild-Auswahl. KEINE Uploads und KEINE frei eingebbaren Bild-URLs
 * (Datenschutz/IP-Leaks/unangemessene Inhalte) – der Server speichert nur den Index und prüft den Bereich
 * (server/laptop/social-core.ts SOCIAL_IMAGE_COUNT / SOCIAL_AVATAR_COUNT; tests/social.test.ts prüft die Anzahl).
 *
 * Bild 0 = ohne Bild. 1–6 = vorhandene Handy-Hintergründe (assets/window/Smartphone/bg, schon im Bundle),
 * 7–18 = Farbverlauf mit Sticker (reines CSS/Emoji, keine weiteren Dateien).
 */
import { WALLPAPERS } from '../smartphoneApps/wallpapers.js'

const IMAGE_LIST = [
    { img: 1, label: 'Foto 1', photo: 1 },
    { img: 2, label: 'Foto 2', photo: 2 },
    { img: 3, label: 'Foto 3', photo: 3 },
    { img: 4, label: 'Foto 4', photo: 4 },
    { img: 5, label: 'Foto 5', photo: 5 },
    { img: 6, label: 'Foto 6', photo: 6 },
    { img: 7, label: 'Sonnenuntergang', bg: 'linear-gradient(160deg, #ff9a5a 0%, #ff5e7e 55%, #6a3093 100%)', sticker: '🌅' },
    { img: 8, label: 'Strand', bg: 'linear-gradient(180deg, #4fc3f7 0%, #81d4fa 55%, #ffe0a3 56%, #ffcc80 100%)', sticker: '🏖️' },
    { img: 9, label: 'Nachtleben', bg: 'linear-gradient(135deg, #1a1a40 0%, #6c2bd9 60%, #ff3cac 100%)', sticker: '🎉' },
    { img: 10, label: 'Auto', bg: 'linear-gradient(135deg, #232526 0%, #414345 60%, #e53935 100%)', sticker: '🏎️' },
    { img: 11, label: 'Essen', bg: 'linear-gradient(135deg, #f6d365 0%, #fda085 100%)', sticker: '🍔' },
    { img: 12, label: 'Kaffee', bg: 'linear-gradient(135deg, #8d6e63 0%, #d7ccc8 100%)', sticker: '☕' },
    { img: 13, label: 'Natur', bg: 'linear-gradient(160deg, #a8e063 0%, #56ab2f 100%)', sticker: '🌲' },
    { img: 14, label: 'Stadt', bg: 'linear-gradient(180deg, #355c7d 0%, #6c5b7b 55%, #c06c84 100%)', sticker: '🌆' },
    { img: 15, label: 'Sport', bg: 'linear-gradient(135deg, #11998e 0%, #38ef7d 100%)', sticker: '🏀' },
    { img: 16, label: 'Musik', bg: 'linear-gradient(135deg, #fc466b 0%, #3f5efb 100%)', sticker: '🎵' },
    { img: 17, label: 'Liebe', bg: 'linear-gradient(135deg, #ff758c 0%, #ff7eb3 100%)', sticker: '❤️' },
    { img: 18, label: 'Gute Laune', bg: 'linear-gradient(135deg, #f7971e 0%, #ffd200 100%)', sticker: '😄' },
]

/** Index → Bild (0 = ohne Bild) */
export const IMAGES = [null, ...IMAGE_LIST]

/** CSS für ein Beitragsbild; null = ohne Bild bzw. unbekannter Index */
export function imageStyle(index) {
    const img = IMAGES[index]
    if (!img) return null
    if (img.photo) {
        const url = WALLPAPERS[img.photo]
        return url ? { backgroundImage: 'url(' + url + ')', backgroundSize: 'cover', backgroundPosition: 'center' } : null
    }
    return { background: img.bg }
}

/** Sticker eines Bildes (nur Farbverläufe) */
export function imageSticker(index) {
    const img = IMAGES[index]
    return img && img.sticker ? img.sticker : ''
}

/** Profilbilder 0–15: Emoji auf Farbverlauf */
export const AVATARS = [
    { av: 0, emoji: '😎', bg: 'linear-gradient(135deg, #4f6c82, #965fd2)' },
    { av: 1, emoji: '🙂', bg: 'linear-gradient(135deg, #f7971e, #ffd200)' },
    { av: 2, emoji: '🤠', bg: 'linear-gradient(135deg, #8d6e63, #d7a86e)' },
    { av: 3, emoji: '🦊', bg: 'linear-gradient(135deg, #ff7e5f, #feb47b)' },
    { av: 4, emoji: '🐱', bg: 'linear-gradient(135deg, #a18cd1, #fbc2eb)' },
    { av: 5, emoji: '🐶', bg: 'linear-gradient(135deg, #c79081, #dfa579)' },
    { av: 6, emoji: '🐼', bg: 'linear-gradient(135deg, #485563, #29323c)' },
    { av: 7, emoji: '🦁', bg: 'linear-gradient(135deg, #f6d365, #fda085)' },
    { av: 8, emoji: '🌴', bg: 'linear-gradient(135deg, #11998e, #38ef7d)' },
    { av: 9, emoji: '🌊', bg: 'linear-gradient(135deg, #2193b0, #6dd5ed)' },
    { av: 10, emoji: '🔥', bg: 'linear-gradient(135deg, #f12711, #f5af19)' },
    { av: 11, emoji: '⭐', bg: 'linear-gradient(135deg, #3a1c71, #d76d77)' },
    { av: 12, emoji: '🎮', bg: 'linear-gradient(135deg, #0f2027, #2c5364)' },
    { av: 13, emoji: '🎸', bg: 'linear-gradient(135deg, #cb2d3e, #ef473a)' },
    { av: 14, emoji: '📷', bg: 'linear-gradient(135deg, #434343, #8e9eab)' },
    { av: 15, emoji: '👑', bg: 'linear-gradient(135deg, #b8860b, #ffd700)' },
]

export function avatarOf(index) {
    return AVATARS[index] || AVATARS[0]
}
