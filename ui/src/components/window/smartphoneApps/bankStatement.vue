<template>
    <!-- ECO2 14.12.2026: Kontoauszug der letzten Tage aus der Datenbank (Server economy/bank-statement.ts: nur eigene
         Buchungen, Filter und Seiten werden serverseitig geprüft). Gemeinsam für Handy-Banking und Geldautomat. -->
    <div class="bst" :class="'bst_' + variant">
        <div class="bst_filters">
            <div class="bst_group">
                <button v-for="d in dirs" :key="d.v" class="bst_chip" :class="{ active: dir === d.v }" :disabled="loading" @click="setDir(d.v)">{{ d.t }}</button>
            </div>
            <div class="bst_group">
                <button v-for="k in kinds" :key="k.v" class="bst_chip" :class="{ active: kind === k.v }" :disabled="loading" @click="setKind(k.v)">{{ k.t }}</button>
            </div>
        </div>
        <div class="bst_info">Letzte {{ days }} Tage</div>
        <div v-if="error" class="bst_empty">Der Kontoauszug konnte nicht geladen werden.</div>
        <div v-else-if="!items.length && loading" class="bst_empty">Lade …</div>
        <div v-else-if="!items.length" class="bst_empty">Keine Buchungen im Zeitraum.</div>
        <div v-for="item in items" :key="item.id" class="bst_row">
            <div class="bst_main">
                <div class="bst_text">{{ item.title }}</div>
                <div class="bst_date">{{ formatTime(item.time) }} · {{ item.bank ? 'Konto' : 'Bargeld' }}</div>
            </div>
            <div class="bst_amount" :class="{ plus: item.amount > 0, minus: item.amount < 0 }">{{ item.amount > 0 ? '+' : '' }}{{ $money(item.amount) }} $</div>
        </div>
        <button v-if="next && !error" class="bst_more" :disabled="loading" @click="load(true)">{{ loading ? 'Lade …' : 'Weitere laden' }}</button>
    </div>
</template>

<script>
export default {
    name: 'bankStatement',
    props: {
        /** 'phone' (Handy-Banking) oder 'atm' (Geldautomat) – der Server prüft den Ort */
        variant: { type: String, default: 'phone' },
    },
    data() {
        return {
            dirs: [{ v: 'all', t: 'Alle' }, { v: 'in', t: 'Eingänge' }, { v: 'out', t: 'Ausgänge' }],
            kinds: [{ v: 'bank', t: 'Konto' }, { v: 'cash', t: 'Bargeld' }, { v: 'all', t: 'Beides' }],
            dir: 'all',
            kind: 'bank',
            days: 30,
            items: [],
            next: null,
            loading: false,
            error: false,
            timer: null,
        }
    },
    methods: {
        setDir(v) {
            if (this.dir === v) return
            this.dir = v
            this.load(false)
        },
        setKind(v) {
            if (this.kind === v) return
            this.kind = v
            this.load(false)
        },
        load(more) {
            if (this.loading) return
            if (!more) {
                this.items = []
                this.next = null
            }
            this.loading = true
            this.error = false
            mp.trigger('bank_statement', this.variant, this.dir, this.kind, more && this.next ? this.next : '')
            // Antwort bleibt aus (Ratenlimit, Ort verlassen): Bedienung nach 5 s wieder freigeben
            clearTimeout(this.timer)
            this.timer = setTimeout(() => { this.loading = false }, 5000)
        },
        /** Antwort des Servers (über Atm.setStatement / banking.setStatement) */
        receive(json) {
            clearTimeout(this.timer)
            this.loading = false
            let page
            try {
                page = JSON.parse(json)
            } catch (e) {
                this.error = true
                return
            }
            if (!page || page.error) {
                this.error = true
                return
            }
            // Antworten zu einem inzwischen geänderten Filter verwerfen
            if (page.dir !== this.dir || page.kind !== this.kind) return
            this.days = Number(page.days) || this.days
            const list = Array.isArray(page.items) ? page.items : []
            this.items = page.more ? this.items.concat(list) : list
            this.next = typeof page.next === 'string' ? page.next : null
        },
        formatTime(time) {
            const [d, t] = String(time || '').split('T')
            if (!d) return ''
            const [y, m, day] = d.split('-')
            return `${day}.${m}.${y} ${(t || '').slice(0, 5)}`
        },
    },
    mounted() {
        this.load(false)
    },
    beforeDestroy() {
        clearTimeout(this.timer)
    },
}
</script>

