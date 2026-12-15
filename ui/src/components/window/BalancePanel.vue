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
                    <input v-model="model" type="text" placeholder="Modellname, z. B. sultan">
                    <select v-model="field">
                        <option v-for="f in panel.fields" :key="f.key" :value="f.key">{{ f.label }} ({{ f.min }}–{{ f.max }})</option>
                    </select>
                    <input v-model="value" type="text" placeholder="Wert (leer = Standard)" @keyup.enter="setHandling(model, field, value)">
                    <button class="bp-btn" :disabled="!model.trim()" @click="setHandling(model, field, value)"><i class="fas fa-check"></i> Setzen</button>
                </div>
                <div class="bp-hint bp-hint-block">Wirkt sofort für alle Fahrer dieses Modells. LSC-Tuning rechnet weiter obendrauf.</div>
                <div class="bp-list">
                    <div v-if="!panel.vehicles.length" class="bp-empty">Noch keine Fahrzeuge angepasst.</div>
                    <div v-for="v in panel.vehicles" :key="v.model" class="bp-vehicle">
                        <div class="bp-name">{{ v.model }}</div>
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
                model: "",
                field: panel.fields.length ? panel.fields[0].key : "",
                value: ""
            }
        },
        computed: {
            weapons: function () {
                const q = this.search.trim().toLowerCase()
                return this.panel.weapons.filter((w) => !q || w.name.toLowerCase().includes(q))
            }
        },
        methods: {
            setData: function (data) {
                this.panel = JSON.parse(data)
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
</style>
<!-- UI-ALT 15.12.2026: Design „Alt“ (nur body:not(.theme-new)), Stil der Bestandsfenster -->
<style scoped src="../../style/theme/alt/admin-panels.css"></style>
