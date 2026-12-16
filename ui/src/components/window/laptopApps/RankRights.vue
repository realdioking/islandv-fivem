<template>
    <div class="rr_box">
        <div class="rr_title">Rangrechte</div>
        <div class="rr_hint">Ab welchem Rang ein Recht automatisch gilt. Darunter nur mit Einzelrecht im „Verwalten“-Fenster.</div>
        <div v-if="error" class="rr_hint rr_err">{{ error }}</div>
        <div v-else-if="!view" class="rr_hint">Lade …</div>
        <template v-else>
            <template v-for="g in groups">
                <div :key="'g_' + g.name" class="rr_group">{{ g.name }}</div>
                <div v-for="r in g.rights" :key="r.key" class="rr_row" :class="{ rr_locked: !r.editable }">
                    <span class="rr_label">{{ r.label }}</span>
                    <span v-if="r.minRank !== r.defaultRank" class="rr_changed" :title="'Vorgabe: Rang ' + r.defaultRank">geändert</span>
                    <div class="rr_ctrl">
                        <button class="rr_btn" :disabled="!r.editable || r.minRank <= 0" @click="set(r, r.minRank - 1)"><i class="fas fa-minus"></i></button>
                        <span class="rr_rank">ab Rang {{ r.minRank }}</span>
                        <button class="rr_btn" :disabled="!r.editable || r.minRank >= view.maxRank" @click="set(r, r.minRank + 1)"><i class="fas fa-plus"></i></button>
                        <button class="rr_btn rr_reset" :disabled="!r.editable || r.minRank === r.defaultRank" :title="'Zurück auf Rang ' + r.defaultRank" @click="reset(r)"><i class="fas fa-undo"></i></button>
                    </div>
                </div>
            </template>
            <div class="rr_hint">Änderbar bis zu deinem eigenen Rang ({{ view.ownRank }}). Rechte über deinem Rang sind gesperrt.</div>
        </template>
    </div>
</template>

<script>
    /**
     * FRAKRECHTE 16.12.2026 – Reiter „Rangrechte“ der Fraktions-Apps: Rangschwelle je Recht für die eigene Fraktion.
     * Daten und Prüfung auf dem Server (laptop/members.ts rankRightsWindow / setRankRightFor);
     * setData kommt über laptop_rankRights_setData. Gleiche Darstellung in altem und neuem Design (eigene, neutrale Styles).
     */
    export default {
        name: "RankRights",
        data() {
            return { view: null, error: "", busy: false }
        },
        computed: {
            groups: function () {
                const out = []
                const by = {}
                for (const r of (this.view ? this.view.rights : [])) {
                    const name = r.group || "Allgemein"
                    if (!by[name]) out.push(by[name] = { name: name, rights: [] })
                    by[name].rights.push(r)
                }
                return out
            }
        },
        methods: {
            load: function () {
                this.view = null
                this.error = ""
                mp.trigger("laptop_rankRights_open")
            },
            setData: function (json) {
                const d = JSON.parse(json)
                this.busy = false
                if (d.error) {
                    this.error = d.error
                    this.view = null
                } else {
                    this.error = ""
                    this.view = d
                }
            },
            set: function (r, rank) {
                if (this.busy || !r.editable || rank < 0 || rank > this.view.maxRank) return
                this.busy = true
                mp.trigger("laptop_rankRights_set", r.key, rank)
            },
            reset: function (r) {
                if (this.busy || !r.editable) return
                this.busy = true
                mp.trigger("laptop_rankRights_set", r.key, -1)
            }
        },
        mounted: function () {
            this.load()
        }
    }
</script>

<style scoped>
    .rr_box { margin: 10px 0; padding: 10px 12px; border-radius: 6px; background: rgba(255, 255, 255, 0.05); text-align: left; }
    .rr_title { font-weight: 600; margin-bottom: 4px; }
    .rr_group { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; opacity: 0.55; margin: 12px 0 2px; }
    .rr_row { display: flex; align-items: center; gap: 10px; padding: 4px 0; border-bottom: 1px solid rgba(255, 255, 255, 0.05); }
    .rr_row.rr_locked { opacity: 0.5; }
    .rr_label { flex: 1; font-size: 13px; }
    .rr_changed { font-size: 11px; padding: 1px 6px; border-radius: 8px; background: rgba(63, 184, 102, 0.18); color: #7fe0a0; }
    .rr_ctrl { display: flex; align-items: center; gap: 6px; }
    .rr_rank { min-width: 72px; text-align: center; font-size: 13px; font-variant-numeric: tabular-nums; }
    .rr_btn { width: 24px; height: 24px; padding: 0; border: 1px solid rgba(255, 255, 255, 0.25); border-radius: 5px; background: rgba(255, 255, 255, 0.06); color: inherit; font-size: 11px; cursor: pointer; }
    .rr_btn:hover:not(:disabled) { border-color: rgba(255, 255, 255, 0.6); }
    .rr_btn:disabled { opacity: 0.35; cursor: default; }
    .rr_hint { font-size: 12px; opacity: 0.65; padding: 3px 0; }
    .rr_err { color: #ff8a8a; opacity: 0.9; }
</style>
<style scoped src="../../../style/theme/gen/components/window/laptopApps/RankRights.css"></style>
