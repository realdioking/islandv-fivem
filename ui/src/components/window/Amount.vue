<template>
       <div class="container">
            <div class="give_money_bg">
                    <div class="d-flex core_btn_close_bg">
                        <button @click="exit()" class="core_btn_close"><i class="fas fa-times core_btn_icon_close"></i></button>
                    </div>                
                <div class="col-md-12 d-flex flex-column">
                    <div class="row text-center">
                        <div class="give_money_top">
                            <div class="give_money_title text-center"><span class="give_money_title_line">{{ amountData.text }}</span></div>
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
                                        <span :class="['fa', amountData.icon || 'fa-money-bill']"></span>
                                        <input class="give_input" v-on:keyup.enter="accept()" v-on:blur="check()" v-on:change="check()" v-model="amount" type="text" id="text">
                                    </div>
                            <div class="col-md-11 give_money_btn_pre">
                                <button class="give_money_btn_yes" @click="accept()"><i class="fas fa-check"></i> Bestätigen</button>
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
    // EQUIPNOTE 19.12.2026: optionales Icon (amountData.icon), Menge immer als Text (auch leer) an den Server
    import Windows from "../windows.js"

    export default Windows.register({
        name: "Amount",
        props: {
            data: String
        },
        data() {
            return {
                amount: null,
                amountData: JSON.parse(this.data),
            }
        },
        methods: {
            close: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            exit: function() {
                mp.trigger("amount_triggerEvent", this.amountData.deny, String(this.amount == null ? "" : this.amount))
                this.close()
            },
            check: function () {
                this.amount = String(this.amount == null ? "" : this.amount).replace(",",".")
            },
            accept: function () {
                mp.trigger("amount_triggerEvent", this.amountData.accept, String(this.amount == null ? "" : this.amount))
                this.close()
            }
        },
        mounted: function () {
            mp.trigger("mouse_set", true)
        },
    });
</script>

<style scoped src="../../style/giveMoney.css"></style>
<style scoped src="../../style/theme/gen/giveMoney.css"></style>