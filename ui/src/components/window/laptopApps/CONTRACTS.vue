<template>
    <div class="fluid-container">
        <div class="support_comp_bg">
            <div id="contracts_app">
                <div class="support_comp_content_home">
                    <div class="support_comp_top_bar">
                        <div class="support_comp_title"><img class="support_comp_logo" v-bind:src="path('contracts.svg')"> Auftragsbrett <small class="ct_alias" v-if="info.alias">· du bist „{{ info.alias }}“</small></div>
                    </div>
                    <div class="support_comp_sub_bar">
                        <button v-on:click="show('board')" :class="['support_comp_nav_item flex-fill', { 'active': tab === 'board' }]">
                            <i class="fas fa-clipboard-list support_comp_nav_item_i"></i> Aufträge ({{ board.length }})
                        </button>
                        <button v-on:click="show('posted')" :class="['support_comp_nav_item flex-fill', { 'active': tab === 'posted' }]">
                            <i class="fas fa-user-secret support_comp_nav_item_i"></i> Meine Aufträge ({{ openPosted }}/{{ info.maxOpen }})
                        </button>
                        <button v-on:click="show('taken')" :class="['support_comp_nav_item flex-fill', { 'active': tab === 'taken' }]">
                            <i class="fas fa-handshake support_comp_nav_item_i"></i> Angenommen ({{ activeTaken }}/{{ info.maxAccepted }})
                        </button>
                        <button v-on:click="show('create')" :class="['support_comp_nav_item flex-fill', { 'active': tab === 'create' }]">
                            <i class="fas fa-plus-circle support_comp_nav_item_i"></i> Auftrag einstellen
                        </button>
                    </div>

                    <!-- Detailansicht -->
                    <div v-if="tab === 'detail' && detail" class="ct_tab">
                        <div class="ct_scroll">
                            <div class="ct_toolbar">
                                <button class="support_emergency_btn_blue ct_btn" @click="back"><i class="fas fa-arrow-left"></i> Zurück</button>
                                <button class="support_emergency_btn_blue ct_btn" title="Aktualisieren" @click="openDetail(detail.id)"><i class="fas fa-sync"></i></button>
                            </div>
                            <div class="ct_card ct_detail">
                                <div class="ct_card_head">
                                    <span class="ct_status" :class="'ct_status_' + detail.status">{{ detail.statusLabel }}</span>
                                    <span class="ct_reward">{{ $money(detail.reward) }} $</span>
                                </div>
                                <div class="ct_title">#{{ detail.id }} {{ detail.title }}</div>
                                <div class="ct_text">{{ detail.description }}</div>
                                <div class="ct_meta">
                                    <span><i class="fas fa-user-secret"></i> {{ detail.poster }}</span>
                                    <span><i class="fas fa-users"></i> {{ detail.activeTakers }}/{{ detail.maxTakers }} Auftragnehmer</span>
                                    <span><i class="fas fa-percent"></i> Gebühr {{ detail.feePercent }} % ({{ $money(detail.fee) }} $) · je Auftragnehmer ca. {{ $money(detail.netEach) }} $</span>
                                    <span><i class="fas fa-clock"></i> bis {{ detail.expiresAt }}</span>
                                </div>
                                <div v-if="detail.closeReason" class="ct_meta">Vermerk: {{ detail.closeReason }}</div>
                                <div v-if="detail.takers.length" class="ct_takers">
                                    <span v-for="(t, i) in detail.takers" :key="i" class="ct_taker" :class="'ct_taker_' + t.status">
                                        {{ t.alias }}{{ t.me ? ' (du)' : '' }} · {{ takerStatus(t.status) }}<template v-if="t.payout"> · {{ $money(t.payout) }} $</template>
                                    </span>
                                </div>
                                <div class="ct_actions">
                                    <template v-if="detail.role === 'none' && detail.status === 'open'">
                                        <button class="support_emergency_btn_green ct_btn" @click="act('accept', detail.id)"><i class="fas fa-handshake"></i> Annehmen</button>
                                    </template>
                                    <template v-if="detail.role === 'taker' && detail.myStatus === 'withdrawn' && detail.status === 'open'">
                                        <button class="support_emergency_btn_green ct_btn" @click="act('accept', detail.id)"><i class="fas fa-handshake"></i> Erneut annehmen</button>
                                    </template>
                                    <template v-if="detail.role === 'taker' && detail.myStatus === 'active' && detail.status === 'open'">
                                        <button class="support_emergency_btn_red ct_btn" @click="confirmAct('withdraw', detail.id)">{{ confirmKey === 'withdraw' + detail.id ? 'Wirklich zurückgeben?' : 'Auftrag zurückgeben' }}</button>
                                    </template>
                                    <template v-if="detail.role === 'poster' && (detail.status === 'open' || detail.status === 'disputed') && detail.activeTakers > 0">
                                        <button class="support_emergency_btn_green ct_btn" @click="confirmAct('confirm', detail.id)">{{ confirmKey === 'confirm' + detail.id ? 'Wirklich auszahlen?' : 'Erledigt – Belohnung auszahlen' }}</button>
                                    </template>
                                    <template v-if="detail.role === 'poster' && detail.status === 'open' && detail.activeTakers === 0">
                                        <button class="support_emergency_btn_red ct_btn" @click="confirmAct('cancel', detail.id)">{{ confirmKey === 'cancel' + detail.id ? 'Wirklich zurückziehen?' : 'Zurückziehen (Erstattung)' }}</button>
                                    </template>
                                    <template v-if="(detail.role === 'poster' || (detail.role === 'taker' && detail.myStatus === 'active')) && detail.status === 'open' && detail.activeTakers > 0">
                                        <button class="support_emergency_btn_red ct_btn" @click="confirmAct('dispute', detail.id)">{{ confirmKey === 'dispute' + detail.id ? 'Wirklich Streitfall melden?' : 'Streitfall melden' }}</button>
                                    </template>
                                    <button v-if="detail.role !== 'poster'" class="support_emergency_btn_red ct_btn" @click="reportOpen = !reportOpen"><i class="fas fa-flag"></i> Melden</button>
                                </div>
                                <div v-if="reportOpen" class="ct_report">
                                    <input v-model="reportReason" class="support_search_input ct_input" :maxlength="info.text.reasonMax" placeholder="Grund der Meldung an das Team (Pflicht)" @keyup.enter="report">
                                    <button class="support_emergency_btn_red ct_btn" @click="report">Senden</button>
                                </div>
                            </div>
                            <div v-if="detail.role !== 'none'" class="ct_chat">
                                <div class="ct_chat_head"><i class="fas fa-comments"></i> Anonyme Nachrichten</div>
                                <div v-if="!detail.messages.length" class="ct_empty">Noch keine Nachrichten.</div>
                                <div v-for="m in detail.messages" :key="m.id" class="ct_msg" :class="{ ct_msg_own: m.own }">
                                    <div class="ct_msg_head">{{ m.author }}{{ m.poster ? ' (Auftraggeber)' : '' }} · {{ m.at }}</div>
                                    <div class="ct_msg_text">{{ m.text }}</div>
                                </div>
                                <div v-if="detail.status === 'open' || detail.status === 'disputed'" class="ct_chat_input">
                                    <input v-model="message" class="support_search_input ct_input" :maxlength="info.text.messageMax" placeholder="Nachricht …" @keyup.enter="send">
                                    <button class="support_emergency_btn_blue ct_btn" @click="send"><i class="fas fa-paper-plane"></i></button>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Offene Aufträge -->
                    <div v-show="tab === 'board'" class="ct_tab">
                        <div class="ct_toolbar">
                            <span class="ct_hint">Anonym: andere sehen nur dein Pseudonym. Belohnungen liegen treuhänderisch beim Brett.</span>
                            <button class="support_emergency_btn_blue ct_btn" title="Aktualisieren" @click="load"><i class="fas fa-sync"></i></button>
                        </div>
                        <div class="ct_scroll">
                            <div v-if="!board.length" class="ct_empty">Gerade gibt es keine offenen Aufträge.</div>
                            <div class="ct_grid">
                                <div v-for="k in board" :key="k.id" class="ct_card ct_click" @click="openDetail(k.id)">
                                    <div class="ct_card_head">
                                        <span class="ct_slots">{{ k.takers }}/{{ k.maxTakers }} vergeben</span>
                                        <span class="ct_reward">{{ $money(k.reward) }} $</span>
                                    </div>
                                    <div class="ct_title">{{ k.title }}</div>
                                    <div class="ct_text ct_text_short">{{ k.description }}</div>
                                    <div class="ct_meta">
                                        <span><i class="fas fa-user-secret"></i> {{ k.poster }}</span>
                                        <span>ca. {{ $money(k.netEach) }} $ je Auftragnehmer</span>
                                        <span>bis {{ k.expiresAt }}</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Eigene / angenommene Aufträge -->
                    <div v-show="tab === 'posted' || tab === 'taken'" class="ct_tab">
                        <div class="ct_scroll">
                            <div v-if="!ownList.length" class="ct_empty">{{ tab === 'posted' ? 'Du hast keine Aufträge eingestellt.' : 'Du hast keine Aufträge angenommen.' }}</div>
                            <div v-for="k in ownList" :key="tab + k.id" class="ct_row ct_click" :class="{ ct_inactive: k.status !== 'open' && k.status !== 'disputed' }" @click="openDetail(k.id)">
                                <span class="ct_status" :class="'ct_status_' + k.status">{{ k.statusLabel }}</span>
                                <div class="ct_row_main">
                                    <div class="ct_title">#{{ k.id }} {{ k.title }} <small>· {{ $money(k.reward) }} $</small></div>
                                    <div class="ct_meta">
                                        <span>{{ k.takers }}/{{ k.maxTakers }} Auftragnehmer</span>
                                        <span>bis {{ k.expiresAt }}</span>
                                        <span v-if="k.role === 'taker'">dein Stand: {{ takerStatus(k.myStatus) }}<template v-if="k.payout"> · {{ $money(k.payout) }} $</template></span>
                                    </div>
                                </div>
                                <i class="fas fa-chevron-right"></i>
                            </div>
                        </div>
                    </div>

                    <!-- Auftrag einstellen -->
                    <div v-show="tab === 'create'" class="ct_tab">
                        <div class="ct_scroll ct_form">
                            <div class="ct_field">
                                <label>Titel <small>{{ form.title.trim().length }}/{{ info.text.titleMax }}</small></label>
                                <input v-model="form.title" class="support_search_input ct_input" :maxlength="info.text.titleMax" placeholder="z. B. Lieferung nach Paleto">
                            </div>
                            <div class="ct_field">
                                <label>Beschreibung <small>{{ form.description.trim().length }}/{{ info.text.descMax }}</small></label>
                                <textarea v-model="form.description" class="ct_textarea" :maxlength="info.text.descMax" placeholder="Was ist zu tun? (mind. 10 Zeichen) – keine Inhalte, die gegen die Serverregeln verstoßen."></textarea>
                            </div>
                            <div class="ct_field_row">
                                <div class="ct_field">
                                    <label>Belohnung ($) <small>{{ $money(info.minReward) }} – {{ $money(info.maxReward) }}</small></label>
                                    <input v-model="form.reward" class="support_search_input ct_input" type="number" :min="info.minReward" :max="info.maxReward" step="1">
                                </div>
                                <div class="ct_field">
                                    <label>Laufzeit (Stunden) <small>{{ info.minHours }}–{{ info.maxHours }}</small></label>
                                    <input v-model="form.hours" class="support_search_input ct_input" type="number" :min="info.minHours" :max="info.maxHours" step="1">
                                </div>
                                <div class="ct_field">
                                    <label>Auftragnehmer <small>1–{{ info.maxTakers }}</small></label>
                                    <input v-model="form.maxTakers" class="support_search_input ct_input" type="number" min="1" :max="info.maxTakers" step="1">
                                </div>
                                <div class="ct_field">
                                    <label>Bezahlen</label>
                                    <select v-model="form.source" class="ct_select">
                                        <option value="bank">Konto ({{ $money(info.bank) }} $)</option>
                                        <option value="cash">Bar ({{ $money(info.cash) }} $)</option>
                                    </select>
                                </div>
                            </div>
                            <div class="ct_info">
                                <div><i class="fas fa-lock"></i> Die Belohnung wird sofort eingezogen und treuhänderisch gehalten.</div>
                                <div><i class="fas fa-check"></i> Bestätigst du die Erledigung, gehen {{ 100 - info.feePercent }} % an die Auftragnehmer (Gebühr {{ info.feePercent }} %).</div>
                                <div><i class="fas fa-undo"></i> Zurückziehen ohne Auftragnehmer oder Ablauf ohne Auftragnehmer: volle Erstattung aufs Konto.</div>
                                <div><i class="fas fa-gavel"></i> Streit über die Erledigung entscheidet das Team.</div>
                            </div>
                            <div v-if="formError" class="ct_error">{{ formError }}</div>
                            <button class="support_emergency_btn_green ct_btn ct_submit" @click="create">Auftrag einstellen ({{ $money(Number(form.reward) || 0) }} $)</button>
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
     * Auftragsbrett (13.12.2026 CRIME1, server/crime/contracts.ts). Die Oberfläche prüft Eingaben nur zur Anzeige;
     * Zugriff, Grenzen, Treuhand und alle Aktionen prüft der Server. Namen erscheinen nur als Pseudonym.
     */
    export default Windows.register({
        name: 'CONTRACTS',
        props: {
            data: String
        },
        data() {
            return {
                tab: 'board',
                lastTab: 'board',
                info: { alias: '', feePercent: 0, minReward: 1, maxReward: 1000000, minHours: 1, maxHours: 72, maxTakers: 1, maxOpen: 3, maxAccepted: 3, bank: 0, cash: 0, text: { titleMin: 3, titleMax: 60, descMin: 10, descMax: 600, messageMax: 300, reasonMin: 3, reasonMax: 255 } },
                board: [],
                posted: [],
                taken: [],
                detail: null,
                form: { title: '', description: '', reward: 1000, hours: 24, maxTakers: 1, source: 'bank' },
                formError: '',
                message: '',
                reportOpen: false,
                reportReason: '',
                confirmKey: '',
            }
        },
        computed: {
            ownList() {
                return this.tab === 'posted' ? this.posted : this.taken;
            },
            openPosted() {
                return this.posted.filter(k => k.status === 'open' || k.status === 'disputed').length;
            },
            activeTaken() {
                return this.taken.filter(k => k.myStatus === 'active' && (k.status === 'open' || k.status === 'disputed')).length;
            },
        },
        methods: {
            path: function (img) {
                return laptopIcon(img)
            },
            load: function () {
                mp.trigger("laptop_contracts_open");
            },
            show: function (tab) {
                this.tab = tab;
                this.lastTab = tab;
                this.detail = null;
                if (tab !== 'create') this.load();
            },
            back: function () {
                this.show(this.lastTab === 'detail' ? 'board' : this.lastTab);
            },
            openDetail: function (id) {
                mp.trigger("laptop_contracts_detail", id);
            },
            setData: function (kind, val) {
                const d = JSON.parse(val);
                if (kind === 'data') {
                    this.info = d.info;
                    this.board = d.board;
                    this.posted = d.posted;
                    this.taken = d.taken;
                } else if (kind === 'detail') {
                    if (!this.detail || this.detail.id !== d.id) {
                        this.reportOpen = false;
                        this.reportReason = '';
                        this.message = '';
                    }
                    this.detail = d;
                    if (this.tab !== 'detail') this.lastTab = this.tab;
                    this.tab = 'detail';
                }
            },
            takerStatus: function (s) {
                return { active: 'dabei', withdrawn: 'zurückgegeben', paid: 'ausgezahlt' }[s] || s;
            },
            act: function (action, id) {
                this.confirmKey = '';
                // Eventnamen ausgeschrieben (Laufzeit-Abdeckungstest löst nur feste Namen auf)
                if (action === 'accept') mp.trigger("laptop_contracts_accept", id);
                else if (action === 'withdraw') mp.trigger("laptop_contracts_withdraw", id);
                else if (action === 'cancel') mp.trigger("laptop_contracts_cancel", id);
                else if (action === 'confirm') mp.trigger("laptop_contracts_confirm", id);
                else if (action === 'dispute') mp.trigger("laptop_contracts_dispute", id);
            },
            /** zweiter Klick innerhalb von 4 s bestätigt (NUI hat keine Browser-Dialoge) */
            confirmAct: function (action, id) {
                const key = action + id;
                if (this.confirmKey === key) return this.act(action, id);
                this.confirmKey = key;
                setTimeout(() => { if (this.confirmKey === key) this.confirmKey = '' }, 4000);
            },
            send: function () {
                const text = this.message.trim();
                if (!text || !this.detail) return;
                mp.trigger("laptop_contracts_message", this.detail.id, text);
                this.message = '';
            },
            report: function () {
                const reason = this.reportReason.trim();
                if (reason.length < this.info.text.reasonMin || !this.detail) return;
                mp.trigger("laptop_contracts_report", this.detail.id, reason);
                this.reportOpen = false;
                this.reportReason = '';
            },
            create: function () {
                const i = this.info;
                const title = this.form.title.trim();
                const description = this.form.description.trim();
                const reward = Math.round(Number(this.form.reward));
                const hours = Number(this.form.hours);
                const maxTakers = Number(this.form.maxTakers);
                this.formError = '';
                if (title.length < i.text.titleMin) this.formError = 'Der Titel ist zu kurz (mind. ' + i.text.titleMin + ' Zeichen).';
                else if (description.length < i.text.descMin) this.formError = 'Die Beschreibung ist zu kurz (mind. ' + i.text.descMin + ' Zeichen).';
                else if (!Number.isFinite(reward) || reward < i.minReward || reward > i.maxReward) this.formError = 'Belohnung außerhalb der Grenzen.';
                else if (!Number.isInteger(hours) || hours < i.minHours || hours > i.maxHours) this.formError = 'Ungültige Laufzeit.';
                else if (!Number.isInteger(maxTakers) || maxTakers < 1 || maxTakers > i.maxTakers) this.formError = 'Ungültige Anzahl Auftragnehmer.';
                else if (this.openPosted >= i.maxOpen) this.formError = 'Du hast bereits ' + i.maxOpen + ' offene Aufträge.';
                if (this.formError) return;
                mp.trigger("laptop_contracts_create", title, description, reward, hours, maxTakers, this.form.source);
                this.form = { title: '', description: '', reward: 1000, hours: 24, maxTakers: 1, source: this.form.source };
                this.tab = 'posted';
                this.lastTab = 'posted';
            },
        },
        mounted: function () {
            this.load();
        }
    })
