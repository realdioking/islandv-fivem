<template>
    <div class="bp-wrap">
        <div class="bp-panel">
            <div class="bp-head">
                <div class="bp-title"><i class="fas fa-sliders-h"></i> Balancing</div>
                <div class="bp-tabs">
                    <button :class="{ active: tab === 'weapons' }" @click="tab = 'weapons'">Waffenschaden</button>
                    <button :class="{ active: tab === 'vehicles' }" @click="tab = 'vehicles'">Fahrzeug-Handling</button>
                </div>
                <button class="bp-btn bp-undo" title="Letzte Änderung zurücknehmen" @click="undo()"><i class="fas fa-undo"></i> Rückgängig</button>
                <button class="bp-close" @click="close()"><i class="fas fa-times"></i></button>
            </div>

            <div v-if="tab === 'weapons'" class="bp-body">
                <div class="bp-tools">
                    <input v-model="search" type="text" placeholder="Waffe suchen …">
                    <span class="bp-hint">Faktor × GTA-Schaden · Standard {{ panel.defaultFactor }} · leer = Standard · {{ panel.factorRange.min }}–{{ panel.factorRange.max }}</span>
                </div>
                <div class="bp-list">
                    <div v-for="w in weapons" :key="w.name" class="bp-row" :class="{ changed: w.factor !== null }">
                        <span class="bp-name">{{ w.name }}</span>
                        <input type="text" :placeholder="String(panel.defaultFactor)" :value="w.factor === null ? '' : w.factor" @keyup.enter="setWeapon(w, $event.target.value)" @blur="setWeapon(w, $event.target.value)">
                        <span class="bp-effect">{{ percent(w.factor) }}</span>
                    </div>
                </div>
            </div>

            <div v-else class="bp-body">
                <div class="bp-tools">
                    <input v-model="vsearch" class="bp-search" type="text" placeholder="Fahrzeug suchen …">
                    <span class="bp-hint">{{ vsearch.trim() ? vehicleRows.length + " Treffer" : "Angepasste Fahrzeuge" }} · {{ (panel.models || []).length }} Modelle</span>
                </div>
                <div v-if="current" class="bp-vehicle bp-current">
                    <div class="bp-name"><i class="fas fa-car"></i> Dein Fahrzeug: {{ current.name }}</div>
                    <span v-for="f in currentChips" :key="f.key" class="bp-chip bp-chip-meta" :title="'handling.meta: ' + f.meta + ' · wirksam: ' + f.now" @click="pick(current.name, f.key, f.now)">
                        {{ f.label }}: {{ f.meta }}<template v-if="f.now !== f.meta"> → {{ f.now }}</template>
                    </span>
                </div>
                <div class="bp-tools">
                    <input v-model="model" type="text" placeholder="Modellname, z. B. sultan">
                    <select v-model="field">
                        <option v-for="f in panel.fields" :key="f.key" :value="f.key">{{ f.label }} ({{ f.min }}–{{ f.max }})</option>
                    </select>
                    <input v-model="value" type="text" placeholder="Wert (leer = Standard)" @keyup.enter="setHandling(model, field, value)">
                    <button class="bp-btn" :disabled="!model.trim()" @click="setHandling(model, field, value)"><i class="fas fa-check"></i> Setzen</button>
                </div>
                <div class="bp-hint bp-hint-block">Werte in handling.meta-Einheiten; sie überschreiben die handling.meta des Modells und wirken sofort für alle Fahrer. LSC-Tuning rechnet weiter obendrauf.</div>
                <div class="bp-list">
                    <div v-if="!vehicleRows.length" class="bp-empty">{{ vsearch.trim() ? "Kein Fahrzeug gefunden." : "Noch keine Fahrzeuge angepasst." }}</div>
                    <div v-for="v in vehicleRows" :key="v.model" class="bp-vehicle">
                        <div class="bp-name bp-pick" title="Zum Bearbeiten übernehmen" @click="pickModel(v.model)">{{ v.model }}<span v-if="!Object.keys(v.values).length" class="bp-hint"> · handling.meta</span></div>
                        <span v-for="(val, key) in v.values" :key="key" class="bp-chip" @click="pick(v.model, key, val)">
                            {{ fieldLabel(key) }}: {{ val }}
                            <i class="fas fa-times" title="Auf Standard zurück" @click.stop="setHandling(v.model, key, '')"></i>
                        </span>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "BalancePanel",
        props: {
            data: String
        },
        data() {
            const panel = JSON.parse(this.data)
            return {
                panel: panel,
                tab: "weapons",
                search: "",
                vsearch: "",
                current: null,
                model: "",
                field: panel.fields.length ? panel.fields[0].key : "",
                value: ""
            }
        },
        computed: {
            currentChips: function () {
                if (!this.current) return []
                return (this.panel.fields || []).filter((f) => this.current.values[f.key]).map((f) => ({ key: f.key, label: f.label, meta: this.current.values[f.key].meta, now: this.current.values[f.key].now }))
            },
            /** HANDLING2: ohne Suche die angepassten Fahrzeuge, mit Suche alle passenden Modelle (höchstens 80) */
            vehicleRows: function () {
                const q = this.vsearch.trim().toLowerCase()
                const adjusted = this.panel.vehicles || []
                if (!q) return adjusted
                const byModel = {}
                for (const v of adjusted) byModel[v.model] = v.values
                const names = (this.panel.models || []).map((m) => m.name)
                for (const v of adjusted) if (!names.includes(v.model)) names.push(v.model)
                return names.filter((n) => n.includes(q)).sort().slice(0, 80).map((n) => ({ model: n, values: byModel[n] || {} }))
            },
            weapons: function () {
                const q = this.search.trim().toLowerCase()
                return this.panel.weapons.filter((w) => !q || w.name.toLowerCase().includes(q))
            }
        },
        methods: {
            setData: function (data) {
                this.panel = JSON.parse(data)
                this.requestCurrent()
            },
            /** HANDLING2: handling.meta-Werte des eigenen Fahrzeugs (Client liest sie lokal) */
            requestCurrent: function () {
                mp.trigger("balance_current", JSON.stringify((this.panel.fields || []).map((f) => f.key)))
            },
            setCurrent: function (json) {
                if (!json) {
                    this.current = null
                    return
                }
                const c = JSON.parse(json)
                const hit = (this.panel.models || []).find((m) => m.hash === c.model)
                this.current = { name: hit ? hit.name : String(c.model), values: c.values || {} }
            },
            pickModel: function (model) {
                this.model = model
            },
            percent: function (factor) {
                const f = factor === null ? this.panel.defaultFactor : factor
                return Math.round(f * 100) + " %"
            },
            fieldLabel: function (key) {
                const f = this.panel.fields.find((x) => x.key === key)
                return f ? f.label : key
            },
            setWeapon: function (w, raw) {
                const text = String(raw).trim()
                const current = w.factor === null ? "" : String(w.factor)
                if (text === current) return
                mp.trigger("balance_setWeapon", w.name, text)
            },
            setHandling: function (model, field, raw) {
                if (!String(model).trim()) return
                mp.trigger("balance_setHandling", String(model).trim(), field, String(raw).trim())
            },
            pick: function (model, key, val) {
                this.model = model
                this.field = key
                this.value = String(val)
            },
            undo: function () {
                mp.trigger("balance_undo")
            },
            close: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            }
        },
        mounted: function () {
            mp.trigger("mouse_set", true)
            this.requestCurrent()
        }
    });
