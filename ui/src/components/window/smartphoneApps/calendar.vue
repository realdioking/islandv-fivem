<template>
    <div>
        <div class="d-flex sp_phone_bg_sub">
            <div class="sp_phone_content_head_taxi">
                <div class="sp_phone_sub_cat_li flex-fill">Kalender</div>
            </div>
            <!-- 13.12.2026: Saison- und Event-Kalender (Server: events/calendar.ts). Alle Texte nur als Text (kein v-html);
                 Rechte, Grenzen und Prüfungen liegen serverseitig. -->
            <div v-dragscroll="view === 'week' || view === 'manage'" class="sp_phone_content_lifeinvader cal">
                <!-- Woche -->
                <template v-if="view === 'week'">
                    <div v-if="!info" class="cal_hint">Lade …</div>
                    <template v-else>
                        <div v-if="info.season" class="cal_season">
                            <div class="cal_label">Saison</div>
                            <div class="cal_season_name">{{ info.season.name }}</div>
                            <div class="cal_sub">{{ dateText(info.season.start) }} – {{ dateText(info.season.end) }} · noch {{ info.season.daysLeft }} {{ info.season.daysLeft === 1 ? 'Tag' : 'Tage' }}</div>
                        </div>
                        <div class="cal_nav">
                            <button class="cal_navbtn" :class="{ cal_navbtn_on: showReminder }" @click="showReminder = !showReminder"><i class="fas fa-bell"></i> Erinnerung</button>
                            <button v-if="info.canManage" class="cal_navbtn" @click="openManage()"><i class="fas fa-pen"></i> Verwalten</button>
                        </div>
                        <div v-if="showReminder" class="cal_box">
                            <label class="cal_check"><input v-model="reminder.on" type="checkbox"> Erinnerung aufs Handy</label>
                            <div class="cal_row">
                                <input v-model.number="reminder.minutes" class="cal_input cal_input_small" type="number" min="1" :max="info.reminder.max">
                                <span>Minuten vorher (1–{{ info.reminder.max }})</span>
                            </div>
                            <button class="cal_btn cal_btn_full" :disabled="busy || !reminderValid" @click="saveReminder()">Speichern</button>
                        </div>
                        <div class="cal_label cal_label_space">Die nächsten {{ info.previewDays }} Tage</div>
                        <div v-if="!info.items.length" class="cal_hint">Keine Termine.</div>
                        <div v-for="x in info.items" :key="x.key" class="cal_item" :class="{ cal_item_live: x.running }" @click="toggle(x.key)">
                            <div class="cal_item_head">
                                <span class="cal_badge" :class="'cal_cat_' + x.category">{{ x.categoryLabel }}</span>
                                <span v-if="x.running" class="cal_badge cal_badge_live">läuft</span>
                                <span v-if="x.effect" class="cal_badge cal_badge_fx">{{ x.effect }}</span>
                            </div>
                            <div class="cal_title">{{ x.title }}</div>
                            <div class="cal_meta">{{ x.range }}<template v-if="x.location"> · {{ x.location }}</template></div>
                            <template v-if="open === x.key">
                                <div v-if="x.description" class="cal_desc">{{ x.description }}</div>
                                <div v-if="x.recurrence && x.recurrence !== 'einmalig'" class="cal_meta">{{ x.recurrence }}</div>
                                <button v-if="x.hasPos" class="cal_link" @click.stop="locate(x.id)"><i class="fas fa-location-arrow"></i> Route setzen</button>
                            </template>
                        </div>
                    </template>
                </template>

                <!-- Team: Übersicht -->
                <template v-else-if="view === 'manage'">
                    <button class="cal_back" @click="backToWeek()"><i class="fas fa-chevron-left"></i> Kalender</button>
                    <div v-if="!manage" class="cal_hint">Lade …</div>
                    <template v-else>
                        <button class="cal_btn cal_btn_full" @click="newEntry()"><i class="fas fa-plus"></i> Neuer Termin</button>
                        <div v-if="!manage.entries.length" class="cal_hint">Keine laufenden oder kommenden Termine.</div>
                        <div v-for="e in manage.entries" :key="e.id" class="cal_item cal_item_static">
                            <div class="cal_title">#{{ e.id }} {{ e.title }}</div>
                            <div class="cal_meta">{{ e.summary }}</div>
                            <div class="cal_actions">
                                <button class="cal_link" @click="editEntry(e)">Bearbeiten</button>
                                <button class="cal_link cal_link_red" @click="askDelete('e' + e.id, () => send('calendar_deleteEntry', e.id))">{{ confirm === 'e' + e.id ? 'Wirklich löschen?' : 'Löschen' }}</button>
                            </div>
                        </div>
                        <div class="cal_label cal_label_space">Saisons</div>
                        <button class="cal_btn cal_btn_grey cal_btn_full" @click="newSeason()"><i class="fas fa-plus"></i> Neue Saison</button>
                        <div v-for="s in manage.seasons" :key="'s' + s.id" class="cal_item cal_item_static">
                            <div class="cal_title">{{ s.name }}</div>
                            <div class="cal_meta">{{ dateText(s.start) }} – {{ dateText(s.end) }}</div>
                            <div class="cal_actions">
                                <button class="cal_link" @click="editSeason(s)">Bearbeiten</button>
                                <button class="cal_link cal_link_red" @click="askDelete('s' + s.id, () => send('calendar_deleteSeason', s.id))">{{ confirm === 's' + s.id ? 'Wirklich löschen?' : 'Löschen' }}</button>
                            </div>
                        </div>
                    </template>
                </template>

                <!-- Team: Termin anlegen/bearbeiten -->
                <template v-else-if="view === 'entry' && manage">
                    <button class="cal_back" @click="view = 'manage'"><i class="fas fa-chevron-left"></i> Verwalten</button>
                    <div class="cal_form">
                        <input v-model="form.title" class="cal_input" :maxlength="manage.limits.titleMax" placeholder="Titel">
                        <textarea v-model="form.description" class="cal_input cal_textarea" :maxlength="manage.limits.descriptionMax" placeholder="Beschreibung (optional)"></textarea>
                        <select v-model="form.category" class="cal_input">
                            <option v-for="c in manage.categories" :key="c.value" :value="c.value">{{ c.label }}</option>
                        </select>
                        <div class="cal_meta">Beginn</div>
                        <input v-model="form.start" class="cal_input" type="datetime-local">
                        <div class="cal_meta">Ende (höchstens {{ manage.limits.maxDurationHours }} Stunden)</div>
                        <input v-model="form.end" class="cal_input" type="datetime-local">
                        <div class="cal_buttons">
                            <button class="cal_chip" :class="{ cal_chip_on: form.recurrence === 'once' }" @click="form.recurrence = 'once'">Einmalig</button>
                            <button class="cal_chip" :class="{ cal_chip_on: form.recurrence === 'weekly' }" @click="form.recurrence = 'weekly'">Wöchentlich</button>
                        </div>
                        <template v-if="form.recurrence === 'weekly'">
                            <div class="cal_meta">Jede Woche am Wochentag und zur Uhrzeit des Beginns. Wiederholen bis (optional):</div>
                            <input v-model="form.until" class="cal_input" type="date">
                        </template>
                        <input v-model="form.location" class="cal_input" :maxlength="manage.limits.locationMax" placeholder="Ort (optional, z. B. Würfelpark)">
                        <div class="cal_buttons">
                            <button v-if="form.hasPos" class="cal_chip" :class="{ cal_chip_on: form.position === 'keep' }" @click="form.position = 'keep'">Blip behalten</button>
                            <button class="cal_chip" :class="{ cal_chip_on: form.position === 'set' }" @click="form.position = 'set'">Meine Position als Blip</button>
                            <button class="cal_chip" :class="{ cal_chip_on: form.position === 'clear' }" @click="form.position = 'clear'">Kein Blip</button>
                        </div>
                        <template v-if="manage.canEffects || form.effect !== 'none'">
                            <div class="cal_meta">Effekt während des Termins</div>
                            <select v-model="form.effect" class="cal_input" :disabled="!manage.canEffects">
                                <option v-for="f in manage.effects" :key="f.value" :value="f.value" :disabled="f.value === 'event_mode' && !manage.modes.length">{{ f.label }}</option>
                            </select>
                            <template v-if="form.effect === 'double_payday' || form.effect === 'job_bonus'">
                                <div class="cal_row">
                                    <input v-model="form.factor" class="cal_input cal_input_small" type="number" step="0.1" min="1.1" :max="factorMax" :disabled="!manage.canEffects">
                                    <span>Faktor (höchstens {{ factorMax }})</span>
                                </div>
                            </template>
                            <select v-if="form.effect === 'event_mode'" v-model="form.mode" class="cal_input" :disabled="!manage.canEffects">
                                <option v-for="m in manage.modes" :key="m.value" :value="m.value">{{ m.label }}</option>
                            </select>
                        </template>
                        <button class="cal_btn cal_btn_full" :disabled="busy || !entryValid" @click="saveEntry()">{{ form.id ? 'Speichern' : 'Anlegen' }}</button>
                    </div>
                </template>

                <!-- Team: Saison anlegen/bearbeiten -->
                <template v-else-if="view === 'season' && manage">
                    <button class="cal_back" @click="view = 'manage'"><i class="fas fa-chevron-left"></i> Verwalten</button>
                    <div class="cal_form">
                        <input v-model="season.name" class="cal_input" :maxlength="manage.limits.seasonNameMax" placeholder="Name der Saison">
                        <div class="cal_meta">Erster Tag</div>
                        <input v-model="season.start" class="cal_input" type="date">
                        <div class="cal_meta">Letzter Tag</div>
                        <input v-model="season.end" class="cal_input" type="date">
                        <button class="cal_btn cal_btn_full" :disabled="busy || season.name.trim().length < manage.limits.seasonNameMin || !season.start || !season.end" @click="saveSeason()">{{ season.id ? 'Speichern' : 'Anlegen' }}</button>
                    </div>
                </template>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../../windows.js"

    import {
        dragscroll
    } from 'vue-dragscroll'

    const pad = (n) => String(n).padStart(2, '0')
    const inputNow = (addMinutes) => {
        const d = new Date(Date.now() + addMinutes * 60000)
        d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0)
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes())
    }

    export default Windows.register({
        name: 'calendar',
        directives: {
            'dragscroll': dragscroll
        },
        props: {
            data: String
        },
        data() {
            return {
                view: 'week',
                info: null,
                manage: null,
                open: '',
                showReminder: false,
                reminder: { on: false, minutes: 15 },
                form: {},
                season: { id: 0, name: '', start: '', end: '' },
                confirm: '',
                busy: false,
            }
        },
        computed: {
            reminderValid() {
                const m = Number(this.reminder.minutes)
                return Number.isInteger(m) && m >= 1 && m <= (this.info ? this.info.reminder.max : 0)
            },
            factorMax() {
                if (!this.manage) return 1
                return this.form.effect === 'double_payday' ? this.manage.limits.maxPaydayFactor : this.manage.limits.maxJobFactor
            },
            entryValid() {
                const f = this.form
                return !!this.manage && String(f.title || '').trim().length >= this.manage.limits.titleMin && !!f.start && !!f.end
            },
        },
        methods: {
            setData(d) {
                if (!d) return
                this.info = d
                this.reminder = { on: !!d.reminder.on, minutes: Number(d.reminder.minutes) || 15 }
            },
            setManage(d) {
                this.manage = d
                this.confirm = ''
            },
            /** Antwort auf Speichern/Löschen (Meldung kommt als Benachrichtigung) */
            done(what, ok) {
                this.busy = false
                if (!ok) return
                if (what === 'entry' || what === 'season') this.view = 'manage'
                if (what === 'reminder') this.showReminder = false
            },
            dateText(iso) {
                const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''))
                return m ? m[3] + '.' + m[2] + '.' + m[1] : ''
            },
            toggle(key) {
                this.open = this.open === key ? '' : key
            },
            locate(id) {
                if (id > 0) mp.trigger('calendar_locate', id)
            },
            saveReminder() {
                if (this.busy || !this.reminderValid) return
                this.busy = true
                mp.trigger('calendar_setReminder', !!this.reminder.on, Number(this.reminder.minutes))
            },
            openManage() {
                this.manage = null
                this.view = 'manage'
                mp.trigger('calendar_requestManage')
            },
            backToWeek() {
                this.view = 'week'
                mp.trigger('calendar_request')
            },
            newEntry() {
                this.form = { id: 0, title: '', description: '', category: 'event', start: inputNow(60), end: inputNow(180), recurrence: 'once', until: '', location: '', hasPos: false, position: 'clear', effect: 'none', factor: 2, mode: this.manage.modes.length ? this.manage.modes[0].value : '' }
                this.view = 'entry'
            },
            editEntry(e) {
                this.form = { id: e.id, title: e.title, description: e.description, category: e.category, start: e.start, end: e.end, recurrence: e.recurrence, until: e.until, location: e.location, hasPos: e.hasPos, position: e.hasPos ? 'keep' : 'clear', effect: e.effect, factor: e.factor || 2, mode: e.mode || (this.manage.modes.length ? this.manage.modes[0].value : '') }
                this.view = 'entry'
            },
            saveEntry() {
                if (this.busy || !this.entryValid) return
                this.busy = true
                const f = this.form
                mp.trigger('calendar_saveEntry', f.id, JSON.stringify({
                    title: f.title, description: f.description, category: f.category, start: f.start, end: f.end,
                    recurrence: f.recurrence, until: f.recurrence === 'weekly' ? f.until : '', location: f.location, position: f.position,
                    effect: f.effect, factor: String(f.factor), mode: f.effect === 'event_mode' ? f.mode : '',
                }))
            },
            newSeason() {
                this.season = { id: 0, name: '', start: '', end: '' }
                this.view = 'season'
            },
            editSeason(s) {
                this.season = { id: s.id, name: s.name, start: s.start, end: s.end }
                this.view = 'season'
            },
            saveSeason() {
                if (this.busy) return
                this.busy = true
                mp.trigger('calendar_saveSeason', this.season.id, this.season.name, this.season.start, this.season.end)
            },
            askDelete(key, fn) {
                if (this.confirm !== key) {
                    this.confirm = key
                    return
                }
                this.confirm = ''
                fn()
            },
            send(event, id) {
                mp.trigger(event, id)
            },
        },
        mounted: function () {
            mp.trigger('calendar_request')
        },
    })
