<template>
    <div v-if="view && view.visible" class="fs_box">
        <div class="fs_title">Suspendierungen <span class="fs_sub">(FIB ab Rang {{ view.minRank }} – Beamte von SAMD, SAPD, FIB, DMV, DOJ, Army)</span></div>
        <div v-if="!view.canSuspend && view.blocked" class="fs_hint fs_warn">{{ view.blocked }}</div>

        <template v-if="view.canSuspend">
            <form class="fs_row" @submit.prevent="search">
                <input v-model="query" class="fs_input" type="text" maxlength="64" placeholder="Beamten suchen (Vor- oder Nachname, mind. 2 Zeichen)">
                <button type="submit" class="fs_btn" :disabled="String(query || '').trim().length < 2">Suchen</button>
            </form>
            <div v-if="results !== null" class="fs_list fs_list_small">
                <div v-if="!results.length" class="fs_hint">Keine Beamten gefunden.</div>
                <div v-for="o in results" :key="'r' + o.id" class="fs_item" :class="{ fs_item_sel: selected && selected.id === o.id }">
                    <span class="fs_dot" :class="o.online ? 'fs_on' : 'fs_off'" :title="o.online ? 'online' : 'offline'"></span>
                    <span class="fs_name">{{ o.name }}</span>
                    <span class="fs_meta">{{ o.fraction }} · Rang {{ o.rank }}</span>
                    <span v-if="o.suspended" class="fs_badge">suspendiert {{ untilLabel(o.until) }}</span>
                    <button v-else-if="o.canSuspend" type="button" class="fs_btn fs_btn_red" @click="select(o)">Suspendieren</button>
                    <span v-else class="fs_meta">nicht berechtigt</span>
                </div>
            </div>

            <form v-if="selected" class="fs_form" @submit.prevent="submit">
                <div class="fs_form_title">{{ selected.name }} ({{ selected.fraction }}, Rang {{ selected.rank }}) suspendieren</div>
                <label class="fs_label">Grund (Pflicht)</label>
                <textarea v-model="reason" class="fs_input fs_area" :maxlength="view.reasonMax" rows="2" placeholder="z. B. Dienstvergehen laut Ermittlung …"></textarea>
                <div class="fs_row">
                    <label class="fs_check"><input v-model="unlimited" type="checkbox"> unbefristet (bis zur Aufhebung)</label>
                </div>
                <div v-if="!unlimited" class="fs_row">
                    <span class="fs_label">Dauer</span>
                    <input v-model.number="amount" class="fs_input fs_num" type="number" min="1" step="1">
                    <select v-model="unit" class="fs_input fs_unit">
                        <option value="h">Stunden</option>
                        <option value="d">Tage</option>
                    </select>
                    <button v-for="p in presets" :key="p.label" type="button" class="fs_btn fs_btn_small" @click="preset(p)">{{ p.label }}</button>
                </div>
                <div v-if="formError" class="fs_hint fs_warn">{{ formError }}</div>
                <div class="fs_row">
                    <button type="submit" class="fs_btn fs_btn_red" :disabled="busy">Suspendieren</button>
                    <button type="button" class="fs_btn fs_btn_grey" @click="cancel">Abbrechen</button>
                </div>
                <div class="fs_hint">Der Beamte wird sofort außer Dienst gesetzt und kann bis zum Ende keinen Dienst antreten. Seine Fraktionsleitung wird informiert.</div>
            </form>
        </template>

        <div class="fs_subtitle">Aktuell suspendiert ({{ view.suspended.length }})</div>
        <div class="fs_list">
            <div v-if="!view.suspended.length" class="fs_hint">Niemand ist suspendiert.</div>
            <div v-for="s in view.suspended" :key="'s' + s.id" class="fs_entry">
                <div class="fs_item">
                    <span class="fs_dot" :class="s.online ? 'fs_on' : 'fs_off'"></span>
                    <span class="fs_name">{{ s.name }}</span>
                    <span class="fs_meta">{{ s.fraction }} · Rang {{ s.rank }}</span>
                    <span class="fs_badge">{{ untilLabel(s.until) }}</span>
                    <button v-if="view.canSuspend && s.canLift && liftId !== s.id" type="button" class="fs_btn" @click="startLift(s)">Aufheben</button>
                </div>
                <div class="fs_detail">
                    <span v-if="s.reason">Grund: {{ s.reason }}</span><span v-else class="fs_muted">ohne Grund</span>
                    <span v-if="s.by" class="fs_muted"> · von {{ s.by }}</span><span v-if="s.since" class="fs_muted"> am {{ s.since }}</span>
                </div>
                <form v-if="liftId === s.id" class="fs_row" @submit.prevent="lift(s)">
                    <input v-model="liftReason" class="fs_input" type="text" :maxlength="view.reasonMax" placeholder="Grund der Aufhebung (optional)">
                    <button type="submit" class="fs_btn" :disabled="busy">Aufheben bestätigen</button>
                    <button type="button" class="fs_btn fs_btn_grey" @click="liftId = null">Abbrechen</button>
                </form>
            </div>
        </div>

        <div v-if="view.log.length" class="fs_history">
            <div class="fs_history_toggle" @click="showLog = !showLog">
                <i :class="showLog ? 'fas fa-chevron-down' : 'fas fa-chevron-right'"></i> Letzte Vorgänge
            </div>
            <div v-if="showLog" class="fs_list fs_list_small">
                <div v-for="(l, i) in view.log" :key="'l' + i" class="fs_log_row">
                    <span class="fs_muted">{{ l.time }}</span>
                    <span>{{ l.target }} ({{ l.fraction }}): {{ l.action === 'lift' ? 'aufgehoben' : 'suspendiert ' + untilLabel(l.until) }}</span>
                    <span class="fs_muted">von {{ l.actor }}</span>
                    <span v-if="l.reason" class="fs_muted">– {{ l.reason }}</span>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
    /**
     * 13.12.2026 – FIB-Laptop › Verwaltung › Suspendierungen (Betreiberwunsch: FIB ab Rang 10 suspendiert Beamte anderer
     * Staatsfraktionen; sofort außer Dienst, Dienstantritt gesperrt). Rechte, Ziel, Grund und Dauer prüft der Server
     * (server/laptop/fib-suspension.ts, fraction/suspension.ts); Antworten über laptop_fib_suspension_setData
     * ('list' | 'search'). Ohne Berechtigung meldet der Server visible = false und der Abschnitt bleibt unsichtbar.
     */
    export default {
        name: "FibSuspensions",
        props: {
            active: Boolean
        },
        data() {
            return {
                view: null,
                query: "",
                results: null,
                selected: null,
                reason: "",
                unlimited: false,
                amount: 24,
                unit: "h",
                formError: "",
                busy: false,
                liftId: null,
                liftReason: "",
                showLog: false,
                presets: [
                    { label: "24 Std.", amount: 24, unit: "h" },
                    { label: "3 Tage", amount: 3, unit: "d" },
                    { label: "7 Tage", amount: 7, unit: "d" }
                ]
            }
        },
        watch: {
            active: function (v) {
                if (v) this.load()
            }
        },
        methods: {
            isBrowserMode: function () {
                return typeof mp === "undefined" || (typeof window !== "undefined" && !window.mp)
            },
            load: function () {
                if (this.isBrowserMode()) return
                mp.trigger("laptop_fib_suspension_open")
            },
            setData: function (win, json) {
                const d = typeof json === "string" ? JSON.parse(json) : json
                this.busy = false
                if (win === "list") {
                    this.view = d
                    // nach Suspendieren/Aufheben: Formular schließen, Suchergebnis neu laden
                    if (this.selected || this.liftId !== null) {
                        this.selected = null
                        this.liftId = null
                        this.reason = ""
                        this.liftReason = ""
                        if (this.results !== null && String(this.query || "").trim().length >= 2) this.search()
                    }
                } else if (win === "search") {
                    this.results = Array.isArray(d) ? d : []
                }
            },
            untilLabel: function (until) {
                if (!until) return ""
                return until === "unbefristet" ? "unbefristet" : "bis " + until
            },
            search: function () {
                const q = String(this.query || "").trim()
                if (q.length < 2 || this.isBrowserMode()) return
                mp.trigger("laptop_fib_suspension_search", q)
            },
            select: function (o) {
                this.selected = o
                this.reason = ""
                this.unlimited = false
                this.amount = 24
                this.unit = "h"
                this.formError = ""
            },
            preset: function (p) {
                this.amount = p.amount
                this.unit = p.unit
            },
            cancel: function () {
                this.selected = null
                this.formError = ""
            },
            hours: function () {
                if (this.unlimited) return 0
                const n = Number(this.amount)
                if (!Number.isInteger(n) || n < 1) return -1
                return this.unit === "d" ? n * 24 : n
            },
            submit: function () {
                if (!this.selected || this.busy) return
                const reason = String(this.reason || "").trim()
                if (reason.length < 3) {
                    this.formError = "Bitte einen Grund angeben (mindestens 3 Zeichen)."
                    return
                }
                const h = this.hours()
                if (h < 0 || h > this.view.maxHours) {
                    this.formError = "Ungültige Dauer (höchstens " + Math.floor(this.view.maxHours / 24) + " Tage) – sonst „unbefristet“ wählen."
                    return
                }
                this.formError = ""
                if (this.isBrowserMode()) return
                this.busy = true
                mp.trigger("laptop_fib_suspension_set", this.selected.id, reason, h)
            },
            startLift: function (s) {
                this.liftId = s.id
                this.liftReason = ""
            },
            lift: function (s) {
                if (this.busy || this.isBrowserMode()) return
                this.busy = true
                mp.trigger("laptop_fib_suspension_lift", s.id, String(this.liftReason || "").trim())
            }
        },
        mounted: function () {
            if (this.isBrowserMode()) {
                this.view = {
                    visible: true, canSuspend: true, blocked: "", minRank: 10, maxHours: 8760, reasonMax: 255,
                    suspended: [
                        { id: 1, name: "Max Mustermann", fraction: "SAPD", rank: 4, online: true, until: "unbefristet", reason: "Amtsmissbrauch", by: "Erika Agent", since: "13.12.2026 18:00", canLift: true },
                        { id: 2, name: "Lisa Test", fraction: "SAMD", rank: 2, online: false, until: "16.12.2026 12:00", reason: "", by: "", since: "", canLift: true }
                    ],
                    log: [{ time: "13.12.2026 18:00", action: "suspend", target: "Max Mustermann", fraction: "SAPD", until: "unbefristet", reason: "Amtsmissbrauch", actor: "Erika Agent" }]
                }
                this.results = [{ id: 3, name: "Tom Beamter", fraction: "DOJ", rank: 5, online: true, suspended: false, until: "", canSuspend: true }]
            } else if (this.active) {
                this.load()
            }
        }
    }
