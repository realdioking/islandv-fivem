<template>
    <div>
        <div class="d-flex sp_phone_bg_sub">
            <div class="sp_phone_content_head_taxi">
                <div class="sp_phone_sub_cat_li flex-fill">Wettbewerbe</div>
            </div>
            <!-- 13.12.2026: Wettbewerbe Angeln und Jagd (Server: economy/competitions.ts). Nur Anzeige; gewertet wird
                 serverseitig beim Fang/Ausnehmen. Alle Texte nur als Text (kein v-html). -->
            <div v-dragscroll="true" class="sp_phone_content_lifeinvader cmp">
                <div v-if="!info" class="cmp_hint">Lade …</div>
                <template v-else>
                    <div class="cmp_tabs">
                        <button v-for="t in tabs" :key="t.key" class="cmp_tab" :class="{ cmp_tab_on: tab === t.key }" @click="tab = t.key">{{ t.label }}</button>
                    </div>

                    <div v-if="!info.enabled" class="cmp_hint">Die Wertung ist gerade pausiert.</div>

                    <!-- Kopf je Ansicht -->
                    <div v-if="tab === 'week'" class="cmp_card">
                        <div class="cmp_label">Wochenwertung</div>
                        <div class="cmp_title">{{ info.week.label }}</div>
                        <div class="cmp_sub">Wertungsschluss: {{ info.week.ends }}</div>
                        <div v-if="prizeText(info.prizes)" class="cmp_sub">Preise je Kategorie: {{ prizeText(info.prizes) }}</div>
                        <div v-if="prizeText(info.prizes) && info.minParticipants > 1" class="cmp_sub">ab {{ info.minParticipants }} Teilnehmern</div>
                    </div>
                    <div v-else-if="tab === 'tournament' && info.tournament" class="cmp_card cmp_card_live">
                        <div class="cmp_label">Turnier läuft</div>
                        <div class="cmp_title">{{ info.tournament.title }}</div>
                        <div class="cmp_sub">{{ info.tournament.categoryLabel }} · bis {{ info.tournament.ends }}</div>
                        <div v-if="prizeText(info.tournament.prizes)" class="cmp_sub">Preise: {{ prizeText(info.tournament.prizes) }}</div>
                    </div>
                    <div v-else-if="tab === 'season' && info.season" class="cmp_card cmp_card_season">
                        <div class="cmp_label">Saison</div>
                        <div class="cmp_title">{{ info.season.name }}</div>
                        <div class="cmp_sub">{{ info.season.label }}</div>
                        <div v-if="prizeText(info.seasonPrizes)" class="cmp_sub">Saisonpreise je Kategorie: {{ prizeText(info.seasonPrizes) }}</div>
                        <div v-if="prizeText(info.seasonPrizes) && info.seasonMinParticipants > 1" class="cmp_sub">ab {{ info.seasonMinParticipants }} Teilnehmern</div>
                    </div>
                    <!-- SEASON 14.12.2026: Reiter „Saison“ immer sichtbar; ohne laufende Kalender-Saison nur Hinweis + letzte Saison -->
                    <div v-else-if="tab === 'season'" class="cmp_card cmp_card_season">
                        <div class="cmp_label">Saison</div>
                        <div class="cmp_sub">Gerade läuft keine Saison. Sobald eine Saison im Kalender beginnt, zählen hier deine Fänge und Jagden.</div>
                    </div>
                    <div v-else-if="tab === 'all'" class="cmp_card cmp_card_all">
                        <div class="cmp_label">Bestenliste</div>
                        <div class="cmp_title">Aller Zeiten</div>
                    </div>

                    <!-- Kategorie (nicht beim Turnier: dort gibt es genau eine) -->
                    <div v-if="tab !== 'tournament'" class="cmp_chips">
                        <button v-for="b in currentBoards" :key="b.category" class="cmp_chip" :class="{ cmp_chip_on: category === b.category }" @click="category = b.category">{{ b.label }}</button>
                    </div>

                    <template v-if="board">
                        <div v-if="board.own" class="cmp_own">Dein Platz: <b>{{ board.own.place }}</b> · {{ board.own.value }}</div>
                        <div v-else class="cmp_own cmp_own_none">Du bist hier noch nicht gewertet.</div>
                        <div v-if="!board.top.length" class="cmp_hint">Noch keine Einträge.</div>
                        <div v-for="r in board.top" :key="r.place" class="cmp_row" :class="{ cmp_row_own: r.own }">
                            <span class="cmp_place" :class="'cmp_place_' + r.place">{{ r.place }}</span>
                            <span class="cmp_name">{{ r.name }}</span>
                            <span class="cmp_value">{{ r.value }}</span>
                        </div>
                        <div class="cmp_hint">{{ board.participants }} Teilnehmer</div>
                    </template>

                    <!-- SEASON 14.12.2026: Ergebnis der zuletzt ausgewerteten Saison (dauerhaft gespeichert) -->
                    <template v-if="tab === 'season' && info.lastSeason">
                        <div class="cmp_card cmp_card_last">
                            <div class="cmp_label">Letzte Saison</div>
                            <div class="cmp_title">{{ info.lastSeason.name }}</div>
                            <div class="cmp_sub">{{ info.lastSeason.label }}</div>
                        </div>
                        <div v-if="!info.lastSeason.boards.length" class="cmp_hint">Keine Wertungen.</div>
                        <template v-else>
                            <div class="cmp_chips">
                                <button v-for="b in info.lastSeason.boards" :key="b.key" class="cmp_chip" :class="{ cmp_chip_on: lastBoard && lastBoard.key === b.key }" @click="lastKey = b.key">{{ b.label }}</button>
                            </div>
                            <template v-if="lastBoard">
                                <div v-if="lastBoard.own" class="cmp_own">Dein Platz: <b>{{ lastBoard.own.place }}</b> · {{ lastBoard.own.value }}</div>
                                <div v-for="r in lastBoard.top" :key="'l' + r.place" class="cmp_row" :class="{ cmp_row_own: r.me }">
                                    <span class="cmp_place" :class="'cmp_place_' + r.place">{{ r.place }}</span>
                                    <span class="cmp_name">{{ r.name }}</span>
                                    <span class="cmp_value">{{ r.value }}<span v-if="r.amount > 0" class="cmp_amount"> + $ {{ $money(r.amount) }}</span></span>
                                </div>
                            </template>
                        </template>
                    </template>
                    <button class="cmp_btn" :disabled="busy" @click="reload()"><i class="fas fa-sync-alt"></i> Aktualisieren</button>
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
        name: 'competitions',
        directives: {
            'dragscroll': dragscroll
        },
        props: {
            data: String
        },
        data() {
            return {
                info: null,
                tab: 'week',
                category: 'fishBiggest',
                busy: false,
                lastKey: '',
            }
        },
        computed: {
            tabs() {
                const list = [{ key: 'week', label: 'Woche' }]
                if (this.info && this.info.tournament) list.push({ key: 'tournament', label: 'Turnier' })
                list.push({ key: 'season', label: 'Saison' }) // SEASON 14.12.2026: immer (ohne Saison Hinweis + letzte Saison)
                list.push({ key: 'all', label: 'Allzeit' })
                return list
            },
            currentBoards() {
                if (!this.info) return []
                if (this.tab === 'season') return this.info.season ? this.info.season.boards : []
                if (this.tab === 'all') return this.info.allTime.boards
                if (this.tab === 'tournament') return this.info.tournament ? [this.info.tournament.board] : []
                return this.info.week.boards
            },
            lastBoard() {
                const l = this.info && this.info.lastSeason
                if (!l || !Array.isArray(l.boards) || !l.boards.length) return null
                return l.boards.find(b => b.key === this.lastKey) || l.boards[0]
            },
            board() {
                const list = this.currentBoards
                if (this.tab === 'tournament') return list[0] || null
                return list.find(b => b.category === this.category) || list[0] || null
            },
        },
        methods: {
            setData(info) {
                this.info = info
                this.busy = false
                if (!this.tabs.some(t => t.key === this.tab)) this.tab = 'week'
            },
            reload() {
                this.busy = true
                mp.trigger('competition_request')
                // Rückfall, falls keine Antwort kommt (z. B. Ratenlimit)
                clearTimeout(this.busyTimer)
                this.busyTimer = setTimeout(() => { this.busy = false }, 3000)
            },
            prizeText(list) {
                if (!Array.isArray(list)) return ''
                return list.map((v, i) => v > 0 ? (i + 1) + '. $ ' + this.$money(v) : '').filter(Boolean).join(' · ')
            },
        },
        mounted: function () {
            mp.trigger('competition_request')
        },
        beforeDestroy() {
            clearTimeout(this.busyTimer)
        },
    })