</script>

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>

<style scoped>
.cal { color: #fff; font-size: 1.05vh; }
.cal_season { background: linear-gradient(135deg, #2f6fb3 0%, #1f4f86 100%); border-radius: 1vh; padding: 1vh 1.1vh; margin-bottom: 0.8vh; box-shadow: 0 0.5vh 1.2vh rgba(0, 0, 0, 0.3); }
.cal_season_name { font-size: 1.6vh; font-weight: 300; margin-top: 0.2vh; overflow-wrap: anywhere; }
.cal_label { font-size: 0.85vh; opacity: 0.8; text-transform: uppercase; letter-spacing: 0.12vh; }
.cal_label_space { margin: 0.9vh 0 0.5vh; }
.cal_sub { font-size: 0.9vh; opacity: 0.85; margin-top: 0.3vh; }
.cal_nav { display: flex; gap: 0.5vh; margin: 0.4vh 0 0.6vh; }
.cal_navbtn { flex: 1; border: 0; border-radius: 0.8vh; padding: 0.5vh 0; font-size: 0.95vh; color: #fff; background: rgba(0, 0, 0, 0.35); cursor: pointer; }
.cal_navbtn_on { background: #2f6fb3; }
.cal_box { background: rgba(0, 0, 0, 0.3); border-radius: 0.8vh; padding: 0.7vh 0.9vh; display: flex; flex-direction: column; gap: 0.5vh; }
.cal_check { display: flex; align-items: center; gap: 0.5vh; margin: 0; cursor: pointer; }
.cal_row { display: flex; align-items: center; gap: 0.6vh; color: rgba(255, 255, 255, 0.75); font-size: 0.9vh; }
.cal_item { background: rgba(0, 0, 0, 0.3); border-radius: 0.8vh; padding: 0.7vh 0.9vh; margin-bottom: 0.6vh; cursor: pointer; border-left: 0.35vh solid transparent; }
.cal_item_live { border-left-color: #38c172; }
.cal_item_static { cursor: default; }
.cal_item_head { display: flex; flex-wrap: wrap; gap: 0.3vh; }
.cal_badge { display: inline-block; padding: 0.1vh 0.6vh; border-radius: 0.8vh; font-size: 0.8vh; background: rgba(255, 255, 255, 0.2); }
.cal_badge_live { background: rgba(56, 193, 114, 0.85); }
.cal_badge_fx { background: rgba(245, 197, 66, 0.85); color: #222; }
.cal_cat_race { background: rgba(229, 50, 59, 0.7); }
.cal_cat_party { background: rgba(192, 132, 252, 0.7); }
.cal_cat_contest { background: rgba(255, 179, 64, 0.75); }
.cal_cat_market { background: rgba(56, 193, 114, 0.6); }
.cal_cat_event { background: rgba(47, 111, 179, 0.85); }
.cal_title { font-weight: 600; margin: 0.3vh 0 0.2vh; overflow-wrap: anywhere; }
.cal_desc { margin-top: 0.4vh; white-space: pre-line; overflow-wrap: anywhere; color: rgba(255, 255, 255, 0.85); }
.cal_meta { font-size: 0.85vh; color: rgba(255, 255, 255, 0.6); margin-top: 0.2vh; overflow-wrap: anywhere; }
.cal_hint { margin: 1vh 0; font-size: 0.95vh; color: rgba(255, 255, 255, 0.6); text-align: center; }
.cal_back { border: 0; background: transparent; color: rgba(255, 255, 255, 0.7); font-size: 0.95vh; padding: 0.3vh 0; margin-bottom: 0.5vh; cursor: pointer; }
.cal_actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 0.8vh; margin-top: 0.4vh; }
.cal_link { border: 0; background: transparent; color: rgba(255, 255, 255, 0.7); font-size: 0.9vh; padding: 0; margin-top: 0.4vh; cursor: pointer; }
.cal_link:hover { color: #fff; }
.cal_link_red { color: #ff8a80; }
.cal_form { display: flex; flex-direction: column; gap: 0.5vh; padding-bottom: 1vh; overflow-y: auto; max-height: 44vh; }
.cal_input { width: 100%; font-size: 1vh; padding: 0.4vh 0.6vh; border: 1px solid rgba(255, 255, 255, 0.15); border-radius: 0.4vh; background: rgba(0, 0, 0, 0.35); color: #fff; }
.cal_input option { color: #000; }
.cal_input_small { width: 7vh; flex: none; }
.cal_textarea { height: 7vh; resize: none; }
.cal_buttons { display: flex; flex-wrap: wrap; gap: 0.4vh; }
.cal_chip { border: 0; border-radius: 1vh; padding: 0.25vh 0.8vh; font-size: 0.9vh; background: rgba(0, 0, 0, 0.35); color: rgba(255, 255, 255, 0.75); cursor: pointer; }
.cal_chip_on { background: #2f6fb3; color: #fff; }
.cal_btn { border: 0; border-radius: 0.8vh; padding: 0.6vh 0.8vh; font-size: 1vh; color: #fff; background: #2f6fb3; cursor: pointer; }
.cal_btn_grey { background: rgba(255, 255, 255, 0.18); }
.cal_btn_full { width: 100%; margin: 0.3vh 0 0.6vh; }
.cal_btn:disabled { background: rgba(255, 255, 255, 0.1); color: rgba(255, 255, 255, 0.45); cursor: default; }
</style>
<style scoped src="../../../style/theme/gen/components/window/smartphoneApps/calendar.css"></style>
