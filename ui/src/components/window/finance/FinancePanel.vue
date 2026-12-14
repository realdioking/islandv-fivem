<template>
    <div class="finance_overlay">
        <div class="finance_box">
            <div class="finance_title">{{ title }} finanzieren</div>

            <div class="finance_row"><span>Kaufpreis</span><span>$ {{ fmt(price) }}</span></div>
            <div class="finance_row"><span>Anzahlung ({{ downPercent }} %)</span><span>$ {{ fmt(q.downPayment) }}</span></div>
            <input class="finance_range" type="range" step="1" :min="info.minDownPercent" :max="info.maxDownPercent"
                v-model.number="downPercent">
            <div class="finance_row">
                <span>Laufzeit</span>
                <span class="finance_terms">
                    <button v-for="t in info.terms" :key="t" type="button" class="finance_term"
                        :class="{ finance_term_active: t === term }" @click="term = t">{{ t }} Paydays</button>
                </span>
            </div>
            <div class="finance_row"><span>Kreditbetrag</span><span>$ {{ fmt(q.principal) }}</span></div>
            <div class="finance_row"><span>Zinsen ({{ info.interestPercent }} % gesamt)</span><span>$ {{ fmt(q.interest) }}</span></div>
            <div class="finance_row finance_row_strong"><span>Rate je Payday</span><span>$ {{ fmt(q.installment) }}</span></div>
            <div class="finance_row"><span>Gesamt zurückzuzahlen</span><span>$ {{ fmt(q.totalDue) }}</span></div>
            <div class="finance_row"><span>Dein Höchstkredit</span><span>$ {{ fmt(info.maxLoan) }}</span></div>

            <div v-if="error" class="finance_error">{{ error }}</div>
            <div class="finance_hint">
                Die Rate wird bei jedem Payday vom Bankkonto abgebucht. Ist sie nicht gedeckt, gibt es eine Mahnung –
                nach mehreren ausgefallenen Raten wird gepfändet. Solange der Kredit läuft, ist ein Verkauf nicht möglich.
                Übersicht und vorzeitige Tilgung: /kredit
            </div>

            <div class="finance_buttons">
                <button type="button" class="finance_btn finance_btn_cancel" @click="cancel()">Abbrechen</button>
                <button type="button" class="finance_btn finance_btn_ok" :disabled="!!error" @click="confirm()">Anzahlung bezahlen</button>
            </div>
        </div>
    </div>
</template>

<script>
    // Kaufmännisch auf ganze Dollar runden – wie shared/math.ts roundMoney (Vorschau; der Server rechnet verbindlich)
    function roundMoney(v) {
        const r = Math.sign(v) * Math.round(Math.round(Math.abs(v) * 100) / 100)
        return r === 0 ? 0 : r
    }

    /**
     * 13.12.2026 Kredite: Finanzierungsauswahl für Autohaus (Vehicleshop.vue) und Hauskauf (House.vue).
     * Zeigt die Konditionen als Vorschau (gleiche Rechnung wie economy/loans.ts quote) und meldet die Auswahl per
     * Ereignis „confirm“ (downPercent, term) an das Fenster; prüfen und buchen tut ausschließlich der Server.
     */
    export default {
        name: "FinancePanel",
        // Vue-3-Migration Schritt 0: ausgelöste Ereignisse deklariert (Vue 2.6 ignoriert die Option; Vue 3 hängt
        // deklarierte Ereignisse nicht zusätzlich als DOM-Listener an das Wurzelelement – Verhalten wie in Vue 2)
        emits: ['cancel', 'confirm'],
        props: {
            info: Object,
            price: Number,
            title: String,
        },
        data() {
            const terms = this.info.terms || []
            return {
                downPercent: this.info.minDownPercent,
                term: terms.length > 1 ? terms[1] : terms[0],
            }
        },
        computed: {
            q: function () {
                const price = roundMoney(this.price)
                const downPayment = roundMoney(price * this.downPercent / 100)
                const principal = roundMoney(price - downPayment)
                const interest = roundMoney(principal * this.info.interestPercent / 100)
                const totalDue = roundMoney(principal + interest)
                const installment = this.term > 0 ? Math.max(1, roundMoney(totalDue / this.term)) : totalDue
                return { downPayment, principal, interest, totalDue, installment }
            },
            // 13.12.2026: laufende Kredite des Charakters (Grenze „aktive Kredite je Person“, Server liefert die Liste)
            activeLoanText: function () {
                const kinds = { vehicle: 'Fahrzeugkredit', house: 'Hauskredit' }
                return (this.info.activeLoans || []).map((l) => (kinds[l.kind] || 'Kredit') + ' für ' + l.label + ' (Restschuld $ ' + this.fmt(l.remaining) + (l.status === 'defaulted' ? ', gepfändet/Hypothek' : '') + ')').join(', ')
            },
            error: function () {
                if (this.info.limitReached) {
                    const max = this.info.maxActiveLoans || 1
                    const head = max === 1 ? 'Es ist nur ein aktiver Kredit je Person erlaubt.' : 'Es sind höchstens ' + max + ' laufende Kredite je Person erlaubt.'
                    return head + ' Laufend: ' + this.activeLoanText + ' – tilge zuerst (/kredit).'
                }
                if (this.info.hasOpenLoan) return "Du hast bereits einen offenen Kredit dieser Art – tilge ihn zuerst (/kredit)."
                if (this.q.principal <= 0) return "Für diesen Kauf ist kein Kredit nötig."
                if (this.q.principal > this.info.maxLoan) return "Der Kredit übersteigt deinen Höchstkredit – erhöhe die Anzahlung."
                return ""
            },
        },
        methods: {
            fmt: function (v) {
                return Number(v || 0).toLocaleString('de-DE')
            },
            cancel: function () {
                this.$emit("cancel")
            },
            confirm: function () {
                if (this.error) return
                this.$emit("confirm", this.downPercent, this.term)
            },
        },
    }
</script>

<style scoped src="../../../style/finance.css"></style>
<style scoped src="../../../style/theme/gen/finance.css"></style>
