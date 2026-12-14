<template>
    <div v-show="kind" class="sr_modal_overlay" @click.self="close()">
        <div class="sr_modal_body">
            <div class="sr_head">
                <span class="sr_title">{{ kind === "log" ? "Protokoll" : "Dienstzeiten" }}<span v-if="memberName"> – {{ memberName }}</span></span>
                <button type="button" class="sr_close" title="Schließen" @click="close()"><i class="fas fa-times"></i></button>
            </div>
            <!-- Beide immer eingehängt (v-show): die Antworten des Servers erreichen sie über feste $refs-Pfade -->
            <div v-show="kind === 'duty'">
                <DUTYTIME :active="kind === 'duty'" ref="dutyTimeComponent" />
            </div>
            <div v-show="kind === 'log'">
                <SERVICELOG ref="serviceLogComponent" />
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
     * Geöffnet über die Knöpfe in MemberStaffButtons.vue (Ereignis „open“ → open({ kind, member, own })).
     * Client-Routing: laptop_dutytime_setData → [staffRecords, dutyTimeComponent], laptop_servicelog_setData →
     * [staffRecords, serviceLogComponent] (src/client/modules/laptop.ts). Rechte prüft ausschließlich der Server.
     */
    export default {
        name: "StaffRecords",
        components: { DUTYTIME, SERVICELOG },
        data() {
            return { kind: "", memberName: "" }
        },
        methods: {
            /** { kind: 'duty' | 'log', member: { id, name }, own: boolean } */
            open(e) {
                if (!e || !e.member) return
                this.memberName = e.member.name || ""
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
    .sr_modal_overlay { position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0, 0, 0, 0.35); display: flex; align-items: center; justify-content: center; z-index: 9999; }
    .sr_modal_body { width: 760px; max-width: 92%; max-height: 88%; overflow: hidden; padding: 12px 14px 14px; border-radius: 8px; background: rgb(38, 40, 47); border: 1px solid rgba(79, 108, 130, 0.6); color: rgba(255, 255, 255, 0.85); }
    .sr_head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
    .sr_title { font-size: 15px; font-weight: 600; color: rgb(162, 193, 216); }
    .sr_close { border: 0; background: transparent; color: inherit; font-size: 16px; cursor: pointer; opacity: 0.8; }
    .sr_close:hover { opacity: 1; }
</style>
<style scoped src="../../../style/theme/gen/components/window/laptopApps/StaffRecords.css"></style>
