<template>
    <div>
        <div class="sp_phone_bg_sub" v-if="window == 'number'">
            <div class="sp_phone_content_head">
                <div class="sp_phone_sub_cat2 flex-fill">Anrufen</div>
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
                        <div @click="hangUp()" class="sp_phone_call_circle sp_phone_call_bubble_r"><i @click="hangUp()" class="fas fa-phone-slash sp_phone_call_bubble_i_r"></i></div>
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
                    <a @click="acceptCall()"><div @click="acceptCall()" class="sp_phone_call_circle sp_phone_call_bubble_g"> <i @click="acceptCall()" class="fas fa-phone-alt sp_phone_call_bubble_i"></i> </div></a>
                    <a @click="hangUp()"><div @click="hangUp()" class="sp_phone_call_circle sp_phone_call_bubble_r"><i @click="hangUp()" class="fas fa-phone-slash sp_phone_call_bubble_i_r"></i></div></a>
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
        name: 'phoneCall',
        props: {
            data: String
        },
        data() {
            return {
                window: "number",
                number: "",
                speaker: false,
                callData: {
                    callNumber: "",
                    time: 504,
                    callTime: "00:00:00",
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
                this.callData.time = (callTime/8)
                this.callData.callNumber = number
                this.window = "call"
                this.callData.name = name;
                this.setTime()
            },
            setCallRequestData: function(number,name){
                this.window = "getCall"
                this.callData.callNumber = number
                this.callData.name = name;
            }
        },
        mounted: function () {
            mp.trigger('smartphone_requestCalls')
        }
    })
</script>

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>