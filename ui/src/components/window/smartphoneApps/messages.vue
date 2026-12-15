<template>
    <div>
        <!-- APPMERGE 15.12.2026 (Betreiberwunsch): Gruppen sind keine eigene App mehr, sondern Reiter der Nachrichten-App -->
        <groups v-if="window == 'menu' && tab == 'groups'" :tabs="tabs" @tab="tab = $event" />
        <div v-if="window == 'menu' && tab == 'chats'">
            <div class="sp_phone_bg_sub">
                <div class="d-flex sp_phone_content_head">
                    <PhoneTabs :tabs="tabs" active="chats" @select="tab = $event" />
                </div>

                <div v-dragscroll="true" class="sp_phone_content_sub">
                    <div v-for="msg in msgData" :key="msg.time">
                        <button @click="showSMS(msg.chatID, msg.charID, -1)" class="d-flex sp_phone_btn_null sp_phone_msg_sub">
                            <div class="d-flex sp_phone_msg_i"><i class="fas fa-comments sp_phone_msg_icon"></i>
                            </div>
                            <div class="d-flex sp_phone_msg_name flex-fill">{{msg.name}}</div>
                            <div class="d-flex sp_phone_msg_date">{{msg.time.split('T')[0].split('-')[2] + "." + msg.time.split('T')[0].split('-')[1] + "." + msg.time.split('T')[0].split('-')[0] + " " + msg.time.split('T')[1].split('.')[0]}}</div>
                        </button>
                    </div>
                </div>
            </div>
        </div>
        <div v-if="window == 'sms'">
            <div class="d-flex sp_phone_content_head">
                <div class="d-flex sp_phone_sub_cat_nav flex-fill">
                    <div class="d-flex flex-row flex-fill">
                        <button @click="showSMSMenu()" class="d-flex sp_phone_btn_null_bar sp_phone_sub_cat_nav_l flex-fill">
                            <i class="fas fa-chevron-left sp_phone_sub_cat_nav_icon"></i> Nachrichten
                        </button>
                        <div class="d-flex sp_phone_sub_cat_nav_r">
                            <button @click="callNumber()" class="sp_phone_btn_null_apps sp_phone_msg_i_call">
                                <i class="fas fa-phone-alt sp_phone_msg_icon_call"></i>
                            </button>
                            <button @click="deleteChat()" class="sp_phone_btn_null_apps sp_phone_msg_i_del">
                                <i class="fas fa-trash-alt sp_phone_msg_icon_del"></i>
                            </button>
                            <button @click="sendNavigation()" class="sp_phone_btn_null_apps sp_phone_nav">
                                <i class="fas fa-location-arrow sp_phone_msg_icon_del"></i>
                            </button>
                        </div>
                    </div>
                </div>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_msgdialog" id="sp_phone_msgChats">
                <div v-if="chat.length >= 1">
                    <div v-for="msg in chat" :key="msg.id">
                        <div class="sp_phone_msg_dialog_me" v-if="!msg.self">
                            <div class="d-flex sp_phone_msg_dialog_me_line">
                                <div class="sp_phone_msg_dialog_me_name flex-fill">{{ msg.name }}</div>
                                <div class="sp_phone_msg_dialog_me_date">{{ msg.time }}</div>
                            </div>
                            <div class="d-flex flex-column sp_phone_msg_dialog_me_text">
                                <div v-if="msg.text.indexOf('LOC$$') >= 0" v-on:click="navigate(msg.text)">
                                    <i class="fas fa-location-arrow sp_phone_msg_icon_del"></i>
                                </div>
                                <div v-else>
                                    <div v-html="checkEmoji(msg.text)"></div>
                                </div>
                            </div>
                        </div>

                        <div class="sp_phone_msg_dialog_you" v-if="msg.self">
                            <div class="d-flex sp_phone_msg_dialog_you_line">
                                <div class="sp_phone_msg_dialog_you_name flex-fill">Ich</div>
                                <div class="sp_phone_msg_dialog_you_date">{{ msg.time }}</div>
                            </div>
                            <div class="d-flex flex-column sp_phone_msg_dialog_you_text">
                                <div v-if="msg.text.indexOf('LOC$$') >= 0" v-on:click="navigate(msg.text)">
                                    <i class="fas fa-location-arrow sp_phone_msg_icon_del"></i>
                                </div>
                                <div v-else>
                                    <div v-html="checkEmoji(msg.text)"></div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

            </div>
            <div v-if="showEmojiWindow" class="d-flex smartphone_emoji_list">
                <div style="smartphone_emoji_content">
                    <img width="24" height="24" v-on:click="addEmoji('</3')" :src="path('broken')" />
                    <img width="24" height="24" v-on:click="addEmoji(':cool')" :src="path('cool')" />
                    <img width="24" height="24" v-on:click="addEmoji(':*')" :src="path('kiss')" />
                    <img width="24" height="24" v-on:click="addEmoji(':D')" :src="path('laugh')" />
                    <img width="24" height="24" v-on:click="addEmoji('<3')" :src="path('love')" />
                    <img width="24" height="24" v-on:click="addEmoji(';(')" :src="path('cry')" />
                    <img width="24" height="24" v-on:click="addEmoji(';)')" :src="path('twink')" />
                    <img width="24" height="24" v-on:click="addEmoji(':(')" :src="path('sad')" />
                    <img width="24" height="24" v-on:click="addEmoji(':)')" :src="path('smile')" />
                    <img width="24" height="24" v-on:click="addEmoji(':shit')" :src="path('shit')" />
                    <img width="24" height="24" v-on:click="addEmoji(':toung')" :src="path('toung2')" />
                    <img width="24" height="24" v-on:click="addEmoji(':P')" :src="path('toung1')" />
                    <img width="24" height="24" v-on:click="addEmoji('*-*')" :src="path('heard')" />
                    <img width="24" height="24" v-on:click="addEmoji(':angry')" :src="path('angry')" />
                    <!--<img width="24" height="24" v-on:click="addEmoji(':clown')" :src="path('clown')" />-->
                    <img width="24" height="24" v-on:click="addEmoji(':depressed')" :src="path('depressed')" />
                    <img width="24" height="24" v-on:click="addEmoji(':drunk')" :src="path('drunk')" />
                    <img width="24" height="24" v-on:click="addEmoji(':party')" :src="path('party')" />
                    <img width="24" height="24" v-on:click="addEmoji(':sleep')" :src="path('sleep')" />
                    <img width="24" height="24" v-on:click="addEmoji(':spit')" :src="path('spit')" />
                    <img width="24" height="24" v-on:click="addEmoji(':raindrop')" :src="path('raindrop')" />
                    <img width="24" height="24" v-on:click="addEmoji(':aubergine')" :src="path('aubergine')" />
                </div>
            </div>
            <div class="d-flex sp_phone_msg_pre_input">
                <div class="d-flex"><input v-on:keyup.enter="sendSMS()" v-model="smsText" class="sp_phone_msg_input" id="normal" type="text"></div>
                <button @click="showEmoji()" class="d-flex sp_phone_msg_emojibtn"></button>
                <button @click="sendSMS()" class="d-flex sp_phone_msg_sendbtn"><i class="fas fa-paper-plane"></i></button>
            </div>
        </div>
    </div>
