<template>
    <div>
        <!-- PHONE3 18.12.2026 (Betreiberwunsch): Anrufliste wie iOS – Titel, Umschalter Alle/Verpasst, Zeilen mit Name,
             Richtung und Zeit (heute Uhrzeit, gestern, Wochentag, Datum); verpasste Anrufe rot. Reiter unten (eingebettet). -->
        <div class="sp_phone_bg_sub">
            <div class="d-flex flex-row sp_phone_content_head hl_head">
                <div class="sp_phone_sub_cat flex-fill">Anrufliste</div>
                <div class="d-flex hl_seg">
                    <button class="hl_seg_btn" :class="{ hl_seg_on: filter == 'all' }" @click="filter = 'all'">Alle</button>
                    <button class="hl_seg_btn" :class="{ hl_seg_on: filter == 'missed' }" @click="filter = 'missed'">Verpasst</button>
                </div>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_sub" :class="{ sp_tabbed: tabs }">
                <div v-if="shown.length == 0" class="hl_empty">{{ filter == 'missed' ? 'Keine verpassten Anrufe.' : 'Noch keine Anrufe.' }}</div>
                <button v-for="(call, i) in shown" :key="i" class="d-flex hl_row" @click="callNumber(call.number)">
                    <span class="hl_dir"><i v-if="!call.incomming" class="fas fa-phone-alt" title="Ausgehend"></i></span>
                    <span class="d-flex flex-column flex-fill hl_text">
                        <span class="hl_name" :class="{ hl_missed: call.missed }">{{ call.name }}</span>
                        <span class="hl_sub">{{ call.missed ? 'Verpasst' : (call.incomming ? 'Eingehend' : 'Ausgehend') }}</span>
                    </span>
                    <span class="hl_time">{{ when(call.time) }}</span>
                </button>
            </div>
            <PhoneTabs v-if="tabs" :tabs="tabs" active="history" @select="$emit('tab', $event)" />
        </div>
    </div>
</template>

<script>
    import Windows from "../../windows.js"
    import PhoneTabs from "./PhoneTabs.vue"
    import { listTime } from "./phone-format.js"

    import {
        dragscroll
    } from 'vue-dragscroll'

    export default Windows.register({
        name: 'history',
        directives: {
            'dragscroll': dragscroll
        },
        components: { PhoneTabs },
        props: {
            data: String,
            /** APPMERGE 15.12.2026: Reiter der Anruf-App (eingebettet), sonst eigener Titel */
            tabs: { type: Array, default: null }
        },
        data() {
            return {
                histories: [],
                /** PHONE3: Umschalter „Alle“ / „Verpasst“ */
                filter: "all",
            }
        },
        computed: {
            shown() {
                return this.filter == "missed" ? this.histories.filter((h) => h.missed) : this.histories
            },
        },
        methods: {
            callNumber(calledNumber) { //calledNumber
                mp.trigger('smartphone_callContact', calledNumber)
            },
            when(time) {
                return listTime(time)
            },
            setData(data){
                this.histories = JSON.parse(data)
            }
        },
        mounted: function () {
            this.histories = []
            mp.trigger('smartphone_requestHistory')
        }
    })
</script>

<!-- Add "scoped" attribute to limit CSS to this component only -->

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>
<style scoped>
    /* PHONE3 18.12.2026: Anrufliste (Alt-Design Standard) */
    .hl_head { padding-right: 0.8vh; }
    .hl_seg { background: rgba(0, 0, 0, 0.35); border-radius: 0.6vh; padding: 0.2vh; gap: 0.2vh; }
    .hl_seg_btn { border: 0; border-radius: 0.45vh; background: transparent; color: #afc2d0; font-size: 0.95vh; font-weight: 600; padding: 0.3vh 0.8vh; cursor: pointer; outline: none; }
    .hl_seg_on { background: #4f6c82; color: #fff; }
    .hl_empty { color: rgba(175, 194, 208, 0.8); font-size: 1.1vh; padding: 1.5vh 1vh; text-align: center; }
    .hl_row { width: 100%; align-items: center; gap: 0.6vh; padding: 0.75vh 0.6vh; border: 0; border-bottom: 0.1vh solid rgba(175, 194, 208, 0.15); background: transparent; text-align: left; cursor: pointer; outline: none; }
    .hl_row:hover { background: rgba(79, 108, 130, 0.25); }
    .hl_dir { flex: none; width: 1.3vh; color: #afc2d0; font-size: 0.85vh; text-align: center; }
    .hl_text { min-width: 0; }
    .hl_name { color: #fff; font-size: 1.25vh; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .hl_missed { color: #e06c6c; }
    .hl_sub { color: #afc2d0; font-size: 0.95vh; }
    .hl_time { flex: none; color: #afc2d0; font-size: 1vh; }
</style>
<style scoped src="../../../style/theme/gen/components/window/smartphoneApps/history.css"></style>
<!-- PHONE3: Design „Neu“ (eigener Block) -->
<style scoped>
    body.theme-new-phone .hl_seg { background: rgba(255, 255, 255, 0.08); }
    body.theme-new-phone .hl_seg_btn { color: rgba(255, 255, 255, 0.7); }
    body.theme-new-phone .hl_seg_on { background: rgba(255, 255, 255, 0.9); color: #111; }
    body.theme-new-phone .hl_row { border-bottom-color: rgba(255, 255, 255, 0.07); }
    body.theme-new-phone .hl_row:hover { background: rgba(255, 255, 255, 0.05); }
    body.theme-new-phone .hl_dir, body.theme-new-phone .hl_sub, body.theme-new-phone .hl_time, body.theme-new-phone .hl_empty { color: rgba(255, 255, 255, 0.5); }
    body.theme-new-phone .hl_missed { color: var(--iv-danger-light); }
</style>