</script>

<style scoped>
    .fs_box { margin: 10px 0; padding: 10px 12px; border-radius: 6px; background: rgba(255, 255, 255, 0.05); text-align: left; max-height: 60vh; overflow-y: auto; }
    .fs_title { font-weight: 600; margin-bottom: 6px; }
    .fs_sub { font-weight: 400; font-size: 12px; opacity: 0.65; }
    .fs_subtitle { font-weight: 600; font-size: 13px; margin: 10px 0 4px 0; }
    .fs_row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 4px 0; }
    .fs_input { flex: 1; min-width: 0; padding: 5px 8px; border-radius: 5px; border: 1px solid rgba(255, 255, 255, 0.25); background: rgba(255, 255, 255, 0.06); color: inherit; font-size: 13px; }
    .fs_area { width: 100%; resize: vertical; font-family: inherit; }
    .fs_num { flex: 0 0 80px; }
    .fs_unit { flex: 0 0 100px; }
    .fs_unit option { color: #000; }
    .fs_label { font-size: 12px; opacity: 0.8; }
    .fs_check { font-size: 13px; display: flex; align-items: center; gap: 6px; cursor: pointer; }
    .fs_btn { padding: 5px 10px; border-radius: 5px; border: 1px solid rgba(255, 255, 255, 0.25); background: rgba(47, 143, 78, 0.6); color: #fff; font-size: 13px; cursor: pointer; white-space: nowrap; }
    .fs_btn_red { background: rgba(170, 50, 50, 0.7); }
    .fs_btn_grey { background: rgba(255, 255, 255, 0.12); }
    .fs_btn_small { padding: 3px 7px; font-size: 12px; background: rgba(255, 255, 255, 0.12); }
    .fs_btn:disabled { opacity: 0.5; cursor: default; }
    .fs_list { max-height: 240px; overflow-y: auto; margin: 4px 0; padding-right: 4px; }
    .fs_list_small { max-height: 160px; }
    .fs_item { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding: 4px 0; font-size: 13px; }
    .fs_item_sel { background: rgba(255, 255, 255, 0.06); border-radius: 4px; }
    .fs_entry { border-bottom: 1px solid rgba(255, 255, 255, 0.06); padding: 2px 0 4px 0; }
    .fs_name { font-weight: 600; }
    .fs_meta { opacity: 0.7; font-size: 12px; }
    .fs_badge { font-size: 12px; padding: 1px 6px; border-radius: 4px; background: rgba(170, 50, 50, 0.45); }
    .fs_detail { font-size: 12px; padding-left: 16px; }
    .fs_muted { opacity: 0.6; }
    .fs_dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
    .fs_on { background: rgb(80, 190, 110); }
    .fs_off { background: rgba(255, 255, 255, 0.3); }
    .fs_form { margin: 6px 0; padding: 8px; border-radius: 5px; background: rgba(255, 255, 255, 0.04); }
    .fs_form_title { font-weight: 600; font-size: 13px; margin-bottom: 4px; }
    .fs_hint { font-size: 12px; opacity: 0.65; padding: 3px 0; }
    .fs_warn { color: rgb(240, 130, 120); opacity: 1; }
    .fs_history { margin-top: 8px; }
    .fs_history_toggle { font-size: 12px; cursor: pointer; opacity: 0.85; }
    .fs_log_row { display: flex; flex-wrap: wrap; gap: 6px; font-size: 12px; padding: 2px 0; border-bottom: 1px solid rgba(255, 255, 255, 0.06); }
</style>
<style scoped src="../../../style/theme/gen/components/window/laptopApps/FibSuspensions.css"></style>
