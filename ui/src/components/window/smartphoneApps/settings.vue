<template>
    <div class="sp_phone_bg_sub">

        <!-- Kopfzeile -->
        <div class="sp_phone_content_head">
            <div class="sp_phone_sub_cat2 flex-fill">Einstellungen</div>
        </div>

        <!-- Content scrollbar -->
        <div v-dragscroll="true" class="sp_phone_content_sub">

            <!-- Flugmodus -->
            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Flugmodus</div>
                <div class="sp_phone_sub_line_ar">
                    <label class="sp_switch">
                        <input type="checkbox" v-on:change="changeSettings()" v-model="check">
                        <span class="sp_slider round"></span>
                    </label>
                </div>
            </div>  

            <!-- Phase 4: Design Neu/Alt (Server ui/theme.ts); UI-ALT 15.12.2026: nur sichtbar, wenn /settings „Spieler dürfen Design wählen“ an ist -->
            <div v-if="$theme.choice" class="d-flex flex-column sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill mb-1">Design der Oberfläche</div>
                <div class="d-flex sp_theme_choice">
                    <button v-for="o in themeOptions" :key="o[0]" class="sp_theme_btn" :class="{ selected: $theme.preference === o[0] }" @click="setTheme(o[0])">{{ o[1] }}</button>
                </div>
            </div>

            <!-- Blips: Kategorien auf der Karte ein-/ausblenden (12.12.2026, lokal gespeichert) -->
            <div class="d-flex flex-column sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill mb-1">Blips auf der Karte</div>
                <div v-for="b in blipSettings" :key="b.key" class="d-flex flex-row sp_blip_row">
                    <div class="sp_phone_sub_line flex-fill">{{ b.label }}</div>
                    <div class="sp_phone_sub_line_ar">
                        <label class="sp_switch">
                            <input type="checkbox" :checked="b.shown" @change="setBlip(b.key, $event.target.checked)">
                            <span class="sp_slider round"></span>
                        </label>
                    </div>
                </div>
            </div>

            <!-- VOICE 14.12.2026: Funk und Telefon – Effekt an/aus, Stärke, Lautstärke (je Account gespeichert, server/voice/fx.ts) -->
            <div v-for="v in voiceParts" :key="v.key" class="d-flex flex-column sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill mb-1">{{ v.label }}</div>
                <div class="d-flex flex-row sp_blip_row">
                    <div class="sp_phone_sub_line flex-fill">Effekt</div>
                    <div class="sp_phone_sub_line_ar">
                        <label class="sp_switch">
                            <input type="checkbox" :checked="voiceFx[v.key].fx" @change="setVoiceFxValue(v.key, 'fx', $event.target.checked)">
                            <span class="sp_slider round"></span>
                        </label>
                    </div>
                </div>
                <div class="d-flex sp_theme_choice" :class="{ sp_vfx_off: !voiceFx[v.key].fx }">
                    <button v-for="l in voiceLevels" :key="l[0]" class="sp_theme_btn" :class="{ selected: voiceFx[v.key].level === l[0] }" :disabled="!voiceFx[v.key].fx" @click="setVoiceFxValue(v.key, 'level', l[0])">{{ l[1] }}</button>
                </div>
                <div class="d-flex flex-row align-items-center sp_blip_row">
                    <div class="sp_phone_sub_line flex-fill">Lautstärke</div>
                    <input type="range" class="sp_vfx_range" min="5" max="100" step="5" :value="voiceFx[v.key].volume" @input="voiceFx[v.key].volume = Number($event.target.value)" @change="setVoiceFxValue(v.key, 'volume', Number($event.target.value))">
                    <div class="sp_vfx_val">{{ voiceFx[v.key].volume }} %</div>
                </div>
            </div>

            <!-- PHONE2 16.12.2026: Klingelton und SMS-Ton (je Charakter, server phone/tones.ts) mit Vorhören -->
            <div v-for="part in toneParts" :key="part.kind" class="d-flex flex-column sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill mb-1">{{ part.label }}</div>
                <div v-for="t in tones[part.list]" :key="t.id" class="d-flex flex-row align-items-center st_tone" :class="{ st_tone_on: tones[part.field] === t.id }">
                    <button class="st_tone_play" :title="playing === part.kind + t.id ? 'Stopp' : 'Vorhören'" @click="preview(part.kind, t)">
                        <i :class="playing === part.kind + t.id ? 'fas fa-stop' : 'fas fa-play'"></i>
                    </button>
                    <button class="st_tone_name flex-fill" @click="chooseTone(part.kind, t.id)">{{ t.label }}</button>
                    <i v-if="tones[part.field] === t.id" class="fas fa-check st_tone_check"></i>
                </div>
            </div>

            <!-- PHONE2: blockierte Nummern (blockieren in der Kontakt-Detailansicht) -->
            <div class="d-flex flex-column sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill mb-1">Blockierte Nummern</div>
                <div v-if="!blocked.length" class="st_empty">Keine Nummer blockiert.</div>
                <div v-for="b in blocked" :key="b.number" class="d-flex flex-row align-items-center st_block">
                    <div class="flex-fill st_block_name">{{ b.name }}<span v-if="String(b.name) !== String(b.number)" class="st_block_nr"> · {{ b.number }}</span></div>
                    <button class="st_unblock" @click="unblock(b.number)">Entblocken</button>
                </div>
            </div>

            <!-- Hintergrundbild / Wallpaper -->
            <div class="d-flex flex-column sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill mb-1">Hintergrundbild</div>
                <div class="sp_phone_wallpapers">
                    <div 
                        v-for="(file, index) in wallpapers" 
                        :key="index" 
                        class="wallpaper-preview" 
                        :style="file ? { backgroundImage: 'url(' + file + ')' } : null"
                        @click="changeWallpaper(index)"
                        :class="{ selected: wallpaperId === index }"
                    ></div>
                </div>
            </div>

        </div>
    </div>
