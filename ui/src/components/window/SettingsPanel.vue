<template>
    <div class="sp-wrap">
        <div class="sp-panel">
            <div class="sp-head">
                <div class="sp-title"><i class="fas fa-cogs"></i> Server-Einstellungen</div>
                <input v-model="search" class="sp-search" type="text" placeholder="Einstellung suchen …">
                <button class="sp-close" @click="close()"><i class="fas fa-times"></i></button>
            </div>
            <div class="sp-main">
                <div class="sp-side">
                    <button v-for="c in panel.categories" :key="c.name" :class="{ active: category === c.name && !search }" @click="category = c.name; search = ''">
                        {{ c.name }}
                        <span v-if="changedIn(c)" class="sp-count">{{ changedIn(c) }}</span>
                    </button>
                    <!-- RANKNAMES 15.12.2026: eigene Rangbezeichnungen je Fraktion -->
                    <button v-if="panel.rankEditor" :class="{ active: category === RANKS && !search }" @click="openRanks()"><span><i class="fas fa-id-badge"></i> Rangbezeichnungen</span></button>
                    <div class="sp-side-hint">Weitere Panels: <b>/rechte</b>, <b>/balance</b>, Support-Laptop → Anti-Cheat</div>
                </div>
                <div class="sp-body">
                    <div v-if="category === RANKS && !search" class="sp-tool sp-ranks">
                        <div class="sp-tool-head">
                            <div class="sp-label"><i class="fas fa-id-badge"></i> Rangbezeichnungen</div>
                            <div class="sp-meta">Fraktion wählen – alle Ränge mit aktueller Bezeichnung werden geladen. Leeres Feld = eingebaute Bezeichnung. Erscheint in Rang-Meldungen und in den Fraktions-Apps (Übersicht/Verwaltung).</div>
                        </div>
                        <div class="sp-tool-form">
                            <select :value="rankFraction" @change="loadRanks(Number($event.target.value))">
                                <option :value="0" disabled>Fraktion wählen …</option>
                                <option v-for="fr in panel.rankEditor.fractions" :key="fr[0]" :value="fr[0]">{{ fr[1] }} ({{ fr[0] }})</option>
                            </select>
                            <template v-if="ranks.length">
                                <button class="sp-btn" :disabled="!rankChanges" @click="saveRanks()">Speichern{{ rankChanges ? ' (' + rankChanges + ')' : '' }}</button>
                                <button class="sp-btn sp-btn-plain" :disabled="!rankChanges" @click="rankDrafts = {}">Verwerfen</button>
                            </template>
                        </div>
                        <div v-if="rankFraction && !ranks.length" class="sp-empty">Lade …</div>
                        <div v-for="r in ranks" :key="r.rank" class="sp-tool-row sp-rank-row" :class="{ changed: rankDrafts[r.rank] !== undefined }">
                            <span class="sp-rank-no">Rang {{ r.rank }}</span>
                            <input type="text" maxlength="40" :value="rankDrafts[r.rank] !== undefined ? rankDrafts[r.rank] : (r.custom ? r.name : '')" :placeholder="r.default || 'keine Bezeichnung'" @input="draftRank(r, $event.target.value)" @keyup.enter="saveRanks()">
                            <span class="sp-rank-def">{{ r.custom ? 'eigene' : (r.default ? 'eingebaut' : '–') }}</span>
                            <button class="sp-reset" :disabled="!r.custom && rankDrafts[r.rank] === undefined" title="Eingebaute Bezeichnung" @click="$set(rankDrafts, r.rank, '')"><i class="fas fa-undo"></i></button>
                        </div>
                    </div>
                    <div v-else-if="!visible.length && !tools.length" class="sp-empty">Keine Einstellung gefunden.</div>
                    <!-- SETTOOLS 15.12.2026: Verwaltungs-Werkzeuge der Kategorie (Server baut daraus den Admin-Befehl); SETTOOLS2: oben, auch in der Suche -->
                    <div v-for="t in tools" :key="t.key" class="sp-tool">
                        <div class="sp-tool-head">
                            <div class="sp-label"><i class="fas fa-tools"></i> {{ t.label }}</div>
                            <div v-if="t.hint" class="sp-meta">{{ t.hint }}</div>
                            <div v-if="t.info" class="sp-tool-info">{{ t.info }}</div>
                        </div>
                        <div v-for="a in t.actions" :key="a.id" class="sp-tool-form">
                            <template v-for="fl in a.fields">
                                <select v-if="fl.type === 'choice'" :key="fl.name" v-model="forms[t.key + ':' + a.id][fl.name]" :title="fl.label">
                                    <option v-for="c in fl.choices" :key="c[0]" :value="c[0]">{{ c[1] }}</option>
                                </select>
                                <input v-else :key="fl.name" v-model="forms[t.key + ':' + a.id][fl.name]" type="text" :placeholder="fl.label" :class="{ 'sp-tool-num': fl.type === 'int' }" @keyup.enter="run(t, a)">
                            </template>
                            <template v-if="confirming === t.key + ':' + a.id">
                                <span class="sp-tool-ask">{{ a.confirm }}</span>
                                <button class="sp-btn" @click="run(t, a, true)">Ja</button>
                                <button class="sp-btn sp-btn-plain" @click="confirming = ''">Nein</button>
                            </template>
                            <button v-else class="sp-btn" :class="{ danger: a.danger }" @click="run(t, a)">{{ a.label }}</button>
                        </div>
                        <div v-for="(r, i) in t.rows" :key="i" class="sp-tool-row">
                            <span class="sp-tool-label">{{ r.label }}</span>
                            <template v-for="a in r.actions">
                                <template v-if="confirming === t.key + ':' + a.id">
                                    <span :key="a.id + 'q'" class="sp-tool-ask">{{ a.confirm }}</span>
                                    <button :key="a.id + 'y'" class="sp-btn" @click="run(t, a, true)">Ja</button>
                                    <button :key="a.id + 'n'" class="sp-btn sp-btn-plain" @click="confirming = ''">Nein</button>
                                </template>
                                <button v-else :key="a.id" class="sp-btn" :class="{ danger: a.danger }" @click="run(t, a)">{{ a.label }}</button>
                            </template>
                        </div>
                        <div v-if="t.listed && !t.rows.length" class="sp-empty">Noch keine Einträge.</div>
                    </div>
                    <div v-for="s in visible" :key="s.key" class="sp-row" :class="{ changed: s.overridden }">
                        <div class="sp-info">
                            <div class="sp-label">{{ s.label }}</div>
                            <div class="sp-meta">
                                <code>{{ s.key }}</code>
                                <span>Standard: {{ show(s, s.default) }}</span>
                                <span v-if="s.min !== undefined">Bereich: {{ s.min }}–{{ s.max }}</span>
                                <span v-if="s.hint">{{ s.hint }}</span>
                            </div>
                        </div>
                        <div class="sp-input">
                            <label v-if="s.type === 'bool'" class="sp-switch">
                                <input type="checkbox" :checked="s.value" @change="set(s, $event.target.checked ? 'true' : 'false')">
                                <span></span>
                            </label>
                            <select v-else-if="s.type === 'choice'" :value="s.value" @change="set(s, $event.target.value)">
                                <option v-for="c in s.choices" :key="c[0]" :value="c[0]">{{ c[1] }}</option>
                            </select>
                            <input v-else type="text" :value="drafts[s.key] !== undefined ? drafts[s.key] : s.value" @input="$set(drafts, s.key, $event.target.value)" @keyup.enter="set(s, $event.target.value)" @blur="set(s, $event.target.value)">
                            <button class="sp-reset" :disabled="!s.overridden" title="Auf Standard zurück" @click="reset(s)"><i class="fas fa-undo"></i></button>
                        </div>
                    </div>
                </div>
            </div>
            <div class="sp-foot">Änderungen gelten sofort, ohne Neustart, und stehen im Admin-Log. Gelb markiert = vom Standard abweichend.</div>
        </div>
    </div>
