<template>
    <div class="sl_root">
        <div class="sl_titlebar">
            <span>{{ title }}<span v-if="name"> – {{ name }}</span></span>
            <span class="sl_actions">
                <select v-model="category" class="sl_select" title="Nach Art filtern" @change="reload()">
                    <option value="">Alle Aktionen</option>
                    <option v-for="cat in categories" :key="cat.key" :value="cat.key">{{ cat.label }}</option>
                </select>
                <button class="sl_btn" title="Aktualisieren" @click="reload()"><i class="fas fa-sync-alt"></i></button>
            </span>
        </div>

        <div v-if="error" class="sl_hint sl_warn">{{ error }}</div>
        <div v-else-if="!loaded" class="sl_hint">Lade …</div>
        <div v-else class="sl_content">
            <!-- SPECIAL-Verwaltung 15.12.2026: Special-Duty-Protokoll (Special Units › Verwaltung) -->
            <div v-if="special" class="sl_hint">Nur Aktionen innerhalb des Special Duty der letzten {{ days }} Tage, neueste zuerst (Special Duty an/aus, Special-Streifen, Einsätze im Special Duty, Ernennungen, Aufnahme/Entfernen, Codenamen).</div>
            <div v-else-if="org" class="sl_hint">Wichtige Aktionen der letzten {{ days }} Tage, neueste zuerst (Mitglieder, Kasse, Lager, Kämpfe/Gebiete bzw. Preise, Käufe, Geldwäsche).</div>
            <div v-else class="sl_hint">Dienstbezogene Aktionen der letzten {{ days }} Tage, neueste zuerst. Suchen und Öffnen von Akten werden nicht erfasst.</div>
            <div v-if="!entries.length" class="sl_hint">Keine Einträge{{ category ? " in dieser Kategorie" : "" }}.</div>
            <table v-else class="sl_table">
                <thead>
                    <tr><th class="sl_time">Zeit</th><th>Aktion</th><th>Ziel</th><th>Details</th></tr>
                </thead>
                <tbody>
                    <tr v-for="e in entries" :key="e.id">
                        <td class="sl_time sl_muted">{{ e.time }}</td>
                        <td>{{ e.label }}</td>
                        <td class="sl_clip" :title="e.target">{{ e.target || "–" }}</td>
                        <td class="sl_clip sl_muted" :title="e.detail">{{ e.detail || "–" }}</td>
                    </tr>
                </tbody>
            </table>
            <div v-if="more" class="sl_more">
                <button class="sl_btn" :disabled="loadingMore" @click="loadMore()">{{ loadingMore ? "Lade …" : "Ältere Einträge laden" }}</button>
            </div>
        </div>
    </div>
</template>

