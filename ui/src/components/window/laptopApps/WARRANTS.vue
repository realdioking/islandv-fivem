<template>
    <div class="wr_root">
        <div class="wr_titlebar">
            <span>Haftbefehle</span>
            <span class="wr_actions">
                <button v-if="canIssue && view === 'list'" class="wr_btn wr_btn_green" @click="openCreate()">Neuer Haftbefehl</button>
                <button v-if="view === 'create'" class="wr_btn" @click="view = 'list'">Zurück</button>
                <button v-if="view === 'list'" class="wr_btn" @click="load()" title="Aktualisieren"><i class="fas fa-sync-alt"></i></button>
            </span>
        </div>

        <!-- Liste der aktiven Haftbefehle -->
        <div v-if="view === 'list'" class="wr_content">
            <div v-if="!loaded" class="wr_hint">Lade …</div>
            <div v-else-if="!warrants.length" class="wr_hint">Keine aktiven Haftbefehle.</div>
            <div v-for="w in warrants" :key="w.id" class="wr_card">
                <div class="wr_card_head">
                    <span class="wr_name">#{{ w.id }} – {{ w.targetName }}</span>
                    <span v-if="w.bounty > 0" class="wr_bounty">Kopfgeld {{ money(w.bounty) }}</span>
                </div>
                <div class="wr_crimes">
                    <span v-for="c in w.crimes" :key="c.category + '-' + c.paragraph" class="wr_crime">§ {{ c.paragraph }} {{ c.text }}</span>
                </div>
                <div class="wr_reason">{{ w.reason }}</div>
                <div class="wr_meta">
                    Ausgestellt von {{ w.issuedBy }} am {{ w.issuedAt }} · gültig bis {{ w.expiresAt }}
                    <button v-if="canIssue" class="wr_btn wr_btn_red wr_btn_small" @click="revoke(w)">Aufheben</button>
                </div>
            </div>

            <template v-if="isDoj && history.length">
                <div class="wr_subtitle">Zuletzt erledigt</div>
                <div v-for="w in history" :key="'h' + w.id" class="wr_row_small">
                    #{{ w.id }} {{ w.targetName }} – {{ statusText(w.status) }}<span v-if="w.closedBy"> ({{ w.closedBy }})</span> {{ w.closedAt }}
                    <span v-if="w.bounty > 0"> · {{ money(w.bounty) }}</span>
                </div>
            </template>
        </div>

        <!-- Neuer Haftbefehl (nur DOJ mit Recht; Server prüft erneut) -->
        <div v-if="view === 'create'" class="wr_content">
            <div v-if="!catalog" class="wr_hint">Lade Straftatenkatalog …</div>
            <template v-else>
                <div class="wr_field">
                    <label>Zielperson</label>
                    <div v-if="target" class="wr_target">
                        {{ target.name }} <button class="wr_btn wr_btn_small" @click="target = null">Ändern</button>
                    </div>
                    <template v-else>
                        <input class="wr_input" v-model="searchText" placeholder="Name (mind. 3 Zeichen), Enter zum Suchen" @keyup.enter="search()">
                        <div class="wr_search">
                            <button v-for="r in searchResult" :key="r.id" class="wr_btn wr_btn_small" @click="target = r">{{ r.name }}</button>
                        </div>
                    </template>
                </div>

                <div class="wr_field">
                    <label>Tatvorwurf ({{ selected.length }} / {{ maxCrimes }})</label>
                    <select class="wr_input" v-model="categoryId">
                        <option v-for="c in catalog.categories" :key="c.category" :value="c.category">{{ c.text }}</option>
                    </select>
                    <div class="wr_paragraphs">
                        <label v-for="p in paragraphsOfCategory" :key="p.category + '-' + p.paragraph" class="wr_check_row">
                            <input type="checkbox" :checked="isSelected(p)" @change="toggle(p)">
                            § {{ p.paragraph }} {{ p.text }}
                        </label>
                    </div>
                    <div v-if="selected.length" class="wr_crimes">
                        <span v-for="c in selected" :key="'s' + c.category + '-' + c.paragraph" class="wr_crime wr_crime_sel" @click="toggle(c)">§ {{ c.paragraph }} {{ c.text }} ✕</span>
                    </div>
                </div>

                <div class="wr_field">
                    <label>Begründung</label>
                    <textarea class="wr_input wr_textarea" v-model="reason" maxlength="1000"></textarea>
                </div>

                <div class="wr_field wr_inline">
                    <div>
                        <label>Kopfgeld ($, optional, max. {{ money(catalog.maxBounty) }})</label>
                        <input class="wr_input" type="number" min="0" :max="catalog.maxBounty" step="1" v-model.number="bounty" :disabled="catalog.maxBounty === 0">
                    </div>
                    <div>
                        <label>Gültigkeit (Tage, max. {{ catalog.maxDays }})</label>
                        <input class="wr_input" type="number" min="1" :max="catalog.maxDays" step="1" v-model.number="days">
                    </div>
                </div>
                <div class="wr_hint">Das Kopfgeld wird sofort aus der GOV-Kasse reserviert und bei Aufhebung oder Ablauf zurückgebucht.</div>
                <div v-if="formError" class="wr_error">{{ formError }}</div>
                <button class="wr_btn wr_btn_green" :disabled="sending" @click="issue()">Haftbefehl ausstellen</button>
            </template>
        </div>
    </div>
