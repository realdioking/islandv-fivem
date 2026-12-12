<template>
    <div v-if="!hidden" class="mr_box">
        <div class="mr_title">Einzelrechte</div>
        <div v-if="error" class="mr_hint">{{ error }}</div>
        <div v-else-if="!view" class="mr_hint">Lade …</div>
        <template v-else>
            <div v-if="!view.rights.length" class="mr_hint">Für diese Fraktion gibt es keine Einzelrechte.</div>
            <div v-for="r in view.rights" :key="r.key" class="mr_row">
                <span class="mr_label">{{ r.label }}</span>
                <span v-if="r.byRank" class="mr_rank">durch Rang</span>
                <button v-else :disabled="!view.editable" class="mr_toggle" :class="{ mr_on: r.granted }" @click="toggle(r)">
                    {{ r.granted ? 'Vergeben' : 'Nicht vergeben' }}
                </button>
            </div>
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
            toggle: function (r) {
                if (!this.view || !this.view.editable) return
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
    .mr_row { display: flex; align-items: center; gap: 10px; padding: 3px 0; }
    .mr_label { flex: 1; font-size: 13px; }
    .mr_rank { font-size: 12px; opacity: 0.6; }
    .mr_toggle { border: 0; border-radius: 4px; padding: 3px 10px; font-size: 12px; cursor: pointer; background: rgba(255, 255, 255, 0.12); color: inherit; }
    .mr_toggle.mr_on { background: #2f8f4e; }
    .mr_toggle:disabled { opacity: 0.5; cursor: default; }
    .mr_hint { font-size: 12px; opacity: 0.65; padding: 3px 0; }
</style>
