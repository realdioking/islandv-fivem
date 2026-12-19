<template>
    <div class="dt_root">
        <div class="dt_titlebar">
            <span>{{ titleText }}<span v-if="fractionLabel"> – {{ fractionLabel }}</span></span>
            <span class="dt_actions">
                <button v-if="detail && overviewLoaded" class="dt_btn" @click="detail = null">Zurück</button>
                <button class="dt_btn" title="Aktualisieren" @click="reload()"><i class="fas fa-sync-alt"></i></button>
            </span>
        </div>

        <div v-if="error" class="dt_hint dt_warn">{{ error }}</div>
        <div v-else-if="!loaded" class="dt_hint">Lade …</div>

        <!-- Detail eines Mitglieds (Leitung) -->
        <div v-else-if="detail" class="dt_content">
            <!-- LAPSTAFF 14.12.2026: Summen des Mitglieds (Server liefert sie seit dem Einstieg über die Verwaltung mit) -->
            <div v-if="detail.totals" class="dt_own">
                <!-- ORGACT 14.12.2026: „Heute“ nur im Aktivitätsmodus (Gangs/Unternehmen) -->
                <div v-if="isActivity" class="dt_tile">
                    <div class="dt_tile_label">Heute</div>
                    <div class="dt_tile_value">{{ duration(detail.totals.today) }}</div>
                </div>
                <div class="dt_tile" :class="{ dt_below: belowMin(detail.totals.week, detail.minHours) }">
                    <div class="dt_tile_label">Diese Woche</div>
                    <div class="dt_tile_value">{{ duration(detail.totals.week) }}</div>
                </div>
                <div class="dt_tile" :class="{ dt_below: belowMin(detail.totals.lastWeek, detail.minHours) }">
                    <div class="dt_tile_label">Letzte Woche</div>
                    <div class="dt_tile_value">{{ duration(detail.totals.lastWeek) }}</div>
                </div>
                <div class="dt_tile">
                    <div class="dt_tile_label">Dieser Monat</div>
                    <div class="dt_tile_value">{{ duration(detail.totals.month) }}</div>
                </div>
            </div>
            <div class="dt_subtitle">{{ isActivity ? "Letzte Online-Abschnitte" : "Letzte Dienstabschnitte" }} von {{ detail.name }}</div>
            <div v-if="!detail.sessions.length" class="dt_hint">{{ isActivity ? "Keine erfassten Abschnitte." : "Keine erfassten Dienstabschnitte." }}</div>
            <table v-else class="dt_table">
                <thead>
                    <tr>
                        <th>Beginn</th><th>Ende</th>
                        <th v-if="!isActivity">Rang</th><th v-if="!isActivity">Art</th>
                        <th class="dt_num">{{ isActivity ? "Dauer" : "Gezählt" }}</th>
                        <th v-if="!isActivity" class="dt_num">AFK</th>
                    </tr>
                </thead>
                <tbody>
                    <tr v-for="(s, i) in detail.sessions" :key="'d' + i">
                        <td>{{ s.start }}</td>
                        <td><span v-if="s.running" class="dt_running">läuft</span><span v-else>{{ s.end }}</span></td>
                        <td v-if="!isActivity" :title="s.rankName">{{ s.rank }}</td>
                        <td v-if="!isActivity">{{ s.special ? 'Spezialdienst' : 'Dienst' }}</td>
                        <td class="dt_num">{{ duration(s.active) }}</td>
                        <td v-if="!isActivity" class="dt_num dt_muted">{{ s.afk ? duration(s.afk) : '–' }}</td>
                    </tr>
                </tbody>
            </table>
        </div>

        <div v-else class="dt_content">
            <!-- eigene Stunden (alle Mitglieder) -->
            <div class="dt_own">
                <div v-if="isActivity" class="dt_tile">
                    <div class="dt_tile_label">Heute</div>
                    <div class="dt_tile_value">{{ duration(own.today) }}</div>
                </div>
                <div class="dt_tile" :class="{ dt_below: belowMin(own.week) }">
                    <div class="dt_tile_label">Diese Woche (seit {{ weekStart }})</div>
                    <div class="dt_tile_value">{{ duration(own.week) }}</div>
                </div>
                <div class="dt_tile" :class="{ dt_below: belowMin(own.lastWeek) }">
                    <div class="dt_tile_label">Letzte Woche</div>
                    <div class="dt_tile_value">{{ duration(own.lastWeek) }}</div>
                </div>
                <div class="dt_tile">
                    <div class="dt_tile_label">Dieser Monat</div>
                    <div class="dt_tile_value">{{ duration(own.month) }}</div>
                </div>
            </div>
            <div v-if="minHours > 0" class="dt_hint">Wochen-Mindestzeit deiner Fraktion: {{ minHours }} Std. (nur Hinweis, keine Strafe)</div>
            <div v-if="isActivity" class="dt_hint">Gezählt wird die Zeit, in der du als Mitglied online warst.</div>
            <!-- SPECIAL-Verwaltung 15.12.2026: nur Zeit im Special Duty -->
            <div v-else-if="isSpecial" class="dt_hint">Gezählt wird nur Zeit im Special Duty mit Bewegung – längeres Stillstehen gilt als AFK.</div>
            <div v-else class="dt_hint">Gezählt wird nur Zeit im Dienst mit Bewegung – längeres Stillstehen gilt als AFK.</div>

            <!-- Mitgliederliste (nur Leitung, Server liefert sie nur dann) -->
            <template v-if="isLeader">
                <div class="dt_subtitle">Mitglieder</div>
                <input v-model="filter" class="dt_input" type="text" maxlength="40" placeholder="Name suchen …">
                <table class="dt_table">
                    <thead>
                        <tr>
                            <th class="dt_sortable" @click="sortBy('name')">Name{{ arrow('name') }}</th>
                            <th class="dt_sortable" @click="sortBy('rank')">Rang{{ arrow('rank') }}</th>
                            <th v-if="isActivity" class="dt_sortable dt_num" @click="sortBy('today')">Heute{{ arrow('today') }}</th>
                            <th class="dt_sortable dt_num" @click="sortBy('week')">Diese Woche{{ arrow('week') }}</th>
                            <th class="dt_sortable dt_num" @click="sortBy('lastWeek')">Letzte Woche{{ arrow('lastWeek') }}</th>
                            <th class="dt_sortable dt_num" @click="sortBy('month')">Monat{{ arrow('month') }}</th>
                            <th class="dt_sortable" @click="sortBy('lastSeen')">Zuletzt{{ arrow('lastSeen') }}</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr v-for="m in sortedMembers" :key="m.id" class="dt_row" title="Letzte Abschnitte anzeigen" @click="openDetail(m)">
                            <td>
                                <span class="dt_dot" :class="m.onDuty ? 'dt_dot_duty' : (m.online ? 'dt_dot_online' : '')"></span>{{ m.name }}
                            </td>
                            <!-- 19.12.2026: Rang als Zahl; Unternehmen haben nur Rollen (Besitzer, Manager …) -->
                            <td :title="m.rankName">{{ scope === 'business' ? m.rankName : m.rank }}</td>
                            <td v-if="isActivity" class="dt_num">{{ duration(m.today) }}</td>
                            <td class="dt_num" :class="{ dt_red: belowMin(m.week) }">{{ duration(m.week) }}</td>
                            <td class="dt_num" :class="{ dt_red: belowMin(m.lastWeek) }">{{ duration(m.lastWeek) }}</td>
                            <td class="dt_num">{{ duration(m.month) }}</td>
                            <td class="dt_muted">{{ m.lastSeen || '–' }}</td>
                        </tr>
                    </tbody>
                </table>
                <div class="dt_hint"><template v-if="!isActivity"><span class="dt_dot dt_dot_duty"></span>im Dienst </template><span class="dt_dot dt_dot_online"></span>online<span v-if="minHours > 0"> · rot = unter {{ minHours }} Std. je Woche</span></div>
            </template>

            <!-- eigene letzte Abschnitte -->
            <div class="dt_subtitle">{{ isActivity ? "Deine letzten Online-Abschnitte" : "Deine letzten Dienstabschnitte" }}</div>
            <div v-if="!ownSessions.length" class="dt_hint">{{ isActivity ? "Noch keine erfassten Abschnitte." : "Noch keine erfassten Dienstabschnitte." }}</div>
            <table v-else class="dt_table">
                <thead>
                    <tr><th>Beginn</th><th>Ende</th><th v-if="!isActivity">Art</th><th class="dt_num">{{ isActivity ? "Dauer" : "Gezählt" }}</th><th v-if="!isActivity" class="dt_num">AFK</th></tr>
                </thead>
                <tbody>
                    <tr v-for="(s, i) in ownSessions" :key="'o' + i">
                        <td>{{ s.start }}</td>
                        <td><span v-if="s.running" class="dt_running">läuft</span><span v-else>{{ s.end }}</span></td>
                        <td v-if="!isActivity">{{ s.special ? 'Spezialdienst' : 'Dienst' }}</td>
                        <td class="dt_num">{{ duration(s.active) }}</td>
                        <td v-if="!isActivity" class="dt_num dt_muted">{{ s.afk ? duration(s.afk) : '–' }}</td>
                    </tr>
                </tbody>
            </table>
        </div>
    </div>