</template>

<script>
import Windows from "../../windows.js"
import { WALLPAPERS } from "./wallpapers"
import { dragscroll } from 'vue-dragscroll'

export default Windows.register({
    name: 'settings',
    directives: { 'dragscroll': dragscroll },
    props: { data: String },
    data() {
        return {
            check: false,
            phonenumber: 0,
            wallpaperId: 0, // Standard = bg1
            // 0 = Standard des Designs (Vorschau per CSS), danach die Bilder (Bestand: falsche Dateinamen, ohne Wirkung)
            wallpapers: WALLPAPERS,
            themeOptions: [['default', 'Standard'], ['new', 'Neu'], ['old', 'Alt']],
            blipSettings: [],
            voiceParts: [{ key: 'radio', label: 'Funk' }, { key: 'call', label: 'Telefon' }],
            voiceLevels: [[1, 'Leicht'], [2, 'Normal'], [3, 'Stark']],
            voiceFx: { radio: { fx: true, level: 2, volume: 80 }, call: { fx: true, level: 1, volume: 100 } },
            // PHONE2 16.12.2026
            toneParts: [{ kind: "ringtone", label: "Klingelton", list: "ringtones", field: "ringtone" }, { kind: "sms", label: "SMS-Ton", list: "smsTones", field: "smsTone" }],
            tones: { ringtone: "call", smsTone: "sms", ringtones: [], smsTones: [] },
            playing: "",
            blocked: [],
        }
    },
    methods: {
        changeSettings() {
            mp.trigger('smartphone_changeFlightMode', this.check)
            mp.trigger('smartphone_requestApps')
        },
        changeWallpaper(id) {
            this.wallpaperId = id
            mp.trigger('smartphone_changeWallpaper', id) // int
        },
        setTheme(pref) {
            mp.trigger('ui_setThemePreference', pref)
        },
        setBlip(key, shown) {
            mp.trigger('blips_setHidden', key, !shown)
        },
        setVoiceFx(json) {
            try {
                const d = JSON.parse(json)
                if (d && d.radio && d.call) this.voiceFx = d
            } catch (e) { /* ungültiges Paket – Anzeige bleibt */ }
        },
        setVoiceFxValue(kind, field, value) {
            this.voiceFx[kind][field] = value
            const r = this.voiceFx.radio
            const c = this.voiceFx.call
            mp.trigger('voice_setFx', r.fx, r.level, r.volume, c.fx, c.level, c.volume)
        },
        setBlipSettings(list) {
            this.blipSettings = Array.isArray(list) ? list : []
        },
        setTones(data) {
            if (data && Array.isArray(data.ringtones) && Array.isArray(data.smsTones)) this.tones = data
        },
        chooseTone(kind, id) {
            if (kind === "ringtone") this.tones.ringtone = id
            else this.tones.smsTone = id
            mp.trigger("smartphone_setTone", kind, id)
        },
        /** Vorhören direkt in der Oberfläche (Howler aus hud/Sound.vue); erneuter Klick stoppt */
        preview(kind, tone) {
            const key = kind + tone.id
            this.stopPreview()
            if (this.playing === key) { this.playing = ""; return }
            const sound = String(tone.sound || "")
            if (!sound || typeof window.Howl !== "function") return
            this.playing = key
            this.previewSound = new window.Howl({
                src: ["sounds/" + sound + (/\.(mp3|wav|ogg)$/.test(sound) ? "" : ".mp3")],
                volume: kind === "ringtone" ? 0.2 : 0.3,
                onend: () => { if (this.playing === key) this.playing = "" },
            })
            this.previewSound.play()
            // Klingeltöne nicht endlos: nach 6 s stoppen
            this.previewTimer = setTimeout(() => { this.stopPreview(); this.playing = "" }, 6000)
        },
        stopPreview() {
            if (this.previewTimer) clearTimeout(this.previewTimer)
            this.previewTimer = null
            if (this.previewSound) { this.previewSound.stop(); this.previewSound.unload() }
            this.previewSound = null
        },
        setBlocked(list) {
            this.blocked = Array.isArray(list) ? list : []
        },
        unblock(number) {
            mp.trigger("smartphone_unblockNumber", Number(number))
        },
        setSettings(flightMode, wallpaperId) {
            this.check = flightMode
            this.wallpaperId = wallpaperId
        },
    },
    mounted() {
        mp.trigger('smartphone_requestSettings')
        mp.trigger('blips_requestSettings')
        mp.trigger('voice_requestFx')
        mp.trigger('smartphone_requestTones')
        mp.trigger('smartphone_requestBlocked')
    },
    // PHONE2: Vorhören beim Schließen beenden (Vue 2: beforeDestroy, Vue 3: beforeUnmount)
    beforeDestroy() { this.stopPreview() },
    beforeUnmount() { this.stopPreview() },
})
</script>

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>

