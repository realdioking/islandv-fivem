<template>
    <!-- Überweisung an andere Spieler (Prüfung von Betrag, Gebühr und Deckung zusätzlich serverseitig: phone/banking.ts) -->
    <div class="btf">
        <div class="btf_head">Überweisen</div>
        <input v-model="recipient" class="btf_input" maxlength="64" placeholder="Vor- und Nachname des Empfängers" :disabled="pending">
        <input v-model="amount" class="btf_input" type="number" :min="limits.min" :max="limits.max" step="1" placeholder="Betrag in $" :disabled="pending">
        <div class="btf_info">
            <span>Gebühr ({{ Math.round(limits.feeRate * 100) }} %)</span><span>{{ $money(fee) }} $</span>
        </div>
        <div class="btf_info btf_total">
            <span>Abbuchung gesamt</span><span>{{ $money(total) }} $</span>
        </div>
        <div v-if="hint" class="btf_hint">{{ hint }}</div>
        <button class="btf_btn" :disabled="!valid || pending" @click="send">{{ pending ? 'Wird gesendet …' : 'Überweisen' }}</button>
    </div>
</template>

<script>
export default {
    name: 'bankTransfer',
    props: {
        balance: { type: Number, default: 0 },
        ownId: { type: String, default: '' },
        limits: { type: Object, default: () => ({ min: 1000, max: 1000000, feeRate: 0.01 }) },
    },
    data() {
        return { recipient: '', amount: '', pending: false, timer: null }
    },
    computed: {
        value() {
            const n = Number(this.amount)
            return Number.isInteger(n) ? n : NaN
        },
        // kaufmännisch gerundet wie auf dem Server (roundMoney)
        fee() { return Number.isFinite(this.value) && this.value > 0 ? Math.round(this.value * this.limits.feeRate) : 0 },
        total() { return Number.isFinite(this.value) && this.value > 0 ? this.value + this.fee : 0 },
        hint() {
            if (this.amount === '') return ''
            if (!Number.isFinite(this.value)) return 'Nur ganze Dollar.'
            if (this.value < this.limits.min) return `Mindestens ${this.$money(this.limits.min)} $.`
            if (this.value > this.limits.max) return `Höchstens ${this.$money(this.limits.max)} $.`
            if (this.total > this.balance) return 'Nicht genug Guthaben (inkl. Gebühr).'
            if (this.name !== '' && !this.name.includes(' ')) return 'Bitte Vor- und Nachname angeben.'
            return ''
        },
        // Empfänger per Vor- und Nachname (Betreiberwunsch 12.12.2026; vorher Kontonummer)
        name() { return this.recipient.trim().replace(/\s+/g, ' ') },
        valid() {
            return this.name.includes(' ') && Number.isFinite(this.value)
                && this.value >= this.limits.min && this.value <= this.limits.max && this.total <= this.balance
        },
    },
    methods: {
        send() {
            if (!this.valid || this.pending) return
            this.pending = true
            mp.trigger('smartphone_bankTransfer', this.name, this.value)
            // Falls keine Antwort kommt (z. B. Ratenlimit), Maske nach 5 s wieder freigeben
            this.timer = setTimeout(() => { this.pending = false }, 5000)
        },
        done(ok) {
            clearTimeout(this.timer)
            this.pending = false
            if (ok) { this.recipient = ''; this.amount = '' }
        },
    },
    beforeDestroy() {
        clearTimeout(this.timer)
    },
}
</script>

<style scoped>
.btf { display: flex; flex-direction: column; gap: 5px; margin: 6px 2px; padding: 8px; border-radius: 6px; background: rgba(0, 0, 0, 0.3); color: #ddd; font-size: 11px; }
.btf_head { font-weight: bold; color: #fff; }
.btf_input { width: 100%; border: 1px solid rgba(255, 255, 255, 0.15); background: rgba(0, 0, 0, 0.35); color: #fff; border-radius: 4px; padding: 4px 6px; font-size: 11px; outline: 0; }
.btf_input::-webkit-outer-spin-button, .btf_input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
.btf_info { display: flex; justify-content: space-between; color: #aaa; }
.btf_total { color: #fff; font-weight: bold; }
.btf_hint { color: #e57373; }
.btf_btn { border: 0; border-radius: 4px; padding: 5px; background: #2e7d32; color: #fff; font-weight: bold; }
.btf_btn:disabled { opacity: 0.45; }

body.theme-new-phone .btf { background: rgba(255, 255, 255, 0.05); border-radius: 1.2vh; padding: 1.1vh; gap: 0.7vh; margin: 1.2vh 0 0; font-size: 1.05vh; }
body.theme-new-phone .btf_head { font-size: 1vh; text-transform: uppercase; letter-spacing: 0.15vh; color: rgba(255, 255, 255, 0.6); font-weight: 600; }
body.theme-new-phone .btf_input { background: rgba(255, 255, 255, 0.07); border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 0.8vh; padding: 0.7vh 0.9vh; font-size: 1.1vh; transition: border-color 0.15s ease; }
body.theme-new-phone .btf_input:focus { border-color: rgba(var(--iv-accent-rgb), 0.75); }
body.theme-new-phone .btf_info { color: rgba(255, 255, 255, 0.55); }
body.theme-new-phone .btf_total { color: #fff; }
body.theme-new-phone .btf_hint { color: var(--iv-danger-light); }
body.theme-new-phone .btf_btn { border-radius: 0.9vh; padding: 0.8vh; background: var(--iv-success); font-size: 1.1vh; transition: filter 0.15s ease; }
body.theme-new-phone .btf_btn:not(:disabled):hover { filter: brightness(1.12); }
</style>
