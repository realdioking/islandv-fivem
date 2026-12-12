<template>
    <div class="fv_wrap">
        <div class="fv_bg">
            <div class="fv_top">
                <div class="fv_title"><i class="fas fa-car-side"></i> Fraktionsfahrzeuge</div>
                <button class="fv_close_btn" title="Schließen" @click="close()"><i class="fas fa-times"></i></button>
            </div>
            <div class="fv_tabs">
                <button class="fv_tab_btn" :class="{ active: tab === 'set' }" @click="tab = 'set'"><i class="fas fa-plus-circle"></i> Setzen</button>
                <button class="fv_tab_btn" :class="{ active: tab === 'list' }" @click="tab = 'list'">
                    <i class="fas fa-list"></i> Übersicht <span class="fv_count">{{ vehicles.length }}</span>
                </button>
            </div>

            <div class="fv_content">
                <!-- Reiter „Setzen“ -->
                <div v-if="tab === 'set'" class="fv_form">
                    <div class="fv_field">
                        <label class="fv_label">Fraktion</label>
                        <select v-model.number="form.fractionId" class="fv_input" @change="onFraction()">
                            <option :value="0" disabled>– Fraktion wählen –</option>
                            <option v-for="f in panel.fractions" :key="f.id" :value="f.id">{{ f.name }} (ID {{ f.id }})</option>
                        </select>
                    </div>
                    <div class="fv_field">
                        <label class="fv_label">Garage</label>
                        <select v-model.number="form.garageId" class="fv_input" :disabled="!garagesOfFraction.length" @change="onGarage()">
                            <option :value="0" disabled>{{ form.fractionId && !garagesOfFraction.length ? '– keine Fraktionsgarage vorhanden –' : '– Garage wählen –' }}</option>
                            <option v-for="g in garagesOfFraction" :key="g.id" :value="g.id">{{ g.name }} ({{ typeName(g.type) }}, ID {{ g.id }}){{ g.spawns ? '' : ' – ohne Stellplatz!' }}</option>
                        </select>
                        <div v-if="selectedGarage && !selectedGarage.spawns" class="fv_hint fv_hint_warn">Diese Garage hat keinen Stellplatz – Fahrzeuge lassen sich dort nicht ausparken.</div>
                    </div>
                    <div class="fv_field">
                        <label class="fv_label">Fahrzeug</label>
                        <div class="fv_row">
                            <input v-model="modelSearch" class="fv_input fv_search" type="text" placeholder="Modell suchen …" :disabled="!form.garageId">
                            <select v-model.number="form.vehicleId" class="fv_input fv_grow" :disabled="!form.garageId">
                                <option :value="0" disabled>{{ form.garageId ? '– Modell wählen (' + fittingModels.length + ') –' : '– zuerst Garage wählen –' }}</option>
                                <option v-for="m in fittingModels" :key="m.id" :value="m.id">{{ m.displayName }} · {{ m.name }}{{ m.deactivated ? ' (deaktiviert)' : '' }}</option>
                            </select>
                        </div>
                        <div v-if="selectedGarage" class="fv_hint">Es werden nur Modelle angezeigt, die in diese Garage passen ({{ typeName(selectedGarage.type) }}).</div>
                    </div>
                    <div class="fv_grid3">
                        <div class="fv_field">
                            <label class="fv_label">Menge (1–{{ panel.max }})</label>
                            <input v-model.number="form.amount" class="fv_input" type="number" min="1" :max="panel.max">
                        </div>
                        <div class="fv_field">
                            <label class="fv_label">Primärfarbe (0–{{ panel.colorMax }})</label>
                            <input v-model.number="form.primary" class="fv_input" type="number" min="0" :max="panel.colorMax">
                        </div>
                        <div class="fv_field">
                            <label class="fv_label">Sekundärfarbe (0–{{ panel.colorMax }})</label>
                            <input v-model.number="form.secondary" class="fv_input" type="number" min="0" :max="panel.colorMax">
                        </div>
                    </div>
                    <div v-if="formError" class="fv_hint fv_hint_warn">{{ formError }}</div>
                    <div v-else-if="selectedModel" class="fv_summary">
                        {{ form.amount }}× <b>{{ selectedModel.displayName }}</b> → {{ selectedFraction.name }}, Garage <b>{{ selectedGarage.name }}</b> (eingeparkt)
                    </div>
                    <div class="fv_actions">
                        <button class="fv_btn fv_btn_confirm" :disabled="!!formError || busy" @click="submit()">
                            <i class="fas" :class="busy ? 'fa-spinner fa-spin' : 'fa-check'"></i> Fahrzeuge setzen
                        </button>
                    </div>
                </div>

                <!-- Reiter „Übersicht“ -->
                <div v-else class="fv_list">
                    <div class="fv_row fv_filter">
                        <select v-model.number="filterFraction" class="fv_input">
                            <option :value="0">Alle Fraktionen</option>
                            <option v-for="f in panel.fractions" :key="f.id" :value="f.id">{{ f.name }} ({{ countOf(f.id) }})</option>
                        </select>
                        <input v-model="listSearch" class="fv_input fv_grow" type="text" placeholder="ID, Modell, Kennzeichen oder Garage suchen …">
                        <button class="fv_btn" title="Aktualisieren" :disabled="busy" @click="refresh()"><i class="fas fa-sync-alt"></i></button>
                    </div>
                    <div class="fv_table_head">
                        <span class="fv_c_id">ID</span>
                        <span class="fv_c_model">Fahrzeug</span>
                        <span class="fv_c_plate">Kennzeichen</span>
                        <span class="fv_c_garage">Fraktion / Garage</span>
                        <span class="fv_c_state">Status</span>
                        <span class="fv_c_action"></span>
                    </div>
                    <div class="fv_table">
                        <div v-if="!visibleVehicles.length" class="fv_empty">Keine Fraktionsfahrzeuge gefunden.</div>
                        <div v-for="v in visibleVehicles" :key="v.id" class="fv_item" :class="{ confirm: confirmId === v.id }">
                            <template v-if="confirmId !== v.id">
                                <span class="fv_c_id">{{ v.id }}</span>
                                <span class="fv_c_model">{{ v.displayName || v.model || '?' }}</span>
                                <span class="fv_c_plate">{{ v.plate || '–' }}</span>
                                <span class="fv_c_garage">{{ fractionName(v.fractionId) }}<small>{{ v.garage || 'Garage ' + v.garageId }}</small></span>
                                <span class="fv_c_state"><span class="fv_state" :class="stateClass(v)">{{ stateText(v) }}</span></span>
                                <span class="fv_c_action">
                                    <button v-if="panel.canDelete" class="fv_btn fv_btn_delete" :disabled="busy" @click="confirmId = v.id"><i class="fas fa-trash-alt"></i> Löschen</button>
                                </span>
                            </template>
                            <template v-else>
                                <span class="fv_confirm_text">
                                    <i class="fas fa-exclamation-triangle"></i>
                                    Fahrzeug <b>{{ v.id }}</b> ({{ v.displayName || v.model }}) von {{ fractionName(v.fractionId) }} endgültig löschen?
                                    <template v-if="v.spawned"> Es ist ausgeparkt und wird aus der Welt entfernt.</template>
                                </span>
                                <span class="fv_confirm_actions">
                                    <button class="fv_btn fv_btn_delete" :disabled="busy" @click="remove(v)"><i class="fas fa-check"></i> Ja, löschen</button>
                                    <button class="fv_btn" @click="confirmId = 0">Abbrechen</button>
                                </span>
                            </template>
                        </div>
                    </div>
                </div>
            </div>
            <div class="fv_footer">Alle Eingaben prüft der Server; jede Aktion steht im Admin-Log. Neue Fahrzeuge stehen eingeparkt in der gewählten Garage.</div>
        </div>
    </div>