</template>

<script>
    /**
     * Haftbefehle (13.12.2026) – gemeinsamer Reiter in LSPD/FIB/GOVERMENT. Daten, Rechte und Geldbuchungen liegen auf
     * dem Server (server/laptop/warrants.ts); Antworten kommen über laptop_warrants_setData(win, json).
     */
    export default {
        name: "WARRANTS",
        props: {
            active: Boolean
        },
        data() {
            return {
                view: "list",
                loaded: false,
                canIssue: false,
                isDoj: false,
                warrants: [],
                history: [],
                catalog: null,
                categoryId: null,
                selected: [],
                maxCrimes: 25,
                target: null,
                searchText: "",
                searchResult: [],
                reason: "",
                bounty: 0,
                days: 7,
                formError: "",
                sending: false
            }
        },
        computed: {
            paragraphsOfCategory() {
                if (!this.catalog) return []
                return this.catalog.paragraphs.filter((p) => p.category === this.categoryId)
            }
        },
        watch: {
            // Laden übernimmt makeActive der App (laptop_<Präfix>_warrantsActive → laptop_warrants_open)
            active(v) {
                if (v) this.view = "list"
            }
        },
        methods: {
            hasMp() {
                return typeof mp !== "undefined" && typeof mp.trigger === "function"
            },
            load() {
                if (this.hasMp()) mp.trigger("laptop_warrants_open")
            },
            money(n) {
                return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " $"
            },
            statusText(s) {
                return { executed: "vollstreckt", revoked: "aufgehoben", expired: "abgelaufen" }[s] || s
            },
            openCreate() {
                this.view = "create"
                this.formError = ""
                this.target = null
                this.searchText = ""
                this.searchResult = []
                this.selected = []
                this.reason = ""
                this.bounty = 0
                if (!this.catalog && this.hasMp()) mp.trigger("laptop_warrants_catalog")
                else if (this.catalog) this.days = this.catalog.defaultDays
            },
            search() {
                if (this.searchText.trim().length < 3) return
                if (this.hasMp()) mp.trigger("laptop_warrants_search", this.searchText.trim().slice(0, 64))
            },
            isSelected(p) {
                return this.selected.some((s) => s.category === p.category && s.paragraph === p.paragraph)
            },
            toggle(p) {
                if (this.isSelected(p)) this.selected = this.selected.filter((s) => !(s.category === p.category && s.paragraph === p.paragraph))
                else if (this.selected.length < this.maxCrimes) this.selected.push({ category: p.category, paragraph: p.paragraph, text: p.text })
            },
            issue() {
                this.formError = ""
                if (!this.target) return (this.formError = "Bitte eine Zielperson auswählen.")
                if (!this.selected.length) return (this.formError = "Bitte mindestens einen Paragraphen auswählen.")
                if (this.reason.trim().length < 3) return (this.formError = "Bitte eine Begründung angeben.")
                const bounty = Math.max(0, Math.round(Number(this.bounty) || 0))
                const days = Math.round(Number(this.days) || 0)
                if (bounty > this.catalog.maxBounty) return (this.formError = "Kopfgeld zu hoch.")
                if (days < 1 || days > this.catalog.maxDays) return (this.formError = "Ungültige Gültigkeit.")
                if (!this.hasMp()) return
                this.sending = true
                const crimes = JSON.stringify(this.selected.map((s) => ({ category: s.category, paragraph: s.paragraph })))
                mp.trigger("laptop_warrants_issue", this.target.id, crimes, this.reason.trim(), bounty, days)
                // Der Server antwortet bei Erfolg mit einer neuen Liste (setData 'list'); Fehler kommen als Benachrichtigung
                setTimeout(() => { this.sending = false }, 1500)
            },
            revoke(w) {
                if (this.hasMp()) mp.trigger("laptop_warrants_revoke", w.id)
            },
            setData(win, json) {
                const d = typeof json === "string" ? JSON.parse(json) : json
                if (win === "list") {
                    this.loaded = true
                    this.canIssue = !!d.canIssue
                    this.isDoj = !!d.isDoj
                    this.warrants = d.warrants || []
                    this.history = d.history || []
                    this.view = "list"
                    this.sending = false
                } else if (win === "catalog") {
                    this.catalog = d
                    this.days = d.defaultDays
                    if (d.categories.length && this.categoryId === null) this.categoryId = d.categories[0].category
                } else if (win === "search") {
                    this.searchResult = d || []
                }
            }
        }
    }
