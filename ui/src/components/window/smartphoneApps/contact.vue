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
                    <div class="sp_phone_sub_line flex-fill">{{ contact.name }}</div>
                    <div class="sp_phone_sub_line_ar"><i class="fas fa-angle-right sp_phone_add_ar"></i></div>
                </button>
            </div>
        </div>
        <div class="sp_phone_bg_sub" v-if="window == 'showContact'">
            <div class="d-flex flex-row sp_phone_content_head">
                <button @click="showContactList()" class="d-flex sp_phone_btn_null_bar sp_phone_sub_cat_nav_l flex-fill">
                    <i class="fas fa-chevron-left sp_phone_sub_cat_nav_icon"></i> Kontakte
                </button>
                <button @click="editContactInfo()" class="d-flex sp_phone_btn_null_bar sp_phone_sub_cat_nav_r flex-fill">
                    Bearbeiten
                </button>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_sub">
                <div class="sp_phone_sub_cat3 flex-fill">{{ showContactData.name }}</div>
                <div class="d-flex flex-row sp_phone_contact">
                <button @click="callNumber(showContactData.number)" class="sp_phone_btn_null_dial sp_phone_circle"><i class="fas fa-phone-alt sp_phone_add_c"></i></button>
                <button @click="sendChatMessage(showContactData.number)" class="sp_phone_btn_null_dial sp_phone_circle"><i class="fas fa-comment sp_phone_add_c"></i></button>
                <button class="sp_phone_btn_null_dial sp_phone_circle"><i class="fas fa-star sp_phone_add_c"></i></button>
                </div>

                <div class="d-flex flex-row sp_phone_sub_line_b">
                    <div class="sp_phone_sub_line flex-fill">Nummer</div>
                    <div class="sp_phone_sub_line flex-end">{{ showContactData.number }}</div>
                </div>
                <!--
                    <div @click="callNumber(showContactData.number)" class="sp_phone_sub_line_c text-center">
                        <div class="sp_phone_sub_line_nc flex-fill">Anrufen</div>
                    </div>
                    <div class="sp_phone_sub_line_c text-center">
                        <div class="sp_phone_sub_line_nc flex-fill">Nachricht senden</div>
                    </div>
                    <div class="sp_phone_sub_line_c text-center">
                        <div class="sp_phone_sub_line_nc flex-fill">Zu Favoriten</div>
                    </div>
                    <div class="sp_phone_sub_line_c text-center">
                        <div class="sp_phone_sub_line_nc flex-fill">Kontakt teilen</div>
                    </div> 
                -->
                <div class="sp_phone_sub_line_c text-center">
                    <div @click="sendLocation(showContactData.number)" class="sp_phone_sub_line_nc flex-fill">Standort teilen</div>
                </div>
                <button class="sp_phone_btn_del sp_phone_sub_line_del text-center" @click="deleteContact(showContactData.id)">
                    <div class="sp_phone_sub_line_nc flex-fill">Kontakt löschen</div>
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
                showContactDataBackup: null,
                createContact: [{
                    name: "",
                    number: null
                }, ],
            }
        },
        methods: {
            showContact: function (contact) {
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
        }
    })
</script>

<!-- Add "scoped" attribute to limit CSS to this component only -->

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>