</template>     

<script>
    import Windows from "../../windows.js"
    import PhoneTabs from "./PhoneTabs.vue"
    import groups from "./groups.vue"

    import {
        dragscroll
    } from 'vue-dragscroll'

    export default Windows.register({
        name: 'messages',
        components: { PhoneTabs, groups },
        directives: {
            'dragscroll': dragscroll
        },
        props: {
            data: String
        },
        data() {
            return {
                window: "menu",
                /** APPMERGE: Reiter der Übersicht (chats | groups) */
                tab: "chats",
                tabs: [{ id: "chats", label: "Chats" }, { id: "groups", label: "Gruppen" }],
                msgData: [
                    //{ chatID: 3, charID: 3, number: 3, name: "Thomas Mayer", time: "19.03.2020" }, 
                ],
                chat: [
                    //{ time: "19.03.2020 12:20", text: "Was geht ab bruder", self: true, name: "", number: 3333 }, 
                ],
                selectedChatID: -1,
                selectedCharID: -1,
                selectedNumber: -1,
                smsText: "",
                callableNumber: -1,
                newChat: false,
                showEmojiWindow: false
            }
        },
        methods: {
            /**
             * APPMERGE 15.12.2026: Gruppe direkt öffnen (Klick auf die Island bei Gruppennachricht/-anruf, Smartphone.vue).
             * Ohne ID nur der Gruppen-Reiter.
             */
            openGroup(id) {
                this.window = "menu"
                this.tab = "groups"
                const gid = Number(id)
                if (gid > 0) mp.trigger("groups_open", gid)
            },
            showSMSMenu() {
                mp.trigger('smartphone_requestChats')
            },
            callNumber() {
                if (this.callableNumber != -1)
                    mp.trigger('smartphone_callContact', this.callableNumber)
            },
            setChat(num) {
                // neuer Chat über die Kontakte: noch keine Chat-ID, nichts vom zuletzt geöffneten Chat übernehmen
                this.window = "sms"
                this.selectedNumber = num
                this.selectedCharID = num
                this.selectedChatID = -1
                this.callableNumber = num
                this.chat = []
                this.smsText = ""
                this.newChat = true
            },
            addEmoji(emoji) {
                this.smsText += " " + emoji + " "
            },
            showEmoji() {
                this.showEmojiWindow = !this.showEmojiWindow
            },
            deleteChat() {
                // Audit 12.12.2026: Chat ohne Server-ID (-1) existiert noch nicht – nichts senden
                if (this.selectedChatID >= 0) mp.trigger('smartphone_deleteChat', this.selectedChatID)
                this.window = "menu"
                mp.trigger('smartphone_requestChats')
            },
            showSMS(chatID, charID) {
                this.selectedChatID = chatID;
                this.selectedCharID = charID;
                this.window = "sms"
                mp.trigger('smartphone_requestChat', chatID)
            },
            showSMS(chatID, charID) {
                this.selectedChatID = chatID;
                this.selectedCharID = charID;
                this.window = "sms"
                mp.trigger('smartphone_requestChat', chatID)
            },
            path: function (img) {
                // Navigation-Icon: ICONS-v2 15.12.2026 auf die neue SVG umgestellt (vorher icons/smartphone/navigation.png)
                if (img === 'navigation') {
                    return 'icons/v2/smartphone/navigation.svg'
                }
                
                // Mapping für Emoji-Dateinamen (Code verwendet klein, Dateien sind groß geschrieben)
                const emojiMap = {
                    'broken': 'Broken',
                    'cool': 'Cool',
                    'kiss': 'Kiss',
                    'laugh': 'Laugh',
                    'love': 'Love',
                    'cry': 'Cry',
                    'twink': 'Winkingface',
                    'sad': 'Sad',
                    'smile': 'Smilingface',
                    'shit': 'Shit',
                    'toung2': 'Tongue2',
                    'toung1': 'Tongue',
                    'heard': 'Heard',
                    'angry': 'Furious',
                    'clown': 'Clown',
                    'depressed': 'Disappointed',
                    'drunk': 'Drunk',
                    'party': 'Party',
                    'sleep': 'Sleep',
                    'spit': 'Spit',
                    'raindrop': 'Drops',
                    'aubergine': 'Aubergine'
                };
                
                const fileName = emojiMap[img] || (img.charAt(0).toUpperCase() + img.slice(1));
                return 'icons/emoji/' + fileName + '.png'
            },
            navigate(text){
                mp.trigger('smartphone_locate', parseInt(text.substr(5,text.length-1).split("X")[0]), parseInt(text.substr(5,text.length-1).split("X")[1]))
            },
            sendNavigation(){
                this.showEmojiWindow = false
                // neuer Chat: Chat-ID 0 + Nummer, der Server legt den Chat an (Fix 12.12.2026, vorher -1 → abgelehnt)
                if (this.newChat || this.selectedChatID < 0) {
                    if (this.selectedNumber <= 0) return
                    mp.trigger('smartphone_sendSMSNavigation', 0, this.selectedNumber)
                    // Audit 12.12.2026: newChat bleibt bis Smartphone_sendInformationData die Chat-ID liefert
                } else {
                    mp.trigger('smartphone_sendSMSNavigation', this.selectedChatID, Math.max(0, this.callableNumber))
                }
                mp.trigger('smartphone_requestNavigationSMS')
            },
            setNavigationText(x,y){
                var temp = new Object();
                temp["time"] = "Gerade";
                temp["text"] = "LOC$$"+x+"X"+y;
                temp["self"] = true;
                temp["name"] = "";

                this.chat.push(temp);
            },
            insertNewText(name, text, chatID){
                console.log(this.selectedChatID)
                console.log(chatID)
                if(this.selectedChatID == chatID){
                    var temp = new Object();
                    temp["time"] = "Gerade";
                    temp["text"] = text;
                    temp["self"] = false;
                    temp["name"] = name;

                    this.chat.push(temp);
                }
            },
            createEmoji(emoji, isBig){
                var img = "";

                if(isBig)
                    img = '<img width="48" height="48" src="' + this.path(emoji) + '">';
                else
                    img = '<img width="22" height="22" src="' + this.path(emoji) + '">';

                return '<div class="emodji" style="display: inline-block;">' + img + '</div>'
            },
            checkEmoji(text){
                const replacedContent = text.split(' ')
                var newText = "";
                for(var i = 0; i < replacedContent.length;i++){
                    newText += replacedContent[i].replace("</3", this.createEmoji('broken', (text.length == 3)))
                    .replace(":cool", this.createEmoji('cool', (text.length == 5 ? true : false)))
                    .replace(":*", this.createEmoji('kiss', (text.length == 2 ? true : false))) 
                    .replace(":D", this.createEmoji('laugh', (text.length == 2 ? true : false)))
                    .replace("<3", this.createEmoji('love', (text.length == 2 ? true : false)))
                    .replace(";(", this.createEmoji('cry', (text.length == 2 ? true : false)))   
                    .replace(";)", this.createEmoji('twink', (text.length == 2 ? true : false)))   
                    .replace(":(", this.createEmoji('sad', (text.length == 2 ? true : false)))   
                    .replace(":)", this.createEmoji('smile', (text.length == 2 ? true : false)))   
                    .replace(":shit", this.createEmoji('shit', (text.length == 5 ? true : false)))   
                    .replace(":toung", this.createEmoji('toung2', (text.length == 6 ? true : false)))   
                    .replace(":P", this.createEmoji('toung1', (text.length == 2 ? true : false)))   
                    .replace("*-*", this.createEmoji('heard', (text.length == 3 ? true : false)))   
                    .replace(":angry", this.createEmoji('angry', (text.length == 6 ? true : false)))   
                    .replace(":clown", this.createEmoji('clown', (text.length == 6 ? true : false)))   
                    .replace(":depressed", this.createEmoji('depressed', (text.length == 10 ? true : false)))   
                    .replace(":drunk", this.createEmoji('drunk', (text.length == 6 ? true : false)))   
                    .replace(":party", this.createEmoji('party', (text.length == 6 ? true : false)))   
                    .replace(":sleep", this.createEmoji('sleep', (text.length == 6 ? true : false)))   
                    .replace(":spit", this.createEmoji('spit', (text.length == 5 ? true : false)))    
                    .replace(":raindrop", this.createEmoji('raindrop', (text.length == 9 ? true : false)))   
                    .replace(":aubergine", this.createEmoji('aubergine', (text.length == 10 ? true : false))) + " "
                }  
                return newText
            },
            setSmsData(data) {
                this.window = "sms"
                this.smsText = ""
                this.chat = JSON.parse(JSON.stringify(data))
                this.scrollBottom()
                this.newChat = false

                this.callableNumber = -1 // nicht die Nummer des vorher geöffneten Chats behalten
                for (var i = 0; i < this.chat.length; i++) {
                    if (!this.chat[i].self) {
                        this.callableNumber = this.chat[i].number
                        i = this.chat.length - 1
                    }
                }
            },
            setSmsMenuData(data) {
                this.window = "menu"
                this.msgData = JSON.parse(JSON.stringify(data))
            },
            sendChatInformationData(chatID){
                this.selectedChatID = chatID
                // Audit 12.12.2026: erst mit gültiger Chat-ID vom Neu-Chat-Weg auf smartphone_sendSMS wechseln
                if (Number(chatID) >= 0) this.newChat = false
            },
            sendSMS() {
                // Audit 12.12.2026: Schutz prüfte this.chatID (gibt es nicht); solange keine Chat-ID da ist, über den
                // Neu-Chat-Weg senden (Server findet einen bestehenden Chat zur Nummer selbst) statt sendSMS(-1, …)
                const pendingNewChat = this.newChat || this.selectedChatID < 0
                if (!pendingNewChat || this.selectedNumber > 0) {
                    if (this.smsText != "") {

                        if (pendingNewChat) {
                            mp.trigger('smartphone_sendNewSMS', this.selectedNumber, this.smsText)
                        } else {
                            mp.trigger('smartphone_sendSMS', this.selectedChatID, this.selectedCharID, this.smsText)
                        }
                        
                        var temp = new Object();
                        temp["time"] = "Gerade";
                        temp["text"] = this.smsText;
                        temp["self"] = true;
                        temp["name"] = "";

                        this.chat.push(temp);
                        this.smsText = ""
                        
                        this.showEmojiWindow = false
                    }
                }
                this.scrollBottom()
            },
            // 15.12.2026 (Client-Fehlerlog „Cannot read properties of null (reading 'scrollHeight')“): der Verlauf
            // #sp_phone_msgChats gibt es nur in der Chat-Ansicht (window == 'sms'). In der Chatliste (updated nach
            // setSmsMenuData) und in setSmsData vor dem Neuzeichnen fehlt er → nur scrollen, wenn vorhanden; das
            // updated() nach dem Neuzeichnen scrollt dann wie bisher ans Ende.
            scrollBottom() {
                var container = document.querySelector("#sp_phone_msgChats");
                if (container) container.scrollTop = container.scrollHeight;
            }
        },
        mounted: function () {
            mp.trigger('smartphone_requestChats')
        },
        updated: function () {
            if (!this.newChat) this.scrollBottom()
        }
    })
</script>

<!-- Add "scoped" attribute to limit CSS to this component only -->

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>