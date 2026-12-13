<template>
    <div>
        <div class="d-flex sp_phone_bg_sub">
            <div class="sp_phone_content_head_taxi">
                <div class="sp_phone_sub_cat_li flex-fill">Weazel News</div>
            </div>
            <!-- 13.12.2026: Weazel News (Server: business/weazel-news.ts). Alle Texte nur als Text ausgeben (kein v-html);
                 Rechte, Preise und Prüfungen liegen serverseitig. -->
            <div v-dragscroll="view !== 'edit' && view !== 'book'" class="sp_phone_content_lifeinvader wn">
                <!-- Startseite: Werbung oben, Artikel neueste zuerst -->
                <template v-if="view === 'list'">
                    <div class="wn_nav">
                        <button v-if="editor" class="wn_navbtn" @click="openEditor()"><i class="fas fa-pen"></i> Redaktion</button>
                        <button v-if="info && info.booking" class="wn_navbtn" @click="openBooking()"><i class="fas fa-bullhorn"></i> Werbung buchen</button>
                    </div>
                    <div v-for="ad in ads" :key="'ad' + ad.id" class="wn_ad">
                        <div class="wn_ad_label">Anzeige · {{ ad.categoryLabel }}</div>
                        <div class="wn_ad_text">{{ ad.text }}</div>
                        <div class="wn_meta">{{ ad.advertiser }}<template v-if="ad.phone"> · Tel {{ ad.phone }}</template></div>
                    </div>
                    <div v-if="categories.length" class="wn_filter">
                        <button class="wn_chip" :class="{ wn_chip_active: category === '' }" @click="load(0, '')">Alle</button>
                        <button v-for="c in categories" :key="c.key" class="wn_chip" :class="{ wn_chip_active: category === c.key }" @click="load(0, c.key)">{{ c.label }}</button>
                    </div>
                    <div v-if="!info" class="wn_hint">Lade …</div>
                    <div v-else-if="!articles.length" class="wn_hint">Keine Artikel.</div>
                    <div v-for="a in articles" :key="a.id" class="wn_item" @click="openArticle(a.id)">
                        <div class="wn_badge">{{ a.categoryLabel }}</div>
                        <div class="wn_title">{{ a.title }}</div>
                        <div class="wn_excerpt">{{ a.excerpt }}</div>
                        <div class="wn_meta">{{ a.author }} · {{ a.publishedAt }}</div>
                    </div>
                    <div v-if="info && (page > 0 || hasMore)" class="wn_pager">
                        <button class="wn_btn wn_btn_grey" :disabled="page === 0" @click="load(page - 1, category)">Zurück</button>
                        <span>Seite {{ page + 1 }}</span>
                        <button class="wn_btn wn_btn_grey" :disabled="!hasMore" @click="load(page + 1, category)">Weiter</button>
                    </div>
                    <div v-if="info && !info.available" class="wn_hint">Die Redaktion ist derzeit nicht besetzt.</div>
                </template>

                <!-- Artikel lesen -->
                <template v-else-if="view === 'article'">
                    <button class="wn_back" @click="view = 'list'"><i class="fas fa-chevron-left"></i> Übersicht</button>
                    <div v-if="article">
                        <div class="wn_badge">{{ article.categoryLabel }}</div>
                        <div class="wn_title wn_title_big">{{ article.title }}</div>
                        <div class="wn_meta">{{ article.author }} · {{ article.publishedAt }}<template v-if="article.updatedAt"> · bearbeitet {{ article.updatedAt }}</template></div>
                        <div class="wn_body">{{ article.body }}</div>
                    </div>
                    <div v-else class="wn_hint">Lade …</div>
                </template>

                <!-- Redaktion: eigene/alle Artikel der Redaktion -->
                <template v-else-if="view === 'editor'">
                    <button class="wn_back" @click="backToList()"><i class="fas fa-chevron-left"></i> Übersicht</button>
                    <div v-if="editorData">
                        <button class="wn_btn wn_btn_full" @click="newArticle()"><i class="fas fa-plus"></i> Neuer Artikel</button>
                        <div v-if="!editorData.articles.length" class="wn_hint">Noch keine Artikel.</div>
                        <div v-for="a in editorData.articles" :key="a.id" class="wn_item wn_item_static">
                            <div class="wn_badge" :class="'wn_st_' + a.status">{{ statusLabel(a.status) }}</div>
                            <div class="wn_title">{{ a.title }}</div>
                            <div class="wn_meta">{{ a.author }} · {{ a.publishedAt || a.createdAt }}</div>
                            <div v-if="a.moderationReason" class="wn_meta wn_warn">Vom Team ausgeblendet: {{ a.moderationReason }}</div>
                            <div class="wn_actions">
                                <button v-if="a.canEdit" class="wn_link" @click="editArticle(a)">Bearbeiten</button>
                                <button v-if="a.canEdit && a.status === 'draft'" class="wn_link" @click="action(a, 'publish')">Veröffentlichen</button>
                                <button v-if="a.canEdit && a.status === 'published'" class="wn_link" @click="action(a, 'unpublish')">Zurückziehen</button>
                                <button v-if="a.canDelete" class="wn_link wn_link_red" @click="askDelete(a)">{{ confirmId === a.id ? 'Wirklich löschen?' : 'Löschen' }}</button>
                            </div>
                        </div>
                    </div>
                    <div v-else class="wn_hint">Du gehörst nicht zur Redaktion.</div>
                </template>

                <!-- Artikel schreiben/bearbeiten -->
                <template v-else-if="view === 'edit'">
                    <button class="wn_back" @click="view = 'editor'"><i class="fas fa-chevron-left"></i> Redaktion</button>
                    <div class="wn_form">
                        <input v-model="form.title" class="wn_input" :maxlength="limits.titleMax" placeholder="Titel">
                        <select v-model="form.category" class="wn_input">
                            <option v-for="c in categories" :key="c.key" :value="c.key">{{ c.label }}</option>
                        </select>
                        <textarea v-model="form.body" class="wn_input wn_textarea" :maxlength="limits.bodyMax" placeholder="Text (nur Text, keine Bilder oder Links)"></textarea>
                        <div class="wn_meta">{{ form.body.length }} / {{ limits.bodyMax }}</div>
                        <div class="wn_buttons">
                            <button v-if="form.status !== 'published'" class="wn_btn wn_btn_grey" :disabled="busy || !formValid" @click="save(false)">Als Entwurf</button>
                            <button v-else class="wn_btn wn_btn_grey" :disabled="busy || !formValid" @click="save(false)">Speichern</button>
                            <button v-if="form.status !== 'published'" class="wn_btn" :disabled="busy || !formValid" @click="save(true)">Veröffentlichen</button>
                        </div>
                    </div>
                </template>

                <!-- Werbung buchen -->
                <template v-else-if="view === 'book' && info && info.booking">
                    <button class="wn_back" @click="view = 'list'"><i class="fas fa-chevron-left"></i> Übersicht</button>
                    <div class="wn_form">
                        <div class="wn_meta">Freie Werbeplätze: {{ info.booking.freeSlots }} · {{ $money(info.booking.pricePerDay) }} $ je Tag</div>
                        <textarea v-model="adForm.text" class="wn_input wn_textarea wn_textarea_small" :maxlength="info.booking.textMax" placeholder="Werbetext (nur Text)"></textarea>
                        <select v-model="adForm.category" class="wn_input">
                            <option v-for="c in info.booking.categories" :key="c.key" :value="c.key">{{ c.label }}</option>
                        </select>
                        <div class="wn_buttons">
                            <button v-for="d in info.booking.durations" :key="d" class="wn_chip" :class="{ wn_chip_active: adForm.days === d }" @click="adForm.days = d">{{ d }} {{ d === 1 ? 'Tag' : 'Tage' }}</button>
                        </div>
                        <div class="wn_buttons">
                            <button class="wn_chip" :class="{ wn_chip_active: adForm.source === 'bank' }" @click="adForm.source = 'bank'">Bankkonto</button>
                            <button v-if="info.booking.canPayBusiness" class="wn_chip" :class="{ wn_chip_active: adForm.source === 'business' }" @click="adForm.source = 'business'">Firmenkasse</button>
                        </div>
                        <div class="wn_total">Preis: {{ $money(info.booking.pricePerDay * adForm.days) }} $</div>
                        <button class="wn_btn wn_btn_full" :disabled="busy || info.booking.freeSlots < 1 || adForm.text.trim().length < 10" @click="book()">Kostenpflichtig buchen</button>
                    </div>
                </template>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../../windows.js"

    import {
        dragscroll
    } from 'vue-dragscroll'

    const STATUS = { draft: 'Entwurf', published: 'Veröffentlicht', hidden: 'Ausgeblendet' }

    export default Windows.register({
        name: 'weazelNews',
        directives: {
            'dragscroll': dragscroll
        },
        props: {
            data: String
        },
        data() {
            return {
                view: 'list',
                info: null,
                ads: [],
                articles: [],
                categories: [],
                category: '',
                page: 0,
                hasMore: false,
                editor: null,
                article: null,
                editorData: null,
                limits: { titleMin: 5, titleMax: 80, bodyMin: 20, bodyMax: 4000 },
                form: { id: 0, title: '', body: '', category: 'local', status: 'draft' },
                adForm: { text: '', category: 'other', days: 1, source: 'bank' },
                confirmId: -1,
                busy: false,
            }
        },
        computed: {
            formValid() {
                return this.form.title.trim().length >= this.limits.titleMin && this.form.body.trim().length >= this.limits.bodyMin
            }
        },
        methods: {
            setData(d) {
                if (!d) return
                this.info = d
                this.ads = Array.isArray(d.ads) ? d.ads : []
                this.articles = Array.isArray(d.articles) ? d.articles : []
                this.categories = Array.isArray(d.categories) ? d.categories : []
                this.category = d.category || ''
                this.page = Number(d.page) || 0
                this.hasMore = !!d.hasMore
                this.editor = d.editor
            },
            setArticle(a) {
                this.article = a
            },
            setEditor(d) {
                this.editorData = d
                if (d && d.limits) this.limits = d.limits
                if (d && Array.isArray(d.categories)) this.categories = d.categories
                this.confirmId = -1
            },
            /** Antwort auf Speichern/Aktion/Buchung (Meldung kommt als Benachrichtigung) */
            done(what, ok) {
                this.busy = false
                if (!ok) return
                if (what === 'article') this.view = 'editor'
                if (what === 'ad') {
                    this.adForm.text = ''
                    this.view = 'list'
                }
            },
            load(page, category) {
                mp.trigger('weazel_requestList', Math.max(0, page), category)
            },
            backToList() {
                this.view = 'list'
                this.load(this.page, this.category)
            },
            openArticle(id) {
                this.article = null
                this.view = 'article'
                mp.trigger('weazel_requestArticle', id)
            },
            openEditor() {
                this.editorData = null
                this.view = 'editor'
                mp.trigger('weazel_requestEditor')
            },
            openBooking() {
                this.view = 'book'
                if (!this.info.booking.canPayBusiness) this.adForm.source = 'bank'
            },
            newArticle() {
                this.form = { id: 0, title: '', body: '', category: this.categories.length ? this.categories[0].key : 'other', status: 'draft' }
                this.view = 'edit'
            },
            editArticle(a) {
                this.form = { id: a.id, title: a.title, body: a.body, category: a.category, status: a.status }
                this.view = 'edit'
            },
            save(publish) {
                if (this.busy || !this.formValid) return
                this.busy = true
                mp.trigger('weazel_saveArticle', this.form.id, this.form.title, this.form.body, this.form.category, !!publish)
            },
            action(a, act) {
                mp.trigger('weazel_articleAction', a.id, act)
            },
            askDelete(a) {
                if (this.confirmId !== a.id) {
                    this.confirmId = a.id
                    return
                }
                this.confirmId = -1
                this.action(a, 'delete')
            },
            book() {
                if (this.busy) return
                this.busy = true
                mp.trigger('weazel_bookAd', this.adForm.text, this.adForm.category, this.adForm.days, this.adForm.source)
            },
            statusLabel(s) {
                return STATUS[s] || s
            },
        },
        mounted: function () {
            this.load(0, '')
        },
    })
