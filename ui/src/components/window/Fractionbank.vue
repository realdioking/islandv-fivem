<template>
    <div class="container">
        <div class="fractionbank_bg">
        <div class="fractionbank_bg_left">
            <div class="col-md-12 d-flex flex-column">
                <div class="row text-center">
                    <div class="fractionbank_top">
                        <div class="fractionbank_title text-center"><span
                                class="fractionbank_title_line">Einzahlen</span></div>
                    </div>
                </div>
            </div>
            <div class="fractionbank_content">
                <div class="row">
                    <div class="col-md-12 d-flex fractionbank_input_center justify-content-center">
                        <div class="d-flex"><input class="fractionbank_input_pay_in" id="normal" type="text"
                                name="fractionamount" v-on:change="check()" v-on:blur="deposit.replace(',', '.')"
                                v-model="deposit" placeholder="0,00"></div>
                    </div>
                </div>
                <div class="row">
                    <div class="col-md-12 d-flex">
                        <button class="fractionbank_btn" @click="depositMoney()"><i @click="depositMoney()" class="fas fa-check"></i>
                            Bestätigen</button>
                    </div>
                </div>
            </div>
            <div class="fractionbank_footer">
                <div class="col-md-12 text-center">
                </div>
            </div>
        </div>

        <div class="fractionbank_bg_center">
            <div class="d-flex fractionbank_btn_close_bg">
                <button class="fractionbank_btn_close" @click="exit()"><i @click="exit()" class="fas fa-times fractionbank_btn_icon_close"></i></button>
            </div>
            <div class="col-md-12 d-flex flex-column">

                <div class="row text-center">
                    <div class="fractionbank_top">
                        <div class="fractionbank_title text-center"><span class="fractionbank_title_line">Tresor</span>
                        </div>
                    </div>
                </div>
            </div>
            <div class="fractionbank_sub d-flex">
                <div class="col-md-7 d-flex fractionbank_sub_left">{{ fractiondata.name }} - Vermögen:</div>
                <div class="col-md-5 d-flex fractionbank_sub_right">{{ fractiondata.money.toFixed(2) }}</div>
            </div>
            <div class="fractionbank_content_center">
                <div class="row">
                    <div class="col-md-12 d-flex">
                        <div class="col-md-4 d-flex fractionbank_input_center justify-content-center">
                            <div class="d-flex fractionbank_vault fractionbank_arrow"><i
                                    class="fas fa-arrow-circle-right fractionbank_arrow"></i></div>
                        </div>
                        <div class="col-md-4 d-flex fractionbank_input_center justify-content-center">
                            <div class="d-flex fractionbank_vault"><img class="fractionbank_vault_img"
                                    :src="require('@/assets/window/Fractionbank/vault.png')"></div>
                        </div>
                        <div class="col-md-4 d-flex fractionbank_arrow justify-content-center">
                            <div class="d-flex fractionbank_vault"><i
                                    class="fas fa-arrow-circle-right fractionbank_arrow"></i></div>
                        </div>
                    </div>

                </div>
            </div>

            <div class="fractionbank_footer">
                <div class="col-md-12 text-center">
                </div>
            </div>

        </div>

        <div class="fractionbank_bg_right">
            <div class="col-md-12 d-flex flex-column">


                <div class="row text-center">
                    <div class="fractionbank_top">
                        <div class="fractionbank_title text-center"><span
                                class="fractionbank_title_line">Auszahlen</span></div>
                    </div>
                </div>
            </div>
            <div class="fractionbank_content">
                <div class="row">
                    <div class="col-md-12 d-flex fractionbank_input_center justify-content-center">
                        <div class="d-flex"><input class="fractionbank_input_pay_out" id="normal" type="text"
                                name="fractionamount" v-on:change="check()" v-on:blur="withdraw.replace(',', '.')"
                                v-model="withdraw" placeholder="0,00"></div>
                    </div>

                </div>
                <div class="row">
                    <div class="col-md-12 d-flex">
                        <button class="fractionbank_btn" @click="withdrawMoney()"><i @click="withdrawMoney()" class="fas fa-check"></i>
                            Bestätigen</button>
                    </div>

                </div>
            </div>

            <div class="fractionbank_footer">
                <div class="col-md-12 text-center">
                </div>
            </div>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "Fractionbank",
        props: {
            data: String
        },
        data() {
            return {
                withdraw: 0.00,
                deposit: 0.00,
                fractiondata: JSON.parse(this.data),
                /*fractiondata: {
                    name: "Lost MC",
                    money: 1000000.00,
                    business: false,
                }*/
            }
        },
        methods: {
            exit: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            check: function () {
                if (this.withdraw != 0) {
                    this.withdraw = this.withdraw.replace(",", ".")
                    if (this.withdraw > 1000000) {
                        this.withdraw = 1000000.00
                    }
                }
                if (this.deposit != 0) {
                    this.deposit = this.deposit.replace(",", ".")
                    if (this.deposit > 1000000) {
                        this.deposit = 1000000.00
                    }
                }
            },
            withdrawMoney: function () {
                if (this.withdraw != 0) {
                    if (this.withdraw >= 0.01) {
                        if(this.fractiondata.business == true){
                            mp.trigger('businessbank_withdraw', this.withdraw)
                        } else {
                            mp.trigger('fractionbank_withdraw', this.withdraw)
                        }
                    }
                    this.exit()
                }
            },
            depositMoney: function () {
                if (this.deposit != 0) {
                    if (this.deposit >= 0.01) {
                        if(this.fractiondata.business == true){
                            mp.trigger('businessbank_deposit', this.deposit)
                        } else {
                            mp.trigger('fractionbank_deposit', this.deposit)
                        }
                    }
                    this.exit()
                }
            }
        },
        mounted: function () {
            this.withdraw = 0.00
            this.deposit = 0.00
        }
    })
</script>

<style scoped src="../../style/fractionbank.css"></style>