<template>
    <div class="tc-wrap">
        <div class="tc-panel">
            <div class="tc-head">
                <div class="tc-title"><i class="fas fa-tasks"></i> {{ doc.title }}</div>
                <button class="tc-close" title="Schließen (ESC)" @click="close()"><i class="fas fa-times"></i></button>
            </div>
            <div class="tc-total">
                <span>{{ total.ok }} / {{ total.total }} ok</span>
                <span v-if="total.fehler" class="tc-err">{{ total.fehler }} Fehler</span>
                <span>{{ total.offen }} offen</span>
                <span v-if="total.auto" class="tc-autocount" :title="autoHint">davon {{ total.auto }} automatisch erkannt</span>
                <span v-if="autoAvailable" class="tc-pincount" title="Angepinnte Punkte erscheinen im HUD, bis sie abgehakt sind">Angepinnt {{ pins.length }} / {{ pinMax }}</span>
                <span class="tc-bar"><i class="ok" :style="{ width: pct(total.ok, total.total) }"></i><i class="err" :style="{ width: pct(total.fehler, total.total) }"></i></span>
            </div>
            <div class="tc-tools">
                <input v-model="search" class="tc-search" type="text" placeholder="Suchen (Punkt, Notiz, Name) …">
                <div class="tc-filter">
                    <button v-for="f in filters" :key="f[0]" :class="{ active: filter === f[0] }" @click="filter = f[0]">{{ f[1] }}</button>
                </div>
                <button class="tc-btn" @click="toggleAll()">{{ anyOpen ? "Alle zuklappen" : "Alle aufklappen" }}</button>
                <button class="tc-btn" title="Stand neu vom Server laden" @click="reload()"><i class="fas fa-sync-alt"></i></button>
                <label class="tc-check" title="Beim Ausführen eines Befehls das Fenster schließen – so siehst du HUD, Fenster und Meldungen des Befehls"><input v-model="closeOnRun" type="checkbox"> beim Ausführen schließen</label>
                <button class="tc-btn tc-primary" @click="copy()"><i class="fas fa-copy"></i> Ergebnisse kopieren</button>
            </div>
            <div class="tc-body">
                <div v-if="!visibleSections.length" class="tc-empty">Keine Punkte für diese Auswahl.</div>
                <div v-for="s in visibleSections" :key="s.index" class="tc-sec">
                    <div class="tc-sec-head" @click="toggle(s.index)">
                        <i class="fas" :class="isOpen(s.index) ? 'fa-chevron-down' : 'fa-chevron-right'"></i>
                        <span class="tc-sec-title">{{ s.title }}</span>
                        <span class="tc-count">{{ s.count.ok }} / {{ s.count.total }}<span v-if="s.count.fehler" class="tc-err"> · {{ s.count.fehler }} Fehler</span></span>
                        <span class="tc-bar small"><i class="ok" :style="{ width: pct(s.count.ok, s.count.total) }"></i><i class="err" :style="{ width: pct(s.count.fehler, s.count.total) }"></i></span>
                    </div>
                    <div v-if="isOpen(s.index)" class="tc-sec-body">
                        <div v-for="g in s.groups" :key="g.key" class="tc-group">
                            <div v-if="g.title" class="tc-group-title">{{ g.title }}</div>
                            <div v-for="it in g.items" :key="it.id" class="tc-item" :class="'st-' + it.status">
                                <div class="tc-item-main">
                                    <div class="tc-text">
                                        <template v-for="(part, pi) in parts(it.text)">
                                            <code v-if="part.kind === 'code'" :key="pi">{{ part.text }}</code>
                                            <b v-else-if="part.kind === 'bold'" :key="pi">{{ part.text }}</b>
                                            <span v-else :key="pi">{{ part.text }}</span>
                                        </template>
                                        <span v-if="it.done" class="tc-doku">erledigt (Doku)</span>
                                        <span v-if="it.auto" class="tc-auto" :title="autoHint"><i class="fas fa-robot"></i> automatisch erkannt · {{ it.auto.by }}<template v-if="it.auto.at"> · {{ time(it.auto.at) }}</template></span>
                                    </div>
                                    <div class="tc-status">
                                        <button v-if="autoAvailable && (it.pinned || !it.completed)" class="tc-pin" :class="{ active: it.pinned }" :title="it.pinned ? 'Vom HUD lösen' : 'Im HUD anpinnen (höchstens ' + pinMax + ')'" @click="togglePin(it)"><i class="fas fa-thumbtack"></i></button>
                                        <button :class="{ active: it.stored === 'offen' }" @click="setStatus(it, 'offen')">offen</button>
                                        <button class="ok" :class="{ active: it.stored === 'ok' }" @click="setStatus(it, 'ok')">ok</button>
                                        <button class="err" :class="{ active: it.stored === 'fehler' }" @click="setStatus(it, 'fehler')">Fehler</button>
                                    </div>
                                </div>
                                <div v-if="it.runs" class="tc-runs">
                                    <div v-for="r in it.runs" :key="r.i" class="tc-run">
                                        <span v-for="t in r.tokens" :key="t.ti" class="tc-tok">
                                            <code v-if="t.kind === 'text'">{{ t.text }}</code>
                                            <select v-else-if="t.kind === 'choice'" class="tc-run-in" :value="runValue(it.id, r, t.vi)" @change="setRunValue(it.id, r, t.vi, $event.target.value)">
                                                <option v-for="o in t.options" :key="o" :value="o">{{ o }}</option>
                                            </select>
                                            <input v-else class="tc-run-in" type="text" :maxlength="valueMax" :placeholder="t.name" :title="t.kind === 'id' ? t.name + ' (Zahl; vorbelegt mit deiner ID)' : t.name + ' (ein Wort)'" :value="runValue(it.id, r, t.vi)" @input="setRunValue(it.id, r, t.vi, $event.target.value)">
                                        </span>
                                        <button class="tc-btn tc-run-btn" :class="{ armed: armed === it.id + ':' + r.i }" :title="preview(it.id, r)" @click="runCommand(it, r)"><i class="fas fa-play"></i> {{ armed === it.id + ':' + r.i ? "Wirklich ausführen?" : "Ausführen" }}</button>
                                    </div>
                                </div>
                                <div class="tc-item-sub">
                                    <input class="tc-note" type="text" :maxlength="doc.noteMax" :value="noteValue(it)" placeholder="Notiz (optional) – Enter speichert" @input="$set(drafts, it.id, $event.target.value)" @keyup.enter="saveNote(it)" @blur="saveNote(it)">
                                    <span v-if="it.entry && it.entry.by" class="tc-who">{{ it.entry.by }} · {{ time(it.entry.at) }}</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <div v-if="copyFallback" class="tc-copy">
                <div class="tc-copy-head">
                    <span>Kopieren war nicht möglich – Text markieren (Strg+A) und mit Strg+C kopieren:</span>
                    <button class="tc-btn" @click="copyFallback = ''"><i class="fas fa-times"></i></button>
                </div>
                <textarea ref="copyArea" readonly :value="copyFallback"></textarea>
            </div>
            <div class="tc-foot">
                <span>Gemeinsamer Stand aller Tester – Änderungen anderer erscheinen sofort. <span class="tc-autonote">„Automatisch erkannt“ heißt nur: ausgelöst – ansehen und selbst auf ok/Fehler setzen.</span></span>
                <span v-if="toast" class="tc-toast">{{ toast }}</span>
            </div>
        </div>
    </div>