</script>

<style scoped>
    .wr_root { text-align: left; color: inherit; }
    .wr_titlebar { display: flex; justify-content: space-between; align-items: center; padding: 8px 12px; font-weight: 600; background: rgba(255, 255, 255, 0.06); border-radius: 6px; }
    .wr_actions { display: flex; gap: 6px; }
    .wr_content { max-height: 520px; overflow-y: auto; padding: 8px 4px; }
    .wr_hint { font-size: 12px; opacity: 0.7; padding: 4px 0; }
    .wr_error { color: #e57373; font-size: 13px; padding: 4px 0; }
    .wr_card { margin: 8px 0; padding: 10px 12px; border-radius: 6px; background: rgba(255, 255, 255, 0.05); border-left: 3px solid #b23a3a; }
    .wr_card_head { display: flex; justify-content: space-between; align-items: center; }
    .wr_name { font-weight: 600; }
    .wr_bounty { font-weight: 600; color: #e0b04f; }
    .wr_crimes { display: flex; flex-wrap: wrap; gap: 4px; margin: 6px 0; }
    .wr_crime { font-size: 12px; padding: 2px 6px; border-radius: 4px; background: rgba(178, 58, 58, 0.25); }
    .wr_crime_sel { cursor: pointer; }
    .wr_reason { font-size: 13px; white-space: pre-wrap; opacity: 0.9; }
    .wr_meta { display: flex; justify-content: space-between; align-items: center; font-size: 12px; opacity: 0.7; margin-top: 6px; gap: 8px; }
    .wr_subtitle { margin-top: 14px; font-weight: 600; opacity: 0.8; }
    .wr_row_small { font-size: 12px; opacity: 0.7; padding: 2px 0; }
    .wr_field { margin: 8px 0; }
    .wr_field label { display: block; font-size: 12px; opacity: 0.75; margin-bottom: 3px; }
    .wr_inline { display: flex; gap: 12px; }
    .wr_inline > div { flex: 1; }
    .wr_input { width: 100%; padding: 5px 8px; border-radius: 4px; border: 1px solid rgba(255, 255, 255, 0.2); background: rgba(0, 0, 0, 0.25); color: inherit; }
    .wr_textarea { min-height: 70px; resize: vertical; }
    .wr_paragraphs { max-height: 160px; overflow-y: auto; margin-top: 4px; }
    .wr_check_row { display: flex !important; align-items: center; gap: 6px; font-size: 13px !important; opacity: 1 !important; cursor: pointer; }
    .wr_search { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
    .wr_target { font-weight: 600; }
    .wr_btn { padding: 4px 10px; border-radius: 4px; border: 1px solid rgba(255, 255, 255, 0.25); background: rgba(255, 255, 255, 0.08); color: inherit; cursor: pointer; font-size: 13px; }
    .wr_btn:disabled { opacity: 0.5; cursor: default; }
    .wr_btn_small { padding: 2px 8px; font-size: 12px; }
    .wr_btn_green { background: #2f8f4e; border-color: #3fb866; color: #fff; }
    .wr_btn_red { background: #8f2f2f; border-color: #b84040; color: #fff; }
</style>
<style scoped src="../../../style/theme/gen/components/window/laptopApps/WARRANTS.css"></style>
