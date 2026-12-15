<template>
    <div v-show="kind" class="sr_modal_overlay" @click.self="close()">
        <div class="sr_modal_body">
            <div class="sr_head">
                <span class="sr_title">{{ title }}<span v-if="memberName"> – {{ memberName }}</span></span>
                <button type="button" class="sr_close" title="Schließen" @click="close()"><i class="fas fa-times"></i></button>
            </div>
            <!-- Beide immer eingehängt (v-show): die Antworten des Servers erreichen sie über feste $refs-Pfade -->
            <div v-show="kind === 'duty'" class="sr_body_part">
                <DUTYTIME :active="kind === 'duty'" :mode="mode" :scope="scope" ref="dutyTimeComponent" />
            </div>
            <div v-show="kind === 'log'" class="sr_body_part">
                <SERVICELOG :scope="scope" ref="serviceLogComponent" />
            </div>
        </div>
    </div>
</template>

<script>
    import DUTYTIME from "./DUTYTIME.vue"
    import SERVICELOG from "./SERVICELOG.vue"

    /**
     * LAPSTAFF 14.12.2026 – Fenster „Dienstzeiten“ bzw. „Protokoll“ im Verwaltungs-Tab der Fraktions-Laptops (LSMC, LSPD,
     * FIB, DRIVING, GOVERMENT, ARMY). Ersetzt den bisherigen Reiter „Dienstzeiten“ (Betreiberwunsch 14.12.2026).
     * Geöffnet über die Knöpfe in MemberStaffButtons.vue (Ereignis „open“ → open({ kind, member, own, label })).
     * Client-Routing: laptop_dutytime_setData → [staffRecords, dutyTimeComponent], laptop_servicelog_setData →
     * [staffRecords, serviceLogComponent] (src/client/modules/laptop.ts). Rechte prüft ausschließlich der Server.
     *
     * ORGACT 14.12.2026: auch in DARKNET (mode="activity" scope="gang") und COMPANY (mode="activity" scope="business") –
     * „Aktivität“ (Online-Zeit als Mitglied) statt Dienstzeiten, Antworten über laptop_activity_setData an denselben
     * Pfad. Die Beschriftung kommt vom Server über MemberStaffButtons (label).
     */
    export default {
        name: "StaffRecords",
        components: { DUTYTIME, SERVICELOG },
        props: {
            /** 'duty' = Dienstzeiten (Staats-Laptops), 'activity' = Aktivität (Gangs/Unternehmen), 'special' = Special-Duty-Zeiten (SPECIAL-Verwaltung 15.12.2026) */
            mode: { type: String, default: "duty" },
            /** ORGACT: '' (Fraktion des Spielers), 'gang' oder 'business'; SPECIAL-Verwaltung 15.12.2026: 'special' (Special-Duty-Protokoll) */
            scope: { type: String, default: "" }
        },
        data() {
            return { kind: "", memberName: "", label: "" }
        },
        computed: {
            title() {
                if (this.kind === "log") return "Protokoll"
                // ORGACT: Beschriftung im Aktivitätsmodus nur vom Server (fraction/org-activity.ts ACTIVITY_LABEL)
                return this.label || (this.mode === "activity" ? "" : "Dienstzeiten")
            }
        },
        methods: {
            /** { kind: 'duty' | 'log', member: { id, name }, own: boolean, label?: string } */
            open(e) {
                if (!e || !e.member) return
                this.memberName = e.member.name || ""
                if (e.kind !== "log" && e.label) this.label = e.label
                if (e.kind === "log") {
                    this.kind = "log"
                    this.$refs.serviceLogComponent.openFor(e.member)
                } else {
                    this.kind = "duty"
                    this.$refs.dutyTimeComponent.openFor(e.member.id, !!e.own)
                }
            },
            close() {
                this.kind = ""
            }
        }
    }
</script>

<style scoped>
    /* UI-Layoutprüfung 15.12.2026 (Betreiber: „großes schwarzes etwas transparentes Fenster“): Abdunklung wie die übrigen
       Laptop-Modals (*_modal_overlay) nur über dem Tablet-Bildschirm – „fixed“ bezog sich wegen des transform an .lap_pos auf
       das ganze Gerät samt Rahmen und war mit 35 % Schwarz ein großes dunkles Rechteck. Maße in vh wie der Laptop (bei 1080p
       gleich groß wie vorher), Inhalt scrollt innerhalb der Box. */
    .sr_modal_overlay { position: absolute; top: 0; left: 0; right: 0; bottom: 0; border-radius: inherit; background: rgba(0, 0, 0, 0.12); display: flex; align-items: center; justify-content: center; z-index: 9999; }
    .sr_modal_body { width: 72vh; max-width: 94%; max-height: 94%; display: flex; flex-direction: column; overflow: hidden; padding: 1.1vh 1.3vh 1.3vh; border-radius: 0.5vh; background: rgb(38, 40, 47); border: 1px solid rgba(79, 108, 130, 0.6); color: rgba(255, 255, 255, 0.85); }
    .sr_body_part { min-height: 0; overflow-y: auto; }
    .sr_head { display: flex; justify-content: space-between; align-items: center; gap: 1vh; margin-bottom: 0.75vh; flex-shrink: 0; }
    .sr_title { font-size: 1.4vh; font-weight: 600; color: rgb(162, 193, 216); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sr_close { border: 0; background: transparent; color: inherit; font-size: 1.5vh; cursor: pointer; opacity: 0.8; flex-shrink: 0; }
    .sr_close:hover { opacity: 1; }
</style>
<style scoped src="../../../style/theme/gen/components/window/laptopApps/StaffRecords.css"></style>
