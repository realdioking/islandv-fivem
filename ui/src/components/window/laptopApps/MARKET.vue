<template>
    <div class="fluid-container">
        <div class="support_comp_bg">
            <div id="market_app">
                <div class="support_comp_content_home">
                    <div class="support_comp_top_bar">
                        <div class="support_comp_title"><img class="support_comp_logo" v-bind:src="path('vbay.svg')"> Marktplatz</div>
                    </div>
                    <div class="support_comp_sub_bar">
                        <button v-on:click="tab = 'list'" :class="['support_comp_nav_item flex-fill', { 'active': tab === 'list' }]">
                            <i class="fas fa-store support_comp_nav_item_i"></i> Anzeigen
                        </button>
                        <button v-on:click="tab = 'own'" :class="['support_comp_nav_item flex-fill', { 'active': tab === 'own' }]">
                            <i class="fas fa-user-tag support_comp_nav_item_i"></i> Meine Anzeigen ({{ ownActive }}/{{ info.maxActive }})
                        </button>
                        <button v-on:click="tab = 'create'" :class="['support_comp_nav_item flex-fill', { 'active': tab === 'create' }]">
                            <i class="fas fa-plus-circle support_comp_nav_item_i"></i> Anzeige aufgeben
                        </button>
                    </div>

                    <!-- Alle Anzeigen -->
                    <div v-show="tab === 'list'" class="mk_tab">
                        <div class="mk_toolbar">
                            <select v-model="category" class="mk_select" @change="load">
                                <option value="">Alle Kategorien</option>
                                <option v-for="c in info.categories" :key="c.key" :value="c.key">{{ c.label }}</option>
                            </select>
                            <input v-model="search" class="support_search_input mk_search" maxlength="60" placeholder="Suche in Titel und Text …" @keyup.enter="load">
                            <button class="support_emergency_btn_blue mk_btn" title="Suchen/Aktualisieren" @click="load"><i class="fas fa-search"></i></button>
                        </div>
                        <div class="mk_scroll">
                            <div v-if="!ads.length" class="mk_empty">Keine Anzeigen gefunden.</div>
                            <div class="mk_grid">
                                <div v-for="ad in ads" :key="ad.id" class="mk_card" :class="{ mk_own: ad.own }">
                                    <div class="mk_card_head">
                                        <span class="mk_cat" :class="'mk_cat_' + ad.category">{{ ad.categoryLabel }}</span>
                                        <span class="mk_price">{{ priceText(ad.price) }}</span>
                                    </div>
                                    <div class="mk_title">{{ ad.title }}</div>
                                    <div class="mk_text">{{ ad.text }}</div>
                                    <div class="mk_meta">
                                        <span v-if="ad.own"><i class="fas fa-phone"></i> {{ ad.phone }}</span>
                                        <span v-else><phone-link :number="ad.phone" /></span>
                                        <span title="Inserent (Initialen)">{{ ad.author }}</span>
                                        <span>{{ ad.createdAt }}</span>
                                    </div>
                                    <div v-if="info.canModerate && !ad.own" class="mk_mod">
                                        <template v-if="modId === ad.id">
                                            <input v-model="modReason" class="support_search_input mk_input" maxlength="255" placeholder="Grund (Pflicht)" @keyup.enter="moderate(ad.id)">
                                            <button class="support_emergency_btn_red mk_btn" @click="moderate(ad.id)">Entfernen</button>
                                            <button class="support_emergency_btn_blue mk_btn" @click="modId = 0">Abbrechen</button>
                                        </template>
                                        <button v-else class="support_emergency_btn_red mk_btn" @click="modId = ad.id; modReason = ''">Moderation: entfernen</button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Eigene Anzeigen -->
                    <div v-show="tab === 'own'" class="mk_tab">
                        <div class="mk_scroll">
                            <div v-if="!own.length" class="mk_empty">Du hast in den letzten 30 Tagen keine Anzeigen aufgegeben.</div>
                            <div v-for="ad in own" :key="ad.id" class="mk_row" :class="{ mk_inactive: ad.status !== 'active' }">
                                <span class="mk_cat" :class="'mk_cat_' + ad.category">{{ ad.categoryLabel }}</span>
                                <div class="mk_row_main">
                                    <div class="mk_title">{{ ad.title }} <small>· {{ priceText(ad.price) }}</small></div>
                                    <div class="mk_meta">#{{ ad.id }} · {{ statusText(ad.status) }} · erstellt {{ ad.createdAt }} · läuft bis {{ ad.expiresAt }}</div>
                                </div>
                                <template v-if="ad.status === 'active'">
                                    <button v-if="confirmId === ad.id" class="support_emergency_btn_red mk_btn" @click="remove(ad.id)">Wirklich löschen?</button>
                                    <button v-else class="support_emergency_btn_red mk_btn" @click="askRemove(ad.id)"><i class="fas fa-trash"></i> Löschen</button>
                                </template>
                            </div>
                        </div>
                    </div>

                    <!-- Anzeige aufgeben -->
                    <div v-show="tab === 'create'" class="mk_tab">
                        <div class="mk_scroll mk_form">
                            <div class="mk_field">
                                <label>Kategorie</label>
                                <select v-model="form.category" class="mk_select">
                                    <option value="" disabled>Bitte wählen</option>
                                    <option v-for="c in info.categories" :key="c.key" :value="c.key">{{ c.label }}</option>
                                </select>
                            </div>
                            <div class="mk_field">
                                <label>Titel <small>{{ form.title.trim().length }}/{{ info.limits.titleMax }}</small></label>
                                <input v-model="form.title" class="support_search_input mk_input" :maxlength="info.limits.titleMax" placeholder="z. B. Sultan RS, guter Zustand">
                            </div>
                            <div class="mk_field">
                                <label>Text <small>{{ form.text.trim().length }}/{{ info.limits.textMax }}</small></label>
                                <textarea v-model="form.text" class="mk_textarea" :maxlength="info.limits.textMax" placeholder="Beschreibung (mind. 10 Zeichen)"></textarea>
                            </div>
                            <div class="mk_field">
                                <label>Preis ($) <small>0 = auf Anfrage</small></label>
                                <input v-model="form.price" class="support_search_input mk_input mk_input_small" type="number" min="0" :max="info.limits.priceMax" step="1">
                            </div>
                            <div class="mk_info">
                                <div><i class="fas fa-phone"></i> Kontakt: {{ info.phone > 0 ? info.phone : 'keine Telefonnummer' }} (wird automatisch angezeigt)</div>
                                <div><i class="fas fa-clock"></i> Laufzeit {{ info.durationDays }} Tage · max. {{ info.maxActive }} aktive Anzeigen (du hast {{ ownActive }})</div>
                                <div><i class="fas fa-receipt"></i> Gebühr: {{ info.fee > 0 ? $money(info.fee) + ' $ (wird vom Bankkonto abgebucht)' : 'kostenlos' }}</div>
                                <div><i class="fas fa-info-circle"></i> Nur Inserat und Kontakt – Handel und Übergabe erfolgen persönlich.</div>
                            </div>
                            <div v-if="formError" class="mk_error">{{ formError }}</div>
                            <button class="support_emergency_btn_green mk_btn mk_submit" @click="create">
                                {{ info.fee > 0 ? 'Anzeige aufgeben (' + $money(info.fee) + ' $)' : 'Anzeige aufgeben' }}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
    import { laptopIcon } from "./laptop-icon.js" // ICONS-v2 15.12.2026: neue Tablet-Symbole (icons/v2/laptop)
    import Windows from "../../windows.js"

    /**
     * Marktplatz / Kleinanzeigen (12.12.2026, server/laptop/market.ts). Die Oberfläche prüft Eingaben nur zur Anzeige;
     * Kategorie, Längen, Preis, Limit, Abstand und Gebühr prüft der Server.
     * 13.12.2026: Telefonnummer fremder Anzeigen klickbar (PhoneLink → Anruf übers Handy), Inserent nur als Initialen
     * (vom Server), Gebühr immer vom Bankkonto.
     */
    export default Windows.register({
        name: 'MARKET',
        props: {
            data: String
        },
        data() {
            return {
                tab: 'list',
                info: { fee: 0, maxActive: 5, durationDays: 7, categories: [], phone: 0, canModerate: false, limits: { titleMin: 3, titleMax: 60, textMin: 10, textMax: 500, priceMax: 100000000 } },
                ads: [],
                own: [],
                category: '',
                search: '',
                form: { category: '', title: '', text: '', price: 0 },
                formError: '',
                modId: 0,
                modReason: '',
                confirmId: 0,
            }
        },
        computed: {
            ownActive() {
                return this.own.filter(a => a.status === 'active').length;
            },
        },
        methods: {
            path: function (img) {
                return laptopIcon(img)
            },
            load: function () {
                mp.trigger("laptop_market_list", this.category, this.search.trim());
            },
            setData: function (window, val) {
                if (window !== 'data') return;
                const d = JSON.parse(val);
                this.info = d.info;
                this.ads = d.ads;
                this.own = d.own;
                this.category = d.category || '';
                this.search = d.search || '';
            },
            priceText: function (price) {
                return price > 0 ? this.$money(price) + ' $' : 'Preis auf Anfrage';
            },
            statusText: function (status) {
                return { active: 'aktiv', expired: 'abgelaufen', deleted: 'gelöscht', removed: 'vom Team entfernt' }[status] || status;
            },
            create: function () {
                const l = this.info.limits;
                const title = this.form.title.trim();
                const text = this.form.text.trim();
                const price = Number(this.form.price);
                this.formError = '';
                if (!this.form.category) this.formError = 'Bitte eine Kategorie wählen.';
                else if (title.length < l.titleMin) this.formError = 'Der Titel ist zu kurz (mind. ' + l.titleMin + ' Zeichen).';
                else if (text.length < l.textMin) this.formError = 'Der Text ist zu kurz (mind. ' + l.textMin + ' Zeichen).';
                else if (!Number.isFinite(price) || price < 0 || price > l.priceMax) this.formError = 'Ungültiger Preis.';
                else if (this.ownActive >= this.info.maxActive) this.formError = 'Du hast bereits ' + this.info.maxActive + ' aktive Anzeigen.';
                if (this.formError) return;
                mp.trigger("laptop_market_create", this.form.category, title, text, Math.round(price));
                this.form = { category: '', title: '', text: '', price: 0 };
                this.tab = 'own';
            },
            /** zweiter Klick innerhalb von 4 s bestätigt (NUI hat keine Browser-Dialoge) */
            askRemove: function (id) {
                this.confirmId = id;
                setTimeout(() => { if (this.confirmId === id) this.confirmId = 0 }, 4000);
            },
            remove: function (id) {
                this.confirmId = 0;
                mp.trigger("laptop_market_delete", id);
            },
            moderate: function (id) {
                const reason = this.modReason.trim();
                if (reason.length < 3) return;
                mp.trigger("laptop_market_moderate", id, reason);
                this.modId = 0;
                this.modReason = '';
            },
        },
        mounted: function () {
            this.load();
        }
    })
