<template>
    <div v-if="!hidden" class="iab_box">
        <div class="iab_title"><i class="fas fa-camera-retro"></i> IslaPic-Konto<span v-if="view"> @{{ view.handle }}</span></div>
        <div v-if="error" class="iab_hint">{{ error }}</div>
        <div v-else-if="!view" class="iab_hint">Lade …</div>
        <div v-else class="iab_row">
            <span v-if="view.byRank" class="iab_state iab_on">Immer Zugriff (Leitung)</span>
            <span v-else-if="view.granted" class="iab_state iab_on">Zugriff erteilt</span>
            <span v-else class="iab_state">Kein Zugriff</span>
            <button v-if="view.editable" type="button" :class="['iab_btn', view.granted ? 'iab_btn_off' : 'iab_btn_on']" :disabled="busy" @click="toggle">
                {{ view.granted ? 'Zugriff entziehen' : 'Zugriff geben' }}
            </button>
        </div>
    </div>
</template>

<script>
    /**
     * ISLAACC 14.12.2026 – Zugriff auf das IslaPic-Konto der Fraktion bzw. des Unternehmens im „Verwalten“-Fenster eines
     * Mitglieds (Fraktions-Apps und Unternehmens-App). Daten und alle Prüfungen (Leitung ab social.orgFactionRank bzw.
     * Unternehmensbesitzer, Mitgliedschaft, Dienst) macht der Server (laptop/social-accounts.ts); Antworten kommen über
     * laptop_islapicAccess_setData (Client: callSubComponent ref „islapicAccess“). Ohne Vergaberecht blendet sich die Box aus.
     */
    export default {
        name: "IslapicAccessButton",
        props: {
            kind: { type: String, default: "faction" },
            accountId: { type: Number, default: 0 }
        },
        emits: [],
        data() {
            return { view: null, error: "", hidden: true, busy: false }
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
                if (this.accountId) mp.trigger("laptop_islapicAccess_open", this.kind, this.accountId)
            },
            setData: function (json) {
                let d
                try {
                    d = JSON.parse(json)
                } catch (e) {
                    return
                }
                if (d.accountId !== this.accountId || d.kind !== this.kind) return
                this.busy = false
                if (d.error) {
                    this.hidden = !!d.hidden
                    this.error = d.error
                    this.view = null
                } else {
                    this.hidden = false
                    this.error = ""
                    this.view = d
                }
            },
            toggle: function () {
                if (!this.view || this.busy) return
                this.busy = true
                mp.trigger("laptop_islapicAccess_set", this.kind, this.accountId, !this.view.granted)
            }
        },
        mounted: function () {
            this.load()
        }
    }
</script>

<style scoped>
    .iab_box { margin: 10px 0; padding: 10px 12px; border-radius: 6px; background: rgba(255, 255, 255, 0.05); text-align: left; }
    .iab_title { font-weight: 600; margin-bottom: 6px; }
    .iab_row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .iab_state { font-size: 13px; opacity: 0.75; }
    .iab_on { color: #8fe3a8; opacity: 1; }
    .iab_btn { padding: 5px 10px; border-radius: 5px; border: 1px solid rgba(255, 255, 255, 0.25); color: #fff; font-size: 13px; cursor: pointer; }
    .iab_btn_on { background: rgba(47, 143, 78, 0.6); }
    .iab_btn_off { background: rgba(170, 50, 50, 0.6); }
    .iab_btn:disabled { opacity: 0.5; cursor: default; }
    .iab_hint { font-size: 12px; opacity: 0.65; padding: 3px 0; }
</style>
<style scoped src="../../../style/theme/gen/components/window/laptopApps/IslapicAccessButton.css"></style>
