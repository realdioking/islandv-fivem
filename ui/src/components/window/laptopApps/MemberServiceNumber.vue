<template>
    <div v-if="!hidden" class="sn_box">
        <div class="sn_title">Dienstnummer</div>
        <div v-if="error" class="sn_hint">{{ error }}</div>
        <div v-else-if="!view" class="sn_hint">Lade …</div>
        <template v-else>
            <div class="sn_current">Aktuell: <b>{{ view.dienstnummer || "keine" }}</b></div>
            <form class="sn_row" @submit.prevent="save">
                <input v-model="input" class="sn_input" type="text" inputmode="numeric" :maxlength="view.maxLength" placeholder="1–9999, leer = entfernen" @input="digitsOnly">
                <button type="submit" class="sn_btn" :disabled="busy">Speichern</button>
                <button v-if="view.dienstnummer" type="button" class="sn_btn sn_btn_remove" :disabled="busy" @click="remove">Entfernen</button>
            </form>
            <div class="sn_hint">Jede Dienstnummer gibt es nur einmal (über alle Fraktionen).</div>
            <div v-if="view.history.length" class="sn_history">
                <div class="sn_history_toggle" @click="showHistory = !showHistory">
                    <i :class="showHistory ? 'fas fa-chevron-down' : 'fas fa-chevron-right'"></i> Letzte Änderungen der Fraktion
                </div>
                <div v-if="showHistory">
                    <div v-for="(h, i) in view.history" :key="i" class="sn_history_row">
                        <span class="sn_time">{{ h.time }}</span>
                        <span>{{ h.target }}: {{ h.old || "–" }} → {{ h.value || "–" }}</span>
                        <span class="sn_by">von {{ h.actor }} ({{ h.source }})</span>
                    </div>
                </div>
            </div>
        </template>
    </div>
</template>

<script>
    /**
     * 13.12.2026 – Dienstnummer eines Fraktionsmitglieds im „Verwalten“-Fenster (LSPD, FIB, SAMD, DMV, GOV, Army).
     * Daten, Berechtigung (Leitung ab Rang 10), Format und Eindeutigkeit prüft der Server (laptop/service-number.ts);
     * Antworten kommen über laptop_serviceNumber_setData. Ohne Berechtigung blendet sich die Box aus.
     */
    export default {
        name: "MemberServiceNumber",
        props: {
            accountId: Number
        },
        data() {
            return { view: null, error: "", hidden: false, input: "", busy: false, showHistory: false }
        },
        watch: {
            accountId: function () {
                this.load()
            }
        },
        methods: {
            load: function () {
                this.view = null
                this.error = ""
                this.busy = false
                if (this.accountId) mp.trigger("laptop_serviceNumber_open", this.accountId)
            },
            setData: function (json) {
                const d = JSON.parse(json)
                if (d.accountId !== this.accountId) return
                this.busy = false
                if (d.error) {
                    this.hidden = !!d.notLeader
                    this.error = d.error
                    this.view = null
                } else {
                    this.hidden = false
                    this.error = ""
                    this.view = d
                    this.input = d.dienstnummer || ""
                }
            },
            digitsOnly: function () {
                this.input = String(this.input || "").replace(/\D/g, "")
            },
            save: function () {
                if (!this.view || this.busy) return
                this.busy = true
                mp.trigger("laptop_serviceNumber_set", this.accountId, String(this.input || "").trim())
            },
            remove: function () {
                if (!this.view || this.busy) return
                this.busy = true
                mp.trigger("laptop_serviceNumber_set", this.accountId, "")
            }
        },
        mounted: function () {
            this.load()
        }
    }
</script>

<style scoped>
    .sn_box { margin: 10px 0; padding: 10px 12px; border-radius: 6px; background: rgba(255, 255, 255, 0.05); text-align: left; }
    .sn_title { font-weight: 600; margin-bottom: 6px; }
    .sn_current { font-size: 13px; margin-bottom: 6px; }
    .sn_row { display: flex; align-items: center; gap: 8px; margin: 0 0 4px 0; }
    .sn_input { flex: 1; min-width: 0; padding: 5px 8px; border-radius: 5px; border: 1px solid rgba(255, 255, 255, 0.25); background: rgba(255, 255, 255, 0.06); color: inherit; font-size: 13px; }
    .sn_btn { padding: 5px 10px; border-radius: 5px; border: 1px solid rgba(255, 255, 255, 0.25); background: rgba(47, 143, 78, 0.6); color: #fff; font-size: 13px; cursor: pointer; }
    .sn_btn_remove { background: rgba(170, 50, 50, 0.6); }
    .sn_btn:disabled { opacity: 0.5; cursor: default; }
    .sn_hint { font-size: 12px; opacity: 0.65; padding: 3px 0; }
    .sn_history { margin-top: 6px; }
    .sn_history_toggle { font-size: 12px; cursor: pointer; opacity: 0.85; }
    .sn_history_row { display: flex; flex-wrap: wrap; gap: 6px; font-size: 12px; padding: 2px 0; border-bottom: 1px solid rgba(255, 255, 255, 0.06); }
    .sn_time { opacity: 0.6; }
    .sn_by { opacity: 0.6; }
</style>
<style scoped src="../../../style/theme/gen/components/window/laptopApps/MemberServiceNumber.css"></style>
