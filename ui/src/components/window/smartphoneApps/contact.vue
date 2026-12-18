<template>
    <div>
        <!-- PHONE3 18.12.2026 (Betreiberwunsch, Aufbau wie iOS): Reiter unten „Favoriten“ (Tippen ruft an, (i) öffnet den
             Kontakt) und „Kontakte“ (Standard, nach Alphabet mit Buchstaben-Überschriften, „+“ für neuen Kontakt) -->
        <div class="sp_phone_bg_sub" v-if="window == 'contactList'">
            <div class="d-flex flex-row sp_phone_content_head">
                <div class="sp_phone_sub_cat flex-fill">{{ tab == 'favorites' ? 'Favoriten' : 'Kontakte' }}</div>
                <button v-if="tab == 'contacts'" @click="addContacts()" class="sp_phone_btn_null_bar sp_phone_add" title="Neuer Kontakt"><i class="fas fa-plus sp_phone_add_i"></i>
                </button>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_sub sp_tabbed" v-if="tab == 'favorites'">
                <div v-if="favorites.length == 0" class="ct_empty">Noch keine Favoriten. Öffne einen Kontakt und tippe auf „Favorit“.</div>
                <div v-for="contact in favorites" :key="'f' + contact.id + contact.name" class="d-flex ct_fav_row">
                    <button class="d-flex flex-fill ct_fav_main" :title="'Anrufen: ' + contact.number" @click="callNumber(contact.number)">
                        <span class="ct_mini_avatar" :style="{ background: color(contact.name) }">{{ initial(contact.name) }}</span>
                        <span class="d-flex flex-column ct_fav_text">
                            <span class="ct_list_name">{{ contact.name }}</span>
                            <span class="ct_fav_sub"><i class="fas fa-phone-alt"></i> {{ contact.number }}</span>
                        </span>
                    </button>
                    <button class="ct_info" title="Kontakt öffnen" @click="showContact(contact)"><i class="fas fa-info-circle"></i></button>
                </div>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_sub sp_tabbed" v-else>
                <div v-if="contacts.length == 0" class="ct_empty">Noch keine Kontakte. Mit „+“ legst du einen an.</div>
                <template v-for="g in grouped">
                    <div :key="'l' + g.letter" class="ct_letter">{{ g.letter }}</div>
                    <button v-for="contact in g.list" :key="'c' + contact.id + contact.name" class="d-flex ct_list_row" @click="showContact(contact)">
                        <span class="ct_mini_avatar" :style="{ background: color(contact.name) }">{{ initial(contact.name) }}</span>
                        <span class="flex-fill ct_list_name">{{ contact.name }}</span>
                        <i v-if="contact.favorite" class="fas fa-star ct_fav_mark"></i>
                    </button>
                </template>
            </div>
            <PhoneTabs :tabs="tabs" :active="tab" @select="tab = $event" />
        </div>
        <!-- PHONE2 16.12.2026 (Betreiberwunsch): Kontakt-Detailansicht neu – Avatar mit Initiale, Kacheln Anrufen/Nachricht/
             Favorit, Karten für Standort teilen („Wo ist?“), Standort per SMS (Bestand), Bearbeiten, Blockieren, Löschen -->
        <div class="sp_phone_bg_sub" v-if="window == 'showContact'">
            <div class="d-flex flex-row sp_phone_content_head">
                <button @click="showContactList()" class="d-flex sp_phone_btn_null_bar sp_phone_sub_cat_nav_l flex-fill">
                    <i class="fas fa-chevron-left sp_phone_sub_cat_nav_icon"></i> {{ tab == 'favorites' ? 'Favoriten' : 'Kontakte' }}
                </button>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_sub ct_detail">
                <div class="ct_hero">
                    <div class="ct_avatar" :style="{ background: color(showContactData.name) }">{{ initial(showContactData.name) }}</div>
                    <div class="ct_name">{{ showContactData.name }}</div>
                    <div class="ct_number">{{ showContactData.number }}</div>
                </div>

                <div class="ct_tiles">
                    <button class="ct_tile" @click="callNumber(showContactData.number)">
                        <span class="ct_tile_icon"><i class="fas fa-phone-alt"></i></span>Anrufen
                    </button>
                    <button class="ct_tile" @click="sendChatMessage(showContactData.number)">
                        <span class="ct_tile_icon"><i class="fas fa-comment"></i></span>Nachricht
                    </button>
                    <button class="ct_tile" :class="{ ct_tile_on: showContactData.favorite }" @click="toggleFavorite()">
                        <span class="ct_tile_icon"><i :class="showContactData.favorite ? 'fas fa-star' : 'far fa-star'"></i></span>Favorit
                    </button>
                </div>

                <button class="ct_row" @click="toggleShare()">
                    <span class="ct_row_icon"><i class="fas fa-map-marker-alt"></i></span>
                    <span class="ct_row_text">
                        <span class="ct_row_title">{{ shareState ? (confirm === 'share' ? 'Freigabe wirklich entziehen?' : 'Standort wird geteilt') : 'Standort teilen' }}</span>
                        <span class="ct_row_sub">{{ shareSub }}</span>
                    </span>
                    <i class="fas fa-chevron-right ct_row_arrow"></i>
                </button>
                <button class="ct_row" @click="sendLocation(showContactData.number)">
                    <span class="ct_row_icon ct_row_icon_muted"><i class="fas fa-location-arrow"></i></span>
                    <span class="ct_row_text">
                        <span class="ct_row_title">Standort per SMS</span>
                        <span class="ct_row_sub">Aktuellen Standort in den Chat senden</span>
                    </span>
                </button>
                <button class="ct_row" @click="editContactInfo()">
                    <span class="ct_row_icon ct_row_icon_muted"><i class="fas fa-pen"></i></span>
                    <span class="ct_row_text"><span class="ct_row_title">Bearbeiten</span></span>
                    <i class="fas fa-chevron-right ct_row_arrow"></i>
                </button>
                <button class="ct_row ct_danger" @click="toggleBlock()">
                    <span class="ct_row_icon"><i class="fas fa-ban"></i></span>
                    <span class="ct_row_text">
                        <span class="ct_row_title">{{ isBlocked ? 'Blockierung aufheben' : 'Nummer blockieren' }}</span>
                        <span class="ct_row_sub">{{ isBlocked ? 'Anrufe und SMS dieser Nummer werden zurzeit abgelehnt' : 'Anrufe und SMS dieser Nummer werden abgelehnt' }}</span>
                    </span>
                </button>
                <button class="ct_row ct_danger" @click="askDelete()">
                    <span class="ct_row_icon"><i class="fas fa-trash-alt"></i></span>
                    <span class="ct_row_text">
                        <span class="ct_row_title">{{ confirm === 'delete' ? 'Wirklich löschen? Erneut tippen' : 'Löschen' }}</span>
                    </span>
                </button>
            </div>
        </div>
        <div class="sp_phone_bg_sub" v-if="window == 'addContact'">
            <div class="d-flex sp_phone_content_head">
                <div class="d-flex flex-row flex-fill">
                    <button @click="showContactList()" class="d-flex sp_phone_btn_null_bar sp_phone_sub_cat_nav_l flex-fill">
                        <i class="fas fa-chevron-left sp_phone_sub_cat_nav_icon"></i> Kontakte
                    </button>
                    <button @click="saveNewContact()" class="d-flex sp_phone_btn_null_bar sp_phone_sub_cat_nav_r"><a>Speichern</a></button>
                </div>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_sub">
                <div class="sp_phone_sub_cat3 flex-fill">Kontakt erstellen</div>

                <div class="d-flex flex-row sp_phone_sub_line_b">
                    <div class="sp_phone_sub_line flex-fill">Name</div>
                    <div class="sp_phone_sub_line">
                        <input class="sp_phone_contact_input_edit" v-model="createContact.name" type="contact_name" id="contact_name">
                    </div>
                </div>

                <div class="d-flex flex-row sp_phone_sub_line_b">
                    <div class="sp_phone_sub_line flex-fill">Nummer</div>
                    <div class="sp_phone_sub_line">
                        <input class="sp_phone_contact_input_edit" v-model="createContact.number" type="contact_number" id="contact_number">
                    </div>
                </div>

            </div>
        </div>
        <div class="sp_phone_bg_sub" v-if="window == 'editContact'">
            <div class="d-flex sp_phone_content_head">
                <div class="d-flex flex-row">
                    <button class="d-flex sp_phone_btn_null_bar sp_phone_sub_cat_nav_l flex-fill" @click="showContactInfo()">
                        <i class="fas fa-chevron-left sp_phone_sub_cat_nav_icon"></i> Kontakte
                    </button>
                </div>
                <button @click="saveContact()" class="d-flex sp_phone_btn_null_bar sp_phone_sub_cat_nav_r"><a>Speichern</a></button>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_sub">
                <div class="sp_phone_sub_cat3 flex-fill">{{ showContactData.name }}</div>

                <div class="d-flex flex-row sp_phone_sub_line_b">
                    <div class="sp_phone_sub_line flex-fill">Name</div>
                    <div class="sp_phone_sub_line">
                        <input class="sp_phone_contact_input_edit" type="contact_name" id="contact_name"
                            v-model="showContactData.name">
                    </div>
                </div>

                <div class="d-flex flex-row sp_phone_sub_line_b">
                    <div class="sp_phone_sub_line flex-fill">Nummer</div>
                    <div class="sp_phone_sub_line">
                        <input class="sp_phone_contact_input_edit" type="contact_number" id="contact_number"
                            v-model="showContactData.number">
                    </div>
                </div>

            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../../windows.js"
    import PhoneTabs from "./PhoneTabs.vue"
    import { initial, letterOf, avatarColor } from "./phone-format.js"

    import {
        dragscroll
    } from 'vue-dragscroll'

    export default Windows.register({
        name: 'contact',
        directives: {
            'dragscroll': dragscroll
        },
        components: { PhoneTabs },
        props: {
            data: String
        },
        data() {
            return {
                window: "contactList",
                /** PHONE3: Reiter unten (favorites | contacts) */
                tab: "contacts",
                tabs: [{ id: "favorites", label: "Favoriten", icon: "fas fa-star" }, { id: "contacts", label: "Kontakte", icon: "fas fa-user-circle" }],
                contacts: [
                    //{ id: 1, name: "Toni", number: 504 }, 
                ],
                showContactData: null,
                // PHONE2 16.12.2026: blockierte Nummern und eigene „Wo ist?“-Freigaben (für die Detailansicht)
                blocked: [],
                sharing: [],
                confirm: "",
                showContactDataBackup: null,
                createContact: [{
                    name: "",
                    number: null
                }, ],
            }
        },
        computed: {
            /** PHONE3: alphabetisch sortiert (deutsche Sortierung) */
            sorted() {
                return [...this.contacts].sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "de", { sensitivity: "base" }))
            },
            /** PHONE3: nach Anfangsbuchstaben gruppiert, „#“ (Ziffern/Zeichen) am Ende */
            grouped() {
                const groups = []
                for (const c of this.sorted) {
                    const letter = letterOf(c.name)
                    let g = groups.find((x) => x.letter === letter)
                    if (!g) groups.push((g = { letter, list: [] }))
                    g.list.push(c)
                }
                return groups.sort((a, b) => (a.letter === "#") - (b.letter === "#") || a.letter.localeCompare(b.letter))
            },
            favorites() {
                return this.sorted.filter((c) => c.favorite)
            },
            isBlocked() {
                return !!this.showContactData && this.blocked.some(b => Number(b.number) === Number(this.showContactData.number))
            },
            shareState() {
                if (!this.showContactData) return null
                return this.sharing.find(s => Number(s.number) === Number(this.showContactData.number)) || null
            },
            shareSub() {
                const s = this.shareState
                if (!s) return "In „Wo ist?“ freigeben"
                if (this.confirm === "share") return "Erneut tippen, um die Freigabe zu beenden"
                return s.accepted ? "Sieht deinen Standort in „Wo ist?“" : "Wartet auf Annahme"
            },
        },
        methods: {
            initial(name) {
                return initial(name)
            },
            color(name) {
                return avatarColor(name)
            },
            toggleFavorite() {
                const c = this.showContactData
                if (!c || c.id < 0) return
                c.favorite = !c.favorite
                mp.trigger("smartphone_toggleFavorite", c.id, c.favorite)
            },
            toggleShare() {
                const c = this.showContactData
                if (!c) return
                const s = this.shareState
                if (!s) { this.confirm = ""; mp.trigger("whereis_share", Number(c.number)); return }
                if (this.confirm !== "share") { this.confirm = "share"; return }
                this.confirm = ""
                mp.trigger("whereis_revoke", s.id)
            },
            toggleBlock() {
                const c = this.showContactData
                if (!c) return
                if (this.isBlocked) mp.trigger("smartphone_unblockNumber", Number(c.number))
                else mp.trigger("smartphone_blockNumber", Number(c.number))
            },
            askDelete() {
                if (this.confirm !== "delete") { this.confirm = "delete"; return }
                this.confirm = ""
                this.deleteContact(this.showContactData.id)
            },
            setBlocked(list) {
                this.blocked = Array.isArray(list) ? list : []
            },
            setWhereis(data) {
                this.sharing = data && Array.isArray(data.sharing) ? data.sharing : []
            },
            showContact: function (contact) {
                this.confirm = ""
                this.showContactData = contact
                this.showContactDataBackup = contact
                this.window = "showContact"
            },
            /** PHONE3: optional mit Nummer (Ziffernblock → „Nummer hinzufügen“) */
            addContacts: function (number) {
                this.window = "addContact"
                this.createContact.name = ""
                this.createContact.number = number != null && /^\d{1,9}$/.test(String(number)) ? Number(number) : null
            },
            saveContact(){
                for(var i = 0; i < this.contacts.length;i++){
                    if(this.contacts[i].id == this.showContactData.id){
                        this.contacts[i].name = this.showContactData.name
                        this.contacts[i].number = this.showContactData.number
                    } 
                }
                // Audit 12.12.2026: lokal eingefügter Kontakt (id -1) ist dem Server noch unbekannt – nicht senden
                if (this.showContactData.id >= 0) mp.trigger('smartphone_editContact', this.showContactData.id, this.showContactData.name, this.showContactData.number)
                this.showContactInfo()
            },
            saveNewContact(){
                // Audit 12.12.2026: nur gültige Eingaben (Name nicht leer, Nummer ganzzahlig > 0) senden und lokal einfügen;
                // die echte ID kommt mit der neuen Liste vom Server (smartphone_setContacts → setContactData)
                const name = String(this.createContact.name == null ? "" : this.createContact.name).trim()
                const number = Number(this.createContact.number)
                if (name === "" || name.length > 128 || !Number.isInteger(number) || number <= 0 || number > 2147483647) return
                mp.trigger('smartphone_addNewContact', name, number)

                var temp = new Object();
                temp["id"] = -1;
                temp["number"] = number;
                temp["name"] = name;

                this.contacts.push(temp);

                this.createContact.name = ""
                this.createContact.number = null
                this.window = "contactList"
            },
            showContactList: function () {
                this.window = "contactList"
            },
            setContactData: function (data) {
                this.window = "contactList"
                this.contacts = JSON.parse(JSON.stringify(data))
            },
            editContactInfo() {
                this.window = "editContact"
            },
            callNumber(calledNumber) { //calledNumber
                mp.trigger('smartphone_callContact', calledNumber)
            },
            showContactInfo() {
                this.window = "showContact"
                this.showContactData = this.showContactDataBackup
            },
            sendChatMessage(num){ //num
                mp.trigger('smartphone_getChat', num)
            },
            sendLocation(num){ //num
                mp.trigger('smartphone_sendLocationChat', num)
            },
            deleteContact(contactID) {
                if(contactID >= 0){ // Audit 12.12.2026: auch andere negative (lokale) IDs nicht senden
                    mp.trigger('smartphone_deleteContact', contactID)
                    mp.trigger('smartphone_requestContacts')
                    this.window = "contactList"
                }
            }
        },
        mounted: function () {
            mp.trigger('smartphone_requestContacts')
            mp.trigger('smartphone_requestBlocked')
            mp.trigger('whereis_request')
        }
    })
