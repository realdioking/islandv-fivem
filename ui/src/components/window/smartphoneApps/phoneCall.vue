<template>
    <div>
        <!-- APPMERGE 15.12.2026 (Betreiberwunsch): Anrufverlauf ist keine eigene App mehr, sondern Reiter der Anruf-App -->
        <history v-if="window == 'number' && tab == 'history'" :tabs="tabs" @tab="tab = $event" />
        <div class="sp_phone_bg_sub" v-if="window == 'number' && tab == 'dial'">
            <div class="d-flex sp_phone_content_head">
                <PhoneTabs :tabs="tabs" active="dial" @select="tab = $event" />
            </div>

            <div class="sp_phone_content_sub">
                <div class="sp_phone_call_number">
                    <input class="sp_phone_call_number_input" id="normal" v-model="number" type="number"
                        name="text123" min="1" max="999999">
                </div>

                <div class="d-flex sp_phone_dialpad">
                    <button @click="add('1')" class="sp_phone_btn_null_dial sp_phone_call_circle">1</button>
                    <button @click="add('2')" class="sp_phone_btn_null_dial sp_phone_call_circle">2</button>
                    <button @click="add('3')" class="sp_phone_btn_null_dial sp_phone_call_circle">3</button>
                </div>
                <div class="d-flex sp_phone_dialpad">
                    <button @click="add('4')" class="sp_phone_btn_null_dial sp_phone_call_circle">4</button>
                    <button @click="add('5')" class="sp_phone_btn_null_dial sp_phone_call_circle">5</button>
                    <button @click="add('6')" class="sp_phone_btn_null_dial sp_phone_call_circle">6</button>
                </div>
                <div class="d-flex sp_phone_dialpad">
                    <button @click="add('7')" class="sp_phone_btn_null_dial sp_phone_call_circle">7</button>
                    <button @click="add('8')" class="sp_phone_btn_null_dial sp_phone_call_circle">8</button>
                    <button @click="add('9')" class="sp_phone_btn_null_dial sp_phone_call_circle">9</button>
                </div>
                <div class="d-flex sp_phone_dialpad">
                    <button @click="removeNumber()" class="sp_phone_btn_null_dial sp_phone_call_circle">*</button>
                    <button @click="add('0')" class="sp_phone_btn_null_dial sp_phone_call_circle">0</button>
                    <button @click="removeNumber()" class="sp_phone_btn_null_dial sp_phone_call_circle">#</button>
                </div>
                <div class="d-flex sp_phone_dialpad sp_phone_bubble_pos">
                    
                    <button @click="call()" class="sp_phone_btn_null_dial sp_phone_call_circle sp_phone_call_bubble_g"><i class="fas fa-phone-alt sp_phone_call_bubble_i"></i></button>
                </div>

            </div>
        </div>
        <div class="sp_phone_bg_sub" v-if="window == 'call'">
            <div class="sp_phone_content_head">
                <div class="sp_phone_sub_cat2 flex-fill">Aktiver Anruf</div>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_sub">
                <div class="d-flex sp_phone_in_call_number">
                    {{ callData.name }}
                </div>

                <div class="sp_phone_in_call_time">
                    {{ callData.callTime }}
                </div>

                <div class="d-flex sp_phone_dialpad sp_phone_bubble_pos">
                    <a @click="toggleSpeaker()" :title="speaker ? 'Lautsprecher aus' : 'Lautsprecher an'">
                        <div class="sp_phone_call_circle" :class="speaker ? 'sp_phone_call_bubble_g' : 'sp_phone_btn_null_dial'"><i class="fas" :class="speaker ? 'fa-volume-up sp_phone_call_bubble_i' : 'fa-volume-off'"></i></div>
                    </a>
                    <a @click="hangUp()">
                        <div class="sp_phone_call_circle sp_phone_call_bubble_r"><i class="fas fa-phone-slash sp_phone_call_bubble_i_r"></i></div>
                    </a>
                </div>
            </div>
        </div>
        <div class="sp_phone_bg_sub" v-if="window == 'getCall'">
            <div class="sp_phone_content_head">
                <div class="sp_phone_sub_cat2 flex-fill">Eingehender Anruf</div>
            </div>
            <div class="sp_phone_content_sub">
                <div class="d-flex sp_phone_in_call_number">
                    {{ callData.name }}
                </div>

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
                tabs: [{ id: "dial", label: "Tastatur" }, { id: "history", label: "Verlauf" }],
                number: "",
                speaker: false,
                callData: {
                    callNumber: "",
                    time: 504,
                    callTime: "00:00:00",
                    name: "", // ISLAND2 15.12.2026: von Anfang an reaktiv (wurde bisher erst nachträglich gesetzt)
                }
            }
        },
        methods: {
            call() {
                mp.trigger("smartphone_call", this.number)
            },
            callNumber(callNumber) {
                this.number = callNumber
                mp.trigger("smartphone_call", this.number)
            },
            removeNumber(){
                this.number = ""
            },
            toggleSpeaker() {
                mp.trigger("smartphone_toggleSpeaker")
            },
            setSpeaker(on) {
                this.speaker = Boolean(on)
            },
            hangUp() {
                this.window = "number"
                this.tab = "dial"
                this.speaker = false
                mp.trigger("smartphone_hangup")
            },
            acceptCall() {
                this.window = "call"
                mp.trigger("smartphone_callAccept")
            },
            add(type) {
                if (this.number.length <= 6) {
                    this.number += type
                }
            },
            showNumberField() {
                this.window = "number"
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
        }
    })
</script>

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>