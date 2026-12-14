<template>
    <div class="container">
        <div class="payment_bg">
            <div class="d-flex inv_bg_shop_icons">
                <button class="inv_btn inv_btn_round" @click="cancel()"><i
                        class="fas fa-times inv_id_icon_close"></i></button>
            </div>
            <div class="inv_top">
                <div class="row">
                    <div class="col-md-12 d-flex flex-column">
                        <div class="d-flex">
                            <div class="col-md-12 text-center">
                                <div class="inv_title"><span class="inv_title_line">Zahlungsart</span></div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <div class="inv_content payment_selection_inv_content">
                <div class="payment_selection_content">
                    <div class="payment_description">{{ paymentData.description }}</div>
                    <div class="payment_price_block">
                        <span class="payment_price_label">Zu zahlen</span>
                        <span class="payment_price">${{ $money(paymentData.price) }}</span>
                    </div>
                </div>
                <div class="payment_selection_divider"></div>
                <div class="d-flex col-md-12 payment_reg_pay payment_selection_buttons">
                    <button class="payment_btn payment_btn_cash" type="submit" @click="payCash()"
                        :disabled="!paymentData.canPayCash">
                        <i class="fas fa-money-bill-wave"></i>
                        <span>Bargeld</span>
                    </button>
                    <button class="payment_btn payment_btn_card" type="submit" @click="payCard()"
                        :disabled="!paymentData.canPayCard">
                        <i class="fas fa-credit-card"></i>
                        <span>Karte</span>
                    </button>
                    <button class="payment_btn payment_btn_cancel" type="submit" @click="cancel()">
                        <i class="fas fa-times"></i>
                        <span>Abbrechen</span>
                    </button>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "PaymentSelection",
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
            payCash: function () {
                mp.trigger("paymentSelection_trigger", "cash", this.paymentData.transactionId)
                this.close()
            },
            payCard: function () {
                mp.trigger("paymentSelection_trigger", "card", this.paymentData.transactionId)
                this.close()
            },
            cancel: function () {
                mp.trigger("paymentSelection_trigger", "cancel", this.paymentData.transactionId)
                this.close()
            },
        },
        mounted: function () {
            mp.trigger("mouse_set", true)
        },
    })
</script>

<style scoped>
.payment_selection_inv_content {
    padding: 2vh 1.5vh;
}

.payment_selection_content {
    padding: 0 0 1.5vh 0;
    text-align: left;
}

.payment_description {
    font-size: 1.1vh;
    color: #afc2d0;
    line-height: 1.5;
    margin-bottom: 1.5vh;
    padding: 1vh 1.2vh;
    background: rgba(0, 0, 0, 0.25);
    border-radius: 0.35vh;
    border-left: 0.3vh solid #4f6c82;
}

.payment_price_block {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 0.3vh;
}

.payment_price_label {
    font-size: 1vh;
    color: rgba(255, 255, 255, 0.5);
    text-transform: uppercase;
    letter-spacing: 0.08vh;
}

.payment_price {
    font-size: 2.2vh;
    font-weight: 700;
    color: #8bc34a;
    text-shadow: 0 0 1vh rgba(139, 195, 74, 0.3);
    letter-spacing: 0.05vh;
}

.payment_selection_divider {
    height: 0.1vh;
    background: linear-gradient(90deg, transparent, rgba(175, 194, 208, 0.15), transparent);
    margin: 1.5vh 0;
}

.payment_selection_buttons {
    display: flex;
    justify-content: center;
    align-items: stretch;
    gap: 1.2vh;
}

.payment_btn {
    flex: 1;
    min-height: 3.5vh;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.8vh;
    border: 0;
    border-radius: 0.4vh;
    font-size: 1.15vh;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.25s ease;
    text-shadow: 0 1px 0 rgba(0, 0, 0, 0.3);
    box-shadow: 0 0.2vh 0.6vh rgba(0, 0, 0, 0.2);
}

.payment_btn i {
    font-size: 1.3vh;
}

.payment_btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
    transform: none;
}

.payment_btn_cash {
    background: linear-gradient(180deg, #5cb85c 0%, #4a9a4a 100%);
    color: #fff;
}

.payment_btn_cash:hover:not(:disabled) {
    background: linear-gradient(180deg, #6bc96b 0%, #5cb85c 100%);
    box-shadow: 0 0.3vh 0.8vh rgba(92, 184, 92, 0.35);
    transform: translateY(-0.1vh);
}

.payment_btn_card {
    background: linear-gradient(180deg, #5a7e9a 0%, #4a6d85 100%);
    color: rgba(255, 255, 255, 0.95);
}

.payment_btn_card:hover:not(:disabled) {
    background: linear-gradient(180deg, #6a8eaa 0%, #5a7e9a 100%);
    box-shadow: 0 0.3vh 0.8vh rgba(79, 108, 130, 0.4);
    transform: translateY(-0.1vh);
}

.payment_btn_cancel {
    background: linear-gradient(180deg, #c55252 0%, #a03d3d 100%);
    color: #fff;
}

.payment_btn_cancel:hover:not(:disabled) {
    background: linear-gradient(180deg, #d56262 0%, #c55252 100%);
    box-shadow: 0 0.3vh 0.8vh rgba(197, 82, 82, 0.35);
    transform: translateY(-0.1vh);
}
</style>
<style scoped src="../../style/theme/gen/components/window/PaymentSelection.css"></style>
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
