/**
 * Bild-Upload vom PC (UPLOAD 14.12.2026, docs/specs/UPLOAD-bilder.md) – Hilfen für die Oberfläche.
 *
 * - Quelle: Dateidialog (<input type="file">) ODER Einfügen aus der Zwischenablage (Strg+V). Hinweis: Im FiveM-NUI
 *   öffnet der Dateidialog derzeit nur einmal je Spielsitzung (bekannter Fehler citizenfx/fivem #3091, Behebung #4123
 *   noch offen); Strg+V funktioniert unabhängig davon (z. B. nach Win+Umschalt+S oder „Bild kopieren“).
 * - Das Bild wird hier per Canvas verkleinert (längste Kante höchstens `maxEdge`) und als JPEG neu kodiert. Das entfernt
 *   EXIF/GPS und andere eingebettete Daten; der Server prüft und bereinigt trotzdem selbst.
 * - Kein externer Dienst, keine fremden URLs: das Ergebnis ist eine data:-URL, die über mp.trigger an den Client geht.
 */

/** Erlaubte Quellformate (kein SVG, kein GIF) */
export const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp']
/** Rohdatei höchstens 25 MB (vor dem Verkleinern) */
export const RAW_MAX_BYTES = 25 * 1024 * 1024
/** Bild-Token wie vom Server vergeben (32 Zeichen base64url) */
export const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/
/** Basis der Bildadressen vom Server: nur https (NUI-Origin ist https – http wäre Mixed Content) */
const BASE_RE = /^https:\/\/[A-Za-z0-9.:\-/_~]+\/$/

/** Adresse eines hochgeladenen Bildes oder '' (ungültiger Token / keine Basis) */
export function photoUrl(base, token) {
    if (typeof token !== 'string' || !TOKEN_RE.test(token)) return ''
    if (typeof base !== 'string' || !BASE_RE.test(base)) return ''
    return base + token + '.jpg'
}

/** Dateidialog öffnen; liefert die gewählte Datei oder null. Jedes Mal ein frisches Eingabefeld. */
export function pickImageFile() {
    return new Promise((resolve) => {
        const input = document.createElement('input')
        input.type = 'file'
        input.accept = UPLOAD_TYPES.join(',')
        input.style.display = 'none'
        input.addEventListener('change', () => {
            const f = input.files && input.files[0] ? input.files[0] : null
            input.remove()
            resolve(f)
        })
        document.body.appendChild(input)
        input.click()
    })
}

/** Bild aus einem paste-Ereignis (Strg+V) oder null */
export function imageFromPaste(event) {
    const items = event && event.clipboardData ? event.clipboardData.items : null
    if (!items) return null
    for (let i = 0; i < items.length; i++) {
        const it = items[i]
        if (it.kind === 'file' && UPLOAD_TYPES.indexOf(it.type) !== -1) return it.getAsFile()
    }
    return null
}

function loadImage(file) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file)
        const img = new Image()
        img.onload = () => {
            URL.revokeObjectURL(url)
            resolve(img)
        }
        img.onerror = () => {
            URL.revokeObjectURL(url)
            reject(new Error('Das Bild konnte nicht gelesen werden.'))
        }
        img.src = url
    })
}

const dataUrlBytes = (dataUrl) => Math.floor(((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4)

/**
 * Datei prüfen, verkleinern und als JPEG kodieren. Liefert { dataUrl, width, height, bytes } oder wirft einen Fehler
 * mit Text für den Spieler. Wird es zu groß, sinkt erst die Qualität, dann die Kantenlänge.
 */
export async function prepareImage(file, limits) {
    if (!file) throw new Error('Kein Bild ausgewählt.')
    if (UPLOAD_TYPES.indexOf(file.type) === -1) throw new Error('Nur JPEG-, PNG- oder WebP-Bilder sind erlaubt.')
    if (file.size > RAW_MAX_BYTES) throw new Error('Die Datei ist zu groß (höchstens 25 MB).')
    const maxBytes = Math.max(50, Number(limits && limits.maxKb) || 1024) * 1024
    const maxEdge = Math.max(256, Number(limits && limits.maxEdge) || 1280)
    const img = await loadImage(file)
    const w0 = img.naturalWidth
    const h0 = img.naturalHeight
    if (!w0 || !h0) throw new Error('Das Bild konnte nicht gelesen werden.')
    let scale = Math.min(1, maxEdge / Math.max(w0, h0))
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    for (let round = 0; round < 5; round++) {
        canvas.width = Math.max(1, Math.round(w0 * scale))
        canvas.height = Math.max(1, Math.round(h0 * scale))
        // transparente Flächen (PNG/WebP) werden weiß statt schwarz
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        for (const q of [0.85, 0.75, 0.65, 0.5]) {
            const dataUrl = canvas.toDataURL('image/jpeg', q)
            const bytes = dataUrlBytes(dataUrl)
            if (bytes <= maxBytes) return { dataUrl, width: canvas.width, height: canvas.height, bytes }
        }
        scale *= 0.75
    }
    throw new Error('Das Bild lässt sich nicht klein genug machen.')
}
