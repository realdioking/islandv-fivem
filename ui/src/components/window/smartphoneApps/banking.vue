<template>
    <div>
        <div class="d-flex sp_phone_bg_sub">
            <div class="sp_phone_content_head_banking">
                <div class="sp_phone_sub_cat_li flex-fill">Online Banking</div>
            </div>
            <!-- Design „Neu“: Kontokarte und Umsatzliste -->
            <div v-if="$theme.areas.phone === 'new'" v-dragscroll="true" class="sp_phone_content_lifeinvader bkn">
                <div v-if="banking" class="bkn_card">
                    <div class="bkn_label">Kontostand</div>
                    <div class="bkn_balance">$ {{ $money(banking.bankMoney) }}</div>
                    <div class="bkn_iban">Konto {{ banking.bankID }}</div>
                </div>
                <bank-transfer v-if="banking" ref="transfer" :balance="Number(banking.bankMoney) || 0" :own-id="String(banking.bankID || '')" :limits="limits"></bank-transfer>
                <div v-if="banking" class="bkn_title">Umsätze</div>
                <!-- ECO2 14.12.2026: Sitzung (bisher) oder Kontoauszug der letzten 30 Tage -->
                <div v-if="banking" class="bkn_tabs">
                    <button class="bkn_tab" :class="{ active: view === 'session' }" @click="view = 'session'">Diese Sitzung</button>
                    <button class="bkn_tab" :class="{ active: view === 'statement' }" @click="view = 'statement'">Kontoauszug</button>
                </div>
                <bank-statement v-if="banking && view === 'statement'" ref="statement" variant="phone"></bank-statement>
                <template v-else>
                <div v-if="banking && banking.history && banking.history.length" class="bkn_list">
                    <div v-for="item in banking.history.slice().reverse()" :key="item.id" class="bkn_row">
                        <div class="bkn_main">
                            <div class="bkn_text">{{ item.title }}</div>
                            <div class="bkn_date">{{ formatTime(item.time) }}</div>
                        </div>
                        <div class="bkn_amount" :class="{ plus: item.amount > 0, minus: item.amount < 0 }">{{ item.amount > 0 ? '+' : '' }}{{ $money(item.amount) }} $</div>
                    </div>
                </div>
                <div v-else-if="banking" class="bkn_empty">Noch keine Umsätze</div>
                <div v-else class="bkn_empty">Lade …</div>
                </template>
            </div>
            <div v-else-if="banking" v-dragscroll="true" class="sp_phone_content_lifeinvader">
                <div class="sp_phone_lifeinvader_all">
                    <div class="d-flex flex-column sp_phone_lifeinvader_dialog">Kontostand: $ {{ $money(banking.bankMoney) }}</div>
                    <bank-transfer ref="transfer" :balance="Number(banking.bankMoney) || 0" :own-id="String(banking.bankID || '')" :limits="limits"></bank-transfer>
                    <div class="d-flex flex-column sp_phone_lifeinvader_dialog">Transaktionen:</div>
                    <!-- ECO2 14.12.2026: Sitzung (bisher) oder Kontoauszug der letzten 30 Tage -->
                    <div class="bko_tabs">
                        <button class="bko_tab" :class="{ active: view === 'session' }" @click="view = 'session'">Diese Sitzung</button>
                        <button class="bko_tab" :class="{ active: view === 'statement' }" @click="view = 'statement'">Kontoauszug</button>
                    </div>
                    <bank-statement v-if="view === 'statement'" ref="statement" variant="phone"></bank-statement>
                    <div v-else-if="banking != null">
                        ------------------------------------<br>
                        <div v-for="item in (banking.history || []).slice().reverse()" :key="item.id" style="margin-left: 2px;">
                            <div style="font-size:10px;font-weight:bold;">
                                <b>{{ item.time.split('T')[0].split('-')[2] }}.{{ item.time.split('T')[0].split('-')[1] }}.{{ item.time.split('T')[0].split('-')[0] }} {{ item.time.split('T')[1].split('.')[0] }}</b>
                            </div>
                            <div style="font-size:10px;">
                                <br>{{ item.title }}
                            </div>
                            <div style="font-size:10px;">
                                <span v-if="item.amount > 0" style="color:lightgreen;">+{{ $money(item.amount) }} $</span>
                                <span v-if="item.amount < 0" style="color:red;">{{ $money(item.amount) }} $</span>
                                <span v-if="item.amount == 0"  style="color:white;">{{ $money(item.amount) }} $</span>
                            </div>
                            ------------------------------------<br>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../../windows.js"
    import BankTransfer from "./bankTransfer.vue"
    import BankStatement from "./bankStatement.vue"

    import {
        dragscroll
    } from 'vue-dragscroll'

    export default Windows.register({
        name: 'banking',
        components: { BankTransfer, BankStatement },
        directives: {
            'dragscroll': dragscroll
        },
        props: {
            data: String
        },
        data() {
            return {
                banking: null,
                // ECO2 14.12.2026: 'session' = Buchungen dieser Sitzung (Bestand), 'statement' = Kontoauszug (Server)
                view: 'session'
            }
        },
        computed: {
            limits() {
                return (this.banking && this.banking.transfer) || { min: 1000, max: 1000000, feeRate: 0.01 }
            },
        },
        methods: {
            setData: function(data){
                this.banking = JSON.parse(data)
            },
            /** ECO2 14.12.2026: Seite des Kontoauszugs (Client economy.ts, Event bank_statementResult) */
            setStatement: function (json) {
                if (this.$refs.statement) this.$refs.statement.receive(json)
            },
            transferDone: function (ok) {
                if (this.$refs.transfer) this.$refs.transfer.done(ok)
            },
            formatTime: function (time) {
                const [d, t] = String(time || '').split('T')
                if (!d) return ''
                const [y, m, day] = d.split('-')
                return `${day}.${m}.${y} ${(t || '').split('.')[0].slice(0, 5)}`
            },
        },
        mounted: function () {
            mp.trigger('smartphone_requestBanking')
        },
    })