</template>
<script>
    import Windows from "../windows.js"
    /** Fraktionsfahrzeug-Panel (/fraktionsfahrzeuge, Server admin/fraction-vehicles.ts). Prüfung und Rechte macht der Server. */
    const TYPE_NAMES = ["Auto", "LKW", "Boot", "Helikopter", "Flugzeug", "alle Typen"]
    export default Windows.register({
        name: "FractionVehicles",
        props: {
            data: String
        },
        data() {
            const panel = JSON.parse(this.data)
            return {
                panel: panel,
                vehicles: panel.vehicles || [],
                tab: "set",
                form: { fractionId: 0, garageId: 0, vehicleId: 0, amount: 1, primary: 0, secondary: 0 },
                modelSearch: "",
                filterFraction: 0,
                listSearch: "",
                confirmId: 0,
                busy: false,
                busyTimer: null
            }
        },
        computed: {
            selectedFraction: function () {
                return this.panel.fractions.find((f) => f.id === this.form.fractionId) || null
            },
            garagesOfFraction: function () {
                return this.panel.garages.filter((g) => g.fractionId === this.form.fractionId)
            },
            selectedGarage: function () {
                return this.garagesOfFraction.find((g) => g.id === this.form.garageId) || null
            },
            fittingModels: function () {
                const g = this.selectedGarage
                if (!g) return []
                const q = this.modelSearch.trim().toLowerCase()
                return this.panel.models.filter((m) => (g.type === 5 || m.type === g.type) && (!q || (m.displayName + " " + m.name + " " + m.id).toLowerCase().includes(q) || m.id === this.form.vehicleId))
            },
            selectedModel: function () {
                return this.fittingModels.find((m) => m.id === this.form.vehicleId) || null
            },
            formError: function () {
                const f = this.form
                if (!this.selectedFraction) return "Bitte eine Fraktion wählen."
                if (!this.garagesOfFraction.length) return "Diese Fraktion hat keine Fraktionsgarage."
                if (!this.selectedGarage) return "Bitte eine Garage wählen."
                if (!this.selectedModel) return "Bitte ein Fahrzeugmodell wählen."
                if (!Number.isInteger(f.amount) || f.amount < 1 || f.amount > this.panel.max) return `Die Menge muss zwischen 1 und ${this.panel.max} liegen.`
                const okColor = (c) => Number.isInteger(c) && c >= 0 && c <= this.panel.colorMax
                if (!okColor(f.primary) || !okColor(f.secondary)) return `Farben müssen zwischen 0 und ${this.panel.colorMax} liegen.`
                return ""
            },
            visibleVehicles: function () {
                const q = this.listSearch.trim().toLowerCase()
                return this.vehicles.filter((v) => {
                    if (this.filterFraction && v.fractionId !== this.filterFraction) return false
                    if (!q) return true
                    return (v.id + " " + v.displayName + " " + v.model + " " + v.plate + " " + v.garage).toLowerCase().includes(q)
                })
            }
        },
        methods: {
            typeName: function (t) {
                return TYPE_NAMES[t] || "Typ " + t
            },
            fractionName: function (id) {
                const f = this.panel.fractions.find((x) => x.id === id)
                return f ? f.name : "Fraktion " + id
            },
            countOf: function (id) {
                return this.vehicles.filter((v) => v.fractionId === id).length
            },
            stateText: function (v) {
                if (v.spawned) return "Ausgeparkt"
                if (v.towed) return "Abgeschleppt"
                return v.inGarage ? "Eingeparkt" : "Ausgeparkt (nicht geladen)"
            },
            stateClass: function (v) {
                if (v.spawned) return "out"
                if (v.towed) return "towed"
                return v.inGarage ? "in" : "out"
            },
            onFraction: function () {
                const g = this.garagesOfFraction
                this.form.garageId = g.length === 1 ? g[0].id : 0
                this.form.vehicleId = 0
                const f = this.selectedFraction
                this.form.primary = f ? f.vehColor : 0
                this.form.secondary = f ? f.vehColor : 0
            },
            onGarage: function () {
                if (!this.selectedModel) this.form.vehicleId = 0
            },
            setBusy: function (on) {
                this.busy = on
                clearTimeout(this.busyTimer)
                // Antwort bleibt aus (z. B. Recht entzogen): Knöpfe nach kurzer Zeit wieder freigeben
                if (on) this.busyTimer = setTimeout(() => (this.busy = false), 6000)
            },
            submit: function () {
                if (this.formError || this.busy) return
                const f = this.form
                this.setBusy(true)
                mp.trigger("fv_set", f.fractionId, f.garageId, f.vehicleId, f.amount, f.primary, f.secondary)
            },
            remove: function (v) {
                if (this.busy) return
                this.setBusy(true)
                mp.trigger("fv_delete", v.id)
            },
            refresh: function () {
                this.setBusy(true)
                mp.trigger("fv_refresh")
            },
            setVehicles: function (data) {
                const d = JSON.parse(data)
                this.vehicles = d.vehicles || []
                this.panel.canDelete = !!d.canDelete
                this.confirmId = 0
                this.setBusy(false)
            },
            close: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            }
        },
        mounted: function () {
            mp.trigger("mouse_set", true)
        },
        beforeDestroy: function () {
            clearTimeout(this.busyTimer)
        }
    });
</script>
<style scoped src="../../style/fractionvehicles.css"></style>
<style scoped src="../../style/theme/gen/fractionvehicles.css"></style>
<style scoped src="../../style/theme/windows/fractionvehicles.css"></style>