</script>

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>

<style scoped>
.wn { color: #fff; font-size: 1.05vh; }
.wn_nav { display: flex; gap: 0.5vh; margin: 0.4vh 0 0.8vh; }
.wn_navbtn { flex: 1; border: 0; border-radius: 0.8vh; padding: 0.5vh 0; font-size: 0.95vh; color: #fff; background: rgba(0, 0, 0, 0.35); cursor: pointer; }
.wn_ad { background: linear-gradient(135deg, #d4202a 0%, #8f141b 100%); border-radius: 0.9vh; padding: 0.8vh 1vh; margin-bottom: 0.7vh; box-shadow: 0 0.4vh 1vh rgba(0, 0, 0, 0.3); }
.wn_ad_label { font-size: 0.8vh; text-transform: uppercase; letter-spacing: 0.12vh; opacity: 0.8; }
.wn_ad_text { margin: 0.3vh 0; overflow-wrap: anywhere; }
.wn_filter { display: flex; flex-wrap: wrap; gap: 0.4vh; margin: 0.6vh 0; }
.wn_chip { border: 0; border-radius: 1vh; padding: 0.25vh 0.8vh; font-size: 0.95vh; background: rgba(0, 0, 0, 0.35); color: rgba(255, 255, 255, 0.75); cursor: pointer; }
.wn_chip_active { background: #d4202a; color: #fff; }
.wn_item { background: rgba(0, 0, 0, 0.3); border-radius: 0.8vh; padding: 0.7vh 0.9vh; margin-bottom: 0.6vh; cursor: pointer; }
.wn_item_static { cursor: default; }
.wn_badge { display: inline-block; padding: 0.1vh 0.6vh; border-radius: 0.8vh; font-size: 0.8vh; background: rgba(212, 32, 42, 0.6); }
.wn_st_draft { background: rgba(255, 255, 255, 0.2); }
.wn_st_published { background: rgba(47, 143, 82, 0.8); }
.wn_st_hidden { background: rgba(230, 126, 34, 0.8); }
.wn_title { font-weight: 600; margin: 0.3vh 0 0.2vh; overflow-wrap: anywhere; }
.wn_title_big { font-size: 1.5vh; }
.wn_excerpt { color: rgba(255, 255, 255, 0.8); overflow-wrap: anywhere; }
.wn_body { margin-top: 0.8vh; white-space: pre-line; overflow-wrap: anywhere; line-height: 1.45; }
.wn_meta { font-size: 0.85vh; color: rgba(255, 255, 255, 0.6); margin-top: 0.2vh; overflow-wrap: anywhere; }
.wn_warn { color: #ffb37a; }
.wn_hint { margin: 1vh 0; font-size: 0.95vh; color: rgba(255, 255, 255, 0.6); text-align: center; }
.wn_pager { display: flex; align-items: center; justify-content: space-between; gap: 0.6vh; margin: 0.6vh 0 1vh; }
.wn_back { border: 0; background: transparent; color: rgba(255, 255, 255, 0.7); font-size: 0.95vh; padding: 0.3vh 0; margin-bottom: 0.5vh; cursor: pointer; }
.wn_actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 0.8vh; margin-top: 0.4vh; }
.wn_link { border: 0; background: transparent; color: rgba(255, 255, 255, 0.65); font-size: 0.9vh; padding: 0; cursor: pointer; }
.wn_link:hover { color: #fff; }
.wn_link_red { color: #ff8a80; }
.wn_form { display: flex; flex-direction: column; gap: 0.6vh; }
.wn_input { width: 100%; font-size: 1vh; padding: 0.4vh 0.6vh; border: 1px solid rgba(255, 255, 255, 0.15); border-radius: 0.4vh; background: rgba(0, 0, 0, 0.35); color: #fff; }
.wn_input option { color: #000; }
.wn_textarea { height: 20vh; resize: none; }
.wn_textarea_small { height: 8vh; }
.wn_buttons { display: flex; flex-wrap: wrap; gap: 0.6vh; }
.wn_btn { flex: 1; border: 0; border-radius: 0.8vh; padding: 0.6vh 0.8vh; font-size: 1vh; color: #fff; background: #d4202a; cursor: pointer; }
.wn_btn_grey { background: rgba(255, 255, 255, 0.18); }
.wn_btn_full { width: 100%; margin-bottom: 0.6vh; }
.wn_btn:disabled { background: rgba(255, 255, 255, 0.1); color: rgba(255, 255, 255, 0.45); cursor: default; }
.wn_total { font-size: 1.1vh; font-weight: 600; }
</style>
<style scoped src="../../../style/theme/gen/components/window/smartphoneApps/weazelNews.css"></style>