</template>
<script>
    import Windows from "../windows.js"
    import { FILTERS, countItems, effectiveStatus, exportText, formatTime, initialRunValues, inlineParts, joinRunValues, matchesFilter, matchesSearch, previewRun, sectionItems } from "../../../../src/shared/checklist-view.js"

    /** CHECKAUTO 14.12.2026: Zeit, in der ein zweiter Klick auf „Ausführen“ den Befehl auslöst (ms) */
    const ARM_MS = 4000

    /**
     * 13.12.2026 – Ingame-Testcheckliste (/checkliste, nur Testserver; Server devtools/checklist.ts).
     * Status und Notiz gehen an den Server (checklist_set); angezeigt wird erst, was der Server bestätigt und an alle
     * offenen Fenster verteilt (applyUpdate). Prüfung, Speicherung und Testserver-Sperre liegen ausschließlich dort.
     *
     * CHECKAUTO 14.12.2026: „Ausführen“ schickt nur Kennung, Befehlsnummer und Platzhalter-Werte (checklist_run) – den
     * Befehl setzt der Server aus der Checkliste zusammen und prüft Rechte wie beim Tippen. Zwei Klicks nötig (Schutz vor
     * Fehlklicks). Automatisch erkannte Punkte (applyAuto) sind ein Hinweis, keine Abnahme. Pins (setPins) erscheinen im
     * HUD (hud/ChecklistPins.vue), bis der Punkt abgehakt ist.
     */
    export default Windows.register({
        name: "TestChecklist",
        props: {
            data: String
        },
        data() {
            const d = JSON.parse(this.data)
            return {
                doc: { title: d.title, noteMax: d.noteMax, sections: d.sections },
                states: this.indexStates(d.states),
                autos: this.indexStates(d.autos),
                autoAvailable: d.autoAvailable !== false,
                runs: d.runs || {},
                valueMax: d.valueMax || 32,
                selfId: d.selfId || 0,
                pins: d.pins || [],
                pinMax: d.pinMax || 3,
                runValues: {},
                armed: "",
                armTimer: null,
                closeOnRun: true,
                autoHint: "Der Server hat erkannt, dass diese Funktion ausgelöst wurde. Das ist KEINE Abnahme: Ergebnis selbst prüfen und auf ok oder Fehler setzen.",
                search: "",
                filter: "alle",
                opened: {},
                drafts: {},
                copyFallback: "",
                toast: "",
                toastTimer: null,
                filters: FILTERS
            }
        },
        computed: {
            total: function () {
                const all = []
                for (const s of this.doc.sections) for (const it of sectionItems(s)) all.push(it)
                return countItems(all, this.states, this.autos)
            },
            query: function () {
                return this.search.trim().toLowerCase()
            },
            /** Bereiche mit den Punkten, die zu Suche und Filter passen (Fortschritt immer über den ganzen Bereich) */
            visibleSections: function () {
                const out = []
                this.doc.sections.forEach((s, index) => {
                    const groups = []
                    s.groups.forEach((g, gi) => {
                        const items = []
                        for (const item of g.items) {
                            const entry = this.states[item.id]
                            const auto = this.autos[item.id]
                            const status = effectiveStatus(item, entry, auto)
                            if (!matchesFilter(status, this.filter) || !matchesSearch(item, entry, this.query)) continue
                            items.push({
                                id: item.id, text: item.text, done: item.done, status: status, stored: entry ? entry.status : "offen", entry: entry,
                                auto: auto, runs: this.runViews(item.id), pinned: this.pins.indexOf(item.id) !== -1,
                                completed: item.done || !!auto || (!!entry && entry.status === "ok")
                            })
                        }
                        if (items.length) groups.push({ key: index + "-" + gi, title: g.title, items: items })
                    })
                    if (groups.length) out.push({ index: index, title: s.title, groups: groups, count: countItems(sectionItems(s), this.states, this.autos) })
                })
                return out
            },
            anyOpen: function () {
                return this.visibleSections.some((s) => this.isOpen(s.index))
            }
        },
        methods: {
            indexStates: function (list) {
                const map = {}
                for (const e of list || []) map[e.id] = e
                return map
            },
            /** Kompletter Stand vom Server („Neu laden“) */
            setData: function (json) {
                const d = JSON.parse(json)
                this.states = this.indexStates(d.states)
                this.autos = this.indexStates(d.autos)
                this.drafts = {}
                this.showToast("Stand neu geladen")
            },
            /** Änderung eines Testers (auch der eigenen) */
            applyUpdate: function (json) {
                const e = JSON.parse(json)
                this.$set(this.states, e.id, e)
                // Entwurf verwerfen, sobald der Server ihn (bereinigt) übernommen hat; fremde Änderungen überschreiben ihn nicht
                const draft = this.drafts[e.id]
                if (draft !== undefined && draft.replace(/\s+/g, " ").trim() === e.note) this.$delete(this.drafts, e.id)
            },
            /** CHECKAUTO: Punkt wurde automatisch erkannt (live vom Server) */
            applyAuto: function (json) {
                const a = JSON.parse(json)
                this.$set(this.autos, a.id, a)
            },
            /** CHECKAUTO: eigene Pins (vom Server bestätigt) */
            setPins: function (json) {
                this.pins = JSON.parse(json).map((p) => p.id)
            },
            togglePin: function (it) {
                mp.trigger("checklist_pin", it.id, !it.pinned)
            },
            /** Befehle eines Punkts mit Index der Eingabe je Platzhalter (vi) und Bausteinnummer (ti) */
            runViews: function (id) {
                const list = this.runs[id]
                if (!list) return null
                return list.map((r) => {
                    let vi = 0
                    return { i: r.i, cmd: r.cmd, raw: r.tokens, tokens: r.tokens.map((t, ti) => Object.assign({ ti: ti, vi: t.kind === "text" ? -1 : vi++ }, t)) }
                })
            },
            runKey: function (id, r) {
                return id + ":" + r.i
            },
            runValuesOf: function (id, r) {
                const key = this.runKey(id, r)
                if (!this.runValues[key]) this.$set(this.runValues, key, initialRunValues(r.raw, this.selfId))
                return this.runValues[key]
            },
            runValue: function (id, r, vi) {
                const v = this.runValues[this.runKey(id, r)]
                return v ? v[vi] : initialRunValues(r.raw, this.selfId)[vi]
            },
            setRunValue: function (id, r, vi, value) {
                const values = this.runValuesOf(id, r).slice()
                values[vi] = value
                this.$set(this.runValues, this.runKey(id, r), values)
                this.armed = ""
            },
            preview: function (id, r) {
                const v = this.runValues[this.runKey(id, r)]
                return previewRun(r.raw, v || initialRunValues(r.raw, this.selfId))
            },
            /** Erster Klick macht scharf, zweiter (innerhalb ARM_MS) führt aus */
            runCommand: function (it, r) {
                const key = this.runKey(it.id, r)
                clearTimeout(this.armTimer)
                if (this.armed !== key) {
                    this.armed = key
                    this.armTimer = setTimeout(() => { this.armed = "" }, ARM_MS)
                    return
                }
                this.armed = ""
                mp.trigger("checklist_run", it.id, r.i, joinRunValues(this.runValuesOf(it.id, r)))
                if (this.closeOnRun) this.close()
                else this.showToast("Gesendet: " + this.preview(it.id, r))
            },
            parts: function (text) {
                return inlineParts(text)
            },
            time: function (ms) {
                return formatTime(ms)
            },
            pct: function (n, total) {
                return (total ? (n / total) * 100 : 0) + "%"
            },
            isOpen: function (index) {
                // Bei Suche oder Filter sind alle Treffer aufgeklappt
                if (this.query || this.filter !== "alle") return this.opened[index] !== false
                return this.opened[index] === true
            },
            toggle: function (index) {
                this.$set(this.opened, index, !this.isOpen(index))
            },
            toggleAll: function () {
                const open = !this.anyOpen
                const next = {}
                this.doc.sections.forEach((_s, i) => { next[i] = open })
                this.opened = next
            },
            noteValue: function (it) {
                if (this.drafts[it.id] !== undefined) return this.drafts[it.id]
                return it.entry ? it.entry.note : ""
            },
            currentNote: function (it) {
                return (this.drafts[it.id] !== undefined ? this.drafts[it.id] : it.entry ? it.entry.note : "").trim()
            },
            setStatus: function (it, status) {
                mp.trigger("checklist_set", it.id, status, this.currentNote(it))
            },
            saveNote: function (it) {
                if (this.drafts[it.id] === undefined) return
                const note = this.currentNote(it)
                if (note === (it.entry ? it.entry.note : "")) {
                    this.$delete(this.drafts, it.id)
                    return
                }
                mp.trigger("checklist_set", it.id, it.entry ? it.entry.status : "offen", note)
            },
            reload: function () {
                mp.trigger("checklist_refresh")
            },
            showToast: function (text) {
                this.toast = text
                clearTimeout(this.toastTimer)
                this.toastTimer = setTimeout(() => { this.toast = "" }, 2500)
            },
            /** Zwischenablage: navigator.clipboard, sonst execCommand('copy'), sonst markierbares Textfeld */
            copy: function () {
                const text = exportText(this.doc, this.states, this.autos)
                if (!text) return this.showToast("Noch nichts gesetzt – nichts zu kopieren")
                const legacy = () => {
                    let ok = false
                    const ta = document.createElement("textarea")
                    ta.value = text
                    ta.setAttribute("readonly", "")
                    ta.style.position = "fixed"
                    ta.style.left = "-9999px"
                    document.body.appendChild(ta)
                    ta.select()
                    try {
                        ok = document.execCommand("copy")
                    } catch (e) {
                        ok = false
                    }
                    document.body.removeChild(ta)
                    if (ok) return this.showToast("Ergebnisse kopiert")
                    this.copyFallback = text
                    this.$nextTick(() => {
                        if (this.$refs.copyArea) this.$refs.copyArea.select()
                    })
                }
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(text).then(() => this.showToast("Ergebnisse kopiert"), legacy)
                } else legacy()
            },
            close: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            }
        },
        mounted: function () {
            mp.trigger("mouse_set", true)
            // Gesamtprüfung 13.12.2026: Fenster ist wirklich offen – erst jetzt trägt der Server es für Live-Änderungen ein
            mp.trigger("checklist_opened")
        },
        beforeDestroy: function () {
            clearTimeout(this.toastTimer)
            clearTimeout(this.armTimer)
            // Auch beim Schließen durch Server/Client (window_close): keine Live-Änderungen mehr an dieses Fenster
            mp.trigger("checklist_close")
        }
    });
