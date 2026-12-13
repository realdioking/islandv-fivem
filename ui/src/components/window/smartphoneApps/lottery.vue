<template>
    <div>
        <div class="d-flex sp_phone_bg_sub">
            <div class="sp_phone_content_head_taxi">
                <div class="sp_phone_sub_cat_li flex-fill">Staatslotterie</div>
            </div>
            <!-- 13.12.2026: Lose der Staatslotterie (Server: economy/lottery.ts). Kauf nur vom Bankkonto; alle Prüfungen serverseitig -->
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
                    <div class="lot_buttons">
                        <button class="lot_btn" :disabled="busy || remaining < 1" @click="buy(1)">1 Los kaufen</button>
                        <button v-if="info.maxTickets >= 5" class="lot_btn" :disabled="busy || remaining < 5" @click="buy(5)">5 Lose kaufen</button>
                    </div>
                    <div class="lot_hint">Bezahlt wird vom Bankkonto. Höchstens {{ info.maxTickets }} {{ info.maxTickets === 1 ? "Los" : "Lose" }} je Person und Ziehung.</div>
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
                busy: false,
            }
        },
        computed: {
            remaining() {
                return this.info ? this.info.maxTickets - this.info.own : 0
            }
        },
        methods: {
            setData(info) {
                this.info = info
                this.busy = false
            },
            buy(count) {
                if (this.busy) return
                this.busy = true
                mp.trigger('lottery_buy', count)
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
.lot_buttons { display: flex; gap: 0.6vh; margin-top: 1.2vh; }
.lot_btn {
    flex: 1;
    border: 0;
    border-radius: 0.8vh;
    padding: 0.8vh 0;
    font-size: 1vh;
    color: #fff;
    background: #2f8f52;
    cursor: pointer;
}
.lot_btn:disabled { background: rgba(255, 255, 255, 0.15); color: rgba(255, 255, 255, 0.5); cursor: default; }
.lot_hint { margin-top: 0.8vh; font-size: 0.9vh; color: rgba(255, 255, 255, 0.6); text-align: center; }
.lot_last { margin-top: 1vh; font-size: 0.9vh; color: rgba(255, 255, 255, 0.7); }
</style>
<style scoped src="../../../style/theme/gen/components/window/smartphoneApps/lottery.css"></style>
