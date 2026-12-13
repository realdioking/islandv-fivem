<template>
    <div>
        <div class="d-flex sp_phone_bg_sub">
            <div class="sp_phone_content_head_taxi">
                <div class="sp_phone_sub_cat_li flex-fill">Staatslotterie</div>
            </div>
            <!-- 13.12.2026: Staatslotterie (Server: economy/lottery.ts). Nur Anzeige – Lose gibt es auf Betreiberwunsch nur am Lotto-Stand am Würfelpark (Bar oder Karte) -->
            <div v-dragscroll="true" class="sp_phone_content_lifeinvader lot">
                <div v-if="info && info.available">
                    <div class="lot_card">
                        <div class="lot_label">Jackpot</div>
                        <div class="lot_jackpot">$ {{ $money(info.jackpot) }}</div>
                        <div class="lot_sub">Nächste Ziehung: {{ info.nextDraw }}</div>
                        <div v-if="info.schedule" class="lot_sub">Ziehung {{ info.schedule }}</div>
                    </div>
                    <div class="lot_row"><span>Deine Lose</span><span>{{ info.own }} / {{ info.maxTickets }}</span></div>
                    <div class="lot_row"><span>Lospreis</span><span>$ {{ $money(info.price) }}</span></div>
                    <div class="lot_row"><span>Gewinnchance je Ziehung</span><span>{{ info.winChance }} %</span></div>
                    <div class="lot_sale" :class="{ lot_sale_open: info.salesOpen }">
                        <div class="lot_sale_title">{{ info.salesOpen ? "Verkauf läuft" : "Verkauf geschlossen" }}</div>
                        <div>{{ info.sales }}</div>
                    </div>
                    <div class="lot_hint">Höchstens {{ info.maxTickets }} {{ info.maxTickets === 1 ? "Los" : "Lose" }} je Person und Ziehung.</div>
                    <div v-if="info.lastResult" class="lot_last">{{ info.lastResult }}</div>
                </div>
                <div v-else-if="info" class="lot_hint">Die Staatslotterie ist gerade nicht verfügbar.</div>
                <div v-else class="lot_hint">Lade …</div>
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
        name: 'lottery',
        directives: {
            'dragscroll': dragscroll
        },
        props: {
            data: String
        },
        data() {
            return {
                info: null,
            }
        },
        methods: {
            setData(info) {
                this.info = info
            }
        },
        mounted: function () {
            mp.trigger('lottery_requestData')
        },
    })
</script>

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>

<style scoped>
.lot { color: #fff; font-size: 1.05vh; }
.lot_card {
    background: linear-gradient(135deg, #c6ab01 0%, #9c8401 100%);
    border-radius: 1vh;
    padding: 1.2vh 1.2vh 1.3vh;
    margin-bottom: 1vh;
    box-shadow: 0 0.6vh 1.4vh rgba(0, 0, 0, 0.35);
}
.lot_label { font-size: 0.9vh; opacity: 0.8; text-transform: uppercase; letter-spacing: 0.15vh; }
.lot_jackpot { font-size: 2.3vh; font-weight: 300; margin-top: 0.3vh; font-variant-numeric: tabular-nums; }
.lot_sub { font-size: 0.95vh; opacity: 0.85; margin-top: 0.5vh; }
.lot_row {
    display: flex;
    justify-content: space-between;
    padding: 0.6vh 0.4vh;
    border-bottom: 0.1vh solid rgba(255, 255, 255, 0.08);
    color: rgba(255, 255, 255, 0.85);
}
.lot_sale {
    margin-top: 1.2vh;
    padding: 0.8vh 1vh;
    border-radius: 0.8vh;
    background: rgba(255, 255, 255, 0.08);
    color: rgba(255, 255, 255, 0.85);
    font-size: 0.95vh;
    line-height: 1.35;
}
.lot_sale_open { background: rgba(47, 143, 82, 0.35); }
.lot_sale_title { font-weight: 600; margin-bottom: 0.3vh; }
.lot_hint { margin-top: 0.8vh; font-size: 0.9vh; color: rgba(255, 255, 255, 0.6); text-align: center; }
.lot_last { margin-top: 1vh; font-size: 0.9vh; color: rgba(255, 255, 255, 0.7); }
</style>