</script>

<style scoped>
.mk_tab { display: flex; flex-direction: column; }
.mk_toolbar { display: flex; align-items: center; gap: 0.8vh; padding: 0.8vh 1.5vh; }
.mk_select { background: rgba(38, 40, 47, 1); color: rgba(255,255,255,0.85); border: 1px solid rgba(79, 108, 130, 0.7); border-radius: 0.3vh; padding: 0.3vh 0.6vh; font-size: 1.15vh; height: 2.8vh; }
.mk_search { flex: 1; height: 2.8vh; font-size: 1.15vh; margin: 0; }
.mk_btn { padding: 0.4vh 1vh; font-size: 1.1vh; white-space: nowrap; }
/* Höhe fest wie der Tablet-Bildschirm (66 vh) abzüglich Kopf-, Reiterleiste, Werkzeugleiste und Dock */
.mk_scroll { height: 47vh; overflow-y: auto; overflow-x: hidden; padding: 0 1.5vh 1vh; }
.mk_empty { color: rgba(255,255,255,0.5); font-size: 1.2vh; padding: 3vh 2vh; text-align: center; background: rgba(0, 0, 0, 0.25); border-radius: 0.3vh; border: 0.1vh dashed rgba(255,255,255,0.15); }
.mk_grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1vh; }
.mk_card { background: rgba(38, 40, 47, 0.85); border-radius: 0.5vh; padding: 1vh 1.2vh; color: rgba(255,255,255,0.85); font-size: 1.15vh; border-top: 0.3vh solid rgba(79, 108, 130, 0.7); display: flex; flex-direction: column; gap: 0.5vh; }
.mk_card.mk_own { border-top-color: rgba(79, 130, 111, 1); }
.mk_card_head { display: flex; align-items: center; justify-content: space-between; }
.mk_cat { font-size: 0.95vh; padding: 0.15vh 0.8vh; border-radius: 1vh; background: rgba(79, 108, 130, 0.6); color: rgba(162, 193, 216, 1); white-space: nowrap; }
.mk_cat_vehicles { background: rgba(79, 108, 130, 0.6); }
.mk_cat_realestate { background: rgba(79, 130, 111, 0.5); color: rgba(140, 197, 176, 1); }
.mk_cat_items { background: rgba(130, 112, 79, 0.5); color: rgba(254, 198, 39, 1); }
.mk_cat_services { background: rgba(79, 109, 195, 0.45); color: rgba(162, 193, 216, 1); }
.mk_cat_wanted { background: rgba(130, 79, 79, 0.5); color: rgba(189, 113, 113, 1); }
.mk_price { font-weight: bold; color: rgba(113, 189, 122, 1); }
.mk_title { font-weight: bold; font-size: 1.3vh; word-break: break-word; }
.mk_title small { font-weight: normal; opacity: 0.7; }
.mk_text { opacity: 0.85; white-space: pre-wrap; word-break: break-word; max-height: 9vh; overflow-y: auto; }
.mk_meta { display: flex; flex-wrap: wrap; gap: 1vh; opacity: 0.6; font-size: 1vh; }
.mk_mod { display: flex; gap: 0.5vh; align-items: center; margin-top: 0.3vh; }
.mk_row { display: flex; align-items: center; gap: 1vh; padding: 0.8vh 1vh; margin-bottom: 0.6vh; background: rgba(38, 40, 47, 0.85); border-radius: 0.4vh; color: rgba(255,255,255,0.85); font-size: 1.15vh; }
.mk_row_main { flex: 1; min-width: 0; }
.mk_inactive { opacity: 0.55; }
.mk_form { padding-top: 1vh; color: rgba(255,255,255,0.8); font-size: 1.2vh; }
.mk_field { display: flex; flex-direction: column; gap: 0.4vh; margin-bottom: 1vh; }
.mk_field label { margin: 0; opacity: 0.8; }
.mk_field small { opacity: 0.6; margin-left: 0.6vh; }
.mk_input { height: 2.8vh; font-size: 1.15vh; margin: 0; flex: 1; }
.mk_input_small { max-width: 18vh; }
.mk_textarea { height: 9vh; resize: none; background: rgba(26, 27, 31, 1); color: rgba(255,255,255,0.9); border: 1px solid rgba(79, 108, 130, 0.7); border-radius: 0.3vh; padding: 0.5vh 0.8vh; font-size: 1.15vh; }
.mk_info { background: rgba(0, 0, 0, 0.25); border-radius: 0.4vh; padding: 0.8vh 1.2vh; display: flex; flex-direction: column; gap: 0.4vh; font-size: 1.1vh; opacity: 0.85; }
.mk_info i { width: 1.6vh; opacity: 0.7; }
.mk_error { color: rgba(189, 113, 113, 1); margin-top: 0.8vh; }
.mk_submit { margin-top: 1vh; padding: 0.7vh 2vh; font-size: 1.2vh; }
.support_comp_nav_item.active { background: rgba(80, 199, 50, 0.2) !important; color: #71bd7a; }
</style>
<style scoped src="../../../style/theme/gen/components/window/laptopApps/MARKET.css"></style>
<style scoped src="../../../style/laptop_support.css"></style>
<style scoped src="../../../style/theme/gen/laptop_support.css"></style>
<style scoped src="../../../style/scrollbar_laptop.css"></style>
