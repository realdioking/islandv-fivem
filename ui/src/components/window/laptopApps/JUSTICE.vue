<template>
    <div class="fluid-container">
        <div class="support_comp_bg">
            <div id="justice_app">
                <div class="support_comp_content_home">
                    <div class="support_comp_top_bar">
                        <div class="support_comp_title"><img class="support_comp_logo" v-bind:src="path('justice.svg')"> Justiz – Department of Justice</div>
                    </div>
                    <div class="support_comp_sub_bar">
                        <button v-on:click="setTab('lawyers')" :class="['support_comp_nav_item flex-fill', { 'active': tab === 'lawyers' }]">
                            <i class="fas fa-user-tie support_comp_nav_item_i"></i> Anwälte
                        </button>
                        <button v-on:click="setTab('bails')" :class="['support_comp_nav_item flex-fill', { 'active': tab === 'bails' }]">
                            <i class="fas fa-hand-holding-usd support_comp_nav_item_i"></i> Kautionen
                        </button>
                        <button v-if="me.canViewWarrants" v-on:click="setTab('warrants')" :class="['support_comp_nav_item flex-fill', { 'active': tab === 'warrants' }]">
                            <i class="fas fa-search support_comp_nav_item_i"></i> Durchsuchungsbeschlüsse
                        </button>
                        <button v-if="me.canLicense" v-on:click="setTab('licenses')" :class="['support_comp_nav_item flex-fill', { 'active': tab === 'licenses' }]">
                            <i class="fas fa-id-card support_comp_nav_item_i"></i> Zulassungen
                        </button>
                    </div>

                    <!-- Anwälte -->
                    <div v-show="tab === 'lawyers'" class="ju_scroll">
                        <div v-if="license" class="ju_box ju_box_own">
                            <div class="ju_box_title"><i class="fas fa-balance-scale"></i> Deine Anwaltszulassung {{ license.number }}</div>
                            <div class="ju_meta">Gültig {{ license.expiresAt ? 'bis ' + license.expiresAt : 'unbefristet' }} · erteilt von {{ license.issuedBy }} am {{ license.issuedAt }}</div>
                            <!-- 15.12.2026 Betreiberentscheidung: Knopf „Anwaltsausweis zeigen“ entfernt – die Zulassung steht mit Gültigkeit
                                 unter „Lizenzen“ (X-Menü „Lizenzen zeigen“, Licenses.vue) wie ein Führerschein -->
                            <div class="ju_meta"><i class="fas fa-id-card"></i> Vorzeigen über das X-Menü „Lizenzen zeigen“ (Eintrag „Anwalt“ mit Gültigkeit).</div>
                            <div class="ju_sub">Mandanten</div>
                            <div v-if="!clients.length" class="ju_empty">Keine laufenden Mandate.</div>
                            <div v-for="m in clients" :key="'c' + m.id" class="ju_row">
                                <div class="ju_row_main">
                                    <div class="ju_title">{{ m.clientName }}</div>
                                    <div class="ju_meta">Mandat #{{ m.id }} · seit {{ m.createdAt }} · bis {{ m.expiresAt }}</div>
                                </div>
                                <button class="support_emergency_btn_blue ju_btn" @click="act('clientFile', m.clientId)"><i class="fas fa-folder-open"></i> Akte</button>
                                <button class="support_emergency_btn_red ju_btn" @click="confirmThen('endMandate', m.id)">{{ confirmKey === 'endMandate' + m.id ? 'Wirklich beenden?' : 'Beenden' }}</button>
                            </div>
                            <div class="ju_toolbar">
                                <input v-model="onlineSearch" class="support_search_input ju_input" maxlength="64" placeholder="Mandant anfragen: Name (online, mind. 3 Zeichen) …" @keyup.enter="act('searchOnline', onlineSearch.trim())">
                                <button class="support_emergency_btn_blue ju_btn" @click="act('searchOnline', onlineSearch.trim())"><i class="fas fa-search"></i></button>
                            </div>
                            <div v-for="s in onlineResults" :key="'o' + s.id" class="ju_row ju_row_small">
                                <div class="ju_row_main">{{ s.name }}</div>
                                <button class="support_emergency_btn_green ju_btn" @click="requestMandate(s.id)">Mandat anfragen</button>
                            </div>
                            <div v-if="clientFileData" class="ju_box ju_file">
                                <div class="ju_box_title">Akte {{ clientFileData.name }} <button class="support_emergency_btn_blue ju_btn ju_right" @click="clientFileData = null">Schließen</button></div>
                                <div class="ju_meta">Offene Haftzeit: {{ clientFileData.crimeTime }} HE · Bußgelder: {{ $money(clientFileData.crimePay) }} $<span v-if="clientFileData.reviewTime || clientFileData.reviewPay"> · in Klärung (zählt nicht): {{ clientFileData.reviewTime || 0 }} HE, {{ $money(clientFileData.reviewPay || 0) }} $</span></div>
                                <div v-if="clientFileData.bail" class="ju_warn">Offene Kaution #{{ clientFileData.bail.id }}: {{ $money(clientFileData.bail.amount) }} $ – {{ clientFileData.bail.reason }}</div>
                                <div v-for="w in clientFileData.warrants" :key="'w' + w.id" class="ju_warn">Aktiver Haftbefehl #{{ w.id }} ({{ w.crimes.join(', ') }}) – bis {{ w.expiresAt }}</div>
                                <div class="ju_sub">Straftaten</div>
                                <div v-if="!clientFileData.crimes.length" class="ju_empty">Keine offenen Straftaten.</div>
                                <div v-for="(x, i) in clientFileData.crimes" :key="'x' + i" class="ju_line">{{ x.date }} · <template v-if="x.caseTitle">[{{ x.caseTitle }}{{ x.review ? " – in Klärung" : "" }}] </template>{{ x.reason }} – {{ x.name }} ({{ x.he }} HE, {{ $money(x.price) }} $)</div>
                                <div class="ju_sub">Lizenzen</div>
                                <div class="ju_chips">
                                    <span v-for="(l, i) in clientFileData.licenses" :key="'l' + i" :class="['ju_chip', l.has ? 'ju_chip_ok' : '', l.ban ? 'ju_chip_ban' : '']">{{ l.name }}{{ l.ban ? ' (Sperre bis ' + l.ban + ')' : '' }}{{ l.has && l.until ? ' (' + l.until + ')' : '' }}</span><!-- 14.12.2026: until = Gültigkeit der Anwaltszulassung -->
                                </div>
                            </div>
                        </div>

                        <div v-if="myLawyers.length" class="ju_box">
                            <div class="ju_box_title"><i class="fas fa-handshake"></i> Deine Anwälte</div>
                            <div v-for="m in myLawyers" :key="'m' + m.id" class="ju_row">
                                <div class="ju_row_main">
                                    <div class="ju_title">{{ m.lawyerName }}</div>
                                    <div class="ju_meta">Mandat #{{ m.id }} · darf deine Akte bis {{ m.expiresAt }} einsehen</div>
                                </div>
                                <button class="support_emergency_btn_red ju_btn" @click="confirmThen('endMandate', m.id)">{{ confirmKey === 'endMandate' + m.id ? 'Wirklich beenden?' : 'Mandat beenden' }}</button>
                            </div>
                        </div>

                        <div class="ju_box">
                            <div class="ju_box_title"><i class="fas fa-list"></i> Zugelassene Anwälte ({{ lawyers.length }})</div>
                            <div v-if="!lawyers.length" class="ju_empty">Derzeit ist niemand als Anwalt zugelassen.</div>
                            <div v-for="l in lawyers" :key="'a' + l.licenseId" class="ju_row ju_row_small">
                                <span :class="['ju_dot', l.online ? 'ju_dot_on' : '']" :title="l.online ? 'online' : 'offline'"></span>
                                <div class="ju_row_main">
                                    <div class="ju_title">{{ l.name }} <small>· {{ l.number }}</small></div>
                                    <div class="ju_meta">{{ l.expiresAt ? 'zugelassen bis ' + l.expiresAt : 'unbefristet zugelassen' }}</div>
                                </div>
                                <span v-if="l.phone > 0"><phone-link :number="l.phone" /></span>
                            </div>
                        </div>
                    </div>

                    <!-- Kautionen -->
                    <div v-show="tab === 'bails'" class="ju_scroll">
                        <div class="ju_info"><i class="fas fa-info-circle"></i> Jeder kann eine offene Kaution bezahlen (Bar oder Karte). Häftlinge zahlen ihre eigene Kaution mit <b>/kaution</b>. Danach wird die Person sofort entlassen, die Resthaft verfällt.</div>
                        <div v-if="!bails.open.length" class="ju_empty">Keine offenen Kautionen.</div>
                        <div v-for="b in bails.open" :key="'b' + b.id" class="ju_row">
                            <div class="ju_row_main">
                                <div class="ju_title">{{ b.prisonerName }} <small>· Kaution #{{ b.id }}</small></div>
                                <div class="ju_meta">{{ b.reason }} · festgesetzt von {{ b.setBy }} am {{ b.createdAt }} · Resthaft {{ b.remainingMinutes }} Min.</div>
                            </div>
                            <span class="ju_price">{{ $money(b.amount) }} $</span>
                            <button class="support_emergency_btn_green ju_btn" @click="act('payBail', b.id)">Bezahlen</button>
                            <button v-if="me.canSetBail" class="support_emergency_btn_red ju_btn" @click="confirmThen('cancelBail', b.id)">{{ confirmKey === 'cancelBail' + b.id ? 'Wirklich aufheben?' : 'Aufheben' }}</button>
                        </div>

                        <div v-if="me.canSetBail" class="ju_box">
                            <div class="ju_box_title"><i class="fas fa-gavel"></i> Kaution festsetzen</div>
                            <div class="ju_toolbar">
                                <select v-model="bailForm.prisonerId" class="ju_select">
                                    <option :value="0" disabled>Häftling wählen …</option>
                                    <option v-for="x in prisoners" :key="'p' + x.id" :value="x.id">{{ x.name }} – Resthaft {{ x.remainingMinutes }} Min.{{ x.online ? '' : ' (offline)' }}</option>
                                </select>
                                <button class="support_emergency_btn_blue ju_btn" title="Häftlinge neu laden" @click="act('prisoners')"><i class="fas fa-sync"></i></button>
                                <input v-model="bailForm.amount" class="support_search_input ju_input ju_input_small" type="number" min="1" :max="limits.bailMax" step="1" placeholder="Betrag $">
                            </div>
                            <input v-model="bailForm.reason" class="support_search_input ju_input ju_full" :maxlength="limits.bailReasonMax" placeholder="Grund (Pflicht)">
                            <div class="ju_meta">Höchstens {{ $money(limits.bailMax) }} $ · nur ab {{ limits.bailMinRemaining }} Min. Resthaft · eine offene Kaution je Häftling</div>
                            <div v-if="formError" class="ju_error">{{ formError }}</div>
                            <button class="support_emergency_btn_green ju_btn ju_submit" @click="submitBail">Kaution festsetzen</button>
                        </div>

                        <div v-if="bails.history.length" class="ju_box">
                            <div class="ju_box_title"><i class="fas fa-history"></i> Zuletzt erledigt</div>
                            <div v-for="b in bails.history" :key="'h' + b.id" class="ju_line">
                                #{{ b.id }} {{ b.prisonerName }} · {{ $money(b.amount) }} $ · {{ bailStatus(b) }} · {{ b.closedAt }}
                            </div>
                        </div>
                    </div>

                    <!-- Durchsuchungsbeschlüsse -->
                    <div v-show="tab === 'warrants'" class="ju_scroll">
                        <div class="ju_info"><i class="fas fa-info-circle"></i> Genehmigte Beschlüsse gelten {{ limits.searchMinutes }} Min. SAPD/FIB im Dienst dürfen damit das Haus bzw. die Lagerhalle auch abgeschlossen betreten und das Hauslager öffnen; am Fahrzeug öffnet <b>/beschluss</b> Schloss und Kofferraum. Jede Entnahme wird protokolliert, der Eigentümer bekommt eine Mail.</div>
                        <div v-if="me.canRequest" class="ju_box">
                            <div class="ju_box_title"><i class="fas fa-file-signature"></i> Beschluss beantragen</div>
                            <div class="ju_toolbar">
                                <select v-model="warrantForm.kind" class="ju_select ju_select_small">
                                    <option value="house">Haus</option>
                                    <option value="vehicle">Fahrzeug</option>
                                    <option value="storage">Lagerhalle</option>
                                </select>
                                <input v-model="warrantForm.target" class="support_search_input ju_input" maxlength="12" :placeholder="warrantForm.kind === 'vehicle' ? 'Kennzeichen' : (warrantForm.kind === 'house' ? 'Haus-Nr.' : 'Lagerhallen-Nr.')">
                            </div>
                            <textarea v-model="warrantForm.reason" class="ju_textarea" :maxlength="limits.searchReasonMax" placeholder="Begründung (Pflicht)"></textarea>
                            <div v-if="formError" class="ju_error">{{ formError }}</div>
                            <button class="support_emergency_btn_green ju_btn ju_submit" @click="submitWarrant">Antrag stellen</button>
                        </div>
                        <div v-if="!warrants.length" class="ju_empty">Keine Beschlüsse.</div>
                        <div v-for="w in warrants" :key="'s' + w.id" :class="['ju_row ju_row_col', 'ju_state_' + w.state]">
                            <div class="ju_row_head">
                                <span class="ju_badge">{{ stateText(w.state) }}</span>
                                <div class="ju_row_main">
                                    <div class="ju_title">#{{ w.id }} {{ w.target }}</div>
                                    <div class="ju_meta">beantragt von {{ w.requestedBy }} am {{ w.requestedAt }}<span v-if="w.decidedBy"> · {{ w.state === 'rejected' ? 'abgelehnt' : 'genehmigt' }} von {{ w.decidedBy }} am {{ w.decidedAt }}</span><span v-if="w.validUntil"> · gültig bis {{ w.validUntil }}</span></div>
                                </div>
                                <button class="support_emergency_btn_blue ju_btn" @click="toggleLog(w.id)"><i class="fas fa-clipboard-list"></i> Protokoll</button>
                            </div>
                            <div class="ju_text">{{ w.reason }}</div>
                            <div v-if="w.note" class="ju_meta">Vermerk DOJ: {{ w.note }}</div>
                            <div v-if="me.canApprove && w.state === 'pending'" class="ju_toolbar">
                                <input v-model="decisionNote[w.id]" class="support_search_input ju_input" :maxlength="limits.noteMax" placeholder="Vermerk (bei Ablehnung Pflicht)">
                                <button class="support_emergency_btn_green ju_btn" @click="decide(w.id, true)">Genehmigen</button>
                                <button class="support_emergency_btn_red ju_btn" @click="decide(w.id, false)">Ablehnen</button>
                            </div>
                            <div v-if="logOpen === w.id" class="ju_log">
                                <div v-if="!logEntries.length" class="ju_empty">Noch keine Einträge.</div>
                                <div v-for="(e, i) in logEntries" :key="'e' + i" class="ju_line">{{ e.at }} · {{ e.by }} · {{ actionText(e) }}</div>
                            </div>
                        </div>
                    </div>

                    <!-- Zulassungen (DOJ) -->
                    <div v-show="tab === 'licenses'" class="ju_scroll">
                        <div class="ju_box">
                            <div class="ju_box_title"><i class="fas fa-user-plus"></i> Zulassung erteilen</div>
                            <div class="ju_toolbar">
                                <input v-model="personSearch" class="support_search_input ju_input" maxlength="64" placeholder="Name (mind. 3 Zeichen) …" @keyup.enter="act('searchPerson', personSearch.trim())">
                                <button class="support_emergency_btn_blue ju_btn" @click="act('searchPerson', personSearch.trim())"><i class="fas fa-search"></i></button>
                                <input v-model="licenseDays" class="support_search_input ju_input ju_input_small" type="number" min="0" :max="limits.lawyerMaxDays" step="1" title="0 = unbefristet">
                                <span class="ju_meta">Tage (0 = unbefristet, max. {{ limits.lawyerMaxDays }})</span>
                            </div>
                            <div v-for="s in personResults" :key="'r' + s.id" class="ju_row ju_row_small">
                                <div class="ju_row_main">{{ s.name }}</div>
                                <button class="support_emergency_btn_green ju_btn" @click="grant(s.id)">Zulassen</button>
                            </div>
                        </div>
                        <div v-if="!licenses.length" class="ju_empty">Noch keine Zulassungen.</div>
                        <div v-for="l in licenses" :key="'z' + l.id" :class="['ju_row', { 'ju_inactive': !l.active }]">
                            <div class="ju_row_main">
                                <div class="ju_title">{{ l.name }} <small>· {{ l.number }}</small></div>
                                <div class="ju_meta">erteilt von {{ l.issuedBy }} am {{ l.issuedAt }} · {{ l.expiresAt ? 'bis ' + l.expiresAt : 'unbefristet' }}<span v-if="l.revokedAt"> · entzogen am {{ l.revokedAt }} von {{ l.revokedBy }}</span><span v-else-if="!l.active"> · abgelaufen</span></div>
                            </div>
                            <template v-if="l.active">
                                <input v-model="revokeReason[l.id]" class="support_search_input ju_input ju_input_mid" :maxlength="limits.revokeReasonMax" placeholder="Grund">
                                <button class="support_emergency_btn_red ju_btn" @click="confirmThen('revokeLicense', l.id)">{{ confirmKey === 'revokeLicense' + l.id ? 'Wirklich entziehen?' : 'Entziehen' }}</button>
                            </template>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
    import { laptopIcon } from "./laptop-icon.js" // ICONS-v2 15.12.2026: neue Tablet-Symbole (icons/v2/laptop)
    import Windows from "../../windows.js"

    /**
     * Justiz (13.12.2026, server/justice/*): Anwälte, Kautionen, Durchsuchungsbeschlüsse, Zulassungen.
     * Die Oberfläche prüft Eingaben nur zur Anzeige; Rechte, Grenzen und Geldflüsse prüft der Server.
     */
    export default Windows.register({
        name: 'JUSTICE',
        props: {
            data: String
        },
        data() {
            return {
                tab: 'lawyers',
                me: { canSetBail: false, canLicense: false, canApprove: false, canRequest: false, canViewWarrants: false },
                license: null,
                lawyers: [],
                myLawyers: [],
                clients: [],
                limits: { bailMax: 0, bailMinRemaining: 0, bailReasonMax: 500, lawyerMaxDays: 90, mandateDays: 7, searchMinutes: 120, searchReasonMin: 10, searchReasonMax: 1000, noteMax: 500, revokeReasonMax: 255 },
                bails: { open: [], history: [] },
                prisoners: [],
                warrants: [],
                licenses: [],
                personResults: [],
                onlineResults: [],
                personSearch: '',
                onlineSearch: '',
                licenseDays: 0,
                clientFileData: null,
                bailForm: { prisonerId: 0, amount: '', reason: '' },
                warrantForm: { kind: 'house', target: '', reason: '' },
                decisionNote: {},
                revokeReason: {},
                logOpen: 0,
                logEntries: [],
                formError: '',
                confirmKey: '',
            }
        },
        methods: {
            path: function (img) {
                return laptopIcon(img)
            },
            /** Aktionen aus der Vorlage (jeder Eventname ausgeschrieben – die Abdeckungsprüfung liest die Namen statisch) */
            act: function (action, arg) {
                if (action === 'clientFile') mp.trigger('laptop_justice_clientFile', arg)
                else if (action === 'searchOnline') mp.trigger('laptop_justice_searchOnline', arg)
                else if (action === 'payBail') mp.trigger('laptop_justice_payBail', arg)
                else if (action === 'prisoners') mp.trigger('laptop_justice_prisoners')
                else if (action === 'searchPerson') mp.trigger('laptop_justice_searchPerson', arg)
            },
            setTab: function (tab) {
                this.tab = tab
                this.formError = ''
                if (tab === 'bails') {
                    mp.trigger('laptop_justice_bails')
                    if (this.me.canSetBail) mp.trigger('laptop_justice_prisoners')
                } else if (tab === 'warrants') mp.trigger('laptop_justice_warrants')
                else if (tab === 'licenses') mp.trigger('laptop_justice_licenses')
                else mp.trigger('laptop_justice_open')
            },
            setData: function (win, val) {
                let d
                try {
                    d = JSON.parse(val)
                } catch (e) {
                    return
                }
                if (win === 'base') {
                    this.me = d.me
                    this.license = d.license
                    this.lawyers = d.lawyers
                    this.myLawyers = d.myLawyers
                    this.clients = d.clients
                    this.limits = d.limits
                } else if (win === 'bails') this.bails = d
                else if (win === 'prisoners') this.prisoners = d
                else if (win === 'warrants') this.warrants = d
                else if (win === 'licenses') this.licenses = d
                else if (win === 'searchPerson') this.personResults = d
                else if (win === 'searchOnline') this.onlineResults = d
                else if (win === 'clientFile') this.clientFileData = d
                else if (win === 'warrantLog' && d.id === this.logOpen) this.logEntries = d.entries
            },
            /** zweiter Klick innerhalb von 4 s bestätigt (NUI hat keine Browser-Dialoge) */
            confirmThen: function (action, id) {
                const k = action + id
                if (this.confirmKey !== k) {
                    this.confirmKey = k
                    setTimeout(() => { if (this.confirmKey === k) this.confirmKey = '' }, 4000)
                    return
                }
                this.confirmKey = ''
                if (action === 'revokeLicense') mp.trigger('laptop_justice_revokeLicense', id, String(this.revokeReason[id] || '').trim())
                else if (action === 'cancelBail') mp.trigger('laptop_justice_cancelBail', id)
                else if (action === 'endMandate') mp.trigger('laptop_justice_endMandate', id)
            },
            requestMandate: function (id) {
                mp.trigger('laptop_justice_requestMandate', id)
                this.onlineResults = []
            },
            submitBail: function () {
                const amount = Number(this.bailForm.amount)
                const reason = this.bailForm.reason.trim()
                this.formError = ''
                if (!this.bailForm.prisonerId) this.formError = 'Bitte einen Häftling wählen.'
                else if (!Number.isFinite(amount) || amount < 1 || amount > this.limits.bailMax) this.formError = 'Ungültiger Betrag.'
                else if (reason.length < 3) this.formError = 'Bitte einen Grund angeben.'
                if (this.formError) return
                mp.trigger('laptop_justice_setBail', this.bailForm.prisonerId, Math.round(amount), reason)
                this.bailForm = { prisonerId: 0, amount: '', reason: '' }
            },
            submitWarrant: function () {
                const target = this.warrantForm.target.trim()
                const reason = this.warrantForm.reason.trim()
                this.formError = ''
                if (!target) this.formError = 'Bitte ein Ziel angeben.'
                else if (reason.length < this.limits.searchReasonMin) this.formError = 'Die Begründung ist zu kurz (mind. ' + this.limits.searchReasonMin + ' Zeichen).'
                if (this.formError) return
                mp.trigger('laptop_justice_requestWarrant', this.warrantForm.kind, target, reason)
                this.warrantForm = { kind: this.warrantForm.kind, target: '', reason: '' }
            },
            decide: function (id, approve) {
                mp.trigger('laptop_justice_decideWarrant', id, approve, String(this.decisionNote[id] || '').trim())
            },
            grant: function (id) {
                const days = Math.max(0, Math.round(Number(this.licenseDays) || 0))
                mp.trigger('laptop_justice_grantLicense', id, days)
                this.personResults = []
            },
            toggleLog: function (id) {
                if (this.logOpen === id) {
                    this.logOpen = 0
                    return
                }
                this.logOpen = id
                this.logEntries = []
                mp.trigger('laptop_justice_warrantLog', id)
            },
            stateText: function (state) {
                return { pending: 'offen', approved: 'gültig', rejected: 'abgelehnt', expired: 'abgelaufen', lapsed: 'verfallen' }[state] || state
            },
            bailStatus: function (b) {
                if (b.status === 'paid') return 'bezahlt von ' + (b.paidBy || '?')
                if (b.status === 'cancelled') return 'aufgehoben von ' + (b.closedBy || '?')
                if (b.status === 'void') return 'verfallen (entlassen)'
                return b.status
            },
            actionText: function (e) {
                if (e.action === 'enter') return 'betreten (' + e.source + ')'
                if (e.action === 'open') return 'geöffnet (' + e.source + ')'
                if (e.action === 'seize') return e.amount + 'x ' + e.item + ' entnommen (' + e.source + ')'
                return e.action
            },
        },
        mounted: function () {
            mp.trigger('laptop_justice_open')
        }
    })