<script>
    /**
     * LAPSTAFF 14.12.2026 – Dienstprotokoll eines Mitglieds (Verwaltung → „Protokoll“, nur Leitung ab serviceLog.minRank).
     * Gemeinsam für LSMC, LSPD, FIB, DRIVING, GOVERMENT und ARMY (eingebettet in StaffRecords.vue). Laden über
     * laptop_servicelog_open(characterId, category, beforeId); Antworten über laptop_servicelog_setData(win, json) an
     * $refs.staffRecords.$refs.serviceLogComponent. Rang, Fraktion und Zeitraum prüft ausschließlich der Server
     * (server/laptop/service-log.ts). Seitenweise: „Ältere Einträge laden“ sendet die kleinste geladene ID.
     */
    export default {
        name: "SERVICELOG",
        props: {
            /** ORGACT 14.12.2026: '' = Fraktion des Spielers (Staats-Laptops), 'gang' (Darknet) oder 'business' (Unternehmens-App) */
            scope: { type: String, default: "" }
        },
        data() {
            return {
                id: 0,
                name: "",
                loaded: false,
                error: "",
                category: "",
                categories: [],
                entries: [],
                more: false,
                loadingMore: false,
                days: 30,
                /** ORGACT: Überschrift und Bereich vom Server („Dienstprotokoll“ bzw. „Protokoll“) */
                title: this.scope ? "Protokoll" : "Dienstprotokoll",
                org: !!this.scope,
                /** SPECIAL-Verwaltung 15.12.2026: Bereich 'special' (Hinweistext) */
                special: this.scope === "special"
            }
        },
        methods: {
            hasMp() {
                return typeof mp !== "undefined" && typeof mp.trigger === "function"
            },
            /** Aufruf aus StaffRecords.vue: Protokoll eines Mitglieds öffnen (erste Seite, alle Arten) */
            openFor(member) {
                this.id = Number(member && member.id) || 0
                this.name = (member && member.name) || ""
                this.category = ""
                this.reload()
            },
            reload() {
                this.error = ""
                this.loaded = false
                this.entries = []
                this.more = false
                this.loadingMore = false
                if (this.id > 0) this.request(0)
            },
            loadMore() {
                if (!this.more || this.loadingMore || !this.entries.length) return
                const last = this.entries[this.entries.length - 1]
                this.loadingMore = true
                this.request(last.id)
            },
            /** ORGACT 14.12.2026: Bereich (gang/business) als 4. Argument nur, wenn gesetzt – Staats-Laptops unverändert */
            request(beforeId) {
                if (!this.hasMp()) return
                if (this.scope) mp.trigger("laptop_servicelog_open", this.id, this.category, beforeId, this.scope)
                else mp.trigger("laptop_servicelog_open", this.id, this.category, beforeId)
            },
            setData(win, json) {
                let d
                try {
                    d = typeof json === "string" ? JSON.parse(json) : json
                } catch (e) {
                    return
                }
                if (!d) return
                this.loadingMore = false
                if (win === "error") {
                    this.error = String(d.message || "Fehler")
                    this.loaded = true
                    return
                }
                if (win !== "page" || Number(d.id) !== this.id) return
                // Antwort zu einem inzwischen geänderten Filter verwerfen
                if ((d.category || "") !== this.category) return
                this.error = ""
                this.loaded = true
                this.name = d.name || this.name
                this.days = Number(d.days) || 30
                if (d.title) this.title = String(d.title)
                this.org = !!d.scope && d.scope !== "state"
                this.special = d.scope === "special"
                if (Array.isArray(d.categories)) this.categories = d.categories
                const list = Array.isArray(d.entries) ? d.entries : []
                this.entries = d.append ? this.entries.concat(list) : list
                this.more = !!d.more
            }
        }
    }
</script>

<style scoped>
    /* UI-Layoutprüfung 15.12.2026: Maße in vh wie der übrige Laptop (bei 1080p gleich groß wie vorher) – in px wurde das Fenster
       bei kleineren Auflösungen höher als der Tablet-Bildschirm. Linien (1–3px) bleiben in px. */
    .sl_root { text-align: left; color: inherit; }
    .sl_titlebar { display: flex; justify-content: space-between; align-items: center; gap: 0.74vh; padding: 0.74vh 1.11vh; font-weight: 600; background: rgba(255, 255, 255, 0.06); border-radius: 0.56vh; }
    .sl_actions { display: flex; gap: 0.56vh; align-items: center; }
    .sl_content { max-height: 46vh; overflow-y: auto; padding: 0.74vh 0.37vh; }
    .sl_hint { font-size: 1.11vh; opacity: 0.7; padding: 0.37vh 0; }
    .sl_warn { color: #e57373; opacity: 1; }
    .sl_table { width: 100%; border-collapse: collapse; font-size: 1.2vh; table-layout: fixed; }
    .sl_table th { text-align: left; font-weight: 600; opacity: 0.8; padding: 0.37vh 0.56vh; border-bottom: 1px solid rgba(255, 255, 255, 0.15); }
    .sl_table td { padding: 0.37vh 0.56vh; border-bottom: 1px solid rgba(255, 255, 255, 0.05); vertical-align: top; }
    .sl_time { width: 11.11vh; white-space: nowrap; }
    .sl_clip { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sl_muted { opacity: 0.65; }
    .sl_more { text-align: center; padding: 0.74vh 0; }
    .sl_select { padding: 3px 0.56vh; border-radius: 0.37vh; border: 1px solid rgba(255, 255, 255, 0.25); background: rgba(0, 0, 0, 0.35); color: inherit; font-size: 1.2vh; }
    .sl_select option { color: #000; }
    .sl_btn { padding: 0.37vh 0.93vh; border-radius: 0.37vh; border: 1px solid rgba(255, 255, 255, 0.25); background: rgba(255, 255, 255, 0.08); color: inherit; cursor: pointer; font-size: 1.2vh; }
    .sl_btn:disabled { opacity: 0.5; cursor: default; }
</style>
<style scoped src="../../../style/theme/gen/components/window/laptopApps/SERVICELOG.css"></style>
