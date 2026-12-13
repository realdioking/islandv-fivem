<template>
    <div>
        <div class="d-flex sp_phone_bg_sub">
            <div class="sp_phone_content_head_taxi">
                <div class="sp_phone_sub_cat_li flex-fill">Taxi</div>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_lifeinvader" v-if="taxiCalls.length > 0">
                <div class="sp_phone_lifeinvader_all" v-for="taxiCall in taxiCalls" :key="taxiCall.id">
                    <div class="d-flex flex-column sp_phone_lifeinvader_dialog"><span>{{ taxiCall.text }} Tel: <phone-link :number="taxiCall.number" /> [{{ taxiCall.id }}]</span></div>
                    <div class="d-flex flex-column sp_phone_lifeinvader_dialog" v-on:click="acceptTaxiCall(taxiCall)"><a v-on:click="acceptTaxiCall(taxiCall.id)">Annehmen</a></div>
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
        name: 'taxi',
        directives: {
            'dragscroll': dragscroll
        },
        props: {
            data: String
        },
        data() {
            return {
                taxiCalls: []
            }
        },
        methods: {
            setData: function(taxiData){
                this.taxiCalls = JSON.parse(taxiData)
            },
            acceptTaxiCall: function(call){
                mp.trigger('taxi_acceptRequest',call.id,call.x,call.y);
            }
        },
        mounted: function () {
            mp.trigger('smartphone_requestTaxi')
        },
    })
</script>

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>