<template>
    <div>
        <div class="d-flex sp_phone_bg_sub">
            <div class="sp_phone_content_head_taxi">
                <div class="sp_phone_sub_cat_li flex-fill">Rennen</div>
            </div>
            <!-- 13.12.2026 RACE: Rennstrecken mit Bestzeiten (Server: races/races.ts). Nur Anzeige – Zeiten misst der Server;
                 alle Texte als Text (kein v-html). -->
            <div v-dragscroll="true" class="sp_phone_content_lifeinvader rc">
                <template v-if="view === 'list'">
                    <div v-if="!info" class="rc_hint">Lade …</div>
                    <template v-else>
                        <div class="rc_intro">
                            <div class="rc_label">Zeitfahren</div>
                            <div class="rc_sub">Fahr zum Start einer Strecke, setz dich ans Steuer deines Fahrzeugs und drück E. Kein Startgeld.</div>
                        </div>
                        <div v-if="!info.enabled" class="rc_hint">Rennen sind gerade deaktiviert.</div>
                        <div v-if="!info.tracks.length" class="rc_hint">Noch keine Strecken.</div>
                        <div v-for="t in info.tracks" :key="t.id" class="rc_item" @click="openTrack(t.id)">
                            <div class="rc_item_head">
                                <span class="rc_title">{{ t.name }}</span>
                                <span v-if="t.lobby" class="rc_badge rc_badge_live">Lobby {{ t.lobby }}</span>
                            </div>
                            <div class="rc_meta">{{ t.summary }}</div>
                            <div class="rc_times">
                                <span>Du: <b>{{ t.mine || '–' }}</b></span>
                                <span>Woche: <b>{{ t.weekBest || '–' }}</b></span>
                            </div>
                        </div>
                    </template>
                </template>

                <template v-else-if="view === 'track'">
                    <button class="rc_back" @click="backToList()"><i class="fas fa-chevron-left"></i> Strecken</button>
                    <div v-if="!track" class="rc_hint">Lade …</div>
                    <template v-else>
                        <div class="rc_head">
                            <div class="rc_head_name">{{ track.name }}</div>
                            <div class="rc_sub">{{ track.summary }}</div>
                            <div class="rc_sub">Deine Bestzeit: <b>{{ track.mine || 'noch keine' }}</b></div>
                        </div>
                        <button class="rc_btn rc_btn_full" @click="locate(track.id)"><i class="fas fa-location-arrow"></i> Route zum Start</button>
                        <div class="rc_tabs">
                            <button class="rc_tab" :class="{ rc_tab_on: tab === 'week' }" @click="tab = 'week'">Diese Woche</button>
                            <button class="rc_tab" :class="{ rc_tab_on: tab === 'all' }" @click="tab = 'all'">Gesamt</button>
                        </div>
                        <div v-if="!rows.length" class="rc_hint">Noch keine Zeiten.</div>
                        <div v-for="r in rows" :key="tab + r.place" class="rc_row" :class="{ rc_row_me: r.me }">
                            <span class="rc_place" :class="'rc_place_' + r.place">{{ r.place }}</span>
                            <span class="rc_name">{{ r.name }}</span>
                            <span class="rc_time">{{ r.time }}</span>
                        </div>
                        <div v-if="prizeText" class="rc_meta rc_prize">{{ prizeText }}</div>
                    </template>
                </template>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../../windows.js"

    import {
        dragscroll
    } from 'vue-dragscroll'

    export default Windows.register({
        name: 'races',
        directives: {
            'dragscroll': dragscroll
        },
        props: {
            data: String
        },
        data() {
            return {
                view: 'list',
                info: null,
                track: null,
                tab: 'week',
            }
        },
        computed: {
            rows() {
                if (!this.track) return []
                return this.tab === 'week' ? this.track.weekTop : this.track.top
            },
            prizeText() {
                const p = this.track && Array.isArray(this.track.prizes) ? this.track.prizes : []
                const parts = p.map((v, i) => (Number(v) > 0 ? (i + 1) + '. ' + Number(v) + '$' : '')).filter(Boolean)
                return parts.length ? 'Wochenpreise: ' + parts.join(' · ') : ''
            },
        },
        methods: {
            setData(d) {
                if (!d || !Array.isArray(d.tracks)) return
                this.info = d
            },
            setTrack(d) {
                if (!d || !Array.isArray(d.top) || !Array.isArray(d.weekTop)) return
                this.track = d
            },
            openTrack(id) {
                this.track = null
                this.tab = 'week'
                this.view = 'track'
                mp.trigger('races_requestTrack', id)
            },
            backToList() {
                this.view = 'list'
                mp.trigger('races_request')
            },
            locate(id) {
                if (id > 0) mp.trigger('races_locate', id)
            },
        },
        mounted: function () {
            mp.trigger('races_request')
        },
    })
