<template>
    <div>
        <!-- APPMERGE 15.12.2026 (Betreiberwunsch): Gruppen sind keine eigene App mehr, sondern Reiter der Nachrichten-App -->
        <groups v-if="window == 'menu' && tab == 'groups'" :tabs="tabs" @tab="tab = $event" />
        <!-- PHONE3 18.12.2026 (Betreiberwunsch, Aufbau wie iOS): Chatliste mit Avatar, Name, Zeit; Reiter Chats/Gruppen unten -->
        <div v-if="window == 'menu' && tab == 'chats'">
            <div class="sp_phone_bg_sub">
                <div class="d-flex sp_phone_content_head">
                    <div class="sp_phone_sub_cat flex-fill">Nachrichten</div>
                </div>

                <div v-dragscroll="true" class="sp_phone_content_sub sp_tabbed">
                    <div v-if="msgData.length == 0" class="mc_empty">Noch keine Nachrichten. Schreib jemandem über die Kontakte.</div>
                    <button v-for="msg in msgData" :key="msg.chatID" @click="showSMS(msg.chatID, msg.charID, msg.name)" class="d-flex mc_list_row">
                        <span class="mc_avatar" :style="{ background: color(msg.name) }">{{ initial(msg.name) }}</span>
                        <span class="d-flex flex-column flex-fill mc_list_text">
                            <span class="d-flex mc_list_top">
                                <span class="flex-fill mc_list_name">{{ msg.name }}</span>
                                <span class="mc_list_time">{{ when(msg.time) }}</span>
                                <i class="fas fa-chevron-right mc_list_arrow"></i>
                            </span>
                            <span v-if="String(msg.charID) !== String(msg.name)" class="mc_list_sub">{{ msg.charID }}</span>
                        </span>
                    </button>
                </div>
                <PhoneTabs :tabs="tabs" active="chats" @select="tab = $event" />
            </div>
        </div>
        <!-- PHONE3: Chat wie iMessage – Kopf mit Avatar/Name, rechts nur Löschen; Blasen links/rechts; unten „+“ (Emoji,
             Standort, Anrufen), Eingabe und Senden, bündig mit dem Bildschirmrand -->
        <div v-if="window == 'sms'" class="sp_phone_bg_sub mc_chat">
            <div class="d-flex sp_phone_content_head mc_head">
                <button @click="showSMSMenu()" class="mc_back" title="Zurück"><i class="fas fa-chevron-left"></i></button>
                <div class="d-flex flex-column mc_head_mid">
                    <span class="mc_avatar mc_avatar_s" :style="{ background: color(chatTitle) }">{{ initial(chatTitle) }}</span>
                    <span class="mc_head_name">{{ chatTitle }}</span>
                </div>
                <button @click="deleteChat()" class="mc_del" :title="confirmDelete ? 'Erneut tippen zum Löschen' : 'Chat löschen'" :class="{ mc_del_on: confirmDelete }">
                    <i class="fas fa-trash-alt"></i>
                </button>
            </div>
            <div v-dragscroll="true" class="mc_list" :class="{ mc_list_panel: showEmojiWindow }" id="sp_phone_msgChats" @click="plusOpen = false; showEmojiWindow = false">
                <div v-for="(msg, i) in chat" :key="msg.id || 'n' + i" class="d-flex flex-column mc_row" :class="msg.self ? 'mc_self' : 'mc_other'">
                    <div v-if="msg.text.indexOf('LOC$$') >= 0" class="mc_bubble mc_loc" title="Standort auf der Karte markieren" @click="navigate(msg.text)">
                        <i class="fas fa-map-marker-alt"></i> Standort
                    </div>
                    <div v-else class="mc_bubble" :class="{ mc_big: bigEmoji(msg.text) }" v-html="checkEmoji(msg.text)"></div>
                    <div class="mc_meta">{{ msg.time }}</div>
                </div>
            </div>
            <!-- Emoji-Auswahl (Unicode, alle Kategorien) -->
            <div v-if="showEmojiWindow" class="d-flex flex-column mc_emoji">
                <div class="mc_emoji_title">{{ emojiCats[emojiCat].label }}</div>
                <div class="mc_emoji_grid">
                    <button v-for="e in emojiList" :key="e" class="mc_emoji_btn" @click="addEmoji(e)">{{ e }}</button>
                </div>
                <div class="d-flex mc_emoji_cats">
                    <button v-for="(c, i) in emojiCats" :key="c.id" class="mc_emoji_cat" :class="{ mc_emoji_cat_on: i == emojiCat }" :title="c.label" @click="emojiCat = i">
                        <i :class="c.icon"></i>
                    </button>
                </div>
            </div>
            <div v-if="plusOpen" class="d-flex flex-column mc_plus_menu">
                <button class="d-flex mc_plus_item" @click="openEmoji()"><span class="mc_plus_icon mc_pi_emoji"><i class="far fa-smile"></i></span>Emoji</button>
                <button class="d-flex mc_plus_item" @click="plusOpen = false; sendNavigation()"><span class="mc_plus_icon mc_pi_loc"><i class="fas fa-map-marker-alt"></i></span>Standort senden</button>
                <button class="d-flex mc_plus_item" :disabled="callableNumber == -1" @click="plusOpen = false; callNumber()"><span class="mc_plus_icon mc_pi_call"><i class="fas fa-phone-alt"></i></span>Anrufen</button>
            </div>
            <div class="d-flex mc_bar">
                <button class="mc_plus" :class="{ mc_plus_on: plusOpen || showEmojiWindow }" title="Emoji, Standort, Anrufen" @click="togglePlus()"><i class="fas fa-plus"></i></button>
                <input v-on:keyup.enter="sendSMS()" v-model="smsText" class="flex-fill mc_input" id="normal" type="text" maxlength="500" placeholder="Nachricht" @focus="plusOpen = false; showEmojiWindow = false">
                <button @click="sendSMS()" class="mc_send" :disabled="!smsText.trim()" title="Senden"><i class="fas fa-arrow-up"></i></button>
            </div>
        </div>
    </div>