</script>

<style scoped>
    .bp-wrap { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; }
    .bp-panel { width: 980px; max-width: 94vw; height: 76vh; display: flex; flex-direction: column; background: rgba(18, 20, 26, 0.96); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 10px; color: #e8e8ec; box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5); }
    .bp-head { display: flex; align-items: center; gap: 14px; padding: 14px 18px; border-bottom: 1px solid rgba(255, 255, 255, 0.08); }
    .bp-title { font-size: 18px; font-weight: 600; }
    .bp-title i { color: #6ea8ff; margin-right: 6px; }
    .bp-tabs { display: flex; gap: 6px; flex: 1; }
    .bp-tabs button, .bp-btn { background: rgba(255, 255, 255, 0.06); color: inherit; border: 0; border-radius: 6px; padding: 6px 12px; cursor: pointer; }
    .bp-tabs button.active, .bp-btn { background: #3b6fd8; }
    .bp-undo { background: rgba(255, 255, 255, 0.08); }
    .bp-btn:disabled { opacity: 0.4; cursor: default; }
    .bp-close { background: none; border: 0; color: #aaa; font-size: 18px; cursor: pointer; }
    .bp-body { flex: 1; display: flex; flex-direction: column; min-height: 0; padding: 12px 18px; }
    .bp-tools { display: flex; gap: 10px; align-items: center; margin-bottom: 10px; }
    .bp-tools input, .bp-tools select, .bp-row input { background: rgba(255, 255, 255, 0.06); color: inherit; border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 6px; padding: 6px 10px; }
    .bp-tools select option { background: #1a1d24; }
    .bp-hint { font-size: 12px; color: #9a9aa6; margin-left: auto; }
    .bp-hint-block { margin: 0 0 10px; }
    .bp-list { flex: 1; overflow: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 6px; align-content: start; }
    .bp-row { display: flex; align-items: center; gap: 10px; padding: 6px 10px; border-radius: 6px; background: rgba(255, 255, 255, 0.03); }
    .bp-row.changed { box-shadow: inset 3px 0 0 #e0b44c; }
    .bp-row input { width: 80px; }
    .bp-name { flex: 1; font-weight: 500; }
    .bp-effect { width: 52px; text-align: right; color: #9a9aa6; font-size: 12px; }
    .bp-vehicle { grid-column: 1 / -1; padding: 8px 10px; border-radius: 6px; background: rgba(255, 255, 255, 0.03); }
    .bp-chip { display: inline-flex; align-items: center; gap: 6px; background: rgba(224, 180, 76, 0.15); color: #e0b44c; border-radius: 12px; padding: 2px 10px; margin: 4px 6px 0 0; cursor: pointer; font-size: 12px; }
    .bp-empty { color: #8a8a96; padding: 18px; }
    .bp-search { flex: 1; }
    .bp-current { margin-bottom: 10px; }
    .bp-current .bp-name i { margin-right: 6px; }
    .bp-chip-meta { background: rgba(110, 168, 255, 0.15); color: #9cc2ff; }
    .bp-pick { cursor: pointer; }
    .bp-pick:hover { text-decoration: underline; }
</style>
<!-- UI-ALT 15.12.2026: Design „Alt“ (nur body:not(.theme-new)), Stil der Bestandsfenster -->
<style scoped src="../../style/theme/alt/admin-panels.css"></style>
