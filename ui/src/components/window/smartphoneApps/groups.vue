<template>
    <div>
        <!-- Liste -->
        <div class="sp_phone_bg_sub" v-if="window == 'list'">
            <div class="d-flex flex-row sp_phone_content_head">
                <!-- APPMERGE 15.12.2026: in der Nachrichten-App eingebettet → Reiter statt Titel -->
                <PhoneTabs v-if="tabs" :tabs="tabs" active="groups" @select="$emit('tab', $event)" />
                <div v-else class="sp_phone_sub_cat flex-fill">Gruppen</div>
                <button @click="openCreate()" class="sp_phone_btn_null_bar sp_phone_add"><i class="fas fa-plus sp_phone_add_i"></i></button>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_sub">
                <div v-if="error" class="grp_error">{{ error }}</div>
                <div v-if="list.length == 0" class="sp_phone_sub_line grp_empty">Noch keine Gruppen.</div>
                <button v-for="g in list" :key="g.id" @click="open(g.id)" class="d-flex sp_phone_btn_null sp_phone_msg_sub">
                    <div class="d-flex sp_phone_msg_i"><i class="fas fa-users sp_phone_msg_icon"></i></div>
                    <div class="d-flex flex-column flex-fill grp_list_text">
                        <div class="sp_phone_msg_name">{{ g.name }}</div>
                        <div class="grp_sub">{{ g.members }} Mitglieder · {{ roleName(g.role) }}</div>
                        <div v-if="g.call && g.call.ringing" class="grp_call_in">Eingehender Gruppenanruf</div>
                        <div v-else-if="g.call" class="grp_call_on"><i class="fas fa-phone-alt"></i> {{ g.call.participants }} im Anruf</div>
                    </div>
                    <div class="d-flex sp_phone_msg_date">{{ g.time }}</div>
                </button>
            </div>
        </div>

        <!-- Neue Gruppe -->
        <div class="sp_phone_bg_sub" v-if="window == 'create'">
            <div class="d-flex sp_phone_content_head">
                <div class="d-flex flex-row flex-fill">
                    <button @click="back()" class="d-flex sp_phone_btn_null_bar sp_phone_sub_cat_nav_l flex-fill">
                        <i class="fas fa-chevron-left sp_phone_sub_cat_nav_icon"></i> Gruppen
                    </button>
                    <button @click="create()" class="d-flex sp_phone_btn_null_bar sp_phone_sub_cat_nav_r"><a>Erstellen</a></button>
                </div>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_sub">
                <div class="sp_phone_sub_cat3 flex-fill">Gruppe erstellen</div>
                <div v-if="error" class="grp_error">{{ error }}</div>
                <div class="d-flex flex-row sp_phone_sub_line_b">
                    <div class="sp_phone_sub_line flex-fill">Name</div>
                    <div class="sp_phone_sub_line"><input class="sp_phone_contact_input_edit" v-model="form.name" maxlength="32"></div>
                </div>
                <div class="d-flex flex-row sp_phone_sub_line_b">
                    <div class="sp_phone_sub_line flex-fill">Nummern</div>
                    <div class="sp_phone_sub_line"><input class="sp_phone_contact_input_edit" v-model="form.numbers" placeholder="123, 456"></div>
                </div>
                <div class="grp_hint">Weitere Mitglieder kannst du später hinzufügen.</div>
            </div>
        </div>

        <!-- Chat -->
        <div v-if="window == 'chat' && chat">
            <div class="d-flex sp_phone_content_head">
                <div class="d-flex sp_phone_sub_cat_nav flex-fill">
                    <div class="d-flex flex-row flex-fill">
                        <button @click="back()" class="d-flex sp_phone_btn_null_bar sp_phone_sub_cat_nav_l flex-fill">
                            <i class="fas fa-chevron-left sp_phone_sub_cat_nav_icon"></i> {{ chat.name }}
                        </button>
                        <div class="d-flex sp_phone_sub_cat_nav_r">
                            <button v-if="!chat.call || (!chat.call.inCall && !chat.call.ringing)" @click="call()" class="sp_phone_btn_null_apps sp_phone_msg_i_call" :title="chat.call ? 'Anruf beitreten' : 'Gruppe anrufen'">
                                <i class="fas fa-phone-alt sp_phone_msg_icon_call"></i>
                            </button>
                            <button @click="window = 'info'" class="sp_phone_btn_null_apps sp_phone_msg_i_call" title="Mitglieder">
                                <i class="fas fa-users sp_phone_msg_icon_call"></i>
                            </button>
                        </div>
                    </div>
                </div>
            </div>
            <div v-if="chat.call && chat.call.ringing" class="d-flex grp_callbar">
                <div class="flex-fill">Gruppenanruf …</div>
                <button class="grp_btn grp_btn_green" @click="accept()">Annehmen</button>
                <button class="grp_btn grp_btn_red" @click="decline()">Ablehnen</button>
            </div>
            <div v-else-if="chat.call && chat.call.inCall" class="d-flex grp_callbar">
                <div class="flex-fill"><i class="fas fa-phone-alt"></i> Im Gruppenanruf · {{ chat.call.participants }}</div>
                <button class="grp_btn" :class="{ grp_btn_green: speaker }" @click="toggleSpeaker()" title="Lautsprecher"><i class="fas fa-volume-up"></i></button>
                <button class="grp_btn grp_btn_red" @click="hangup()">Auflegen</button>
            </div>
            <div v-else-if="chat.call" class="d-flex grp_callbar">
                <div class="flex-fill">{{ chat.call.participants }} im Gruppenanruf</div>
                <button class="grp_btn grp_btn_green" @click="call()">Beitreten</button>
            </div>
            <!-- GRPCALL 15.12.2026: Anrufleiste lag unter dem (absolut positionierten) Nachrichtenbereich → Annehmen/Auflegen
                 waren nicht erreichbar. Leiste jetzt fest unter der Kopfzeile, der Verlauf rückt darunter. -->
            <div v-dragscroll="true" class="sp_phone_content_msgdialog" :class="{ grp_dialog_call: !!chat.call }" ref="scroll">
                <div v-for="(msg, i) in chat.messages" :key="i">
                    <div v-if="msg.system" class="grp_system">{{ msg.text }}</div>
                    <div class="sp_phone_msg_dialog_me" v-else-if="!msg.self">
                        <div class="d-flex sp_phone_msg_dialog_me_line">
                            <div class="sp_phone_msg_dialog_me_name flex-fill">{{ msg.name }}</div>
                            <div class="sp_phone_msg_dialog_me_date">{{ msg.time }}</div>
                        </div>
                        <div class="d-flex flex-column sp_phone_msg_dialog_me_text">{{ msg.text }}</div>
                    </div>
                    <div class="sp_phone_msg_dialog_you" v-else>
                        <div class="d-flex sp_phone_msg_dialog_you_line">
                            <div class="sp_phone_msg_dialog_you_name flex-fill">Ich</div>
                            <div class="sp_phone_msg_dialog_you_date">{{ msg.time }}</div>
                        </div>
                        <div class="d-flex flex-column sp_phone_msg_dialog_you_text">{{ msg.text }}</div>
                    </div>
                </div>
            </div>
            <div v-if="error" class="grp_error">{{ error }}</div>
            <div class="d-flex sp_phone_msg_pre_input">
                <div class="d-flex"><input v-on:keyup.enter="send()" v-model="text" maxlength="1000" class="sp_phone_msg_input" type="text"></div>
                <button @click="send()" class="d-flex sp_phone_msg_sendbtn"><i class="fas fa-paper-plane"></i></button>
            </div>
        </div>

        <!-- Mitglieder / Einstellungen -->
        <div class="sp_phone_bg_sub" v-if="window == 'info' && chat">
            <div class="d-flex flex-row sp_phone_content_head">
                <button @click="window = 'chat'" class="d-flex sp_phone_btn_null_bar sp_phone_sub_cat_nav_l flex-fill">
                    <i class="fas fa-chevron-left sp_phone_sub_cat_nav_icon"></i> Chat
                </button>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_sub">
                <div class="sp_phone_sub_cat3 flex-fill">{{ chat.name }}</div>
                <div v-if="error" class="grp_error">{{ error }}</div>

                <div v-if="chat.role >= 1" class="d-flex flex-row sp_phone_sub_line_b">
                    <div class="sp_phone_sub_line"><input class="sp_phone_contact_input_edit" v-model="form.rename" maxlength="32" placeholder="Neuer Name"></div>
                    <button class="sp_phone_btn_null grp_btn" @click="rename()">Umbenennen</button>
                </div>
                <div v-if="chat.role >= 1" class="d-flex flex-row sp_phone_sub_line_b">
                    <div class="sp_phone_sub_line"><input class="sp_phone_contact_input_edit" v-model="form.add" placeholder="Nummer"></div>
                    <button class="sp_phone_btn_null grp_btn" @click="add()">Hinzufügen</button>
                </div>

                <div class="grp_head">{{ chat.members.length }} Mitglieder</div>
                <div v-for="m in chat.members" :key="m.charId" class="sp_phone_sub_line_b grp_member">
                    <div class="d-flex flex-row">
                        <div class="sp_phone_sub_line flex-fill">{{ m.name }}</div>
                        <div class="grp_role" :class="'grp_role_' + m.role">{{ roleName(m.role) }}</div>
                    </div>
                    <div class="d-flex flex-row grp_actions" v-if="m.name != 'Ich'">
                        <button v-if="chat.role == 2 && m.role == 0" class="sp_phone_btn_null grp_btn" @click="setAdmin(m.charId, true)">Zum Admin</button>
                        <button v-if="chat.role == 2 && m.role == 1" class="sp_phone_btn_null grp_btn" @click="setAdmin(m.charId, false)">Admin entziehen</button>
                        <button v-if="chat.role == 2" class="sp_phone_btn_null grp_btn" @click="transfer(m.charId)">Main-Admin übertragen</button>
                        <button v-if="chat.role == 2 || (chat.role == 1 && m.role == 0)" class="sp_phone_btn_null grp_btn grp_btn_red" @click="remove(m.charId)">Entfernen</button>
                    </div>
                </div>

                <button class="sp_phone_btn_del sp_phone_sub_line_del text-center" @click="leave()">
                    <div class="sp_phone_sub_line_nc flex-fill">Gruppe verlassen</div>
                </button>
                <div v-if="chat.role == 2" class="grp_hint">Verlässt du die Gruppe, wird der dienstälteste Admin Main-Admin (sonst das dienstälteste Mitglied).</div>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../../windows.js"
    import PhoneTabs from "./PhoneTabs.vue"
    import { dragscroll } from 'vue-dragscroll'

    const ROLES = ['Mitglied', 'Admin', 'Main-Admin']

    export default Windows.register({
        name: 'groups',
        directives: { 'dragscroll': dragscroll },
        components: { PhoneTabs },
        props: {
            data: String,
            /** APPMERGE 15.12.2026: Reiter der Nachrichten-App (eingebettet), sonst eigener Titel */
            tabs: { type: Array, default: null },
        },
        data() {
            return {
                window: 'list',
                list: [],
                chat: null,
                text: '',
                speaker: false,
                error: '',
                form: { name: '', numbers: '', add: '', rename: '' },
            }
        },
        methods: {
            roleName(r) { return ROLES[r] || '' },
            setError(t) { this.error = t; setTimeout(() => { if (this.error === t) this.error = '' }, 5000) },
            setList(list) { this.list = Array.isArray(list) ? list : [] },
            setChat(chat) {
                this.chat = chat
                if (this.window != 'info') this.window = 'chat'
                this.error = ''
                this.scrollDown()
            },
            scrollDown() { this.$nextTick(() => { const el = this.$refs.scroll; if (el) el.scrollTop = el.scrollHeight }) },
            back() { this.window = 'list'; this.chat = null; mp.trigger('groups_request') },
            openCreate() { this.form.name = ''; this.form.numbers = ''; this.error = ''; this.window = 'create' },
            create() {
                if (!this.form.name.trim()) return this.setError('Bitte einen Gruppennamen angeben.')
                mp.trigger('groups_create', this.form.name, this.form.numbers || '')
            },
            open(id) { mp.trigger('groups_open', id) },
            call() { if (this.chat) mp.trigger('groups_call', this.chat.id) },
            accept() { if (this.chat) mp.trigger('groups_callAccept', this.chat.id) },
            decline() { if (this.chat) mp.trigger('groups_callDecline', this.chat.id) },
            hangup() { mp.trigger('groups_callHangup'); this.speaker = false },
            toggleSpeaker() { mp.trigger('groups_callSpeaker') },
            setSpeaker(on) { this.speaker = !!on },
            send() {
                const t = this.text.trim()
                if (!t || !this.chat) return
                this.chat.messages.push({ system: false, self: true, name: 'Ich', text: t, time: 'jetzt' })
                mp.trigger('groups_send', this.chat.id, t)
                this.text = ''
                this.scrollDown()
            },
            add() {
                const nr = parseInt(this.form.add, 10)
                if (!nr) return this.setError('Bitte eine Nummer eingeben.')
                mp.trigger('groups_add', this.chat.id, nr)
                this.form.add = ''
            },
            rename() {
                if (!this.form.rename.trim()) return
                mp.trigger('groups_rename', this.chat.id, this.form.rename)
                this.form.rename = ''
            },
            remove(charId) { mp.trigger('groups_remove', this.chat.id, charId) },
            setAdmin(charId, admin) { mp.trigger('groups_setAdmin', this.chat.id, charId, admin) },
            transfer(charId) { mp.trigger('groups_transfer', this.chat.id, charId) },
            leave() { mp.trigger('groups_leave', this.chat.id); this.window = 'list'; this.chat = null },
            /** Server: Gruppe hat sich geändert → offene Ansicht neu laden */
            changed(id) {
                if (this.chat && this.chat.id === id) mp.trigger('groups_open', id)
                else if (this.window == 'list') mp.trigger('groups_request')
            },
            newMessage(id, name, text, time, system) {
                if (this.chat && this.chat.id === id && (this.window == 'chat' || this.window == 'info')) {
                    this.chat.messages.push({ system, self: false, name, text, time })
                    this.scrollDown()
                } else if (this.window == 'list') mp.trigger('groups_request')
            },
        },
        mounted() { mp.trigger('groups_request') },
    })