</template>     

<script>
    import Windows from "../../windows.js"
    import PhoneTabs from "./PhoneTabs.vue"
    import groups from "./groups.vue"
    import EMOJI from "./emoji-data.js"
    import { listTime, initial, avatarColor } from "./phone-format.js"

    /** PHONE3: Text sicher für v-html (Nachrichten anderer Spieler) */
    const escapeHtml = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c])
    /** Bisherige Bild-Emojis (Kürzel in alten Nachrichten) – Kürzel → Bildname, längere Kürzel zuerst */
    const OLD_EMOJI = [
        ["</3", "broken"], [":cool", "cool"], [":*", "kiss"], [":D", "laugh"], ["<3", "love"], [";(", "cry"], [";)", "twink"],
        [":(", "sad"], [":)", "smile"], [":shit", "shit"], [":toung", "toung2"], [":P", "toung1"], ["*-*", "heard"],
        [":angry", "angry"], [":clown", "clown"], [":depressed", "depressed"], [":drunk", "drunk"], [":party", "party"],
        [":sleep", "sleep"], [":spit", "spit"], [":raindrop", "raindrop"], [":aubergine", "aubergine"],
    ]
    const ONLY_EMOJI = /^[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u200d\ufe0f\s]+$/u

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
                tabs: [{ id: "chats", label: "Chats", icon: "fas fa-comment" }, { id: "groups", label: "Gruppen", icon: "fas fa-users" }],
                /** PHONE3: Name des geöffneten Chats (aus der Chatliste), „+“-Menü, Emoji-Kategorie, Löschen bestätigen */
                selectedName: "",
                plusOpen: false,
                emojiCats: EMOJI,
                emojiCat: 0,
                confirmDelete: false,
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
        computed: {
            emojiList() {
                const c = this.emojiCats[this.emojiCat]
                return c ? c.emoji.split(" ") : []
            },
            /** Kopfzeile: Name aus der Chatliste, sonst vom Gegenüber, sonst die Nummer */
            chatTitle() {
                if (this.selectedName) return this.selectedName
                const other = this.chat.find((m) => !m.self && m.name)
                if (other) return other.name
                const known = this.msgData.find((m) => Number(m.charID) === Number(this.selectedCharID))
                if (known) return known.name
                return this.selectedNumber > 0 ? String(this.selectedNumber) : "Chat"
            },
        },
        methods: {
            when(t) { return listTime(t) },
            initial(n) { return initial(n) },
            color(n) { return avatarColor(n) },
            /** „+“: offenes Emoji-Feld schließen, sonst Menü auf/zu */
            togglePlus() {
                if (this.showEmojiWindow) { this.showEmojiWindow = false; return }
                this.plusOpen = !this.plusOpen
            },
            openEmoji() {
                this.plusOpen = false
                this.showEmojiWindow = true
                this.$nextTick(() => this.scrollBottom())
            },
            /** Nur Emojis (höchstens 3) → groß wie bei WhatsApp */
            bigEmoji(text) {
                const t = String(text || "").trim()
                return t.length > 0 && t.length <= 16 && ONLY_EMOJI.test(t)
            },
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
                this.selectedName = ""
                this.plusOpen = false
                this.showEmojiWindow = false
                this.confirmDelete = false
                this.selectedNumber = num
                this.selectedCharID = num
                this.selectedChatID = -1
                this.callableNumber = num
                this.chat = []
                this.smsText = ""
                this.newChat = true
            },
            addEmoji(emoji) {
                // PHONE3: Unicode-Emoji direkt anhängen (bisher Bild-Kürzel mit Leerzeichen)
                if (this.smsText.length + emoji.length <= 500) this.smsText += emoji
            },
            showEmoji() {
                this.showEmojiWindow = !this.showEmojiWindow
            },
            deleteChat() {
                // PHONE3: zweimal tippen (Löschen sitzt jetzt allein oben rechts)
                if (!this.confirmDelete) { this.confirmDelete = true; return }
                this.confirmDelete = false
                // Audit 12.12.2026: Chat ohne Server-ID (-1) existiert noch nicht – nichts senden
                if (this.selectedChatID >= 0) mp.trigger('smartphone_deleteChat', this.selectedChatID)
                this.window = "menu"
                mp.trigger('smartphone_requestChats')
            },
            showSMS(chatID, charID, name) {
                this.selectedName = name ? String(name) : ""
                this.plusOpen = false
                this.showEmojiWindow = false
                this.confirmDelete = false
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
            /**
             * PHONE3 18.12.2026: Text wird zuerst maskiert (vorher landete fremder Text ungefiltert in v-html), dann werden die
             * bisherigen Bild-Kürzel ersetzt (alte Nachrichten) – Unicode-Emojis bleiben einfach Text.
             */
            checkEmoji(text){
                const raw = String(text == null ? "" : text)
                const big = OLD_EMOJI.some(([code]) => raw.trim() === code)
                let html = ""
                let plain = ""
                for (let i = 0; i < raw.length;) {
                    const hit = OLD_EMOJI.find(([code]) => raw.startsWith(code, i))
                    if (!hit) { plain += raw[i]; i++; continue }
                    html += escapeHtml(plain) + this.createEmoji(hit[1], big)
                    plain = ""
                    i += hit[0].length
                }
                return html + escapeHtml(plain)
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
<!-- PHONE3 18.12.2026: Chatliste und Chat wie iMessage – Design „Alt“ (Standard, Bestandsfarben der Handy-Apps) -->
<style scoped>
.mc_empty { color: rgba(175, 194, 208, 0.8); font-size: 1.1vh; padding: 1.5vh 1vh; text-align: center; }
.mc_avatar { flex: none; width: 3.4vh; height: 3.4vh; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: #fff; font-size: 1.4vh; font-weight: 700; }
.mc_avatar_s { width: 2.6vh; height: 2.6vh; font-size: 1.1vh; }
.mc_list_row { width: 100%; align-items: center; gap: 0.8vh; padding: 0.7vh 0.6vh; border: 0; border-bottom: 0.1vh solid rgba(175, 194, 208, 0.12); background: transparent; text-align: left; cursor: pointer; outline: none; }
.mc_list_row:hover { background: rgba(79, 108, 130, 0.25); }
.mc_list_text { min-width: 0; }
.mc_list_top { align-items: center; gap: 0.4vh; min-width: 0; }
.mc_list_name { color: #fff; font-size: 1.25vh; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.mc_list_time { flex: none; color: #afc2d0; font-size: 0.95vh; }
.mc_list_arrow { flex: none; color: rgba(175, 194, 208, 0.6); font-size: 0.75vh; }
.mc_list_sub { color: #afc2d0; font-size: 1vh; }

.mc_head { justify-content: space-between; height: 4.4vh; padding: 0 0.6vh; }
.mc_back, .mc_del { flex: none; width: 3vh; height: 3vh; border: 0; border-radius: 50%; background: transparent; color: #8cc3e3; font-size: 1.4vh; cursor: pointer; outline: none; }
.mc_back:hover, .mc_del:hover { background: rgba(255, 255, 255, 0.08); }
.mc_del { color: #bd7171; font-size: 1.2vh; }
.mc_del_on { background: #bd4b4b; color: #fff; }
.mc_del_on:hover { background: #d65858; }
.mc_head_mid { align-items: center; min-width: 0; gap: 0.15vh; }
.mc_head_name { color: #fff; font-size: 0.95vh; font-weight: 600; max-width: 15vh; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.mc_list { position: absolute; top: 6.8vh; left: 0; right: 0; bottom: 7.4vh; overflow-x: hidden; overflow-y: auto; scrollbar-width: none; padding: 0.6vh 1vh 0.4vh; z-index: 10; }
.mc_list::-webkit-scrollbar { display: none; }
.mc_list_panel { bottom: 26.4vh; }
.mc_row { margin-bottom: 0.6vh; }
.mc_self { align-items: flex-end; }
.mc_other { align-items: flex-start; }
.mc_bubble { max-width: 78%; padding: 0.6vh 1vh; border-radius: 1.6vh; font-size: 1.15vh; line-height: 1.35; overflow-wrap: anywhere; white-space: pre-wrap; box-shadow: 0 0.2vh 0.6vh rgba(0, 0, 0, 0.25); }
.mc_self .mc_bubble { background: rgba(225, 254, 198, 0.95); color: #1b2a12; border-bottom-right-radius: 0.4vh; }
.mc_other .mc_bubble { background: #fff; color: #15191d; border-bottom-left-radius: 0.4vh; }
.mc_big { background: transparent !important; box-shadow: none; font-size: 3vh; padding: 0; }
.mc_loc { cursor: pointer; font-weight: 600; }
.mc_loc i { color: #c0392b; margin-right: 0.3vh; }
.mc_meta { color: rgba(255, 255, 255, 0.75); font-size: 0.75vh; margin: 0.2vh 0.4vh 0; text-shadow: 0 0.1vh 0.3vh rgba(0, 0, 0, 0.6); }

.mc_bar { position: absolute; left: 0; right: 0; bottom: 0; height: 7.4vh; padding: 0.8vh 1vh 3.9vh; gap: 0.6vh; align-items: center; background: rgba(0, 0, 0, 0.55); border-top: 0.1vh solid rgba(0, 0, 0, 0.25); border-radius: 0 0 3vh 3vh; z-index: 12; }
.mc_plus { flex: none; width: 2.6vh; height: 2.6vh; border-radius: 50%; border: 0; background: rgba(79, 108, 130, 0.7); color: #fff; font-size: 1.1vh; cursor: pointer; outline: none; transition: transform 0.15s ease; }
.mc_plus:hover { background: #4f6c82; }
.mc_plus_on { transform: rotate(45deg); }
.mc_input { min-width: 0; height: 2.6vh; padding: 0 1vh; border-radius: 1.3vh; border: 0.1vh solid rgba(175, 194, 208, 0.25); background: rgba(0, 0, 0, 0.4); color: #fff; font-size: 1.1vh; outline: none; }
.mc_input::placeholder { color: rgba(175, 194, 208, 0.6); }
.mc_send { flex: none; width: 2.6vh; height: 2.6vh; border-radius: 50%; border: 0; background: #4f99c3; color: #fff; font-size: 1.1vh; cursor: pointer; outline: none; }
.mc_send:hover { background: #63ade0; }
.mc_send:disabled { opacity: 0.4; cursor: default; }

.mc_plus_menu { position: absolute; left: 1vh; bottom: 7.8vh; min-width: 14vh; padding: 0.4vh; border-radius: 1.2vh; background: rgba(30, 39, 46, 0.97); border: 0.1vh solid rgba(0, 0, 0, 0.3); box-shadow: 0 0.6vh 1.8vh rgba(0, 0, 0, 0.45); z-index: 14; }
.mc_plus_item { align-items: center; gap: 0.8vh; padding: 0.6vh 0.8vh; border: 0; border-radius: 0.8vh; background: transparent; color: #fff; font-size: 1.15vh; text-align: left; cursor: pointer; outline: none; }
.mc_plus_item:hover:not(:disabled) { background: rgba(79, 108, 130, 0.45); }
.mc_plus_item:disabled { opacity: 0.4; cursor: default; }
.mc_plus_icon { width: 2.4vh; height: 2.4vh; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: #fff; font-size: 1.05vh; }
.mc_pi_emoji { background: #d5a021; }
.mc_pi_loc { background: #3a9b5c; }
.mc_pi_call { background: #4f99c3; }

.mc_emoji { position: absolute; left: 0; right: 0; bottom: 7.4vh; height: 19vh; background: rgba(30, 39, 46, 0.97); border-top: 0.1vh solid rgba(0, 0, 0, 0.3); z-index: 13; }
.mc_emoji_title { flex: none; padding: 0.5vh 1vh 0.2vh; color: #afc2d0; font-size: 0.85vh; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08vh; }
.mc_emoji_grid { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none; display: grid; grid-template-columns: repeat(8, 1fr); padding: 0 0.6vh; align-content: start; }
.mc_emoji_grid::-webkit-scrollbar { display: none; }
.mc_emoji_btn { height: 2.6vh; border: 0; border-radius: 0.5vh; background: transparent; font-size: 1.75vh; line-height: 1; padding: 0; cursor: pointer; outline: none; font-family: "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif; }
.mc_emoji_btn:hover { background: rgba(255, 255, 255, 0.1); }
.mc_emoji_cats { flex: none; justify-content: space-around; padding: 0.3vh 0.6vh; border-top: 0.1vh solid rgba(0, 0, 0, 0.3); }
.mc_emoji_cat { border: 0; border-radius: 0.5vh; background: transparent; color: rgba(175, 194, 208, 0.6); font-size: 1.05vh; padding: 0.35vh 0.45vh; cursor: pointer; outline: none; }
.mc_emoji_cat:hover { color: #fff; }
.mc_emoji_cat_on { color: #8cc3e3; background: rgba(79, 108, 130, 0.45); }
</style>
<style scoped src="../../../style/theme/gen/components/window/smartphoneApps/messages.css"></style>
<!-- PHONE3: Design „Neu“ (eigener Block – der Theme-Generator überspringt Blöcke mit body.theme-new-phone) -->
<style scoped>
body.theme-new-phone .mc_list_row { border-bottom-color: rgba(255, 255, 255, 0.07); }
body.theme-new-phone .mc_list_row:hover { background: rgba(255, 255, 255, 0.05); }
body.theme-new-phone .mc_list_time, body.theme-new-phone .mc_list_sub, body.theme-new-phone .mc_empty { color: rgba(255, 255, 255, 0.5); }
body.theme-new-phone .mc_list_arrow { color: rgba(255, 255, 255, 0.3); }
body.theme-new-phone .mc_back { color: var(--iv-accent-light); }
body.theme-new-phone .mc_del { color: var(--iv-danger-light); }
body.theme-new-phone .mc_del_on { background: var(--iv-danger); color: #fff; }
body.theme-new-phone .mc_self .mc_bubble { background: var(--iv-accent); color: #fff; }
body.theme-new-phone .mc_other .mc_bubble { background: rgba(255, 255, 255, 0.13); color: #fff; box-shadow: none; }
body.theme-new-phone .mc_loc i { color: #fff; }
body.theme-new-phone .mc_meta { color: rgba(255, 255, 255, 0.5); text-shadow: none; }
body.theme-new-phone .mc_bar { background: rgba(10, 13, 22, 0.88); backdrop-filter: blur(1vh); border-top: 1px solid rgba(255, 255, 255, 0.07); border-radius: 0 0 3.6vh 3.6vh; }
body.theme-new-phone .mc_plus { background: rgba(255, 255, 255, 0.12); }
body.theme-new-phone .mc_plus:hover { background: rgba(255, 255, 255, 0.2); }
body.theme-new-phone .mc_input { background: rgba(255, 255, 255, 0.07); border-color: rgba(255, 255, 255, 0.12); border-radius: 1.3vh; }
body.theme-new-phone .mc_input:focus { border-color: rgba(var(--iv-accent-rgb), 0.7); }
body.theme-new-phone .mc_input::placeholder { color: rgba(255, 255, 255, 0.4); }
body.theme-new-phone .mc_send { background: var(--iv-accent); }
body.theme-new-phone .mc_plus_menu, body.theme-new-phone .mc_emoji { background: rgba(17, 23, 40, 0.97); border-color: rgba(255, 255, 255, 0.08); }
body.theme-new-phone .mc_plus_item:hover:not(:disabled) { background: rgba(255, 255, 255, 0.08); }
body.theme-new-phone .mc_emoji_title, body.theme-new-phone .mc_emoji_cat { color: rgba(255, 255, 255, 0.5); }
body.theme-new-phone .mc_emoji_cats { border-top-color: rgba(255, 255, 255, 0.07); }
body.theme-new-phone .mc_emoji_cat_on { color: var(--iv-accent-light); background: rgba(255, 255, 255, 0.08); }
</style>
