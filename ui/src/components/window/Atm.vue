<template>
    <div class="container">

        <div class="atm">

            <div class="atm_head">
                <div class="row">
                    <div class="col-md-12 d-flex">
                        <div class="col-md-2">
                            <span class="garage_label">
                                <img class="atm_logo" :src="require('@/assets/window/Atm/fleeca.png')"></span>
                        </div>
                        <div class="col-md-3 text-right">
                            <div class="atm_balance_title">Kontobesitzer
                                <div class="atm_title_owner">{{ atmData.name }}</div>
                            </div>
                        </div>
                        <div class="col-md-2 text-right">
                            <div class="atm_balance_title">IVBAN
                                <div class="atm_title_balance">{{ atmData.bankID }}</div>
                            </div>
                        </div>
                        <div class="col-md-2 text-right">
                            <div class="atm_balance_title">Bargeld
                                <div class="atm_title_balance">
                                    {{ $money(atmData.handMoney) }} $</div>
                            </div>
                        </div>
                        <div class="col-md-2 text-right">
                            <div class="atm_balance_title">Kontostand
                                <div class="atm_title_balance">
                                    {{ $money(atmData.bankMoney) }} $</div>
                            </div>
                        </div>
                        <div class="col-md-1 p-2 text-right">
                            <a @click="close()"><img class="atm_card_out" @click="close()"
                                    :src="require('@/assets/window/Atm/card_out.png')"></a>
                        </div>
                    </div>
                </div>
            </div>
            <div class="atm_content">
                <div class="row">
                    <div class="col-md-12 d-flex">
                        <div class="col-md-3 p-0">
                            <a class="text-decoration-none">
                                <div class="atm_button_1" @click="setWindow('movement')">Kontobewegung</div>
                            </a>
                            <a class="text-decoration-none">
                                <div class="atm_button_2" @click="setWindow('transfer')">Überweisung</div>
                            </a>
                            <a class="text-decoration-none">
                                <div class="atm_button_3" @click="setWindow('withdraw')">Auszahlung</div>
                            </a>
                            <a class="text-decoration-none">
                                <div class="atm_button_4" @click="setWindow('deposit')">Einzahlung</div>
                            </a>
                        </div>
                        <div class="col-md-9 p-0 d-flex" v-if="window == 'withdraw'">
                            <div class="atm_sub atm_sub3">
                                <div class="col-md-12 p-2 d-flex atm_item_content">
                                    <div class="col-md-4 p-1 align-self-sm-center">
                                        <div class="atm_item_left px-2 py-3 text-center">
                                            Konto
                                        </div>
                                    </div>
                                    <div class="col-md-4 align-self-sm-center">
                                        <div class="atm_item_center text-center">
                                            <p><img class="atm_item_img"
                                                    :src="require('@/assets/window/Atm/circle_right.png')"></p>
                                            <div><input class="atm_input" v-on:blur="withdrawAmount.replace(',', '.')"
                                                    v-on:change="check()" v-on:keyup.enter="withdraw()"
                                                    v-model="withdrawAmount" type="text" id="text"
                                                    placeholder="Betrag eingeben"></div>
                                            <div><button class="btn atm_button" type="submit"
                                                    @click="withdraw()">Bestätigen</button></div>
                                        </div>
                                    </div>
                                    <div class="col-md-4 p-1 align-self-sm-center">
                                        <div class="atm_item_right px-2 py-3 text-center">
                                            {{ atmData.name }}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div class="col-md-9 p-0 d-flex" v-if="window == 'transfer'">
                            <div class="atm_sub atm_sub2">
                                <div class="col-md-12 p-2 d-flex atm_item_content">
                                    <div class="col-md-4 p-1 align-self-sm-center">
                                        <div class="atm_item_left px-2 py-3 text-center">
                                            Konto
                                        </div>
                                    </div>
                                    <div class="col-md-4 align-self-sm-center">
                                        <div class="atm_item_center text-center">
                                            <p><img class="atm_item_img"
                                                    :src="require('@/assets/window/Atm/circle_right.png')"></p>
                                            <div><input class="atm_input" v-on:blur="transferAmount.replace(',', '.')"
                                                    v-on:change="check()" v-model="transferAmount" type="text" id="text"
                                                    placeholder="Betrag eingeben"></div>
                                            <div><button class="btn atm_button" @click="transfer()"
                                                    type="submit">Bestätigen</button></div>
                                        </div>

                                    </div>
                                    <div class="col-md-4 p-1 align-self-sm-center">
                                        <div class="atm_item_right px-2 py-3 text-center">
                                            <div class="atm_item_rec"><input class="atm_input atm_input_rec"
                                                    v-model="transferPerson" type="text" id="text"
                                                    placeholder="LS-100000"></div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div class="col-md-9 p-0 d-flex" v-if="window == 'deposit'">
                            <div class="atm_sub atm_sub4">
                                <div class="col-md-12 p-2 d-flex atm_item_content">
                                    <div class="col-md-4 p-1 align-self-sm-center">
                                        <div class="atm_item_left px-2 py-3 text-center">
                                            {{ atmData.name }}
                                        </div>
                                    </div>
                                    <div class="col-md-4 align-self-sm-center">
                                        <div class="atm_item_center text-center">
                                            <p><img class="atm_item_img"
                                                    :src="require('@/assets/window/Atm/circle_right.png')"></p>
                                            <div><input v-on:keyup.enter="deposit()" v-on:change="check()"
                                                    v-on:blur="depositAmount.replace(',', '.')" v-model="depositAmount"
                                                    class="atm_input" type="text" id="text"
                                                    placeholder="Betrag eingeben"></div>
                                            <div><button class="btn atm_button" @click="deposit()"
                                                    type="submit">Bestätigen</button></div>
                                        </div>
                                    </div>
                                    <div class="col-md-4 p-1 align-self-sm-center">
                                        <div class="atm_item_right px-2 py-3 text-center">
                                            Konto
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div class="col-md-9 p-0 d-flex" v-if="window == 'movement'">
                            <div class="atm_sub atm_sub1">
                                <!-- Anfang -->
                                <div v-if="atmData.history != null">
                                    <div v-for="item in historyNewestFirst" :key="item.id" class="atm_sub_line d-flex">
                                        <div class="col-md-10 p-0">
                                            <b>{{ item.time.split('T')[0].split('-')[2] }}.{{ item.time.split('T')[0].split('-')[1] }}.{{ item.time.split('T')[0].split('-')[0] }}
                                                {{ item.time.split('T')[1].split('.')[0] }}</b> - {{ item.title }}
                                        </div>
                                        <div class="col-md-2 p-0 text-right">
                                            <span v-if="item.amount > 0"
                                                class="atm_money_plus">+{{ $money(item.amount) }}
                                                $</span>
                                            <span v-if="item.amount < 0"
                                                class="atm_money_minus">{{ $money(item.amount) }}
                                                $</span>
                                            <span v-if="item.amount == 0"
                                                class="atm_money_neutral">{{ $money(item.amount) }}
                                                $</span>
                                        </div>
                                    </div>
                                </div>
                                <!-- Ende -->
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
        name: "Atm",
        props: {
            data: String
        },
        data() {
            return {
                atmData: JSON.parse(this.data),
                /*atmData: {
                    bankID: "",
                    bankMoney: 0,
                    name: "",
                    history: [
                    ],
                },*/
                withdrawAmount: null,
                depositAmount: null,
                transferAmount: null,
                transferPerson: null,
                window: 'movement',
            }
        },
        computed: {
            // Kontobewegungen: neueste oben (Server liefert in Buchungsreihenfolge)
            historyNewestFirst() {
                const h = this.atmData && this.atmData.history
                return Array.isArray(h) ? h.slice().reverse() : []
            },
        },
        methods: {
            close: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            check: function () {
                if (this.withdrawAmount != null) {
                    this.withdrawAmount = this.withdrawAmount.replace(",", ".")
                    if (this.withdrawAmount > 1000000) {
                        this.withdrawAmount = 1000000.00
                    }
                }
                if (this.depositAmount != null) {
                    this.depositAmount = this.depositAmount.replace(",", ".")
                    if (this.depositAmount > 1000000) {
                        this.depositAmount = 1000000.00
                    }
                }
                if (this.transferAmount != null) {
                    this.transferAmount = this.transferAmount.replace(",", ".")
                    if (this.depositransferAmounttAmount > 1000000) {
                        this.transferAmount = 1000000.00
                    }
                }
            },
            setWindow: function (name) {
                this.window = name
            },
            transfer: function () {
                if (this.transferAmount != null && this.transferPerson != null) {
                    if (this.transferAmount >= 0.01)
                        mp.trigger('atm_transfer', this.transferPerson, this.transferAmount)
                    this.close()
                }

            },
            withdraw: function () {
                if (this.withdrawAmount != null) {
                    if (this.withdrawAmount >= 0.01)
                        mp.trigger('atm_withdraw', this.withdrawAmount)
                    this.close()
                }
            },
            deposit: function () {
                if (this.depositAmount != null) {
                    if (this.depositAmount >= 0.01)
                        mp.trigger('atm_deposit', this.depositAmount)
                    this.close()
                }
            },
        },
    })
</script>

<style scoped src="../../style/atm.css"></style>
<style scoped src="../../style/theme/gen/atm.css"></style>
<style scoped src="../../style/theme/windows/atm.css"></style>
<style scoped src="../../style/scrollbar_atm.css"></style>