</template>
<script>
    import Windows from "../windows.js"
    /** Phase 4 – Einstellungs-Panel (/settings, Server admin/settings-panel.ts). Prüfung und Rechte macht der Server. */
    export default Windows.register({
        name: "SettingsPanel",
        props: {
            data: String
        },
        data() {
            const panel = JSON.parse(this.data)
            return {
                panel: panel,
                category: panel.categories.length ? panel.categories[0].name : "",
                search: "",
                drafts: {},
                sent: {},
                forms: this.makeForms(panel, {}),
                confirming: "",
                RANKS: "__ranks",
                rankFraction: 0,
                ranks: [],
                rankDrafts: {}
            }
        },
        computed: {
            visible: function () {
                const q = this.search.trim().toLowerCase()
                if (q) return this.panel.categories.flatMap((c) => c.settings).filter((s) => (s.label + " " + s.key).toLowerCase().includes(q))
                const c = this.panel.categories.find((x) => x.name === this.category)
                return c ? c.settings : []
            },
            rankChanges: function () {
                return Object.keys(this.rankDrafts).length
            },
            tools: function () {
                const q = this.search.trim().toLowerCase()
                if (q) return this.panel.categories.flatMap((c) => (c.tools || []).filter((t) => (c.name + " " + t.label + " " + (t.hint || "") + " " + t.actions.map((a) => a.label).join(" ")).toLowerCase().includes(q)))
                const c = this.panel.categories.find((x) => x.name === this.category)
                return c && c.tools ? c.tools : []
            }
        },
        methods: {
            setData: function (data) {
                this.panel = JSON.parse(data)
                this.drafts = {}
                this.sent = {}
                this.forms = this.makeForms(this.panel, this.forms)
                this.confirming = ""
            },
            /** Formularwerte je Aktion; Auswahlfelder starten mit der ersten Möglichkeit, Text bleibt nach Neuladen erhalten */
            makeForms: function (panel, old) {
                const forms = {}
                for (const c of panel.categories) {
                    for (const t of c.tools || []) {
                        for (const a of t.actions.concat(...t.rows.map((r) => r.actions))) {
                            const id = t.key + ":" + a.id
                            const f = {}
                            for (const fl of a.fields) f[fl.name] = fl.type === "choice" ? (fl.choices[0] || [""])[0] : ""
                            forms[id] = Object.assign(f, old && old[id] ? old[id] : {})
                        }
                    }
                }
                return forms
            },
            run: function (t, a, confirmed) {
                const id = t.key + ":" + a.id
                if (a.confirm && !confirmed) {
                    this.confirming = id
                    return
                }
                this.confirming = ""
                mp.trigger("settings_tool", t.key, a.id, JSON.stringify(this.forms[id] || {}))
                // Text nach dem Absenden leeren (Auswahl bleibt)
                for (const fl of a.fields) if (fl.type !== "choice" && this.forms[id]) this.forms[id][fl.name] = ""
            },
            openRanks: function () {
                this.category = this.RANKS
                this.search = ""
            },
            loadRanks: function (id) {
                this.rankFraction = id
                this.ranks = []
                this.rankDrafts = {}
                mp.trigger("settings_ranks_load", id)
            },
            /** Server: { fractionId, ranks: [{ rank, name, default, custom }] } */
            setRanks: function (data) {
                const d = JSON.parse(data)
                if (d.fractionId !== this.rankFraction) return
                this.ranks = d.ranks
                this.rankDrafts = {}
            },
            draftRank: function (r, value) {
                const current = r.custom ? r.name : ""
                if (value.trim() === current) this.$delete(this.rankDrafts, r.rank)
                else this.$set(this.rankDrafts, r.rank, value)
            },
            saveRanks: function () {
                if (!this.rankChanges) return
                mp.trigger("settings_ranks_save", this.rankFraction, JSON.stringify(this.rankDrafts))
            },
            changedIn: function (c) {
                return c.settings.filter((s) => s.overridden).length
            },
            show: function (s, v) {
                if (s.type === "bool") return v ? "an" : "aus"
                if (s.type === "choice") {
                    const c = (s.choices || []).find((x) => x[0] === v)
                    return c ? c[1] : v
                }
                return v
            },
            set: function (s, raw) {
                const text = String(raw).trim()
                if (text === String(s.value)) {
                    this.$delete(this.drafts, s.key)
                    return
                }
                // Enter und anschließendes Verlassen des Feldes nicht doppelt senden
                if (this.sent[s.key] === text) return
                this.sent[s.key] = text
                mp.trigger("settings_set", s.key, text)
            },
            reset: function (s) {
                mp.trigger("settings_reset", s.key)
            },
            close: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            }
        },
        mounted: function () {
            mp.trigger("mouse_set", true)
        }
    });
