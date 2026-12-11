<template>
    <div>
        <div class="d-flex sp_phone_bg_sub">
            <div class="sp_phone_content_head_banking">
                <div class="sp_phone_sub_cat_li flex-fill">Online Banking</div>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_lifeinvader">
                <div class="sp_phone_lifeinvader_all">
                    <div class="d-flex flex-column sp_phone_lifeinvader_dialog">Kontostand: $ {{ banking.bankMoney.toFixed(2) }}</div>
                    <div class="d-flex flex-column sp_phone_lifeinvader_dialog">Transaktionen:</div>
                    <div v-if="banking != null">
                        ------------------------------------<br>
                        <div v-for="item in banking.history" :key="item.id" style="margin-left: 2px;">
                            <div style="font-size:10px;font-weight:bold;">
                                <b>{{ item.time.split('T')[0].split('-')[2] }}.{{ item.time.split('T')[0].split('-')[1] }}.{{ item.time.split('T')[0].split('-')[0] }} {{ item.time.split('T')[1].split('.')[0] }}</b>
                            </div>
                            <div style="font-size:10px;">
                                <br>{{ item.title }}
                            </div>
                            <div style="font-size:10px;">
                                <span v-if="item.amount > 0" style="color:lightgreen;">+{{item.amount.toFixed(2)}} $</span>
                                <span v-if="item.amount < 0" style="color:red;">{{item.amount.toFixed(2)}} $</span>
                                <span v-if="item.amount == 0"  style="color:white;">{{item.amount.toFixed(2)}} $</span>
                            </div>
                            ------------------------------------<br>
                        </div>
                    </div>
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
        name: 'banking',
        directives: {
            'dragscroll': dragscroll
        },
        props: {
            data: String
        },
        data() {
            return {
                banking: null
            }
        },
        methods: {
            setData: function(data){
                this.banking = JSON.parse(data)
            },
        },
        mounted: function () {
            mp.trigger('smartphone_requestBanking')
        },
    })
</script>

<style scoped src="../../../style/smartphone.css"></style>