</script>

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>
<style scoped>
body.theme-new-phone .bkn { padding-top: 0.6vh; }
body.theme-new-phone .bkn_card {
    background: linear-gradient(135deg, #1f8f4a 0%, #136b37 60%, #0f4f2a 100%);
    border-radius: 1.4vh;
    padding: 1.6vh 1.6vh 1.8vh;
    color: #fff;
    box-shadow: 0 0.8vh 2vh rgba(0, 0, 0, 0.35);
}
body.theme-new-phone .bkn_label { font-size: 1vh; opacity: 0.75; text-transform: uppercase; letter-spacing: 0.15vh; }
body.theme-new-phone .bkn_balance { font-size: 2.6vh; font-weight: 300; margin-top: 0.4vh; font-variant-numeric: tabular-nums; }
body.theme-new-phone .bkn_iban { font-size: 0.95vh; opacity: 0.7; margin-top: 0.6vh; letter-spacing: 0.1vh; }
body.theme-new-phone .bkn_title { color: rgba(255, 255, 255, 0.6); font-size: 1vh; text-transform: uppercase; letter-spacing: 0.15vh; margin: 1.6vh 0 0.6vh 0.4vh; }
body.theme-new-phone .bkn_list { background: rgba(255, 255, 255, 0.05); border-radius: 1.2vh; overflow: hidden; }
body.theme-new-phone .bkn_row { display: flex; align-items: center; gap: 0.8vh; padding: 0.9vh 1.1vh; border-bottom: 1px solid rgba(255, 255, 255, 0.05); }
body.theme-new-phone .bkn_row:last-child { border-bottom: 0; }
body.theme-new-phone .bkn_main { flex: 1; min-width: 0; }
body.theme-new-phone .bkn_text { color: #fff; font-size: 1.1vh; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
body.theme-new-phone .bkn_date { color: rgba(255, 255, 255, 0.45); font-size: 0.9vh; margin-top: 0.2vh; }
body.theme-new-phone .bkn_amount { color: #fff; font-size: 1.15vh; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
body.theme-new-phone .bkn_amount.plus { color: var(--iv-success-light); }
body.theme-new-phone .bkn_amount.minus { color: var(--iv-danger-light); }
.bko_tabs { display: flex; gap: 4px; margin: 4px 2px; }
.bko_tab { flex: 1; border: 1px solid rgba(255, 255, 255, 0.2); background: rgba(0, 0, 0, 0.3); color: #ddd; border-radius: 4px; padding: 3px; font-size: 10px; }
.bko_tab.active { background: #2e7d32; border-color: #2e7d32; color: #fff; }
body.theme-new-phone .bkn_tabs { display: flex; gap: 0.6vh; margin-bottom: 0.8vh; }
body.theme-new-phone .bkn_tab { flex: 1; border: 1px solid rgba(255, 255, 255, 0.1); background: rgba(255, 255, 255, 0.06); color: rgba(255, 255, 255, 0.75); border-radius: 0.9vh; padding: 0.6vh; font-size: 1vh; }
body.theme-new-phone .bkn_tab.active { background: var(--iv-accent-soft); border-color: rgba(var(--iv-accent-rgb), 0.6); color: var(--iv-accent-light); }
body.theme-new-phone .bkn_empty { color: rgba(255, 255, 255, 0.5); text-align: center; font-size: 1.1vh; padding: 3vh 0; }
</style>
