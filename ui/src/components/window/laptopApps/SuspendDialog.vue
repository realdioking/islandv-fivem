<template>
    <div v-if="member" class="sd_box">
        <!-- aktueller Stand (Daten aus der Verwaltungsliste der App: suspend, suspendBy, suspendReason) -->
        <div v-if="member.suspend" class="sd_current">
            <div class="sd_current_title">Aktuell suspendiert {{ untilText }}</div>
            <div v-if="member.suspendBy" class="sd_detail">von {{ member.suspendBy }}</div>
            <div class="sd_detail"><span v-if="member.suspendReason">Grund: {{ member.suspendReason }}</span><span v-else class="sd_muted">Grund: keine Angabe</span></div>
            <form class="sd_row" @submit.prevent="lift">
                <input v-model="liftReason" class="sd_input" type="text" :maxlength="reasonMax" placeholder="Grund der Aufhebung (optional)">
                <button type="submit" class="sd_btn">Aufheben</button>
            </form>
            <div v-if="!showForm" class="sd_toggle" @click="showForm = true">
                <i class="fas fa-chevron-right"></i> Suspendierung neu festlegen (ersetzt die bisherige)
            </div>
        </div>

        <form v-if="showForm || !member.suspend" class="sd_form" @submit.prevent="submit">
            <div v-if="member.suspend" class="sd_form_title">Neu festlegen</div>
            <label class="sd_label">Grund (Pflicht)</label>
            <textarea v-model="reason" class="sd_input sd_area" :maxlength="reasonMax" rows="2" placeholder="z. B. Dienstvergehen laut Ermittlung …"></textarea>
            <div class="sd_row">
                <label class="sd_check"><input v-model="unlimited" type="checkbox"> unbefristet (bis zur Aufhebung)</label>
            </div>
            <div v-if="!unlimited" class="sd_row">
                <span class="sd_label">Dauer</span>
                <input v-model.number="amount" class="sd_input sd_num" type="number" min="1" step="1">
                <select v-model="unit" class="sd_input sd_unit">
                    <option value="h">Stunden</option>
                    <option value="d">Tage</option>
                </select>
                <button v-for="p in presets" :key="p.label" type="button" class="sd_btn sd_btn_small" @click="preset(p)">{{ p.label }}</button>
            </div>
            <div class="sd_row">
                <button type="submit" class="sd_btn sd_btn_red">{{ member.suspend ? 'Neu festlegen' : 'Suspendieren' }}</button>
            </div>
            <div class="sd_hint">Der Beamte wird sofort außer Dienst gesetzt und kann bis zum Ende keinen Dienst antreten. Seine Fraktionsleitung wird informiert.</div>
        </form>

        <div v-if="formError" class="sd_hint sd_warn">{{ formError }}</div>
        <div class="sd_row sd_end">
            <button type="button" class="sd_btn sd_btn_grey" @click="$emit('close')">Abbrechen</button>
        </div>
    </div>
</template>