</template>

<script>
    /**
     * DUTY Dienstzeiten (13.12.2026) – gemeinsam in LSMC, LSPD, FIB, DRIVING, GOVERMENT und ARMY.
     * LAPSTAFF 14.12.2026: kein eigener Reiter mehr – eingebettet in StaffRecords.vue (Verwaltung → Knopf „Dienstzeiten“).
     * Laden: openFor(characterId, own) – eigener Name: Übersicht (laptop_dutytime_open, bei der Leitung mit Mitgliederliste),
     * anderes Mitglied: Detail (laptop_dutytime_detail). Antworten über laptop_dutytime_setData(win, json) an
     * $refs.staffRecords.$refs.dutyTimeComponent. Rechte (eigene immer, andere ab dutyTime.viewOthersMinRank, Standard 10)
     * prüft ausschließlich der Server (server/laptop/duty-time.ts); Zeiten in Minuten.
     *
     * ORGACT 14.12.2026: mode="activity" (Darknet-/Unternehmens-App, scope 'gang' | 'business') zeigt die Online-Zeit
     * als Mitglied („Aktivität“, Beschriftung vom Server) über laptop_activity_open(scope)/laptop_activity_detail(scope, id)
     * (server/laptop/org-activity.ts) – zusätzlich „Heute“, ohne Rang/Art/AFK-Spalten. Dienstzeiten unverändert.
     *
     * SPECIAL-Verwaltung 15.12.2026: mode="special" (Special Units › Verwaltung) zeigt nur Zeit im Special Duty über
     * laptop_specialtime_open()/laptop_specialtime_detail(id) (server/laptop/duty-time.ts); Überschrift vom Server (label).
     */
    const DATE_KEY = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2})$/

    export default {
        name: "DUTYTIME",
        props: {
            active: Boolean,
            /** 'duty' (Standard), 'activity' (ORGACT) oder 'special' (SPECIAL-Verwaltung 15.12.2026) */
            mode: { type: String, default: "duty" },
            /** nur im Aktivitätsmodus: 'gang' | 'business' */
            scope: { type: String, default: "" }
        },
        data() {
            return {
                /** ORGACT: Überschrift im Aktivitätsmodus (vom Server, ACTIVITY_LABEL) */
                label: "",
                loaded: false,
                /** Übersicht wenigstens einmal geladen – sonst gibt es kein „Zurück“ aus dem Detail */
                overviewLoaded: false,
                error: "",
                fractionLabel: "",
                isLeader: false,
                minHours: 0,
                weekStart: "",
                own: { today: 0, week: 0, lastWeek: 0, month: 0 },
                ownSessions: [],
                members: [],
                detail: null,
                filter: "",
                sortKey: "week",
                sortDesc: true
            }
        },
        computed: {
            isActivity() {
                return this.mode === "activity"
            },
            isSpecial() {
                return this.mode === "special"
            },
            titleText() {
                if (this.isActivity) return this.label
                if (this.isSpecial) return this.label || "Special-Duty-Zeiten"
                return "Dienstzeiten"
            },
            sortedMembers() {
                const f = this.filter.trim().toLowerCase()
                const list = f ? this.members.filter((m) => m.name.toLowerCase().includes(f)) : this.members.slice()
                const key = this.sortKey
                const dir = this.sortDesc ? -1 : 1
                const value = (m) => (key === "lastSeen" ? this.dateValue(m.lastSeen) : m[key])
                return list.sort((a, b) => {
                    const va = value(a)
                    const vb = value(b)
                    if (typeof va === "string") return dir * va.localeCompare(vb, "de")
                    return dir * (va - vb) || a.name.localeCompare(b.name, "de")
                })
            }
        },
        watch: {
            active(v) {
                if (v) this.detail = null
            }
        },
        methods: {
            hasMp() {
                return typeof mp !== "undefined" && typeof mp.trigger === "function"
            },
            /** LAPSTAFF 14.12.2026: Einstieg aus der Verwaltung (StaffRecords.vue) */
            openFor(characterId, own) {
                this.error = ""
                this.loaded = false
                this.detail = null
                this.overviewLoaded = false
                if (own) this.requestOverview()
                else this.requestDetail(characterId)
            },
            reload() {
                this.error = ""
                if (this.detail) this.requestDetail(this.detail.id)
                else this.requestOverview()
            },
            openDetail(m) {
                this.requestDetail(m.id)
            },
            /** ORGACT 14.12.2026: Events je Modus (Dienstzeiten unverändert) */
            requestOverview() {
                if (!this.hasMp()) return
                if (this.isActivity) mp.trigger("laptop_activity_open", this.scope)
                else if (this.isSpecial) mp.trigger("laptop_specialtime_open")
                else mp.trigger("laptop_dutytime_open")
            },
            requestDetail(characterId) {
                if (!this.hasMp()) return
                const id = Number(characterId) || 0
                if (this.isActivity) mp.trigger("laptop_activity_detail", this.scope, id)
                else if (this.isSpecial) mp.trigger("laptop_specialtime_detail", id)
                else mp.trigger("laptop_dutytime_detail", id)
            },
            /** Minuten → "12 Std. 05 Min." */
            duration(min) {
                const n = Math.max(0, Math.floor(Number(min) || 0))
                const h = Math.floor(n / 60)
                const m = String(n % 60).padStart(2, "0")
                return h > 0 ? h + " Std. " + m + " Min." : n + " Min."
            },
            belowMin(min, minHours) {
                const h = minHours === undefined ? this.minHours : Number(minHours) || 0
                return h > 0 && (Number(min) || 0) < h * 60
            },
            dateValue(text) {
                const m = DATE_KEY.exec(text || "")
                return m ? Number(m[3] + m[2] + m[1] + m[4] + m[5]) : 0
            },
            sortBy(key) {
                if (this.sortKey === key) this.sortDesc = !this.sortDesc
                else {
                    this.sortKey = key
                    this.sortDesc = key !== "name"
                }
            },
            arrow(key) {
                return this.sortKey === key ? (this.sortDesc ? " ▼" : " ▲") : ""
            },
            setData(win, json) {
                let d
                try {
                    d = typeof json === "string" ? JSON.parse(json) : json
                } catch (e) {
                    return
                }
                if (!d) return
                if (win === "error") {
                    this.error = String(d.message || "Fehler")
                    this.loaded = true
                    return
                }
                this.error = ""
                if (d.label) this.label = String(d.label) // ORGACT: Beschriftung „Aktivität“ vom Server (SPECIAL: „Special-Duty-Zeiten“)
                if (win === "overview") {
                    this.loaded = true
                    this.overviewLoaded = true
                    this.fractionLabel = d.fractionLabel || d.orgLabel || ""
                    this.isLeader = !!d.isLeader
                    this.minHours = Number(d.minHours) || 0
                    this.weekStart = d.weekStart || ""
                    this.own = d.own || { today: 0, week: 0, lastWeek: 0, month: 0 }
                    this.ownSessions = d.ownSessions || []
                    this.members = d.members || []
                    this.detail = null
                } else if (win === "detail") {
                    this.loaded = true
                    this.detail = { id: d.id, name: d.name || "", totals: d.totals || null, minHours: Number(d.minHours) || 0, sessions: d.sessions || [] }
                }
            }
        }
    }