</script>

<style scoped>
.ct_tab { display: flex; flex-direction: column; }
.ct_toolbar { display: flex; align-items: center; gap: 0.8vh; padding: 0.8vh 1.5vh; }
.ct_hint { flex: 1; color: rgba(255,255,255,0.55); font-size: 1.05vh; }
.ct_alias { font-size: 1.1vh; opacity: 0.7; margin-left: 0.6vh; }
.ct_btn { padding: 0.4vh 1vh; font-size: 1.1vh; white-space: nowrap; }
/* Höhe fest wie der Tablet-Bildschirm (66 vh) abzüglich Kopf-, Reiterleiste, Werkzeugleiste und Dock */
.ct_scroll { height: 47vh; overflow-y: auto; overflow-x: hidden; padding: 0 1.5vh 1vh; }
.ct_empty { color: rgba(255,255,255,0.5); font-size: 1.2vh; padding: 3vh 2vh; text-align: center; background: rgba(0, 0, 0, 0.25); border-radius: 0.3vh; border: 0.1vh dashed rgba(255,255,255,0.15); }
.ct_grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1vh; }
.ct_card { background: rgba(38, 40, 47, 0.85); border-radius: 0.5vh; padding: 1vh 1.2vh; color: rgba(255,255,255,0.85); font-size: 1.15vh; border-top: 0.3vh solid rgba(79, 108, 130, 0.7); display: flex; flex-direction: column; gap: 0.5vh; }
.ct_click { cursor: pointer; }
.ct_click:hover { filter: brightness(1.15); }
.ct_detail { margin-bottom: 1vh; }
.ct_card_head { display: flex; align-items: center; justify-content: space-between; }
.ct_slots { font-size: 0.95vh; padding: 0.15vh 0.8vh; border-radius: 1vh; background: rgba(79, 108, 130, 0.6); color: rgba(162, 193, 216, 1); }
.ct_reward { font-weight: bold; color: rgba(113, 189, 122, 1); }
.ct_title { font-weight: bold; font-size: 1.3vh; word-break: break-word; }
.ct_title small { font-weight: normal; opacity: 0.7; }
.ct_text { opacity: 0.85; white-space: pre-wrap; word-break: break-word; }
.ct_text_short { max-height: 7vh; overflow: hidden; }
.ct_meta { display: flex; flex-wrap: wrap; gap: 1vh; opacity: 0.6; font-size: 1vh; }
.ct_status { font-size: 0.95vh; padding: 0.15vh 0.8vh; border-radius: 1vh; background: rgba(79, 108, 130, 0.6); color: rgba(162, 193, 216, 1); white-space: nowrap; }
.ct_status_open { background: rgba(79, 130, 111, 0.5); color: rgba(140, 197, 176, 1); }
.ct_status_disputed { background: rgba(130, 112, 79, 0.5); color: rgba(254, 198, 39, 1); }
.ct_status_removed { background: rgba(130, 79, 79, 0.5); color: rgba(189, 113, 113, 1); }
.ct_takers { display: flex; flex-wrap: wrap; gap: 0.6vh; }
.ct_taker { font-size: 1vh; padding: 0.2vh 0.8vh; border-radius: 1vh; background: rgba(0, 0, 0, 0.3); }
.ct_taker_withdrawn { opacity: 0.5; }
.ct_taker_paid { color: rgba(113, 189, 122, 1); }
.ct_actions { display: flex; flex-wrap: wrap; gap: 0.6vh; margin-top: 0.4vh; }
.ct_report { display: flex; gap: 0.6vh; align-items: center; }
.ct_chat { background: rgba(0, 0, 0, 0.25); border-radius: 0.4vh; padding: 0.8vh 1.2vh; color: rgba(255,255,255,0.85); font-size: 1.1vh; display: flex; flex-direction: column; gap: 0.6vh; }
.ct_chat_head { font-weight: bold; opacity: 0.8; }
.ct_msg { background: rgba(38, 40, 47, 0.85); border-radius: 0.4vh; padding: 0.5vh 0.8vh; max-width: 85%; }
.ct_msg_own { align-self: flex-end; border-left: 0.3vh solid rgba(79, 130, 111, 1); }
.ct_msg_head { opacity: 0.55; font-size: 0.95vh; }
.ct_msg_text { white-space: pre-wrap; word-break: break-word; }
.ct_chat_input { display: flex; gap: 0.6vh; }
.ct_row { display: flex; align-items: center; gap: 1vh; padding: 0.8vh 1vh; margin-bottom: 0.6vh; background: rgba(38, 40, 47, 0.85); border-radius: 0.4vh; color: rgba(255,255,255,0.85); font-size: 1.15vh; }
.ct_row_main { flex: 1; min-width: 0; }
.ct_inactive { opacity: 0.55; }
.ct_form { padding-top: 1vh; color: rgba(255,255,255,0.8); font-size: 1.2vh; }
.ct_field { display: flex; flex-direction: column; gap: 0.4vh; margin-bottom: 1vh; flex: 1; }
.ct_field_row { display: flex; gap: 1vh; }
.ct_field label { margin: 0; opacity: 0.8; }
.ct_field small { opacity: 0.6; margin-left: 0.6vh; }
.ct_input { height: 2.8vh; font-size: 1.15vh; margin: 0; flex: 1; }
.ct_select { background: rgba(38, 40, 47, 1); color: rgba(255,255,255,0.85); border: 1px solid rgba(79, 108, 130, 0.7); border-radius: 0.3vh; padding: 0.3vh 0.6vh; font-size: 1.15vh; height: 2.8vh; }
.ct_textarea { height: 9vh; resize: none; background: rgba(26, 27, 31, 1); color: rgba(255,255,255,0.9); border: 1px solid rgba(79, 108, 130, 0.7); border-radius: 0.3vh; padding: 0.5vh 0.8vh; font-size: 1.15vh; }
.ct_info { background: rgba(0, 0, 0, 0.25); border-radius: 0.4vh; padding: 0.8vh 1.2vh; display: flex; flex-direction: column; gap: 0.4vh; font-size: 1.1vh; opacity: 0.85; }
.ct_info i { width: 1.6vh; opacity: 0.7; }
.ct_error { color: rgba(189, 113, 113, 1); margin-top: 0.8vh; }
.ct_submit { margin-top: 1vh; padding: 0.7vh 2vh; font-size: 1.2vh; }
.support_comp_nav_item.active { background: rgba(80, 199, 50, 0.2) !important; color: #71bd7a; }
</style>
<style scoped src="../../../style/theme/gen/components/window/laptopApps/CONTRACTS.css"></style>
<style scoped src="../../../style/laptop_support.css"></style>
<style scoped src="../../../style/theme/gen/laptop_support.css"></style>
<style scoped src="../../../style/scrollbar_laptop.css"></style>