</script>
<style scoped>
    .sp-wrap { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; }
    .sp-panel { width: 1000px; max-width: 94vw; height: 74vh; display: flex; flex-direction: column; background: rgba(18, 20, 26, 0.96); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 10px; color: #e8e8ec; box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5); }
    .sp-head { display: flex; align-items: center; gap: 14px; padding: 14px 18px; border-bottom: 1px solid rgba(255, 255, 255, 0.08); }
    .sp-title { font-size: 18px; font-weight: 600; flex: 1; }
    .sp-title i { color: #6ea8ff; margin-right: 6px; }
    .sp-search, .sp-input input, .sp-input select { background: rgba(255, 255, 255, 0.06); color: inherit; border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 6px; padding: 6px 10px; }
    .sp-search { width: 260px; }
    .sp-input select option { background: #1a1d24; }
    .sp-close { background: none; border: 0; color: #aaa; font-size: 18px; cursor: pointer; }
    .sp-main { flex: 1; display: flex; min-height: 0; }
    /* 13.12.2026: viele Kategorien ragten aus dem Fenster – Seitenleiste scrollt jetzt selbst */
    .sp-side { width: 210px; flex-shrink: 0; min-height: 0; overflow-y: auto; padding: 12px; border-right: 1px solid rgba(255, 255, 255, 0.08); display: flex; flex-direction: column; gap: 4px; }
    .sp-side button { flex-shrink: 0; }
    .sp-side::-webkit-scrollbar { width: 6px; }
    .sp-side::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.15); border-radius: 3px; }
    .sp-side button { display: flex; justify-content: space-between; align-items: center; text-align: left; background: none; border: 0; color: inherit; border-radius: 6px; padding: 8px 10px; cursor: pointer; }
    .sp-side button:hover { background: rgba(255, 255, 255, 0.05); }
    .sp-side button.active { background: rgba(59, 111, 216, 0.3); box-shadow: inset 3px 0 0 #3b6fd8; }
    .sp-count { background: rgba(224, 180, 76, 0.25); color: #f5d58a; border-radius: 10px; padding: 0 7px; font-size: 11px; }
    .sp-side-hint { flex-shrink: 0; margin-top: auto; font-size: 11px; color: #8a8a96; line-height: 1.5; }
    .sp-body { flex: 1; overflow: auto; padding: 12px 18px; display: flex; flex-direction: column; gap: 6px; }
    .sp-row { display: flex; align-items: center; gap: 16px; padding: 10px 12px; border-radius: 8px; background: rgba(255, 255, 255, 0.03); }
    .sp-row.changed { box-shadow: inset 3px 0 0 #e0b44c; }
    .sp-info { flex: 1; min-width: 0; }
    .sp-label { font-weight: 600; }
    .sp-meta { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 11px; color: #9a9aa6; margin-top: 3px; }
    .sp-meta code { color: #8fb4ff; background: none; padding: 0; }
    .sp-input { display: flex; align-items: center; gap: 8px; }
    .sp-input input { width: 110px; text-align: right; }
    .sp-reset { background: rgba(255, 255, 255, 0.06); color: inherit; border: 0; border-radius: 6px; padding: 6px 9px; cursor: pointer; }
    .sp-reset:disabled { opacity: 0.3; cursor: default; }
    .sp-switch { position: relative; width: 40px; height: 22px; margin: 0; }
    .sp-switch input { opacity: 0; width: 0; height: 0; }
    .sp-switch span { position: absolute; inset: 0; background: rgba(255, 255, 255, 0.15); border-radius: 11px; cursor: pointer; transition: background 0.15s; }
    .sp-switch span::before { content: ''; position: absolute; left: 3px; top: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: transform 0.15s; }
    .sp-switch input:checked + span { background: #3b6fd8; }
    .sp-switch input:checked + span::before { transform: translateX(18px); }
    .sp-empty { color: #8a8a96; padding: 18px; }
    .sp-tool { margin-top: 10px; padding: 12px; border-radius: 8px; background: rgba(59, 111, 216, 0.08); border: 1px solid rgba(110, 168, 255, 0.15); display: flex; flex-direction: column; gap: 6px; }
    .sp-tool-head .sp-label i { color: #6ea8ff; margin-right: 4px; }
    .sp-tool-info { font-size: 12px; color: #c9d6ee; margin-top: 4px; }
    .sp-tool-form, .sp-tool-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .sp-tool-row { padding: 6px 8px; border-radius: 6px; background: rgba(255, 255, 255, 0.03); }
    .sp-tool-label { flex: 1; min-width: 0; font-size: 13px; }
    .sp-tool-form input, .sp-tool-form select { background: rgba(255, 255, 255, 0.06); color: inherit; border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 6px; padding: 6px 10px; width: 200px; }
    .sp-tool-form input.sp-tool-num { width: 100px; }
    .sp-tool-form select option { background: #1a1d24; }
    .sp-tool-ask { font-size: 12px; color: #f5d58a; }
    .sp-btn { background: rgba(59, 111, 216, 0.35); color: #fff; border: 0; border-radius: 6px; padding: 6px 12px; cursor: pointer; font-size: 12px; }
    .sp-btn:hover { background: rgba(59, 111, 216, 0.55); }
    .sp-btn.danger { background: rgba(200, 70, 70, 0.35); }
    .sp-btn.danger:hover { background: rgba(200, 70, 70, 0.6); }
    .sp-btn-plain { background: rgba(255, 255, 255, 0.08); }
    .sp-rank-row.changed { box-shadow: inset 3px 0 0 #e0b44c; }
    .sp-rank-no { width: 70px; font-weight: 600; font-size: 13px; }
    .sp-rank-row input { flex: 1; background: rgba(255, 255, 255, 0.06); color: inherit; border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 6px; padding: 6px 10px; }
    .sp-rank-def { width: 70px; font-size: 11px; color: #9a9aa6; text-align: right; }
    .sp-ranks .sp-tool-form select { min-width: 260px; }
    .sp-foot { padding: 10px 18px; border-top: 1px solid rgba(255, 255, 255, 0.08); font-size: 12px; color: #8a8a96; }
</style>
<style scoped src="../../style/theme/gen/components/window/SettingsPanel.css"></style>
<!-- UI-ALT 15.12.2026: Design „Alt“ (nur body:not(.theme-new)), Stil der Bestandsfenster -->
<style scoped src="../../style/theme/alt/admin-panels.css"></style>