</script>

<style scoped>
/* Höhe fest wie der Tablet-Bildschirm (66 vh) abzüglich Kopf-, Reiterleiste und Dock */
.ju_scroll { height: 51vh; overflow-y: auto; overflow-x: hidden; padding: 0.8vh 1.5vh 1vh; color: rgba(255,255,255,0.85); font-size: 1.15vh; }
.ju_box { background: rgba(38, 40, 47, 0.85); border-radius: 0.5vh; padding: 1vh 1.2vh; margin-bottom: 1vh; border-top: 0.3vh solid rgba(79, 108, 130, 0.7); }
.ju_box_own { border-top-color: rgba(79, 130, 111, 1); }
.ju_box_title { font-weight: bold; font-size: 1.3vh; margin-bottom: 0.6vh; display: flex; align-items: center; gap: 0.6vh; }
.ju_sub { margin: 1vh 0 0.4vh; font-weight: bold; opacity: 0.8; }
.ju_toolbar { display: flex; align-items: center; gap: 0.8vh; margin: 0.6vh 0; flex-wrap: wrap; }
.ju_input { height: 2.8vh; font-size: 1.15vh; margin: 0; flex: 1; min-width: 12vh; }
.ju_input_small { max-width: 12vh; flex: 0 0 12vh; }
.ju_input_mid { max-width: 22vh; }
.ju_full { width: 100%; margin: 0.4vh 0; }
.ju_select { background: rgba(38, 40, 47, 1); color: rgba(255,255,255,0.85); border: 1px solid rgba(79, 108, 130, 0.7); border-radius: 0.3vh; padding: 0.3vh 0.6vh; font-size: 1.15vh; height: 2.8vh; flex: 1; }
.ju_select_small { flex: 0 0 14vh; }
.ju_textarea { width: 100%; height: 7vh; resize: none; background: rgba(26, 27, 31, 1); color: rgba(255,255,255,0.9); border: 1px solid rgba(79, 108, 130, 0.7); border-radius: 0.3vh; padding: 0.5vh 0.8vh; font-size: 1.15vh; }
.ju_btn { padding: 0.4vh 1vh; font-size: 1.1vh; white-space: nowrap; }
.ju_right { margin-left: auto; }
.ju_submit { margin-top: 0.6vh; padding: 0.6vh 2vh; }
.ju_row { display: flex; align-items: center; gap: 1vh; padding: 0.8vh 1vh; margin-bottom: 0.6vh; background: rgba(38, 40, 47, 0.85); border-radius: 0.4vh; }
.ju_row_small { padding: 0.5vh 1vh; margin-bottom: 0.4vh; }
.ju_row_col { flex-direction: column; align-items: stretch; }
.ju_row_head { display: flex; align-items: center; gap: 1vh; }
.ju_row_main { flex: 1; min-width: 0; }
.ju_title { font-weight: bold; word-break: break-word; }
.ju_title small { font-weight: normal; opacity: 0.7; }
.ju_meta { opacity: 0.6; font-size: 1vh; }
.ju_text { white-space: pre-wrap; word-break: break-word; opacity: 0.85; }
.ju_line { padding: 0.25vh 0; border-bottom: 1px solid rgba(255,255,255,0.05); }
.ju_empty { color: rgba(255,255,255,0.5); padding: 1.5vh; text-align: center; background: rgba(0, 0, 0, 0.25); border-radius: 0.3vh; border: 0.1vh dashed rgba(255,255,255,0.15); margin-bottom: 0.6vh; }
.ju_info { background: rgba(0, 0, 0, 0.25); border-radius: 0.4vh; padding: 0.8vh 1.2vh; margin-bottom: 1vh; font-size: 1.1vh; opacity: 0.85; }
.ju_warn { color: rgba(254, 198, 39, 1); margin: 0.3vh 0; }
.ju_error { color: rgba(189, 113, 113, 1); margin-top: 0.6vh; }
.ju_price { font-weight: bold; color: rgba(113, 189, 122, 1); white-space: nowrap; }
.ju_badge { font-size: 0.95vh; padding: 0.15vh 0.8vh; border-radius: 1vh; background: rgba(79, 108, 130, 0.6); color: rgba(162, 193, 216, 1); white-space: nowrap; }
.ju_state_approved .ju_badge { background: rgba(79, 130, 111, 0.5); color: rgba(140, 197, 176, 1); }
.ju_state_rejected .ju_badge { background: rgba(130, 79, 79, 0.5); color: rgba(189, 113, 113, 1); }
.ju_state_expired, .ju_state_lapsed, .ju_inactive { opacity: 0.6; }
.ju_log { margin-top: 0.6vh; background: rgba(0, 0, 0, 0.25); border-radius: 0.3vh; padding: 0.6vh 1vh; max-height: 14vh; overflow-y: auto; }
.ju_chips { display: flex; flex-wrap: wrap; gap: 0.5vh; }
.ju_chip { font-size: 1vh; padding: 0.15vh 0.8vh; border-radius: 1vh; background: rgba(26, 27, 31, 1); opacity: 0.6; }
.ju_chip_ok { background: rgba(79, 130, 111, 0.5); color: rgba(140, 197, 176, 1); opacity: 1; }
.ju_chip_ban { background: rgba(130, 79, 79, 0.5); color: rgba(189, 113, 113, 1); opacity: 1; }
.ju_dot { width: 0.9vh; height: 0.9vh; border-radius: 50%; background: rgba(255,255,255,0.2); flex: 0 0 auto; }
.ju_dot_on { background: rgba(113, 189, 122, 1); }
.ju_file { margin-top: 1vh; border-top-color: rgba(130, 112, 79, 1); }
.support_comp_nav_item.active { background: rgba(80, 199, 50, 0.2) !important; color: #71bd7a; }
</style>
<style scoped src="../../../style/theme/gen/components/window/laptopApps/JUSTICE.css"></style>
<style scoped src="../../../style/laptop_support.css"></style>
<style scoped src="../../../style/theme/gen/laptop_support.css"></style>
<style scoped src="../../../style/scrollbar_laptop.css"></style>
