<template>
    <div v-if="!hidden" class="mr_box">
        <div class="mr_title">Einzelrechte</div>
        <div v-if="error" class="mr_hint">{{ error }}</div>
        <div v-else-if="!view" class="mr_hint">Lade …</div>
        <template v-else>
            <div v-if="!view.rights.length" class="mr_hint">Für diese Fraktion gibt es keine Einzelrechte.</div>
            <!-- je Recht ein Häkchen; neue Einzelrechte vom Server (laptop/members.ts) erscheinen automatisch.
                 FRAKRECHTE 16.12.2026: nach Gruppen, mit wirksamer Rangschwelle -->
            <template v-for="g in groups">
                <div :key="'g_' + g.name" class="mr_group">{{ g.name }}</div>
                <label v-for="r in g.rights" :key="r.key" class="mr_row" :class="{ mr_locked: locked(r) }">
                    <input type="checkbox" class="mr_check" :checked="r.byRank || r.granted" :disabled="locked(r)" @change="toggle(r, $event)">
                    <span class="mr_box_i"><i class="fas fa-check"></i></span>
                    <span class="mr_label">{{ r.label }}</span>
                    <span v-if="r.byRank" class="mr_rank">durch Rang</span>
                    <span v-else class="mr_rank">ab Rang {{ r.minRank }}</span>
                </label>
            </template>
            <div v-if="!view.editable && view.rights.length" class="mr_hint">Nur für Mitglieder mit niedrigerem Rang änderbar.</div>
        </template>
    </div>
</template>

<script>
    /**
     * Phase 3 – Einzelrechte eines Fraktionsmitglieds (im „Verwalten“-Fenster der Fraktions-Apps).
     * Daten und Prüfung liegen auf dem Server (laptop/members.ts); setData kommt über laptop_members_setData.
     */
    export default {
        name: "MemberRights",
        props: {
            accountId: Number
        },
        data() {
            return { view: null, error: "", hidden: false }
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
        watch: {
            accountId: function () {
                this.load()
            }
        },
        methods: {
            load: function () {
                this.view = null
                this.error = ""
                if (this.accountId) mp.trigger("laptop_members_open", this.accountId)
            },
            setData: function (json) {
                const d = JSON.parse(json)
                if (d.accountId !== this.accountId) return
                if (d.error) {
                    this.hidden = !!d.notLeader
                    this.error = d.error
                    this.view = null
                } else {
                    this.error = ""
                    this.view = d
                }
            },
            // FRAKRECHTE: vergeben nur, was man selbst über den Rang hat (grantable); entziehen geht immer
            locked: function (r) {
                return r.byRank || !this.view.editable || (!r.granted && r.grantable === false)
            },
            toggle: function (r, ev) {
                // Häkchen zeigt erst den bestätigten Stand vom Server (laptop_members_setData), nicht den Klick
                if (ev && ev.target) ev.target.checked = r.byRank || r.granted
                if (!this.view || this.locked(r)) return
                mp.trigger("laptop_members_setRight", this.accountId, r.key, !r.granted)
            }
        },
        mounted: function () {
            this.load()
        }
    }
</script>

<style scoped>
    .mr_box { margin: 10px 0; padding: 10px 12px; border-radius: 6px; background: rgba(255, 255, 255, 0.05); text-align: left; }
    .mr_title { font-weight: 600; margin-bottom: 6px; }
    .mr_row { display: flex; align-items: center; gap: 10px; padding: 5px 0; margin: 0; cursor: pointer; }
    .mr_row.mr_locked { cursor: default; }
    .mr_check { position: absolute; opacity: 0; pointer-events: none; }
    .mr_box_i { flex: 0 0 auto; width: 18px; height: 18px; border-radius: 5px; border: 1px solid rgba(255, 255, 255, 0.3); background: rgba(255, 255, 255, 0.06); display: flex; align-items: center; justify-content: center; font-size: 11px; color: transparent; transition: background 0.15s ease, border-color 0.15s ease; }
    .mr_check:checked + .mr_box_i { background: #2f8f4e; border-color: #3fb866; color: #fff; }
    .mr_check:disabled + .mr_box_i { opacity: 0.55; }
    .mr_row:not(.mr_locked):hover .mr_box_i { border-color: rgba(255, 255, 255, 0.6); }
    .mr_label { flex: 1; font-size: 13px; }
    .mr_rank { font-size: 12px; opacity: 0.6; }
    .mr_hint { font-size: 12px; opacity: 0.65; padding: 3px 0; }
    .mr_group { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; opacity: 0.55; margin: 10px 0 2px; }
    .mr_group:first-of-type { margin-top: 2px; }
</style>