</script>

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>

<style scoped>
.cmp { color: #fff; font-size: 1.05vh; }
.cmp_tabs { display: flex; gap: 0.4vh; margin-bottom: 0.7vh; }
.cmp_tab { flex: 1; border: 0; border-radius: 0.8vh; padding: 0.5vh 0; font-size: 0.95vh; color: #fff; background: rgba(0, 0, 0, 0.35); cursor: pointer; }
.cmp_tab_on { background: #c2410c; }
.cmp_card { background: linear-gradient(135deg, #e8902a 0%, #b3420f 100%); border-radius: 1vh; padding: 1vh 1.1vh; margin-bottom: 0.7vh; box-shadow: 0 0.5vh 1.2vh rgba(0, 0, 0, 0.3); }
.cmp_card_live { background: linear-gradient(135deg, #2f8f52 0%, #1e6b3c 100%); }
.cmp_card_season { background: linear-gradient(135deg, #2f6fb3 0%, #1f4f86 100%); }
.cmp_card_all { background: linear-gradient(135deg, #6b5bd6 0%, #45389e 100%); }
.cmp_label { font-size: 0.85vh; opacity: 0.85; text-transform: uppercase; letter-spacing: 0.12vh; }
.cmp_title { font-size: 1.5vh; font-weight: 300; margin-top: 0.2vh; overflow-wrap: anywhere; }
.cmp_sub { font-size: 0.9vh; opacity: 0.9; margin-top: 0.3vh; }
.cmp_chips { display: flex; flex-wrap: wrap; gap: 0.4vh; margin-bottom: 0.6vh; }
.cmp_chip { border: 0; border-radius: 1vh; padding: 0.25vh 0.8vh; font-size: 0.9vh; background: rgba(0, 0, 0, 0.35); color: rgba(255, 255, 255, 0.75); cursor: pointer; }
.cmp_chip_on { background: #c2410c; color: #fff; }
.cmp_own { background: rgba(0, 0, 0, 0.3); border-radius: 0.8vh; padding: 0.6vh 0.9vh; margin-bottom: 0.6vh; border-left: 0.35vh solid #ffb340; }
.cmp_own_none { border-left-color: transparent; color: rgba(255, 255, 255, 0.6); }
.cmp_row { display: flex; align-items: center; gap: 0.6vh; padding: 0.5vh 0.4vh; border-bottom: 0.1vh solid rgba(255, 255, 255, 0.08); }
.cmp_row_own { background: rgba(255, 179, 64, 0.18); border-radius: 0.5vh; }
.cmp_place { width: 2.2vh; height: 2.2vh; line-height: 2.2vh; text-align: center; border-radius: 50%; background: rgba(255, 255, 255, 0.15); font-size: 0.9vh; flex: none; }
.cmp_place_1 { background: #d4a017; color: #222; }
.cmp_place_2 { background: #b8bec7; color: #222; }
.cmp_place_3 { background: #b0703c; }
.cmp_name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cmp_value { font-variant-numeric: tabular-nums; color: rgba(255, 255, 255, 0.85); }
.cmp_hint { margin: 0.8vh 0; font-size: 0.9vh; color: rgba(255, 255, 255, 0.6); text-align: center; }
.cmp_btn { width: 100%; border: 0; border-radius: 0.8vh; padding: 0.6vh 0.8vh; margin: 0.4vh 0 0.8vh; font-size: 1vh; color: #fff; background: rgba(255, 255, 255, 0.15); cursor: pointer; }
.cmp_btn:disabled { color: rgba(255, 255, 255, 0.45); cursor: default; }
/* SEASON 14.12.2026: letzte Saison */
.cmp_card_last { background: linear-gradient(135deg, #3a4a63 0%, #232d3d 100%); margin-top: 0.9vh; }
.cmp_amount { color: #ffb340; font-size: 0.85vh; }
</style>
<style scoped src="../../../style/theme/gen/components/window/smartphoneApps/competitions.css"></style>
<!-- SEASON 14.12.2026: Design „Neu“ für die neuen Elemente (eigener Block – der Theme-Generator überspringt Blöcke mit body.theme-new-phone) -->
<style scoped>
body.theme-new-phone .cmp_card_last { background: linear-gradient(135deg, var(--iv-accent) 0%, var(--iv-surface-3) 100%); }
</style>
