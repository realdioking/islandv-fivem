<template>
    <div>
        <!-- APPMERGE 15.12.2026 (Betreiberwunsch): Anrufverlauf ist keine eigene App mehr, sondern Reiter der Anruf-App -->
        <history v-if="view == 'number' && tab == 'history'" :tabs="tabs" @tab="tab = $event" />
        <!-- PHONE3 18.12.2026 (Betreiberwunsch): Ziffernblock wie iOS – große Nummer, „Nummer hinzufügen“, runde Tasten mit
             Buchstaben, grüne Anruftaste, Löschtaste daneben; Reiter Ziffernblock/Anrufliste unten -->
        <div class="sp_phone_bg_sub" v-if="view == 'number' && tab == 'dial'">
            <div class="sp_phone_content_sub sp_tabbed pc_dial">
                <div class="pc_number">
                    <input class="pc_number_input" id="normal" v-model="number" type="text" inputmode="numeric" maxlength="7"
                        @input="cleanNumber()" @keyup.enter="call()">
                </div>
                <button class="pc_addnum" :class="{ pc_hidden: !number }" @click="addToContacts()">Nummer hinzufügen</button>
                <div class="pc_keys">
                    <button v-for="k in keys" :key="k.d" class="pc_key" :title="k.d == '*' || k.d == '#' ? 'Eingabe löschen' : ''" @click="press(k.d)">
                        <span class="pc_key_d">{{ k.d }}</span>
                        <span class="pc_key_l">{{ k.l }}</span>
                    </button>
                </div>
                <div v-if="addResult" class="spc_error">{{ addResult }}</div>
                <div class="pc_actions">
                    <span class="pc_side"></span>
                    <button class="pc_call" title="Anrufen" @click="call()"><i class="fas fa-phone-alt"></i></button>
                    <span class="pc_side">
                        <button v-if="number" class="pc_back" title="Letzte Ziffer löschen" @click="backspace()"><i class="fas fa-backspace"></i></button>
                    </span>
                </div>
            </div>
            <PhoneTabs :tabs="tabs" active="dial" @select="tab = $event" />
        </div>
        <!-- GRPWIN 15.12.2026: 1:1-Anruf und Gruppenanruf teilen sich diese Ansicht; CONF: Teilnehmerliste + „Hinzufügen“ -->
        <div class="sp_phone_bg_sub" v-if="view == 'call' || view == 'groupCall'">
            <div class="sp_phone_content_head">
                <div class="sp_phone_sub_cat2 flex-fill">{{ view == 'groupCall' ? 'Gruppenanruf' : (members.length ? 'Konferenz' : 'Aktiver Anruf') }}</div>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_sub">
                <div class="d-flex sp_phone_in_call_number">
                    {{ view == 'groupCall' ? groupCall.name : callData.name }}
                </div>

                <div class="sp_phone_in_call_time">
                    {{ view == 'groupCall' ? groupTime : callData.callTime }}
                </div>

                <div v-if="members.length" class="spc_members">
                    <div v-for="(m, i) in members" :key="i" class="d-flex spc_member">
                        <i class="fas" :class="m.state == 'ringing' ? 'fa-bell spc_ring' : 'fa-user'"></i>
                        <span class="flex-fill spc_member_name">{{ m.name }}</span>
                        <span v-if="m.state == 'ringing'" class="spc_ring">klingelt …</span>
                    </div>
                </div>
                <div v-if="addResult" class="spc_error">{{ addResult }}</div>

                <div class="d-flex sp_phone_dialpad sp_phone_bubble_pos">
                    <a @click="toggleSpeaker()" :title="speaker ? 'Lautsprecher aus' : 'Lautsprecher an'">
                        <div class="sp_phone_call_circle" :class="speaker ? 'sp_phone_call_bubble_g' : 'sp_phone_btn_null_dial'"><i class="fas" :class="speaker ? 'fa-volume-up sp_phone_call_bubble_i' : 'fa-volume-off'"></i></div>
                    </a>
                    <a v-if="view == 'call'" @click="openAdd()" title="Teilnehmer hinzufügen">
                        <div class="sp_phone_call_circle sp_phone_btn_null_dial"><i class="fas fa-user-plus"></i></div>
                    </a>
                    <a @click="hangUp()">
                        <div class="sp_phone_call_circle sp_phone_call_bubble_r"><i class="fas fa-phone-slash sp_phone_call_bubble_i_r"></i></div>
                    </a>
                </div>
            </div>
        </div>
        <!-- CONF 15.12.2026: Teilnehmer hinzufügen – Nummer eintippen oder aus den Kontakten wählen -->
        <div class="sp_phone_bg_sub" v-if="view == 'add'">
            <div class="d-flex sp_phone_content_head">
                <div class="d-flex sp_phone_sub_cat_nav flex-fill">
                    <button @click="adding = false" class="d-flex sp_phone_btn_null_bar sp_phone_sub_cat_nav_l flex-fill">
                        <i class="fas fa-chevron-left sp_phone_sub_cat_nav_icon"></i> Hinzufügen
                    </button>
                </div>
            </div>
            <div class="sp_phone_content_sub">
                <div class="d-flex spc_add_row">
                    <input class="flex-fill spc_add_input" v-model="addNumber" type="number" min="1" max="9999999" placeholder="Nummer" @keyup.enter="addByNumber()">
                    <button class="spc_add_btn" @click="addByNumber()" title="Anrufen"><i class="fas fa-phone-alt"></i></button>
                </div>
                <div v-if="addResult" class="spc_error">{{ addResult }}</div>
                <div v-dragscroll="true" class="spc_contacts">
                    <div v-if="!addContacts.length" class="spc_empty">Keine Kontakte.</div>
                    <button v-for="k in addContacts" :key="k.number" class="d-flex spc_contact" @click="addContact(k.number)">
                        <span class="flex-fill spc_member_name">{{ k.name }}</span>
                        <span class="spc_number">{{ k.number }}</span>
                    </button>
                </div>
            </div>
        </div>
        <div class="sp_phone_bg_sub" v-if="view == 'getCall' || view == 'groupRing'">
            <div class="sp_phone_content_head">
                <div class="sp_phone_sub_cat2 flex-fill">{{ view == 'groupRing' ? 'Eingehender Gruppenanruf' : 'Eingehender Anruf' }}</div>
            </div>
            <div class="sp_phone_content_sub">
                <div class="d-flex sp_phone_in_call_number">
                    {{ view == 'groupRing' ? groupCall.name : callData.name }}
                </div>
                <div v-if="view == 'groupRing' && members.length" class="spc_members">
                    <div v-for="(m, i) in members" :key="i" class="d-flex spc_member">
                        <i class="fas" :class="m.state == 'ringing' ? 'fa-bell spc_ring' : 'fa-user'"></i>
                        <span class="flex-fill spc_member_name">{{ m.name }}</span>
                    </div>
                </div>
                <div v-if="addResult" class="spc_error">{{ addResult }}</div>

                <div class="d-flex sp_phone_dialpad sp_phone_bubble_pos">
                    <a @click="acceptCall()"><div class="sp_phone_call_circle sp_phone_call_bubble_g"> <i class="fas fa-phone-alt sp_phone_call_bubble_i"></i> </div></a>
                    <a @click="hangUp()"><div class="sp_phone_call_circle sp_phone_call_bubble_r"><i class="fas fa-phone-slash sp_phone_call_bubble_i_r"></i></div></a>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../../windows.js"
    import PhoneTabs from "./PhoneTabs.vue"
    import history from "./history.vue"

    import {
        dragscroll
    } from 'vue-dragscroll'

    export default Windows.register({
        name: 'phoneCall',
        components: { PhoneTabs, history },
        props: {
            data: String
        },
        data() {
            return {
                window: "number",
                /** APPMERGE: Reiter der Wählansicht (dial | history) */
                tab: "dial",
                tabs: [{ id: "dial", label: "Ziffernblock", icon: "fas fa-th" }, { id: "history", label: "Anrufliste", icon: "far fa-clock" }],
                /** PHONE3: Tasten des Ziffernblocks (Ziffer + Buchstaben wie auf dem Handy) */
                keys: [
                    { d: "1", l: "" }, { d: "2", l: "ABC" }, { d: "3", l: "DEF" },
                    { d: "4", l: "GHI" }, { d: "5", l: "JKL" }, { d: "6", l: "MNO" },
                    { d: "7", l: "PQRS" }, { d: "8", l: "TUV" }, { d: "9", l: "WXYZ" },
                    { d: "*", l: "" }, { d: "0", l: "+" }, { d: "#", l: "" },
                ],
                number: "",
                speaker: false,
                /** CONF/GRPWIN: übrige Teilnehmer [{ name, state: active | ringing }] (leer = normales 1:1-Gespräch) */
                members: [],
                /** CONF: Ansicht „Teilnehmer hinzufügen“ (eigener Merker – setCallData setzt window im Takt auf "call") */
                adding: false,
                addNumber: "",
                addContacts: [],
                addResult: "",
                /** GRPWIN: Uhr für die Gesprächsdauer des Gruppenanrufs */
                now: Date.now(),
                clock: null,
                callData: {
                    callNumber: "",
                    time: 504,
                    callTime: "00:00:00",
                    name: "", // ISLAND2 15.12.2026: von Anfang an reaktiv (wurde bisher erst nachträglich gesetzt)
                }
            }
        },
        computed: {
            /** GRPWIN: laufender/klingelnder Gruppenanruf laut Dynamic Island (hud/PhoneIsland.vue), solange kein 1:1-Anruf läuft */
            groupCall() {
                const pi = window.components && window.components.PhoneIsland
                if (!pi || !pi.group || !pi.group.state) return null
                if (pi.call && pi.call.state) return null
                return pi.group
            },
            view() {
                if (this.groupCall) return this.groupCall.state == "ringing" ? "groupRing" : "groupCall"
                if (this.window == "call" && this.adding) return "add"
                return this.window
            },
            groupTime() {
                const s = this.groupCall ? Math.max(0, Math.floor((this.now - this.groupCall.since) / 1000)) : 0
                return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0")
            },
        },
        watch: {
            groupCall(v, old) {
                if (!v && old) {
                    this.members = []
                    this.speaker = false
                }
            },
        },
        methods: {
            call() {
                this.addResult = ""
                mp.trigger("smartphone_call", this.number)
            },
            callNumber(callNumber) {
                this.number = callNumber
                mp.trigger("smartphone_call", this.number)
            },
            removeNumber(){
                this.number = ""
            },
            /** PHONE3: Taste gedrückt – Ziffern anhängen, * und # löschen die Eingabe (wie bisher) */
            press(d) {
                if (d == "*" || d == "#") return this.removeNumber()
                this.add(d)
            },
            backspace() {
                this.number = String(this.number).slice(0, -1)
            },
            /** Tastatureingabe: nur Ziffern, höchstens 7 (wie die Wähltasten) */
            cleanNumber() {
                this.number = String(this.number).replace(/\D/g, "").slice(0, 7)
            },
            /** PHONE3: „Nummer hinzufügen“ → Kontakte-App, neuer Kontakt mit dieser Nummer */
            addToContacts() {
                const nr = String(this.number)
                const sp = window.components && window.components.Smartphone
                if (!nr || !sp) return
                sp.show("contact")
                this.$nextTick(() => setTimeout(() => {
                    const c = window.components && window.components.contact
                    if (c && c.addContacts) c.addContacts(nr)
                }, 0))
            },
            toggleSpeaker() {
                if (this.groupCall) mp.trigger("groups_callSpeaker")
                else mp.trigger("smartphone_toggleSpeaker")
            },
            /** CONF/GRPWIN: Teilnehmerliste vom Server */
            setMembers(list) {
                this.members = Array.isArray(list) ? list.filter((m) => m && typeof m.name == "string").slice(0, 20) : []
            },
            setAddResult(text) {
                this.addResult = String(text || "")
                if (!this.addResult && this.adding) {
                    this.adding = false
                    this.addNumber = ""
                }
            },
            setAddContacts(list) {
                this.addContacts = Array.isArray(list) ? list.filter((k) => k && Number.isSafeInteger(Number(k.number))) : []
            },
            openAdd() {
                this.addResult = ""
                this.addNumber = ""
                this.adding = true
                mp.trigger("smartphone_callAddList")
            },
            addByNumber() {
                const n = Number(this.addNumber)
                if (!Number.isSafeInteger(n) || n <= 0) return this.setAddResult("Bitte eine Nummer eingeben.")
                mp.trigger("smartphone_callAdd", n)
            },
            addContact(number) {
                mp.trigger("smartphone_callAdd", Number(number))
            },
            setSpeaker(on) {
                this.speaker = Boolean(on)
            },
            hangUp() {
                const g = this.groupCall
                this.window = "number"
                this.tab = "dial"
                this.speaker = false
                this.adding = false
                this.members = []
                this.addResult = ""
                if (!g) return mp.trigger("smartphone_hangup")
                if (g.state == "ringing") mp.trigger("groups_callDecline", g.id)
                else mp.trigger("groups_callHangup")
            },
            acceptCall() {
                this.addResult = ""
                if (this.groupCall) return mp.trigger("groups_callAccept", this.groupCall.id)
                this.window = "call"
                mp.trigger("smartphone_callAccept")
            },
            add(type) {
                this.number = String(this.number)
                if (this.number.length <= 6) {
                    this.number += type
                }
            },
            showNumberField() {
                this.window = "number"
                this.adding = false
                this.members = []
                this.callData.callNumber = ""
                this.callData.callTime = "00:00:00"
            },
            setTime: function () {
                this.callData.callTime = ""
                this.callData.callTime += this.callData.time / 60 > 0 ? parseInt(this.callData.time / 60) : "0"
                this.callData.callTime += ":"
                this.callData.callTime += this.callData.time % 60 >= 10 ? parseInt(this.callData.time % 60) : "0" + parseInt(this.callData.time % 60)
            },
            setCallData: function(number,callTime, name){
                this.tab = "dial"
                this.callData.time = (callTime/8)
                this.callData.callNumber = number
                this.window = "call"
                this.callData.name = name;
                this.setTime()
            },
            setCallRequestData: function(number,name){
                this.tab = "dial"
                this.window = "getCall"
                this.callData.callNumber = number
                this.callData.name = name;
            }
        },
        mounted: function () {
            // ISLAND2 15.12.2026 (Betreiber: „während eines aktiven anrufes in die anruf app … das anrufs fenster also nicht
            // ziffernblatt“): sofort die passende Ansicht aus dem Anrufzustand der Dynamic Island (hud/PhoneIsland.vue) –
            // vorher stand bis zur ersten Antwort des Clients (smartphone_requestCalls, 125-ms-Takt) das Ziffernblatt da.
            // Zeit, Name und Annehmen/Auflegen kommen danach wie bisher vom Client (setCallData/setCallRequestData).
            const pi = window.components && window.components.PhoneIsland
            const state = pi && pi.call ? pi.call.state : ""
            if (state === "active" || state === "outgoing") {
                this.window = "call"
                this.callData.name = pi.call.name || pi.call.number
                this.callData.callTime = ""
            } else if (state === "ringing") {
                this.window = "getCall"
                this.callData.name = pi.call.name || pi.call.number
            }
            mp.trigger('smartphone_requestCalls')
            this.clock = setInterval(() => { this.now = Date.now() }, 1000)
        },
        beforeDestroy() {
            if (this.clock) clearInterval(this.clock)
        }
    })
