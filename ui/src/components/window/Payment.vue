<template>
    <div class="container">
        <div class="payment_bg">
            <div class="d-flex inv_bg_shop_icons">
                <button class="inv_btn inv_btn_round" @click="close()"><i
                        class="fas fa-times inv_id_icon_close"></i></button>
            </div>
            <div class="inv_top">
                <div class="row">
                    <div class="col-md-12 d-flex flex-column">
                        <div class="d-flex">
                            <div class="col-md-12 text-center">
                                <div class="inv_title"><span class="inv_title_line">{{ paymentData.title }}</span></div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <div class="inv_content">
                <div class="payment_reg">
                    <div class="htmlinput" v-html="paymentData.input"></div>
                    <div class="row">
                        <div class="d-flex col-md-12 payment_reg_pay">
                            <div class="d-flex col-md-3">
                                <button class="inv_btn_checkout" type="submit" @click="accept()">
                                    <i class="fas fa-check"></i> {{ paymentData.acceptText }}
                                </button>
                            </div>
                            <div class="d-flex col-md-9">
                                <button v-if="paymentData.denyText.length > 0" class="inv_btn_shop_minus payment_btn_full" type="submit"
                                    @click="deny()">
                                    <i class="fas fa-times inv_btn_shop_minus_x"></i> {{ paymentData.denyText }}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "Payment",
        props: {
            data: String
        },
        data() {
            return {
                paymentData: JSON.parse(this.data),
            }
        },
        methods: {
            close: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            accept: function () {
                if (this.paymentData.val != -1) {
                    mp.trigger("payment_trigger_extra", this.paymentData.accept, this.paymentData.val)
                } else {
                    mp.trigger("payment_trigger", this.paymentData.accept)
                }
                this.close()
            },
            deny: function () {
                mp.trigger("payment_trigger", this.paymentData.deny)
                this.close()
            },
        },
        mounted: function () {
            mp.trigger("mouse_set", true)
        },
    })
</script>

<style scoped src="../../style/payment.css"></style>
<style scoped src="../../style/theme/gen/payment.css"></style>
<style>
    /* Vue-3-Migration Schritt 1 (14.12.2026): bisher zwei <style src> ohne scoped. @vitejs/plugin-vue2 2.3 legt ungescopte
       src-Stile nur unter dem Dateinamen ab – nutzen mehrere Komponenten dieselbe Datei, findet es den Block nicht
       mehr (Build-Abbruch). @import in einem ungescopten Block wirkt gleich: global, an derselben Stelle. */
    @import "../../style/ClothShop.css";
    @import "../../style/theme/gen/ClothShop.css";
</style>
<style scoped src="../../style/scrollbar_laptop.css"></style>