</script>

<!-- Add "scoped" attribute to limit CSS to this component only -->

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>
<!-- PHONE2 16.12.2026: Kontakt-Detailansicht – Design „Alt“ (Bestandsfarben der Handy-Apps) -->
<style scoped>
.ct_fav_mark { font-size: 0.85vh; color: #b7c732; margin-left: 0.3vh; }
/* PHONE3 18.12.2026: Listen Kontakte/Favoriten */
.ct_empty { color: rgba(175, 194, 208, 0.8); font-size: 1.1vh; padding: 1.5vh 1vh; text-align: center; }
.ct_letter { position: sticky; top: 0; z-index: 1; padding: 0.35vh 0.8vh; font-size: 1vh; font-weight: 700; color: #8cc3e3; background: rgba(30, 39, 46, 0.92); border-bottom: 0.1vh solid rgba(175, 194, 208, 0.15); }
.ct_list_row, .ct_fav_main { width: 100%; align-items: center; gap: 0.8vh; padding: 0.6vh 0.8vh; border: 0; background: transparent; text-align: left; cursor: pointer; outline: none; min-width: 0; }
.ct_list_row { border-bottom: 0.1vh solid rgba(175, 194, 208, 0.12); }
.ct_list_row:hover, .ct_fav_main:hover { background: rgba(79, 108, 130, 0.25); }
.ct_mini_avatar { flex: none; width: 2.8vh; height: 2.8vh; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: #fff; font-size: 1.2vh; font-weight: 700; }
.ct_list_name { color: #fff; font-size: 1.2vh; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.ct_fav_row { align-items: center; border-bottom: 0.1vh solid rgba(175, 194, 208, 0.12); }
.ct_fav_text { min-width: 0; }
.ct_fav_sub { color: #afc2d0; font-size: 0.95vh; }
.ct_fav_sub i { font-size: 0.75vh; margin-right: 0.2vh; }
.ct_info { flex: none; border: 0; background: transparent; color: #8cc3e3; font-size: 1.6vh; padding: 0.6vh 0.9vh; cursor: pointer; outline: none; }
.ct_info:hover { color: #fff; }
.ct_detail { padding-bottom: 1vh; }
.ct_hero { display: flex; flex-direction: column; align-items: center; padding: 1.2vh 0 1vh; }
.ct_avatar { width: 6.4vh; height: 6.4vh; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 2.6vh; font-weight: 600; color: #fff; background: rgba(79, 108, 130, 0.85); }
.ct_name { margin-top: 0.8vh; font-size: 1.7vh; font-weight: 700; color: #fff; text-align: center; overflow-wrap: anywhere; padding: 0 1vh; }
.ct_number { margin-top: 0.2vh; font-size: 1.15vh; color: #afc2d0; letter-spacing: 0.05vh; }
.ct_tiles { display: flex; gap: 0.6vh; padding: 0 0.8vh 0.8vh; }
.ct_tile { flex: 1 1 0; display: flex; flex-direction: column; align-items: center; gap: 0.5vh; padding: 0.9vh 0 0.8vh; border-radius: 0.5vh; border: 0.1vh solid rgba(0, 0, 0, 0.2); background: rgba(0, 0, 0, 0.35); color: #fff; font-size: 0.95vh; font-weight: 600; cursor: pointer; outline: none; }
.ct_tile:hover { background: rgba(0, 0, 0, 0.5); }
.ct_tile_icon { width: 3vh; height: 3vh; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 1.25vh; color: #afc2d0; background: rgba(79, 108, 130, 0.45); }
.ct_tile_on .ct_tile_icon { color: #fec627; }
.ct_row { display: flex; align-items: center; gap: 0.8vh; width: calc(100% - 1.6vh); margin: 0 0.8vh 0.6vh; padding: 0.8vh 0.9vh; border-radius: 0.5vh; border: 0.1vh solid rgba(0, 0, 0, 0.2); background: rgba(0, 0, 0, 0.35); color: #fff; text-align: left; cursor: pointer; outline: none; }
.ct_row:hover { background: rgba(0, 0, 0, 0.5); }
.ct_row_icon { flex: none; width: 2.8vh; height: 2.8vh; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 1.15vh; color: #afc2d0; background: rgba(79, 108, 130, 0.45); }
.ct_row_icon_muted { color: #afc2d0; background: rgba(255, 255, 255, 0.08); }
.ct_row_text { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.ct_row_title { font-size: 1.2vh; font-weight: 600; }
.ct_row_sub { font-size: 0.9vh; color: #afc2d0; margin-top: 0.15vh; }
.ct_row_arrow { flex: none; font-size: 0.9vh; color: #afc2d0; }
.ct_danger .ct_row_title { color: #bd7171; }
.ct_danger .ct_row_icon { color: #bd7171; background: rgba(130, 79, 79, 0.35); }
</style>
<style scoped src="../../../style/theme/gen/components/window/smartphoneApps/contact.css"></style>
<!-- PHONE2: Design „Neu“ (eigener Block – der Theme-Generator überspringt Blöcke mit body.theme-new-phone) -->
<style scoped>
body.theme-new-phone .ct_avatar { background: var(--iv-surface-3); color: var(--iv-text); box-shadow: 0 0.4vh 1.2vh rgba(0, 0, 0, 0.35); }
body.theme-new-phone .ct_number { color: var(--iv-muted); }
body.theme-new-phone .ct_tile, body.theme-new-phone .ct_row { border-radius: 1.2vh; border: 0.1vh solid var(--iv-border); background: rgba(var(--iv-surface-rgb), 0.55); }
body.theme-new-phone .ct_tile:hover, body.theme-new-phone .ct_row:hover { background: rgba(var(--iv-surface-rgb), 0.8); border-color: var(--iv-border-strong); }
body.theme-new-phone .ct_tile_icon, body.theme-new-phone .ct_row_icon { color: var(--iv-accent); background: rgba(var(--iv-accent-rgb), 0.16); }
body.theme-new-phone .ct_row_icon_muted { color: var(--iv-text); background: rgba(var(--iv-text-rgb), 0.08); }
body.theme-new-phone .ct_tile_on .ct_tile_icon { color: var(--iv-warn); background: rgba(var(--iv-warn-rgb), 0.18); }
body.theme-new-phone .ct_row_sub, body.theme-new-phone .ct_row_arrow { color: var(--iv-muted); }
body.theme-new-phone .ct_danger .ct_row_title { color: var(--iv-danger-light); }
body.theme-new-phone .ct_danger .ct_row_icon { color: var(--iv-danger-light); background: rgba(var(--iv-danger-rgb), 0.16); }
body.theme-new-phone .ct_fav_mark { color: var(--iv-warn); }
body.theme-new-phone .ct_letter { color: var(--iv-accent-light); background: rgba(13, 18, 30, 0.95); border-bottom-color: rgba(255, 255, 255, 0.07); }
body.theme-new-phone .ct_list_row, body.theme-new-phone .ct_fav_row { border-bottom-color: rgba(255, 255, 255, 0.07); }
body.theme-new-phone .ct_list_row:hover, body.theme-new-phone .ct_fav_main:hover { background: rgba(255, 255, 255, 0.05); }
body.theme-new-phone .ct_fav_sub, body.theme-new-phone .ct_empty { color: rgba(255, 255, 255, 0.5); }
body.theme-new-phone .ct_info { color: var(--iv-accent-light); }
</style>