<style scoped>
.sp_phone_wallpapers {
    display: flex;
    gap: 5px;
    flex-wrap: wrap;
    padding-top: 5px;
}
.wallpaper-preview {
    width: 47px;
    height: 80px;
    background-size: cover;
    background-position: center;
    cursor: pointer;
    border: 2px solid transparent;
    border-radius: 5px;
}
.wallpaper-preview.selected {
    border-color: #00f; /* markiert das aktuell ausgewählte Wallpaper */
}
.sp_theme_choice { gap: 4px; }
.sp_blip_row { padding: 2px 0; }
.sp_vfx_off { opacity: 0.45; }
.sp_vfx_range { width: 45%; margin: 0 6px; accent-color: #1a73e8; }
.sp_vfx_val { min-width: 38px; text-align: right; font-size: 12px; }
body.theme-new-phone .sp_vfx_range { accent-color: var(--iv-accent); }
.sp_theme_btn { flex: 1; border: 1px solid rgba(255,255,255,0.15); background: rgba(255,255,255,0.06); color: #e8eaed; border-radius: 8px; padding: 4px 0; font-size: 12px; }
.sp_theme_btn.selected { background: #1a73e8; border-color: #1a73e8; }
</style>

<style scoped>
/* Hintergrund-Auswahl: Standard-Vorschau je Design; neues Design als Raster */
.wallpaper-preview:first-child { background: url(../../../assets/window/Smartphone/bg/bg1.webp) center / cover; }
body.theme-new-phone .wallpaper-preview:first-child { background: radial-gradient(ellipse at 15% 0%, rgba(79, 108, 130, 0.55), transparent 55%), radial-gradient(ellipse at 100% 100%, rgba(150, 95, 210, 0.45), transparent 55%), linear-gradient(170deg, #121a33 0%, #0a0e1a 100%); }
body.theme-new-phone .sp_phone_wallpapers { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.6vh; padding: 0.4vh 0.8vh 0.9vh; }
body.theme-new-phone .wallpaper-preview { width: auto; height: 7vh; border-radius: 0.8vh; border: 2px solid transparent; transition: transform 0.12s ease, border-color 0.12s ease; }
body.theme-new-phone .wallpaper-preview:hover { transform: scale(1.04); }
body.theme-new-phone .wallpaper-preview.selected { border-color: var(--iv-accent); box-shadow: 0 0 0 2px rgba(var(--iv-accent-rgb), 0.35); }
body.theme-new-phone .sp_theme_btn { border-radius: 0.8vh; }
body.theme-new-phone .sp_theme_btn.selected { background: var(--iv-accent); border-color: var(--iv-accent); }
</style>

<!-- PHONE2 16.12.2026: Klingelton/SMS-Ton und blockierte Nummern – Design „Alt“ -->
<style scoped>
.st_tone { gap: 0.6vh; padding: 0.3vh 0.2vh; border-radius: 0.3vh; }
.st_tone_on { background: rgba(79, 108, 130, 0.35); }
.st_tone_play { flex: none; width: 2.4vh; height: 2.4vh; border-radius: 50%; border: 0; display: flex; align-items: center; justify-content: center; font-size: 0.85vh; color: #fff; background: rgba(79, 108, 130, 0.85); cursor: pointer; outline: none; }
.st_tone_name { border: 0; background: transparent; color: #fff; text-align: left; font-size: 1.1vh; padding: 0.3vh 0; cursor: pointer; outline: none; }
.st_tone_check { color: #afc2d0; font-size: 1vh; margin-right: 0.4vh; }
.st_empty { font-size: 1vh; color: #afc2d0; padding: 0.2vh 0 0.4vh; }
.st_block { gap: 0.6vh; padding: 0.35vh 0; border-bottom: 0.1vh solid rgba(255, 255, 255, 0.06); }
.st_block_name { font-size: 1.1vh; color: #fff; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.st_block_nr { color: #afc2d0; font-size: 0.95vh; }
.st_unblock { flex: none; border: 0; border-radius: 0.3vh; padding: 0.3vh 0.8vh; font-size: 0.95vh; color: #fff; background: rgba(130, 79, 79, 0.8); cursor: pointer; outline: none; }
</style>
<style scoped src="../../../style/theme/gen/components/window/smartphoneApps/settings.css"></style>
<!-- PHONE2: Design „Neu“ (eigener Block – der Theme-Generator überspringt Blöcke mit body.theme-new-phone) -->
<style scoped>
body.theme-new-phone .st_tone { border-radius: 0.8vh; padding: 0.35vh 0.4vh; }
body.theme-new-phone .st_tone_on { background: rgba(var(--iv-accent-rgb), 0.16); }
body.theme-new-phone .st_tone_play { background: var(--iv-accent); }
body.theme-new-phone .st_tone_check { color: var(--iv-accent); }
body.theme-new-phone .st_empty, body.theme-new-phone .st_block_nr { color: var(--iv-muted); }
body.theme-new-phone .st_block { border-bottom-color: var(--iv-border); }
body.theme-new-phone .st_unblock { border-radius: 0.8vh; background: rgba(var(--iv-danger-rgb), 0.85); }
</style>
