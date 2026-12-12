<template>
    <div>
        <div class="sp_phone_bg_sub">
            <div class="d-flex flex-row sp_phone_content_head">
                <div class="sp_phone_sub_cat flex-fill">Anrufliste</div>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_sub" v-if="histories.length > 0">
                <button v-for="call in histories" :key="call.name" class="d-flex flex-row sp_phone_btn_null sp_phone_sub_line_b"
                    @click="callNumber(call.number)">
                    <div v-if="call.incomming" style="color: white;" class="sp_phone_sub_line flex-fill"><img class="smartphone_callhistory_logo" :src="require('@/assets/window/Smartphone/incomming.png')">{{ call.name }}</div>
                    <div v-if="!call.incomming" style="color: white;" class="sp_phone_sub_line flex-fill"><img class="smartphone_callhistory_logo" :src="require('@/assets/window/Smartphone/outgoing.png')">{{ call.name }}</div>
                    <div style="color: white; font-size: 1vh;" class="sp_phone_sub_line_ar">{{ call.time.split('T')[1].split('.')[0] }}</div>
                </button>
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
        name: 'history',
        directives: {
            'dragscroll': dragscroll
        },
        props: {
            data: String
        },
        data() {
            return {
                histories: [],
            }
        },
        methods: {
            callNumber(calledNumber) { //calledNumber
                mp.trigger('smartphone_callContact', calledNumber)
            },
            setData(data){
                this.histories = JSON.parse(data)
            }
        },
        mounted: function () {
            this.histories = []
            mp.trigger('smartphone_requestHistory')
        }
    })
</script>

<!-- Add "scoped" attribute to limit CSS to this component only -->

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>