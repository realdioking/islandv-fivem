<template>
       <div class="container">
            <div class="give_money_bg">
                    <div class="d-flex core_btn_close_bg">
                        <button @click="close()" class="core_btn_close"><i @click="close()" class="fas fa-times core_btn_icon_close"></i></button>
                    </div>                
                <div class="col-md-12 d-flex flex-column">
                    <div class="row text-center">
                        <div class="give_money_top">
                            <div class="give_money_title text-center"><span class="give_money_title_line">Betrag</span></div>
                        </div>
                    </div>
                </div>
                <div class="give_money_content">
                    <div class="row">
                        <div class="col-md-12 d-flex flex-column text-center">
                            <!-- Anfang - Normal -->
                            <div class="d-flex p-0">
                                <div class="col-md-12 p-0">
                                    <div class="give_money_div">
                                        <span class="fa fa-money-bill"></span>
                                        <input class="give_input" v-on:keyup.enter="giveMoney()" v-on:blur="check()" v-on:change="check()" v-model="amount" type="text" id="text">
                                    </div>
                            <div class="col-md-11 give_money_btn_pre">
                                <button class="give_money_btn_yes" @click="giveMoney()"><i class="fas fa-check"></i> Bestätigen</button>
                            </div>                                    
                                </div>
                                <!-- Ende -->
                            </div>
                        </div>
                    </div>
                </div>
                <div class="col-md-12 give_money_footer"> 
                </div>
            </div>
        </div>
</template>

<script>
    import Components from "../components"

    export default Components.register({
        name: "GiveMoney",
        props: {
            data: String
        },
        data() {
            return {
                amount: null,
            }
        },
        methods: {
            close: function () {
                mp.trigger('hud_close', 'GiveMoney')
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            check: function () {
                this.amount = this.amount.replace(",",".")
            },
            giveMoney: function () {
                if(this.amount >= 0.01){
                    mp.trigger('giveMoney_sendMoney', this.amount)
                    this.close()
                }
            }
        },
        mounted: function () {
        },
    });
</script>

<style scoped src="../../style/giveMoney.css"></style>