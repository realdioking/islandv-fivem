<template>
    <!-- ECO2 14.12.2026: sicherer Tausch Zug um Zug (Server economy/trade.ts prüft und bucht alles; das Fenster zeigt
         nur an und meldet Wünsche). Jede Änderung setzt „Bereit“ beider Seiten zurück. -->
    <div class="trd_wrap">
        <div class="trd_bg">
            <div class="trd_top">
                <div class="trd_title"><i class="fas fa-exchange-alt"></i> Tausch mit {{ other.name }}</div>
                <button class="trd_close" title="Tausch abbrechen" @click="cancel()"><i class="fas fa-times"></i></button>
            </div>
            <div class="trd_main">
                <!-- eigene Tasche -->
                <div class="trd_col trd_inv">
                    <div class="trd_head">Deine Tasche</div>
                    <div v-if="!inventory.length" class="trd_empty">Keine tauschbaren Gegenstände.</div>
                    <div v-for="it in inventory" :key="it.id" class="trd_row">
                        <div class="trd_name">{{ it.name }}</div>
                        <div class="trd_have">{{ it.amount }}x</div>
                        <input class="trd_num" type="number" min="0" :max="it.amount" step="1" :value="it.offered" @change="setItem(it, $event.target.value)">
                        <button class="trd_small" title="alle anbieten" @click="setItem(it, it.amount)">Alle</button>
                    </div>
                </div>
                <!-- eigenes Angebot -->
                <div class="trd_col">
                    <div class="trd_head">Dein Angebot <span v-if="me.ready" class="trd_badge ok">bereit</span><span v-if="me.confirmed" class="trd_badge ok">bestätigt</span></div>
                    <div v-if="!me.items.length" class="trd_empty">Noch nichts angeboten.</div>
                    <div v-for="it in me.items" :key="it.id" class="trd_row">
                        <div class="trd_name">{{ it.amount }}x {{ it.name }}</div>
                        <button class="trd_small" title="entfernen" @click="setItem(it, 0)"><i class="fas fa-times"></i></button>
                    </div>
                    <div class="trd_cash">
                        <span>Bargeld</span>
                        <input class="trd_num trd_cash_in" type="number" min="0" :max="cashHand" step="1" :value="me.cash" @change="setCash($event.target.value)">
                        <span class="trd_muted">von {{ $money(cashHand) }} $</span>
                    </div>
                </div>
                <!-- Angebot des Gegenübers -->
                <div class="trd_col">
                    <div class="trd_head">{{ other.name }} bietet <span v-if="other.ready" class="trd_badge ok">bereit</span><span v-if="other.confirmed" class="trd_badge ok">bestätigt</span></div>
                    <div v-if="!other.items.length && !other.cash" class="trd_empty">Noch nichts angeboten.</div>
                    <div v-for="it in other.items" :key="it.id" class="trd_row">
                        <div class="trd_name">{{ it.amount }}x {{ it.name }}</div>
                    </div>
                    <div v-if="other.cash > 0" class="trd_row"><div class="trd_name">{{ $money(other.cash) }} $ Bargeld</div></div>
                </div>
            </div>
            <div class="trd_foot">
                <span class="trd_status">{{ status }}</span>
                <button class="trd_btn" :class="{ active: me.ready }" @click="toggleReady()">{{ me.ready ? 'Nicht mehr bereit' : 'Bereit' }}</button>
                <button class="trd_btn trd_confirm" :disabled="!bothReady || me.confirmed" @click="confirm()">Tausch bestätigen</button>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    const EMPTY_SIDE = { name: "", items: [], cash: 0, ready: false, confirmed: false }

    function parse(json) {
        try {
            const d = JSON.parse(json)
            return d && typeof d === "object" ? d : null
        } catch (e) {
            return null
        }
    }

    export default Windows.register({
        name: "Trade",
        props: {
            data: String
        },
        data() {
            const d = parse(this.data) || {}
            return {
                me: d.me || EMPTY_SIDE,
                other: d.other || EMPTY_SIDE,
                inventory: Array.isArray(d.inventory) ? d.inventory : [],
                cashHand: Number(d.cashHand) || 0,
                bothReady: d.bothReady === true,
                cancelSent: false,
            }
        },
        computed: {
            status: function () {
                if (this.me.confirmed && !this.other.confirmed) return "Warte auf die Bestätigung des Gegenübers …"
                if (this.bothReady) return "Beide bereit – jetzt bestätigen."
                if (this.me.ready) return "Warte, bis das Gegenüber bereit ist …"
                return "Angebot zusammenstellen, dann „Bereit“."
            },
        },
        methods: {
            /** Serverstand übernehmen (Client economy.ts, Event trade_update) */
            setData: function (json) {
                const d = parse(json)
                if (!d) return
                this.me = d.me || EMPTY_SIDE
                this.other = d.other || EMPTY_SIDE
                this.inventory = Array.isArray(d.inventory) ? d.inventory : []
                this.cashHand = Number(d.cashHand) || 0
                this.bothReady = d.bothReady === true
            },
            setItem: function (it, value) {
                const n = Math.max(0, Math.floor(Number(value) || 0))
                mp.trigger("trade_setItem", it.id, n)
            },
            setCash: function (value) {
                const n = Math.max(0, Number(String(value).replace(",", ".")) || 0)
                mp.trigger("trade_setCash", n)
            },
            toggleReady: function () {
                mp.trigger("trade_ready", !this.me.ready)
            },
            confirm: function () {
                if (this.bothReady && !this.me.confirmed) mp.trigger("trade_confirm")
            },
            cancel: function () {
                this.cancelSent = true
                mp.trigger("trade_cancel")
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
        },
        mounted: function () {
            mp.trigger("mouse_set", true)
        },
        beforeDestroy: function () {
            // Fenster anders geschlossen (ESC, Fensterwechsel): Tausch serverseitig beenden – nach einem Abschluss ignoriert der Server das
            if (!this.cancelSent) mp.trigger("trade_cancel")
        },
    })
</script>

<style scoped>
    /* Design „Alt“ (Farben wie die übrigen Alt-Fenster) */
    .trd_wrap { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: none; }
    .trd_bg { pointer-events: auto; width: 110vh; max-width: 95vw; background: rgba(38, 40, 47, 0.95); border-radius: 0.6vh; color: #afc2d0; font-size: 1.3vh; box-shadow: 0 0 2vh rgba(0, 0, 0, 0.6); }
    .trd_top { display: flex; justify-content: space-between; align-items: center; padding: 1.2vh 1.6vh; background: linear-gradient(180deg, rgba(79, 108, 130, 1) 0%, rgba(71, 97, 116, 1) 100%); border-radius: 0.6vh 0.6vh 0 0; }
    .trd_title { color: #fff; font-weight: bold; font-size: 1.6vh; }
    .trd_close { background: transparent; border: 0; color: #fff; font-size: 1.7vh; cursor: pointer; }
    .trd_main { display: flex; gap: 1vh; padding: 1.2vh; }
    .trd_col { flex: 1; min-width: 0; background: rgba(0, 0, 0, 0.25); border-radius: 0.5vh; padding: 0.8vh; max-height: 45vh; overflow-y: auto; }
    .trd_head { color: #fff; font-weight: bold; margin-bottom: 0.8vh; display: flex; gap: 0.6vh; align-items: center; flex-wrap: wrap; }
    .trd_badge { font-size: 1vh; padding: 0.1vh 0.6vh; border-radius: 0.4vh; background: rgba(255, 255, 255, 0.15); }
    .trd_badge.ok { background: #2e7d32; color: #fff; }
    .trd_empty { opacity: 0.6; padding: 1vh 0; text-align: center; }
    .trd_row { display: flex; align-items: center; gap: 0.6vh; padding: 0.5vh 0.3vh; border-bottom: 0.1vh dashed rgba(255, 255, 255, 0.1); }
    .trd_name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #fff; }
    .trd_have { opacity: 0.7; }
    .trd_num { width: 6.5vh; background: rgba(0, 0, 0, 0.35); border: 0.1vh solid rgba(255, 255, 255, 0.15); color: #fff; border-radius: 0.4vh; padding: 0.3vh 0.5vh; font-size: 1.2vh; outline: 0; }
    .trd_num::-webkit-outer-spin-button, .trd_num::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
    .trd_cash_in { width: 11vh; }
    .trd_small { background: rgba(255, 255, 255, 0.1); border: 0; color: #fff; border-radius: 0.4vh; padding: 0.3vh 0.7vh; font-size: 1.1vh; cursor: pointer; }
    .trd_cash { display: flex; align-items: center; gap: 0.8vh; margin-top: 1.2vh; color: #fff; }
    .trd_muted { opacity: 0.6; font-size: 1.1vh; }
    .trd_foot { display: flex; align-items: center; gap: 1vh; padding: 0 1.2vh 1.2vh; }
    .trd_status { flex: 1; opacity: 0.8; }
    .trd_btn { border: 0; border-radius: 0.5vh; padding: 0.8vh 1.6vh; background: rgba(255, 255, 255, 0.12); color: #fff; font-weight: bold; cursor: pointer; }
    .trd_btn.active { background: #c0841a; }
    .trd_confirm { background: #2e7d32; }
    .trd_btn:disabled { opacity: 0.4; cursor: default; }

    /* Design „Neu“ (body.theme-new) – Theme-Variablen aus style/theme/tokens.css */
    body.theme-new .trd_bg { background: var(--iv-bg); border: 1px solid var(--iv-border); border-radius: var(--iv-radius-l); box-shadow: var(--iv-shadow); font-family: var(--iv-font); color: var(--iv-text); backdrop-filter: var(--iv-blur); overflow: hidden; }
    body.theme-new .trd_top { background: var(--iv-surface-2); border-bottom: 0.25vh solid var(--iv-accent); border-radius: 0; }
    body.theme-new .trd_title i { color: var(--iv-accent); }
    body.theme-new .trd_close { color: var(--iv-muted); }
    body.theme-new .trd_close:hover { color: var(--iv-text); }
    body.theme-new .trd_col { background: var(--iv-surface); border: 1px solid var(--iv-border); border-radius: var(--iv-radius); }
    body.theme-new .trd_head { color: var(--iv-text); }
    body.theme-new .trd_badge.ok { background: var(--iv-success-soft); color: var(--iv-success-light); }
    body.theme-new .trd_row { border-bottom: 1px solid var(--iv-border); }
    body.theme-new .trd_name, body.theme-new .trd_cash { color: var(--iv-text); }
    body.theme-new .trd_num { background: var(--iv-surface-2); border: 1px solid var(--iv-border); border-radius: var(--iv-radius-s); color: var(--iv-text); }
    body.theme-new .trd_small, body.theme-new .trd_btn { background: var(--iv-surface-2); border: 1px solid var(--iv-border); border-radius: var(--iv-radius-s); color: var(--iv-text); }
    body.theme-new .trd_btn.active { background: var(--iv-accent-soft); border-color: rgba(var(--iv-accent-rgb), 0.6); color: var(--iv-accent-light); }
    body.theme-new .trd_confirm { background: var(--iv-success); border-color: transparent; color: #fff; }
</style>