<script>
    import { suspendLabel } from "./suspension-format.js"

    /**
     * 13.12.2026 (Wünsche Runde 7) – Suspendieren/Aufheben im Verwalten-Dialog eines Mitglieds, gemeinsam für FIB, LSPD,
     * LSMC, DRIVING, GOVERMENT und ARMY (Betreiberwunsch: „Suspendierungen soll mit in den Verwalten button rein …
     * nicht mit Name eingeben in einem Feld“). Ersetzt das alte Modal mit Datum-Textfeld (laptop_fib_setSuspend).
     *
     * Sendet laptop_fib_suspension_set(characterId, grund, stunden, refreshFractionId) bzw.
     * laptop_fib_suspension_lift(characterId, grund, refreshFractionId); stunden 0 = unbefristet. Rechte, Ziel, Grund und
     * Dauer prüft ausschließlich der Server (server/laptop/fib-suspension.ts → fraction/suspension.ts); die Prüfung hier
     * ist nur Komfort. Nach Erfolg sendet der Server die Verwaltungsliste der App `refreshFractionId` neu.
     * Der Dialog schließt nach dem Absenden (Ergebnis kommt als Benachrichtigung, wie beim alten Modal).
     */
    export default {
        name: "SuspendDialog",
        // Vue-3-Migration Schritt 0: ausgelöste Ereignisse deklariert (Vue 2.6 ignoriert die Option; Vue 3 hängt
        // deklarierte Ereignisse nicht zusätzlich als DOM-Listener an das Wurzelelement – Verhalten wie in Vue 2)
        emits: ['close'],
        props: {
            /** Mitglied aus der Verwaltungsliste: id, name, suspend ("yyyy-MM-dd HH:mm" | null), suspendBy?, suspendReason? */
            member: { type: Object, default: null },
            /** Fraktion der offenen App (1 SAMD, 2 SAPD, 3 FIB, 4 DMV, 6 DOJ, 7 Army) – deren Liste kommt danach neu */
            refreshFractionId: { type: Number, required: true },
            /** Höchstdauer in Stunden (Server: MAX_SUSPEND_HOURS) */
            maxHours: { type: Number, default: 8760 },
            reasonMax: { type: Number, default: 255 }
        },
        data() {
            return {
                reason: "",
                liftReason: "",
                unlimited: false,
                amount: 24,
                unit: "h",
                showForm: false,
                formError: "",
                presets: [
                    { label: "24 Std.", amount: 24, unit: "h" },
                    { label: "3 Tage", amount: 3, unit: "d" },
                    { label: "7 Tage", amount: 7, unit: "d" }
                ]
            }
        },
        computed: {
            untilText: function () {
                return this.member && this.member.suspend ? suspendLabel(this.member.suspend) : ""
            }
        },
        watch: {
            member: function () {
                this.reset()
            }
        },
        methods: {
            isBrowserMode: function () {
                return typeof mp === "undefined" || (typeof window !== "undefined" && !window.mp)
            },
            reset: function () {
                this.reason = ""
                this.liftReason = ""
                this.unlimited = false
                this.amount = 24
                this.unit = "h"
                this.showForm = false
                this.formError = ""
            },
            preset: function (p) {
                this.amount = p.amount
                this.unit = p.unit
            },
            /** Stunden für den Server: 0 = unbefristet, -1 = ungültig */
            hours: function () {
                if (this.unlimited) return 0
                const n = Number(this.amount)
                if (!Number.isInteger(n) || n < 1) return -1
                return this.unit === "d" ? n * 24 : n
            },
            submit: function () {
                if (!this.member) return
                const reason = String(this.reason || "").trim()
                if (reason.length < 3) {
                    this.formError = "Bitte einen Grund angeben (mindestens 3 Zeichen)."
                    return
                }
                const h = this.hours()
                if (h < 0 || h > this.maxHours) {
                    this.formError = "Ungültige Dauer (höchstens " + Math.floor(this.maxHours / 24) + " Tage) – sonst „unbefristet“ wählen."
                    return
                }
                this.formError = ""
                if (!this.isBrowserMode()) mp.trigger("laptop_fib_suspension_set", this.member.id, reason, h, this.refreshFractionId)
                this.$emit("close")
            },
            lift: function () {
                if (!this.member) return
                const reason = String(this.liftReason || "").trim()
                if (reason !== "" && reason.length < 3) {
                    this.formError = "Der Grund der Aufhebung braucht mindestens 3 Zeichen (oder leer lassen)."
                    return
                }
                this.formError = ""
                if (!this.isBrowserMode()) mp.trigger("laptop_fib_suspension_lift", this.member.id, reason, this.refreshFractionId)
                this.$emit("close")
            }
        }
    }
</script>

<style scoped>
    .sd_box { text-align: left; margin: 6px 0; }
    .sd_current { padding: 8px; border-radius: 5px; background: rgba(170, 50, 50, 0.18); margin-bottom: 6px; }
    .sd_current_title { font-weight: 600; font-size: 13px; }
    .sd_detail { font-size: 12px; padding: 1px 0; }
    .sd_muted { opacity: 0.6; }
    .sd_toggle { font-size: 12px; cursor: pointer; opacity: 0.85; margin-top: 4px; }
    .sd_row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 4px 0; }
    .sd_end { justify-content: flex-end; }
    .sd_input { flex: 1; min-width: 0; padding: 5px 8px; border-radius: 5px; border: 1px solid rgba(255, 255, 255, 0.25); background: rgba(255, 255, 255, 0.06); color: inherit; font-size: 13px; }
    .sd_area { width: 100%; resize: vertical; font-family: inherit; }
    .sd_num { flex: 0 0 80px; }
    .sd_unit { flex: 0 0 100px; }
    .sd_unit option { color: #000; }
    .sd_label { font-size: 12px; opacity: 0.8; }
    .sd_check { font-size: 13px; display: flex; align-items: center; gap: 6px; cursor: pointer; }
    .sd_btn { padding: 5px 10px; border-radius: 5px; border: 1px solid rgba(255, 255, 255, 0.25); background: rgba(47, 143, 78, 0.6); color: #fff; font-size: 13px; cursor: pointer; white-space: nowrap; }
    .sd_btn_red { background: rgba(170, 50, 50, 0.7); }
    .sd_btn_grey { background: rgba(255, 255, 255, 0.12); }
    .sd_btn_small { padding: 3px 7px; font-size: 12px; background: rgba(255, 255, 255, 0.12); }
    .sd_form { margin: 6px 0; padding: 8px; border-radius: 5px; background: rgba(255, 255, 255, 0.04); }
    .sd_form_title { font-weight: 600; font-size: 13px; margin-bottom: 4px; }
    .sd_hint { font-size: 12px; opacity: 0.65; padding: 3px 0; }
    .sd_warn { color: rgb(240, 130, 120); opacity: 1; }
</style>
<style scoped src="../../../style/theme/gen/components/window/laptopApps/SuspendDialog.css"></style>