</script>

<style scoped>
    /* UI-Layoutprüfung 15.12.2026: Maße in vh wie der übrige Laptop (bei 1080p gleich groß wie vorher) – in px wurde das Fenster
       bei kleineren Auflösungen höher als der Tablet-Bildschirm. Linien (1–3px) bleiben in px. */
    .dt_root { text-align: left; color: inherit; }
    .dt_titlebar { display: flex; justify-content: space-between; align-items: center; padding: 0.74vh 1.11vh; font-weight: 600; background: rgba(255, 255, 255, 0.06); border-radius: 0.56vh; }
    .dt_actions { display: flex; gap: 0.56vh; }
    .dt_content { max-height: 46vh; overflow-y: auto; padding: 0.74vh 0.37vh; }
    .dt_hint { font-size: 1.11vh; opacity: 0.7; padding: 0.37vh 0; }
    .dt_warn { color: #e57373; opacity: 1; }
    .dt_subtitle { margin-top: 1.3vh; margin-bottom: 0.37vh; font-weight: 600; opacity: 0.85; }
    .dt_own { display: flex; gap: 0.74vh; margin-bottom: 0.37vh; }
    .dt_tile { flex: 1; padding: 0.74vh 0.93vh; border-radius: 0.56vh; background: rgba(255, 255, 255, 0.05); border-left: 3px solid rgb(79, 108, 130); }
    .dt_tile.dt_below { border-left-color: rgb(189, 89, 89); }
    .dt_tile_label { font-size: 1.11vh; opacity: 0.75; }
    .dt_tile_value { font-size: 1.67vh; font-weight: 600; }
    .dt_table { width: 100%; border-collapse: collapse; font-size: 1.2vh; }
    .dt_table th { text-align: left; font-weight: 600; opacity: 0.8; padding: 0.37vh 0.56vh; border-bottom: 1px solid rgba(255, 255, 255, 0.15); }
    .dt_table td { padding: 0.37vh 0.56vh; border-bottom: 1px solid rgba(255, 255, 255, 0.05); }
    .dt_num { text-align: right !important; white-space: nowrap; }
    .dt_sortable { cursor: pointer; user-select: none; }
    .dt_row { cursor: pointer; }
    .dt_row:hover { background: rgba(255, 255, 255, 0.06); }
    .dt_red { color: rgb(189, 89, 89); font-weight: 600; }
    .dt_muted { opacity: 0.6; }
    .dt_running { color: rgb(113, 189, 122); font-weight: 600; }
    .dt_dot { display: inline-block; width: 0.74vh; height: 0.74vh; border-radius: 50%; margin: 0 0.56vh 0 2px; background: rgba(255, 255, 255, 0.2); }
    .dt_dot_duty { background: rgb(113, 189, 122); }
    .dt_dot_online { background: rgb(79, 108, 130); }
    .dt_input { width: 100%; padding: 0.46vh 0.74vh; margin-bottom: 0.56vh; border-radius: 0.37vh; border: 1px solid rgba(255, 255, 255, 0.2); background: rgba(0, 0, 0, 0.25); color: inherit; }
    .dt_btn { padding: 0.37vh 0.93vh; border-radius: 0.37vh; border: 1px solid rgba(255, 255, 255, 0.25); background: rgba(255, 255, 255, 0.08); color: inherit; cursor: pointer; font-size: 1.2vh; }
</style>
<style scoped src="../../../style/theme/gen/components/window/laptopApps/DUTYTIME.css"></style>