<style scoped>
/* Design „Alt“ */
.bst { display: flex; flex-direction: column; gap: 4px; font-size: 11px; }
.bst_filters { display: flex; flex-wrap: wrap; gap: 4px; justify-content: space-between; }
.bst_group { display: flex; gap: 3px; }
.bst_chip { border: 1px solid rgba(0, 0, 0, 0.25); background: rgba(0, 0, 0, 0.15); color: inherit; border-radius: 4px; padding: 2px 6px; font-size: 10px; cursor: pointer; }
.bst_chip.active { background: #2e7d32; border-color: #2e7d32; color: #fff; }
.bst_chip:disabled { opacity: 0.6; }
.bst_info { opacity: 0.6; font-size: 10px; }
.bst_empty { opacity: 0.6; text-align: center; padding: 10px 0; }
.bst_row { display: flex; align-items: center; gap: 6px; padding: 4px 2px; border-bottom: 1px dashed rgba(0, 0, 0, 0.15); }
.bst_main { flex: 1; min-width: 0; }
.bst_text { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: bold; }
.bst_date { opacity: 0.6; font-size: 10px; }
.bst_amount { font-weight: bold; white-space: nowrap; }
.bst_amount.plus { color: #6baf78; }
.bst_amount.minus { color: #af6b6b; }
.bst_more { border: 0; border-radius: 4px; padding: 4px; background: rgba(0, 0, 0, 0.25); color: inherit; font-weight: bold; cursor: pointer; }
.bst_more:disabled { opacity: 0.5; }
/* Geldautomat (Alt): heller Hintergrund, Schrift wie die Kontobewegungen */
.bst_atm { color: rgba(0, 0, 0, 0.9); font-size: 1.2vh; gap: 0.5vh; padding: 0.5vh 1vh; }
.bst_atm .bst_chip { font-size: 1.1vh; padding: 0.3vh 0.8vh; }
.bst_atm .bst_date, .bst_atm .bst_info { font-size: 1vh; }
.bst_phone { color: #fff; }
.bst_phone .bst_chip { border-color: rgba(255, 255, 255, 0.2); background: rgba(255, 255, 255, 0.08); }
.bst_phone .bst_row { border-bottom-color: rgba(255, 255, 255, 0.12); }
.bst_phone .bst_amount.plus { color: lightgreen; }
.bst_phone .bst_amount.minus { color: #ff6b6b; }

/* Design „Neu“ */
body.theme-new-phone .bst { gap: 0.6vh; font-size: 1.05vh; color: #fff; }
body.theme-new-phone .bst_chip { background: rgba(255, 255, 255, 0.07); border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 0.8vh; padding: 0.4vh 0.8vh; font-size: 1vh; color: rgba(255, 255, 255, 0.8); transition: background 0.15s ease; }
body.theme-new-phone .bst_chip.active { background: var(--iv-accent-soft); border-color: rgba(var(--iv-accent-rgb), 0.6); color: var(--iv-accent-light); }
body.theme-new-phone .bst_info { color: rgba(255, 255, 255, 0.5); font-size: 0.95vh; text-transform: uppercase; letter-spacing: 0.12vh; }
body.theme-new-phone .bst_empty { color: rgba(255, 255, 255, 0.5); padding: 2vh 0; }
body.theme-new-phone .bst_row { padding: 0.8vh 1vh; border-bottom: 1px solid rgba(255, 255, 255, 0.05); background: rgba(255, 255, 255, 0.03); }
body.theme-new-phone .bst_text { font-weight: 500; font-size: 1.1vh; }
body.theme-new-phone .bst_date { color: rgba(255, 255, 255, 0.45); font-size: 0.9vh; }
body.theme-new-phone .bst_amount { font-weight: 600; font-variant-numeric: tabular-nums; }
body.theme-new-phone .bst_amount.plus { color: var(--iv-success-light); }
body.theme-new-phone .bst_amount.minus { color: var(--iv-danger-light); }
body.theme-new-phone .bst_more { background: var(--iv-surface-2); border: 1px solid var(--iv-border); border-radius: 0.9vh; padding: 0.7vh; color: var(--iv-text); }
</style>