</script>

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>

<style scoped>
.rc { color: #fff; font-size: 1.05vh; }
.rc_intro, .rc_head { background: linear-gradient(135deg, #c0303f 0%, #7d1626 100%); border-radius: 1vh; padding: 1vh 1.1vh; margin-bottom: 0.8vh; box-shadow: 0 0.5vh 1.2vh rgba(0, 0, 0, 0.3); }
.rc_head_name { font-size: 1.6vh; font-weight: 300; overflow-wrap: anywhere; }
.rc_label { font-size: 0.85vh; opacity: 0.8; text-transform: uppercase; letter-spacing: 0.12vh; }
.rc_sub { font-size: 0.9vh; opacity: 0.9; margin-top: 0.3vh; }
.rc_item { background: rgba(0, 0, 0, 0.3); border-radius: 0.8vh; padding: 0.7vh 0.9vh; margin-bottom: 0.6vh; cursor: pointer; border-left: 0.35vh solid #c0303f; }
.rc_item_head { display: flex; align-items: center; gap: 0.4vh; }
.rc_title { font-weight: 600; overflow-wrap: anywhere; flex: 1; }
.rc_badge { display: inline-block; padding: 0.1vh 0.6vh; border-radius: 0.8vh; font-size: 0.8vh; background: rgba(255, 255, 255, 0.2); }
.rc_badge_live { background: rgba(56, 193, 114, 0.85); }
.rc_meta { font-size: 0.85vh; color: rgba(255, 255, 255, 0.6); margin-top: 0.2vh; overflow-wrap: anywhere; }
.rc_times { display: flex; justify-content: space-between; margin-top: 0.4vh; font-size: 0.9vh; color: rgba(255, 255, 255, 0.8); }
.rc_hint { margin: 1vh 0; font-size: 0.95vh; color: rgba(255, 255, 255, 0.6); text-align: center; }
.rc_back { border: 0; background: transparent; color: rgba(255, 255, 255, 0.7); font-size: 0.95vh; padding: 0.3vh 0; margin-bottom: 0.5vh; cursor: pointer; }
.rc_btn { border: 0; border-radius: 0.8vh; padding: 0.6vh 0.8vh; font-size: 1vh; color: #fff; background: #c0303f; cursor: pointer; }
.rc_btn_full { width: 100%; margin: 0 0 0.6vh; }
.rc_tabs { display: flex; gap: 0.5vh; margin-bottom: 0.5vh; }
.rc_tab { flex: 1; border: 0; border-radius: 0.8vh; padding: 0.5vh 0; font-size: 0.95vh; color: #fff; background: rgba(0, 0, 0, 0.35); cursor: pointer; }
.rc_tab_on { background: #c0303f; }
.rc_row { display: flex; align-items: center; gap: 0.6vh; background: rgba(0, 0, 0, 0.3); border-radius: 0.6vh; padding: 0.45vh 0.7vh; margin-bottom: 0.35vh; }
.rc_row_me { outline: 1px solid rgba(255, 255, 255, 0.6); }
.rc_place { width: 2vh; text-align: center; font-weight: 700; }
.rc_place_1 { color: #f5c542; }
.rc_place_2 { color: #d0d5db; }
.rc_place_3 { color: #d08a4a; }
.rc_name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rc_time { font-variant-numeric: tabular-nums; }
.rc_prize { margin-top: 0.6vh; text-align: center; }
/* Design „Neu“: Akzent aus den Theme-Tokens statt Rennrot */
body.theme-new .rc_intro, body.theme-new .rc_head { background: linear-gradient(135deg, var(--iv-accent) 0%, var(--iv-surface-3) 100%); }
body.theme-new .rc_item { background: var(--iv-surface-2); border-left-color: var(--iv-accent); }
body.theme-new .rc_btn, body.theme-new .rc_tab_on { background: var(--iv-accent); }
body.theme-new .rc_row { background: var(--iv-surface-2); }
</style>
