<template>
    <span v-if="showDuty || showLog" class="msb_wrap">
        <button v-if="showDuty" type="button" class="msb_btn" :title="own ? 'Deine ' + dutyLabel : dutyLabel + ' von ' + member.name" @click="emitOpen('duty')">
            <i class="fas fa-user-clock"></i> {{ dutyLabel }}
        </button>
        <button v-if="showLog" type="button" class="msb_btn" :title="logTitle + ' von ' + member.name + ' (letzte Tage)'" @click="emitOpen('log')">
            <i class="fas fa-list-alt"></i> Protokoll
        </button>
    </span>
</template>

<script>
    /**
     * LAPSTAFF 14.12.2026 – Knöpfe „Dienstzeiten“ und „Protokoll“ je Mitglied im Verwaltungs-Tab der Fraktions-Laptops.
     * Sichtbarkeit nur zur Anzeige aus `settings.staffTools` (Server: fraction/service-log.ts staffTools):
     * - „Dienstzeiten“ beim eigenen Namen immer (Fraktion mit Dienstzeiterfassung), bei anderen ab dutyTime.viewOthersMinRank,
     * - „Protokoll“ bei allen Mitgliedern ab serviceLog.minRank.
     * Jede Abfrage prüft der Server erneut (Rang, gleiche Fraktion).
     *
     * ORGACT 14.12.2026: auch in der Darknet- und der Unternehmens-App. Dort liefert der Server die Beschriftung
     * (staffTools.dutyLabel = „Aktivität“, staffTools.logLabel = „Protokoll“, fraction/org-activity.ts) – ohne Angabe
     * bleibt es „Dienstzeiten“/„Dienstprotokoll“ (Staats-Laptops unverändert).
     */
    export default {
        name: "MemberStaffButtons",
        props: {
            settings: { type: Object, default: null },
            member: { type: Object, required: true }
        },
        emits: ["open"],
        computed: {
            tools() {
                return (this.settings && this.settings.staffTools) || {}
            },
            own() {
                return !!this.settings && this.member.id === this.settings.currentCharacterId
            },
            showDuty() {
                return !!this.tools.dutyTime && (this.own || !!this.tools.dutyTimeAll)
            },
            showLog() {
                return !!this.tools.serviceLog
            },
            dutyLabel() {
                return this.tools.dutyLabel || "Dienstzeiten"
            },
            logTitle() {
                return this.tools.logLabel || "Dienstprotokoll"
            }
        },
        methods: {
            emitOpen(kind) {
                this.$emit("open", { kind, member: this.member, own: this.own, label: kind === "log" ? "Protokoll" : this.dutyLabel })
            }
        }
    }
</script>

<style scoped>
    .msb_wrap { display: inline-flex; gap: 0.4vh; align-items: center; }
    .msb_btn { font-size: 1.05vh; line-height: 1.2; padding: 0.35vh 0.8vh; border-radius: 0.4vh; border: 1px solid rgba(79, 108, 130, 0.6); background: rgba(79, 108, 130, 0.25); color: rgba(255, 255, 255, 0.85); cursor: pointer; white-space: nowrap; }
    .msb_btn:hover { background: rgba(79, 108, 130, 0.45); }
</style>
<style scoped src="../../../style/theme/gen/components/window/laptopApps/MemberStaffButtons.css"></style>
