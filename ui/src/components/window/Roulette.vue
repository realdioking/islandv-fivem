<template>
    <div class="container">
        <div class="roulette_close">
        <div class="d-flex core_btn_close_bg">
            <button class="core_btn_close" v-on:click="close()"><i class="fas fa-times core_btn_icon_close"></i></button>
        </div>
        </div>
        <div class="roulette_bg">
            <div class="d-flex flex-row roulette_top">
                <div class="d-flex">
                    <div class="d-flex roulette_logo flex-fill"><img class="roulette_img"
                            :src="require('@/assets/window/Roulette/roulettelogo.png')"></div>
                    <div class="d-flex flex-column roulette_info">
                        <div class="d-flex roulette_info_t">Meine Token</div>
                        <div class="d-flex roulette_info_c">{{ roulette.token.toLocaleString() }}</div>
                    </div>
                    <div class="d-flex flex-column roulette_info">
                        <div class="d-flex roulette_info_t">Maximaler Einsatz</div>
                        <div class="d-flex roulette_info_c">{{ roulette.maximalToken.toLocaleString() }} Token</div>
                    </div>
                    <div class="d-flex flex-column roulette_info" v-if="placeFirstBet != null">
                        <div class="d-flex roulette_info_t">Einsatz - {{ placeFirstBet.name }}</div>
                        <div class="d-flex roulette_info_c">{{ placeFirstBet.bet.toLocaleString() }} Token</div>
                    </div>
                    <!--<div class="d-flex flex-column roulette_info" v-if="placeSecondBet != null">
                        <div class="d-flex roulette_info_t">Einsatz - {{ placeSecondBet.name }}</div>
                        <div class="d-flex roulette_info_c">{{ placeSecondBet.bet.toLocaleString() }} Token</div>
                    </div> -->
                    <div class="d-flex flex-column roulette_info">
                        <div class="d-flex roulette_info_t"><span class="roulette_win">Gewinn</span> <span
                                class="roulette_text_clear">/</span> <span class="roulette_lose">Verlust</span></div>
                        <div class="d-flex roulette_info_c"><span v-if="winAmount >= 0" class="roulette_win">{{ winAmount.toLocaleString() }} Token</span><span v-if="winAmount < 0" class="roulette_lose">{{ winAmount.toLocaleString() }} Token</span></div>
                    </div>
                </div>
            </div>

            <div class="d-flex flex-row roulette_top">
                <div class="d-flex">
                    <div class="d-flex roulette_footer_title flex-fill">Einsatz</div>
                    <div class="d-flex flex-column roulette_footer_button">
                        <button class="roulette_btn_plus" v-on:click="add(10)">+ 10</button>
                    </div>
                    <div class="d-flex flex-column roulette_footer_button">
                        <button class="roulette_btn_plus" v-on:click="add(100)">+ 100</button>
                    </div>
                    <div class="d-flex flex-column roulette_footer_button">
                        <button class="roulette_btn_plus" v-on:click="add(1000)">+ 1000</button>
                    </div>
                    <div class="d-flex flex-column roulette_footer_button">
                        <button class="roulette_btn_plus" v-on:click="add(10000)">+ 10000</button>
                    </div>

                    <div class="d-flex flex-column roulette_footer_button">
                        <button class="roulette_btn_minus" v-on:click="take(10)">- 10</button>
                    </div>
                    <div class="d-flex flex-column roulette_footer_button">
                        <button class="roulette_btn_minus" v-on:click="take(100)">- 100</button>
                    </div>
                    <div class="d-flex flex-column roulette_footer_button">
                        <button class="roulette_btn_minus" v-on:click="take(1000)">- 1000</button>
                    </div>
                    <div class="d-flex flex-column roulette_footer_button">
                        <button class="roulette_btn_minus" v-on:click="take(10000)">- 10000</button>
                    </div>
                    <div class="d-flex roulette_footer_title flex-fill">Betrag</div>
                    <div class="d-flex roulette_input_pre">
                        <input class="roulette_input" id="normal" ref="chat" v-model="tokenValue" disabled type="text">
                    </div>
                    <!-- <div class="d-flex flex-column roulette_footer_button">
                        <button class="roulette_btn_minus">Einsatz abgeben</button>
                    </div> -->
                </div>
            </div>

            <div class="d-flex flex-row">
                <div class="d-flex">
                    <div class="d-flex roulette_f1" v-on:click="placeBet(0)">
                        <div class="d-flex roulette_circle_transparent">0</div>
                    </div>
                </div>

                <div class="d-flex flex-column">

                    <div class="d-flex flex-column">
                        <div class="d-flex flex-row">
                            <div class="d-flex roulette_f1" v-on:click="placeBet(3)">
                                <div class="d-flex roulette_circle_red" v-on:click="placeBet(3)">3</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(6)">
                                <div class="d-flex roulette_circle_black" v-on:click="placeBet(6)">6</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(9)">
                                <div class="d-flex roulette_circle_red" v-on:click="placeBet(9)">9</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(12)">
                                <div class="d-flex roulette_circle_red" v-on:click="placeBet(12)">12</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(15)">
                                <div class="d-flex roulette_circle_black" v-on:click="placeBet(15)">15</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(18)">
                                <div class="d-flex roulette_circle_red" v-on:click="placeBet(18)">18</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(21)">
                                <div class="d-flex roulette_circle_red" v-on:click="placeBet(21)">21</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(24)">
                                <div class="d-flex roulette_circle_black" v-on:click="placeBet(24)">24</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(27)">
                                <div class="d-flex roulette_circle_red" v-on:click="placeBet(27)">27</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(30)">
                                <div class="d-flex roulette_circle_red" v-on:click="placeBet(30)">30</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(33)">
                                <div class="d-flex roulette_circle_black" v-on:click="placeBet(33)">33</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(36)">
                                <div class="d-flex roulette_circle_red" v-on:click="placeBet(36)">36</div>
                            </div>
                            <div class="d-flex roulette_f1_end" v-on:click="placeBet(37)">
                                <div class="roulette_f1_end_tb" v-on:click="placeBet(37)">2 to 1</div>
                            </div>
                        </div>
                    </div>

                    <div class="d-flex flex-column">
                        <div class="d-flex flex-row">

                            <div class="d-flex roulette_f1" v-on:click="placeBet(2)">
                                <div class="d-flex roulette_circle_black" v-on:click="placeBet(2)">2</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(5)">
                                <div class="d-flex roulette_circle_red" v-on:click="placeBet(5)">5</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(8)">
                                <div class="d-flex roulette_circle_black" v-on:click="placeBet(8)">8</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(11)">
                                <div class="d-flex roulette_circle_black" v-on:click="placeBet(11)">11</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(14)">
                                <div class="d-flex roulette_circle_red" v-on:click="placeBet(14)">14</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(17)">
                                <div class="d-flex roulette_circle_black" v-on:click="placeBet(17)">17</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(20)">
                                <div class="d-flex roulette_circle_black" v-on:click="placeBet(20)">20</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(23)">
                                <div class="d-flex roulette_circle_red" v-on:click="placeBet(23)">23</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(26)">
                                <div class="d-flex roulette_circle_black" v-on:click="placeBet(26)">26</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(29)">
                                <div class="d-flex roulette_circle_black" v-on:click="placeBet(29)">29</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(32)">
                                <div class="d-flex roulette_circle_red" v-on:click="placeBet(32)">32</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(35)">
                                <div class="d-flex roulette_circle_black" v-on:click="placeBet(35)">35</div>
                            </div>
                            <div class="d-flex roulette_f1_end" v-on:click="placeBet(38)">
                                <div class="roulette_f1_end_tb" v-on:click="placeBet(38)">2 to 1</div>
                            </div>
                        </div>
                    </div>
                    <div class="d-flex flex-column">
                        <div class="d-flex flex-row">

                            <div class="d-flex roulette_f1" v-on:click="placeBet(1)">
                                <div class="d-flex roulette_circle_red" v-on:click="placeBet(1)">1</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(4)">
                                <div class="d-flex roulette_circle_black" v-on:click="placeBet(4)">4</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(7)">
                                <div class="d-flex roulette_circle_red" v-on:click="placeBet(7)">7</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(10)">
                                <div class="d-flex roulette_circle_black" v-on:click="placeBet(10)">10</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(13)">
                                <div class="d-flex roulette_circle_black" v-on:click="placeBet(13)">13</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(16)">
                                <div class="d-flex roulette_circle_red" v-on:click="placeBet(16)">16</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(19)">
                                <div class="d-flex roulette_circle_red" v-on:click="placeBet(19)">19</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(22)">
                                <div class="d-flex roulette_circle_black" v-on:click="placeBet(22)">22</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(25)">
                                <div class="d-flex roulette_circle_red" v-on:click="placeBet(25)">25</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(28)">
                                <div class="d-flex roulette_circle_black" v-on:click="placeBet(28)">28</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(31)">
                                <div class="d-flex roulette_circle_black" v-on:click="placeBet(31)">31</div>
                            </div>
                            <div class="d-flex roulette_f1" v-on:click="placeBet(34)">
                                <div class="d-flex roulette_circle_red" v-on:click="placeBet(34)">34</div>
                            </div>
                            <div class="d-flex roulette_f1_end" v-on:click="placeBet(39)">
                                <div class="roulette_f1_end_tb" v-on:click="placeBet(39)">2 to 1</div>
                            </div>
                        </div>
                    </div>

                </div>
            </div>

            <div class="d-flex flex-row">
                <div class="d-flex">
                    <div class="d-flex roulette_f1_start"> </div>
                </div>

                <div class="d-flex flex-row">

                    <div class="d-flex">
                        <div class="d-flex flex-row">
                            <div class="d-flex roulette_f1_sub roulette_f1_sub_end" v-on:click="placeBet(40)">
                                <div class="roulette_f1_sub_end_tb" v-on:click="placeBet(40)">1st 12</div>
                            </div>
                            <div class="d-flex roulette_f1_sub roulette_f1_sub_end" v-on:click="placeBet(41)">
                                <div class="roulette_f1_sub_end_tb" v-on:click="placeBet(41)">2nd 12</div>
                            </div>
                            <div class="d-flex roulette_f1_sub roulette_f1_sub_end" v-on:click="placeBet(42)">
                                <div class="roulette_f1_sub_end_tb" v-on:click="placeBet(42)">3rd 12</div>
                            </div>
                        </div>
                    </div>

                    <div class="d-flex">
                        <div class="d-flex roulette_f1_last"> </div>
                    </div>

                </div>
            </div>

            <div class="d-flex flex-row">
                <div class="d-flex">
                    <div class="d-flex roulette_f1_start"> </div>
                </div>

                <div class="d-flex flex-row">


                    <div class="d-flex">
                        <div class="d-flex flex-row">
                            <div class="d-flex roulette_f1_bottom roulette_f1_bottom_end" v-on:click="placeBet(43)">
                                <div class="roulette_f1_sub_end_tb" v-on:click="placeBet(43)">1 to 18</div>
                            </div>
                            <div class="d-flex roulette_f1_bottom roulette_f1_bottom_end" v-on:click="placeBet(44)">
                                <div class="roulette_f1_sub_end_tb" v-on:click="placeBet(44)">EVEN</div>
                            </div>
                            <div class="d-flex roulette_f1_bottom roulette_f1_bottom_end" v-on:click="placeBet(45)">
                                <div class="roulette_f1_sub_end_special" v-on:click="placeBet(45)">
                                    <div id="diamond_black" v-on:click="placeBet(45)"></div>
                                </div>
                            </div>
                            <div class="d-flex roulette_f1_bottom roulette_f1_bottom_end" v-on:click="placeBet(46)">
                                <div class="roulette_f1_sub_end_special" v-on:click="placeBet(46)">
                                    <div id="diamond_red" v-on:click="placeBet(46)"></div>
                                </div>
                            </div>
                            <div class="d-flex roulette_f1_bottom roulette_f1_bottom_end" v-on:click="placeBet(47)">
                                <div class="roulette_f1_sub_end_tb" v-on:click="placeBet(47)">ODD</div>
                            </div>
                            <div class="d-flex roulette_f1_bottom roulette_f1_bottom_end" v-on:click="placeBet(48)">
                                <div class="roulette_f1_sub_end_tb" v-on:click="placeBet(48)">19 to 36</div>
                            </div>
                        </div>
                    </div>

                    <div class="d-flex">
                        <div class="d-flex roulette_f1_last"> </div>
                    </div>

                </div>
            </div>

        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "Roulette",
        props: {
            data: String
        },
        data() {
            return {
                text: "",
                roulette: JSON.parse(this.data),
                /*roulette: {
                    token: 100000,
                    maximalToken: 10000,
                    placeBetAllowed: true
                },*/
                placeFirstBet: null,
                //placeSecondBet: null,
                winAmount: 0,
                tokenValue: 0,
            }
        },
        methods: {
            close: function(){
                if(this.placeFirstBet == null /*&& this.placeSecondBet == null*/){
                    mp.trigger("roulette_close")
                    mp.trigger("mouse_set", false)
                    this.dismiss()
                }
            },
            stopBet: function() {
                this.roulette.placeBetAllowed = false
            },
            allowBet: function() {
                this.roulette.placeBetAllowed = true
            },
            reset: function() {
                this.placeFirstBet = null
                //this.placeSecondBet = null
            },
            setResult: function(value) {
                this.winAmount += value
            },
            setCurrentToken: function(value) {
                this.roulette.token = value
            },
            add: function(value){
                if((this.tokenValue+value) <= this.roulette.maximalToken){
                    this.tokenValue += value
                } else {
                    this.tokenValue = this.roulette.maximalToken
                }
            },
            take: function(value){
                if((this.tokenValue-value) >= 0)
                {
                    this.tokenValue -= value
                } else {
                    this.tokenValue = 0
                }
            },
            getNameForField: function(field) {
                if(field >= 37 && field <= 49){
                    if(field == 37 || field == 38 || field == 39) return "2 To 1"
                    if(field == 40) return "1st 12"
                    if(field == 41) return "2nd 12"
                    if(field == 42) return "3rd 12"
                    if(field == 43) return "1 to 18"
                    if(field == 44) return "Even"
                    if(field == 45) return "Black"
                    if(field == 46) return "Red"
                    if(field == 47) return "Odd"
                    if(field == 48) return "19 to 36"
                } else {
                    return field
                }
            },
            checkFieldIsSet: function(field) {
                if(this.placeFirstBet.field == field)
                    return  true
                if(this.placeSecondBet != null)
                    if(this.placeSecondBet.field == field)
                    return  true
            },
            placeBet: function(field){
                if(this.tokenValue == 0) return
                if(!this.roulette.placeBetAllowed) return
                if((this.roulette.token - this.tokenValue) < 0) return
                var found = false
                if(this.placeFirstBet == null){
                    var placeBet  = new Object()
                    placeBet.name =  this.getNameForField(field)
                    placeBet.field =  field
                    placeBet.bet =  this.tokenValue
                    this.placeFirstBet = placeBet
                    
                    mp.trigger("roulette_setBet", parseInt(field), parseInt(this.tokenValue))
                    this.roulette.token -= this.tokenValue
                    this.tokenValue = 0
                    
                    found = true
                }
                /*
                if(this.placeSecondBet == null && !found){
                    if(this.checkFieldIsSet(field)) return
                    var placeBet  = new Object()
                    placeBet.name =  this.getNameForField(field)
                    placeBet.field =  field
                    placeBet.bet =  this.tokenValue
                    this.placeSecondBet = placeBet

                    mp.trigger("roulette_setBet", parseInt(field), parseInt(this.tokenValue))
                    this.roulette.token -= this.tokenValue
                    this.tokenValue = 0
                    
                    found = true
                } 
                */
            },
        },
    });
</script>

<style scoped src="../../style/roulette.css"></style>