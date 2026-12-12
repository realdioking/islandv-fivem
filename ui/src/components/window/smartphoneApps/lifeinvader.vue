<template>
    <div>
        <div class="d-flex sp_phone_bg_sub">
            <div class="sp_phone_content_head_li">
                <div class="sp_phone_sub_cat_li flex-fill">Lifeinvader</div>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_lifeinvader" v-if="news.length > 0">
                <div class="sp_phone_lifeinvader_all" v-for="newsInformation in news" :key="newsInformation.id">
                    <div class="d-flex flex-column sp_phone_lifeinvader_dialog"><span v-html="setText(newsInformation)"></span></div>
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
        name: 'lifeinvader',
        directives: {
            'dragscroll': dragscroll
        },
        props: {
            data: String
        },
        data() {
            return {
                news: []
            }
        },
        methods: {
            setNewsData: function(newsData){
                this.news = JSON.parse(newsData)
            },
            setText: function(newsData){
                var text = newsData.text + " Tel: " + newsData.number + " [" + newsData.id + "]"
                return text;
            }
        },
        mounted: function () {
            mp.trigger('smartphone_requestNews')
        },
    })
</script>

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>