</script>
<style scoped>
    .tc-wrap { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-family: var(--iv-font); }
    .tc-panel { position: relative; width: 1100px; max-width: 94vw; height: 82vh; display: flex; flex-direction: column; background: var(--iv-bg); border: 1px solid var(--iv-border); border-radius: var(--iv-radius); color: var(--iv-text); box-shadow: var(--iv-shadow); }
    .tc-head { display: flex; align-items: center; gap: 14px; padding: 14px 18px 8px; }
    .tc-title { font-size: 18px; font-weight: 600; flex: 1; }
    .tc-title i { color: var(--iv-accent); margin-right: 6px; }
    .tc-close { background: none; border: 0; color: var(--iv-muted); font-size: 18px; cursor: pointer; }
    .tc-total { display: flex; align-items: center; gap: 14px; padding: 0 18px 10px; font-size: 13px; color: var(--iv-muted); }
    .tc-bar { flex: 1; display: flex; height: 7px; background: var(--iv-surface-3); border-radius: 4px; overflow: hidden; }
    .tc-bar.small { flex: 0 0 120px; height: 6px; }
    .tc-bar i { display: block; height: 100%; }
    .tc-bar i.ok { background: var(--iv-success); }
    .tc-bar i.err { background: var(--iv-danger); }
    .tc-err { color: var(--iv-danger-light); }
    .tc-tools { display: flex; align-items: center; gap: 8px; padding: 0 18px 12px; border-bottom: 1px solid var(--iv-border); flex-wrap: wrap; }
    .tc-search, .tc-note { background: var(--iv-surface-2); color: inherit; border: 1px solid var(--iv-border); border-radius: var(--iv-radius-s); padding: 6px 10px; }
    .tc-search { flex: 1; min-width: 200px; }
    .tc-filter { display: flex; border: 1px solid var(--iv-border); border-radius: var(--iv-radius-s); overflow: hidden; }
    .tc-filter button { background: var(--iv-surface-2); color: var(--iv-muted); border: 0; padding: 6px 12px; cursor: pointer; }
    .tc-filter button.active { background: var(--iv-accent-soft); color: var(--iv-accent-light); }
    .tc-btn { background: var(--iv-surface-2); color: inherit; border: 1px solid var(--iv-border); border-radius: var(--iv-radius-s); padding: 6px 10px; cursor: pointer; }
    .tc-btn:hover { border-color: var(--iv-accent); }
    .tc-primary { background: var(--iv-accent-soft); color: var(--iv-accent-light); }
    .tc-body { flex: 1; overflow-y: auto; padding: 10px 18px; min-height: 0; }
    .tc-empty { color: var(--iv-muted); padding: 18px; }
    .tc-sec { background: var(--iv-surface); border: 1px solid var(--iv-border); border-radius: var(--iv-radius-s); margin-bottom: 8px; }
    .tc-sec-head { display: flex; align-items: center; gap: 10px; padding: 10px 12px; cursor: pointer; font-weight: 600; }
    .tc-sec-head i { color: var(--iv-muted); width: 12px; }
    .tc-sec-title { flex: 1; }
    .tc-count { font-size: 12px; font-weight: 500; color: var(--iv-muted); white-space: nowrap; }
    .tc-sec-body { padding: 0 12px 8px; }
    .tc-group-title { margin: 8px 0 4px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--iv-accent); }
    .tc-item { padding: 8px 10px; border-radius: var(--iv-radius-s); margin-bottom: 4px; background: var(--iv-surface-2); box-shadow: inset 3px 0 0 var(--iv-border-strong); }
    .tc-item.st-ok, .tc-item.st-doku { box-shadow: inset 3px 0 0 var(--iv-success); }
    .tc-item.st-fehler { box-shadow: inset 3px 0 0 var(--iv-danger); background: var(--iv-danger-soft); }
    .tc-item-main { display: flex; align-items: flex-start; gap: 12px; }
    .tc-text { flex: 1; line-height: 1.45; }
    .tc-text code { color: var(--iv-accent-light); background: var(--iv-surface-3); border-radius: 4px; padding: 0 4px; }
    .tc-doku { margin-left: 8px; font-size: 11px; color: var(--iv-success-light); background: var(--iv-success-soft); border-radius: 8px; padding: 1px 7px; white-space: nowrap; }
    .tc-status { display: flex; gap: 4px; }
    .tc-status button { background: var(--iv-surface-3); color: var(--iv-muted); border: 1px solid var(--iv-border); border-radius: var(--iv-radius-s); padding: 3px 9px; font-size: 12px; cursor: pointer; }
    .tc-status button.active { background: var(--iv-accent-soft); color: var(--iv-text); border-color: var(--iv-accent); }
    .tc-status button.ok.active { background: var(--iv-success-soft); color: var(--iv-success-light); border-color: var(--iv-success); }
    .tc-status button.err.active { background: var(--iv-danger-soft); color: var(--iv-danger-light); border-color: var(--iv-danger); }
    .tc-item-sub { display: flex; align-items: center; gap: 10px; margin-top: 6px; }
    .tc-note { flex: 1; font-size: 12px; padding: 4px 8px; }
    .tc-who { font-size: 11px; color: var(--iv-muted); white-space: nowrap; }
    .tc-copy { position: absolute; left: 18px; right: 18px; bottom: 48px; background: var(--iv-surface); border: 1px solid var(--iv-border-strong); border-radius: var(--iv-radius-s); padding: 10px; box-shadow: var(--iv-shadow); }
    .tc-copy-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 12px; color: var(--iv-muted); margin-bottom: 6px; }
    .tc-copy textarea { width: 100%; height: 220px; background: var(--iv-surface-2); color: var(--iv-text); border: 1px solid var(--iv-border); border-radius: var(--iv-radius-s); font-size: 12px; resize: none; }
    .tc-foot { display: flex; justify-content: space-between; padding: 10px 18px; border-top: 1px solid var(--iv-border); font-size: 12px; color: var(--iv-muted); }
    .tc-toast { color: var(--iv-success-light); }
    /* CHECKAUTO 14.12.2026 */
    .tc-item.st-auto { box-shadow: inset 3px 0 0 var(--iv-accent); }
    .tc-auto { margin-left: 8px; font-size: 11px; color: var(--iv-accent-light); background: var(--iv-accent-soft); border: 1px dashed var(--iv-accent); border-radius: 8px; padding: 1px 7px; white-space: nowrap; cursor: help; }
    .tc-autocount { color: var(--iv-accent-light); cursor: help; }
    .tc-autonote { color: var(--iv-accent-light); }
    .tc-pincount { white-space: nowrap; }
    .tc-check { display: flex; align-items: center; gap: 5px; font-size: 12px; color: var(--iv-muted); cursor: pointer; }
    .tc-pin { width: 26px; }
    .tc-status button.tc-pin.active { background: var(--iv-accent-soft); color: var(--iv-accent-light); border-color: var(--iv-accent); }
    .tc-runs { display: flex; flex-direction: column; gap: 4px; margin-top: 6px; }
    .tc-run { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; font-size: 12px; }
    .tc-tok { display: inline-flex; }
    .tc-run code { color: var(--iv-accent-light); background: var(--iv-surface-3); border-radius: 4px; padding: 1px 5px; }
    .tc-run-in { width: 90px; background: var(--iv-surface-2); color: inherit; border: 1px solid var(--iv-border); border-radius: var(--iv-radius-s); padding: 2px 6px; font-size: 12px; }
    .tc-run-btn { padding: 2px 9px; font-size: 12px; }
    .tc-run-btn.armed { background: var(--iv-danger-soft); color: var(--iv-danger-light); border-color: var(--iv-danger); }
</style>
<style scoped src="../../style/theme/gen/components/window/TestChecklist.css"></style>
<!-- UI-ALT 15.12.2026: Design „Alt“ (nur body:not(.theme-new)) – Theme-Variablen auf Bestandspalette -->
<style scoped src="../../style/theme/alt/testchecklist.css"></style>
