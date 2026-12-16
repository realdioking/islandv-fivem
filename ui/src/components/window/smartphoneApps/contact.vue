<template>
    <div>
        <div class="sp_phone_bg_sub" v-if="window == 'contactList'">
            <div class="d-flex flex-row sp_phone_content_head">
                <div class="sp_phone_sub_cat flex-fill">Kontakte</div>
                <button @click="addContacts()" class="sp_phone_btn_null_bar sp_phone_add"><i class="fas fa-plus sp_phone_add_i"></i>
                </button>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_sub">
                <button v-for="contact in contacts" :key="contact.name" class="d-flex flex-row sp_phone_btn_null sp_phone_sub_line_b"
                    @click="showContact(contact)">
                    <div class="sp_phone_sub_line flex-fill">{{ contact.name }} <i v-if="contact.favorite" class="fas fa-star ct_fav_mark"></i></div>
                    <div class="sp_phone_sub_line_ar"><i class="fas fa-angle-right sp_phone_add_ar"></i></div>
                </button>
            </div>
        </div>
        <!-- PHONE2 16.12.2026 (Betreiberwunsch): Kontakt-Detailansicht neu – Avatar mit Initiale, Kacheln Anrufen/Nachricht/
             Favorit, Karten für Standort teilen („Wo ist?“), Standort per SMS (Bestand), Bearbeiten, Blockieren, Löschen -->
        <div class="sp_phone_bg_sub" v-if="window == 'showContact'">
            <div class="d-flex flex-row sp_phone_content_head">
                <button @click="showContactList()" class="d-flex sp_phone_btn_null_bar sp_phone_sub_cat_nav_l flex-fill">
                    <i class="fas fa-chevron-left sp_phone_sub_cat_nav_icon"></i> Kontakte
                </button>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_sub ct_detail">
                <div class="ct_hero">
                    <div class="ct_avatar">{{ initial(showContactData.name) }}</div>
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

    import {
        dragscroll
    } from 'vue-dragscroll'

    export default Windows.register({
        name: 'contact',
        directives: {
            'dragscroll': dragscroll
        },
        props: {
            data: String
        },
        data() {
            return {
                window: "contactList",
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
                const t = String(name == null ? "" : name).trim()
                return t ? t.charAt(0).toUpperCase() : "#"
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
            addContacts: function () {
                this.window = "addContact"
                this.createContact.name = ""
                this.createContact.number = null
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
</style>
