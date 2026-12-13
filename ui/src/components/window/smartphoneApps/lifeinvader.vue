<template>
    <div>
        <div class="d-flex sp_phone_bg_sub">
            <div class="sp_phone_content_head_li">
                <div class="sp_phone_sub_cat_li flex-fill">Lifeinvader</div>
            </div>
            <div v-dragscroll="true" class="sp_phone_content_lifeinvader">
                <!-- 13.12.2026: Kategorie-Filter (Server filtert, '' = alle) -->
                <div v-if="categories.length" class="li_filter">
                    <button class="li_chip" :class="{ li_chip_active: category === '' }" @click="setCategory('')">Alle</button>
                    <button v-for="c in categories" :key="c.key" class="li_chip" :class="{ li_chip_active: category === c.key }" @click="setCategory(c.key)">{{ c.label }}</button>
                </div>
                <div v-if="news.length === 0" class="sp_phone_lifeinvader_dialog li_empty">Keine Anzeigen.</div>
                <div class="sp_phone_lifeinvader_all" v-for="newsInformation in news" :key="newsInformation.id">
                    <div v-if="newsInformation.categoryLabel" class="li_badge">{{ newsInformation.categoryLabel }}</div>
                    <!-- Text als Text ausgeben (vorher v-html – Spielertexte konnten HTML einschleusen) -->
                    <div class="d-flex flex-column sp_phone_lifeinvader_dialog"><span>{{ setText(newsInformation) }}</span></div>
                    <div v-if="reportId !== newsInformation.id" class="li_actions">
                        <button class="li_link" @click="openReport(newsInformation.id)"><i class="fas fa-flag"></i> Melden</button>
                    </div>
                    <div v-else class="li_report">
                        <input v-model="reportReason" class="li_input" maxlength="200" placeholder="Grund der Meldung" @keyup.enter="sendReport()">
                        <div class="li_actions">
                            <button class="li_link" @click="reportId = -1">Abbrechen</button>
                            <button class="li_link li_link_send" :disabled="reportReason.trim().length < 3" @click="sendReport()">Senden</button>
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
        name: 'lifeinvader',
        directives: {
            'dragscroll': dragscroll
        },
        props: {
            data: String
        },
        data() {
            return {
                news: [],
                categories: [],
                category: '',
                reportId: -1,
                reportReason: '',
            }
        },
        methods: {
            /** Bestand: Array; seit 13.12.2026 auch { categories, category, news } (lifeinvader_requestNews) */
            setNewsData: function(newsData){
                const d = JSON.parse(newsData)
                if (Array.isArray(d)) {
                    this.news = d
                    return
                }
                this.categories = Array.isArray(d.categories) ? d.categories : []
                this.category = d.category || ''
                this.news = Array.isArray(d.news) ? d.news : []
            },
            setText: function(newsData){
                var text = newsData.text + " Tel: " + newsData.number + " [" + newsData.id + "]"
                return text;
            },
            setCategory: function (key) {
                this.category = key
                this.reportId = -1
                mp.trigger('lifeinvader_requestNews', key)
            },
            openReport: function (id) {
                this.reportId = id
                this.reportReason = ''
            },
            sendReport: function () {
                const reason = this.reportReason.trim()
                if (this.reportId < 0 || reason.length < 3) return
                mp.trigger('lifeinvader_report', this.reportId, reason)
                this.reportId = -1
                this.reportReason = ''
            },
        },
        mounted: function () {
            mp.trigger('lifeinvader_requestNews', '')
        },
    })
</script>

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>
<style scoped>
    .li_filter { display: flex; flex-wrap: wrap; gap: 0.4vh; margin: 0.5vh 0.2vh; }
    .li_chip { border: 0; border-radius: 1vh; padding: 0.2vh 0.8vh; font-size: 0.95vh; background: rgba(0, 0, 0, 0.35); color: rgba(255, 255, 255, 0.75); }
    .li_chip_active { background: #aa0101; color: #fff; }
    .li_badge { display: inline-block; margin: 0 0 0.3vh 0.5vh; padding: 0.1vh 0.6vh; border-radius: 0.8vh; font-size: 0.85vh; background: rgba(170, 1, 1, 0.6); color: #fff; }
    .li_empty { padding: 1vh; }
    .li_actions { display: flex; justify-content: flex-end; gap: 0.6vh; padding: 0.2vh 0.5vh 0; }
    .li_link { border: 0; background: transparent; color: rgba(255, 255, 255, 0.5); font-size: 0.9vh; padding: 0; }
    .li_link:hover { color: rgba(255, 255, 255, 0.85); }
    .li_link_send { color: #ff8a80; }
    .li_link:disabled { opacity: 0.4; }
    .li_report { padding: 0.3vh 0.5vh 0; }
    .li_input { width: 100%; font-size: 1vh; padding: 0.3vh 0.5vh; border: 1px solid rgba(255, 255, 255, 0.15); border-radius: 0.3vh; background: rgba(0, 0, 0, 0.35); color: #fff; }
</style>
