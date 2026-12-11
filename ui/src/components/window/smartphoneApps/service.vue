<template>
    <div>
        <div class="sp_phone_bg_sub" v-if="window == 'firstPage'">
            <div class="sp_phone_content_head">
                <div class="sp_phone_sub_cat2 flex-fill">Notruf</div>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_sub">
                <div class="d-flex flex-row sp_phone_sub_line_b">
                    <div @click="showSub('police')" class="sp_phone_sub_line flex-fill">Police Department</div>
                    <div @click="showSub('police')" class="sp_phone_sub_line_em"><i @click="showSub('police')" class="fas fa-angle-right sp_phone_add_ar"></i></div>
                </div>

                <div class="d-flex flex-row sp_phone_sub_line_b">
                    <div @click="showSub('medical')" class="sp_phone_sub_line flex-fill">Medical Department</div>
                    <div @click="showSub('medical')" class="sp_phone_sub_line_em"><i @click="showSub('medical')" class="fas fa-angle-right sp_phone_add_ar"></i></div>
                </div>

                <div class="d-flex flex-row sp_phone_sub_line_b">
                    <div @click="showSub('motor')" class="sp_phone_sub_line flex-fill">Department of Motor Vehicles
                    </div>
                    <div @click="showSub('motor')" class="sp_phone_sub_line_em"><i @click="showSub('motor')" class="fas fa-angle-right sp_phone_add_ar"></i></div>
                </div>

                <div class="d-flex flex-row sp_phone_sub_line_b">
                    <div @click="showSub('gov')" class="sp_phone_sub_line flex-fill">Government Department</div>
                    <div @click="showSub('gov')" class="sp_phone_sub_line_em"><i @click="showSub('gov')" class="fas fa-angle-right sp_phone_add_ar"></i></div>
                </div>

                <div class="d-flex flex-row sp_phone_sub_line_b">
                    <div @click="showSub('army')" class="sp_phone_sub_line flex-fill">Army Department</div>
                    <div @click="showSub('army')" class="sp_phone_sub_line_em"><i @click="showSub('army')" class="fas fa-angle-right sp_phone_add_ar"></i></div>
                </div>

                <div class="d-flex flex-row sp_phone_sub_line_b">
                    <div @click="taxiDrivers()" class="sp_phone_sub_line flex-fill">Taxi rufen
                    </div>
                    <div @click="taxiDrivers()" class="sp_phone_sub_line_em"><i @click="taxiDrivers()" class="fas fa-angle-right sp_phone_add_ar"></i></div>
                </div>

            </div>
        </div>
        <div class="sp_phone_bg_sub" v-if="window == 'taxiDriversList'">
            <div class="sp_phone_content_head">
                <div class="sp_phone_sub_cat2 flex-fill">Taxifahrer</div>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_sub">
                <div v-for="taxiDriver in taxiDriverList" v-bind:key="taxiDriverList.driveTo" class="d-flex flex-row sp_phone_sub_line_b">
                    <div @click="showTaxi(taxiDriver.id)" class="sp_phone_sub_line flex-fill">{{ taxiDriver.name }} <br>Anfahrt: $ {{ taxiDriver.driveTo }} </br> Pro KM: $ {{ taxiDriver.driveTo }}</div>
                    <div @click="showTaxi(taxiDriver.id)" class="sp_phone_sub_line_em"><i @click="showTaxi(taxiDriver.id)" class="fas fa-angle-right sp_phone_add_ar"></i></div>
                </div>
            </div>
        </div>
        <div class="sp_phone_bg_sub" v-if="window == 'subPage'">
            <div class="sp_phone_content_head">
                <div class="sp_phone_sub_cat2 flex-fill">{{ title }}</div>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_sub">
                <div class="d-flex flex-column sp_phone_sub_line_b">
                    <div class="sp_phone_pre_input">
                        <textarea class="sp_phone_input" v-model="inputText" id="emergency" name="emergency" rows="5" cols="33"></textarea>
                    </div>
                </div>
                <div class="d-flex flex-row sp_phone_sub_line_b">
                    <div class="sp_phone_sub_line flex-fill">Rufnummer senden</div>
                    <div class="sp_phone_sub_line_ar">
                        <label class="sp_switch">
                            <input type="checkbox" v-model="sendNumber">
                            <span class="sp_slider round"></span>
                        </label>
                    </div>
                </div>
                <div class="d-flex sp_phone_sub_line_d">
                    <button @click="sendHelpRequest()" class="sp_phone_btn_confirm">Notruf senden</button>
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
        name: 'service',
        directives: {
            'dragscroll': dragscroll
        },
        props: {
            data: String
        },
        data() {
            return {
                window: "firstPage",
                title: "",
                request: -1,
                sendNumber: false,
                inputText: "",
                taxiDriverList: [],
                taxiDriverCharacterID: -1,
            }
        },
        methods: {
            showSub(name) {
                if (name == "police") {
                    this.title = "Notruf - LSPD"
                    this.request = 1
                } else if (name == "medical") {
                    this.title = "Notruf - LSMD"
                    this.request = 2
                } else if (name == "motor") {
                    this.title = "Anfrage - DMV"
                    this.request = 3
                } else if (name == "gov") {
                    this.title = "Notruf - GOV"
                    this.request = 5
                } else if (name == "army") {
                    this.title = "Notruf - ARMY"
                    this.request = 6
                } else if (name == "taxi") {
                    this.title = "Anfrage - Taxi"
                    this.request = 4
                }
                this.window = "subPage"
            },
            showTaxi(charID){
                this.title = "Anfrage - Taxi"
                this.request = 4
                this.window = "subPage"
                this.taxiDriverCharacterID = charID
            },
            sendHelpRequest() {
                if(this.request == 4){
                    mp.trigger('smartphone_sendServiceRequest', this.taxiDriverCharacterID, this.request, this.sendNumber, this.inputText)
                } else {
                    mp.trigger('smartphone_sendHelpRequest', this.request, this.sendNumber, this.inputText)
                }
                this.window = "firstPage"
                this.request = -1
                this.title = ""
                this.inputText = ""
                this.sendNumber = false
            },
            taxiDrivers() {
                mp.trigger('smartphone_requestTaxiDrivers')
                this.window = "taxiDriversList"
                this.request = 4
                this.title = "Anfrage - Taxi"
                this.inputText = ""
                this.sendNumber = false
            },
            setTaxiDrivers(data) {
                this.taxiDriverList = JSON.parse(data)
            },
        },
        mounted: function () {
            mp.trigger('smartphone_requestNumber')
            this.window = "firstPage"
            this.request = -1
            this.title = ""
            this.inputText = ""
            this.sendNumber = false
            this.taxiDriverList = []
            this.taxiDriverCharacterID = -1
        },
    })
</script>

<style scoped src="../../../style/smartphone.css"></style>