</script>

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>
<style scoped>
    /* CONF/GRPWIN 15.12.2026 – Teilnehmerliste und „Hinzufügen“ (Alt-Design Standard, Neu unten) */
    .spc_members { margin: 1vh 1.2vh 0; max-height: 11vh; overflow: hidden; }
    .spc_member { align-items: center; gap: 0.7vh; padding: 0.45vh 0.8vh; font-size: 1.15vh; color: #afc2d0; border-bottom: 1px solid rgba(175, 194, 208, 0.15); }
    .spc_member_name { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: left; }
    .spc_ring { color: #f9ab00; font-size: 1vh; }
    .spc_error { margin: 0.8vh 1.2vh 0; padding: 0.5vh 0.8vh; border-radius: 0.6vh; background: rgba(197, 34, 31, 0.25); color: #ffb4ab; font-size: 1.1vh; text-align: center; }
    .spc_add_row { gap: 0.6vh; margin: 1vh 1.2vh; }
    .spc_add_input { min-width: 0; height: 3.4vh; padding: 0 1vh; border: none; border-radius: 0.8vh; background: rgba(79, 108, 130, 0.35); color: #fff; font-size: 1.4vh; outline: none; }
    .spc_add_btn { width: 3.4vh; height: 3.4vh; border: none; border-radius: 50%; background: #188038; color: #fff; cursor: pointer; }
    .spc_contacts { margin: 0 1.2vh; max-height: 30vh; overflow: hidden; }
    .spc_contact { width: 100%; align-items: center; gap: 0.6vh; padding: 0.8vh 0.8vh; border: none; border-bottom: 1px solid rgba(175, 194, 208, 0.15); background: transparent; color: #afc2d0; font-size: 1.25vh; cursor: pointer; }
    .spc_contact:hover { background: rgba(79, 108, 130, 0.3); }
    .spc_number { color: #4f6c82; font-size: 1.05vh; }
    .spc_empty { color: #4f6c82; font-size: 1.15vh; text-align: center; padding: 1vh; }
    body.theme-new-phone .spc_member, body.theme-new-phone .spc_contact { color: rgba(255, 255, 255, 0.92); border-bottom-color: rgba(255, 255, 255, 0.1); }
    body.theme-new-phone .spc_add_input { background: rgba(255, 255, 255, 0.12); }
    body.theme-new-phone .spc_contact:hover { background: rgba(255, 255, 255, 0.08); }
    body.theme-new-phone .spc_number, body.theme-new-phone .spc_empty { color: rgba(255, 255, 255, 0.55); }
    body.theme-new-phone .spc_add_btn { background: #34c759; }
    /* PHONE3 18.12.2026: Ziffernblock (Alt-Design Standard, Neu unten) */
    .pc_dial { display: flex; flex-direction: column; align-items: center; }
    .pc_number { width: 100%; height: 4.4vh; margin-top: 0.8vh; display: flex; align-items: center; justify-content: center; }
    .pc_number_input { width: 100%; border: 0 !important; background: transparent !important; box-shadow: none !important; outline: none; text-align: center; color: #fff; font-size: 2.7vh; font-weight: 300; letter-spacing: 0.25vh; }
    .pc_addnum { height: 1.8vh; border: 0; background: transparent; color: #8cc3e3; font-size: 1.05vh; cursor: pointer; outline: none; }
    .pc_addnum:hover { text-decoration: underline; }
    .pc_hidden { visibility: hidden; }
    .pc_keys { display: grid; grid-template-columns: repeat(3, 4.9vh); column-gap: 1.8vh; row-gap: 0.9vh; margin-top: 1vh; }
    .pc_key { width: 4.9vh; height: 4.9vh; border-radius: 50%; border: 0.1vh solid rgba(0, 0, 0, 0.2); background: rgba(79, 108, 130, 0.45); color: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; cursor: pointer; outline: none; padding: 0; transition: background 0.1s ease, transform 0.08s ease; }
    .pc_key:hover { background: rgba(79, 108, 130, 0.7); }
    .pc_key:active { transform: scale(0.93); background: rgba(140, 195, 227, 0.5); }
    .pc_key_d { font-size: 2.1vh; line-height: 1; font-weight: 400; }
    .pc_key_l { font-size: 0.7vh; line-height: 1.2; letter-spacing: 0.12vh; font-weight: 700; color: #afc2d0; min-height: 0.85vh; }
    .pc_actions { display: grid; grid-template-columns: repeat(3, 4.9vh); column-gap: 1.8vh; margin-top: 1.1vh; align-items: center; }
    .pc_side { display: flex; justify-content: center; }
    .pc_call { width: 4.9vh; height: 4.9vh; border-radius: 50%; border: 0; background: #34a853; color: #fff; font-size: 1.9vh; cursor: pointer; outline: none; box-shadow: 0 0.4vh 1.2vh rgba(52, 168, 83, 0.35); }
    .pc_call:hover { background: #3cc060; }
    .pc_call:active { transform: scale(0.93); }
    .pc_back { border: 0; background: transparent; color: #afc2d0; font-size: 1.8vh; cursor: pointer; outline: none; padding: 0.6vh; }
    .pc_back:hover { color: #fff; }
    body.theme-new-phone .pc_key { background: rgba(255, 255, 255, 0.1); border-color: rgba(255, 255, 255, 0.06); }
    body.theme-new-phone .pc_key:hover { background: rgba(255, 255, 255, 0.17); }
    body.theme-new-phone .pc_key:active { background: rgba(255, 255, 255, 0.26); }
    body.theme-new-phone .pc_key_l { color: rgba(255, 255, 255, 0.6); }
    body.theme-new-phone .pc_addnum { color: var(--iv-accent-light); }
    body.theme-new-phone .pc_call { background: var(--iv-success); box-shadow: 0 0.6vh 1.6vh rgba(var(--iv-success-rgb), 0.35); }
    body.theme-new-phone .pc_back { color: rgba(255, 255, 255, 0.6); }
</style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>