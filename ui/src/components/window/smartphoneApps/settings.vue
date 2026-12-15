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
        setSettings(flightMode, wallpaperId) {
            this.check = flightMode
            this.wallpaperId = wallpaperId
        },
    },
    mounted() {
        mp.trigger('smartphone_requestSettings')
        mp.trigger('blips_requestSettings')
        mp.trigger('voice_requestFx')
    },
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
body.theme-new .sp_vfx_range { accent-color: var(--iv-accent); }
.sp_theme_btn { flex: 1; border: 1px solid rgba(255,255,255,0.15); background: rgba(255,255,255,0.06); color: #e8eaed; border-radius: 8px; padding: 4px 0; font-size: 12px; }
.sp_theme_btn.selected { background: #1a73e8; border-color: #1a73e8; }
</style>

<style scoped>
/* Hintergrund-Auswahl: Standard-Vorschau je Design; neues Design als Raster */
.wallpaper-preview:first-child { background: url(../../../assets/window/Smartphone/bg/bg1.webp) center / cover; }
body.theme-new .wallpaper-preview:first-child { background: radial-gradient(ellipse at 15% 0%, rgba(79, 140, 255, 0.55), transparent 55%), radial-gradient(ellipse at 100% 100%, rgba(150, 95, 210, 0.45), transparent 55%), linear-gradient(170deg, #121a33 0%, #0a0e1a 100%); }
body.theme-new .sp_phone_wallpapers { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.6vh; padding: 0.4vh 0.8vh 0.9vh; }
body.theme-new .wallpaper-preview { width: auto; height: 7vh; border-radius: 0.8vh; border: 2px solid transparent; transition: transform 0.12s ease, border-color 0.12s ease; }
body.theme-new .wallpaper-preview:hover { transform: scale(1.04); }
body.theme-new .wallpaper-preview.selected { border-color: var(--iv-accent); box-shadow: 0 0 0 2px rgba(var(--iv-accent-rgb), 0.35); }
body.theme-new .sp_theme_btn { border-radius: 0.8vh; }
body.theme-new .sp_theme_btn.selected { background: var(--iv-accent); border-color: var(--iv-accent); }
</style>