</script>

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>
<style scoped>
    .grp_error { color: #ff6b6b; font-size: 12px; padding: 6px 12px; }
    .grp_empty, .grp_hint { color: #9aa0a6; font-size: 12px; padding: 8px 12px; }
    .grp_sub { color: #9aa0a6; font-size: 11px; }
    .grp_list_text { overflow: hidden; }
    .grp_system { text-align: center; color: #9aa0a6; font-size: 11px; font-style: italic; margin: 6px 12px; }
    .grp_head { color: #9aa0a6; font-size: 12px; padding: 10px 12px 4px; text-transform: uppercase; }
    .grp_member { flex-direction: column; }
    .grp_role { font-size: 11px; padding: 2px 8px; border-radius: 8px; background: #3c4043; color: #e8eaed; align-self: center; }
    .grp_role_1 { background: #1a73e8; }
    .grp_role_2 { background: #f9ab00; color: #202124; }
    .grp_actions { flex-wrap: wrap; gap: 4px; padding: 4px 0 6px; }
    .grp_btn { font-size: 11px; padding: 3px 8px; border-radius: 8px; background: #3c4043; color: #e8eaed; }
    .grp_btn_red { background: #c5221f; }
    .grp_btn_green { background: #188038; }
    .grp_callbar { align-items: center; gap: 6px; padding: 6px 12px; background: #202124; color: #e8eaed; font-size: 12px; }
    /* GRPCALL 15.12.2026: Leiste über dem Nachrichtenbereich (dieser ist absolut, z-index 10) */
    .grp_callbar { position: absolute; z-index: 12; top: 5.4vh; left: 0.7vh; width: 23.8vh; height: 3.2vh; box-sizing: border-box; padding: 0 0.8vh; font-size: 1.05vh; gap: 0.5vh; }
    .grp_callbar .grp_btn { font-size: 1vh; padding: 0.4vh 0.8vh; border: none; cursor: pointer; }
    .grp_callbar > .flex-fill { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .grp_dialog_call { margin-top: 5vh; height: 34vh; max-height: 34vh; }
    .grp_call_in { color: #3ddc84; font-size: 11px; font-weight: bold; }
    .grp_call_on { color: #8ab4f8; font-size: 11px; }
</style>
<style scoped src="../../../style/theme/gen/components/window/smartphoneApps/groups.css"></style>
<!-- UI-ALT 15.12.2026: Design „Alt“ (nur body:not(.theme-new)) – Bestandsfarben der alten Handy-Apps -->
<style scoped src="../../../style/theme/alt/groups.css"></style>
