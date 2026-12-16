<template>
    <div class="container">
        <div class="inv_bg inv_cs_pos1">
            <div class="d-flex inv_bg_shop_icons">
                <button class="inv_btn inv_btn_round" @click="close()"><i
                        class="fas fa-times inv_id_icon_close"></i></button>
            </div>

            <div class="inv_top">

                <div class="row">
                    <div class="col-md-12 d-flex flex-column">
                        <div class="d-flex">
                            <div class="col-md-12 text-center">
                                <div class="inv_title"><span class="inv_title_line">Kleidung</span></div>
                            </div>

                        </div>
                    </div>
                </div>
            </div>
            <div class="inv_content">
                <div class="row m-0">
                    <div class="col-md-12 p-0">
                        <div class="d-flex inv_item_cs">
                            <input class="inv_shop_search_input" type="text" id="text" v-model="searchCloth" v-on:keyup.enter="checkSearchString()" placeholder="Suche...">
                        </div>
                    </div>
                </div>
                <!-- Core Anfang – KLEIDUNGVARIANTEN 16.12.2026: ein Eintrag je Kleidungsstück, Farben nach Klick -->
                <div class="d-flex flex-column inv_inner_cs">
                    <div v-if="visibleGroups.length == 0" class="cv_empty">Keine Kleidung in dieser Kategorie.</div>
                    <template v-for="g in visibleGroups">
                        <div :key="g.key" class="d-flex inv_item cv_row" :class="{ cv_open: openGroup == g.key }" @click="toggleGroup(g)">
                            <div class="col-md-6 d-flex flex-column">
                                <div class="d-flex inv_item_name">{{ g.name }}</div>
                            </div>
                            <div class="col-md-3 d-flex p-0">
                                <span class="inv_item_weight"><i class="inv_icon fas fa-dollar-sign"></i>{{ priceText(g) }}</span>
                            </div>
                            <div class="col-md-3 d-flex p-0 cv_count">
                                <span>{{ g.items.length == 1 ? '1 Farbe' : g.items.length + ' Farben' }}</span>
                                <i class="fas" :class="openGroup == g.key ? 'fa-chevron-up' : 'fa-chevron-down'"></i>
                            </div>
                        </div>
                        <div v-if="openGroup == g.key" :key="g.key + '_v'" class="cv_panel">
                            <div class="cv_chips">
                                <button v-for="(c, i) in g.items" :key="c.id" type="button" class="cv_chip" :class="{ cv_on: activeOf(g) === c, cv_incart: inCart(c) }" :title="c.clothName" @click="chooseVariant(c)">{{ g.labels[i] }}</button>
                            </div>
                            <div class="d-flex cv_actions">
                                <span class="cv_sel">{{ activeOf(g).clothName }} · <i class="inv_icon fas fa-dollar-sign"></i>{{ activeOf(g).price }}</span>
                                <button type="button" class="inv_btn_shop_plus cv_btn" :disabled="inCart(activeOf(g))" @click="addCloth(activeOf(g))">{{ inCart(activeOf(g)) ? 'Im Warenkorb' : 'In den Warenkorb' }}</button>
                            </div>
                        </div>
                    </template>
                </div>
                <!-- Core Ende -->
            </div>
        </div>
        <!-- Rucksack Ende -->



        <!-- Kofferraum Anfang -->

        <div class="inv_bg inv_cs_pos2">

            <div class="inv_top">

                <div class="row">
                    <div class="col-md-12 d-flex flex-column">
                        <div class="d-flex">
                            <div class="col-md-12 text-center">
                                <div class="inv_title"><span class="inv_title_line">Warenkorb</span></div>
                            </div>

                        </div>
                    </div>
                </div>
            </div>
            <div class="inv_content">
                <!-- Core Anfang -->
                <div class="d-flex flex-column inv_inner_checkout">
                    <!-- Item Anfang -->
                    <div v-for="cloth in selectedCloth" :key="cloth.id" class="d-flex inv_item">
                        <div class="col-md-9 d-flex flex-column">
                            <div class="d-flex inv_item_name">{{ cloth.clothName }}</div>
                        </div>
                        <div class="col-md-2 d-flex p-0">
                            <span class="inv_item_weight"><i class="inv_icon fas fa-dollar-sign"></i>
                                {{ cloth.price }}</span>
                        </div>
                        <div class="col-md-1 d-flex p-0">
                            <button class="inv_btn_shop_minus" @click="removeCloth(cloth.id)">-</button>
                        </div>
                    </div>
                    <!-- Item Ende -->
                </div>
                <!-- Core Ende -->

                <!-- Kasse Anfang -->

                <div class="inv_shop_checkout d-flex">

                    <div class="col-md-8 d-flex flex-column">

                        <div class="d-flex inv_shop_name">Insgesamt</div>
                        <div class="d-flex inv_item_info">
                            <span class="inv_item_weight"><i class="inv_icon fas fa-dollar-sign"></i>
                                {{ $money(price) }}</span>
                        </div>
                    </div>
                    <div class="col-md-4 d-flex p-0">
                        <button class="inv_btn_checkout" @click="buyCloth()">Kaufen</button>
                    </div>
                </div>
                <!-- Kasse Ende -->
            </div>
        </div>
        <!-- Kofferraum Ende -->

        <div class="inv_bg_3 inv_cs_pos4">
            <div class="inv_top_3">

                <div class="row">
                    <div class="col-md-12 d-flex flex-column">
                        <div class="d-flex">
                            <div class="col-md-12 text-center">
                                <div class="inv_title"><span class="inv_title_line">Kategorien</span></div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <div class="inv_content">
                <div class="row m-0">
                    <div class="d-flex flex-column inv_inner_clothcat">
                        <div class="inv_item_currentcat">Kategorie: {{ title }}</div>
                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button v-on:click="setCloth(0,true,'Hüte')" class="d-flex inv_item_name_shadow">Hut</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button v-on:click="setCloth(1,true,'Brillen')" class="d-flex inv_item_name_shadow">Brille</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button v-on:click="setCloth(2,true,'Ohrringe')" class="d-flex inv_item_name_shadow">Ohrringe</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button v-on:click="setCloth(6,true,'Uhren')" class="d-flex inv_item_name_shadow">Uhr</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button v-on:click="setCloth(7,true,'Armbänder')" class="d-flex inv_item_name_shadow">Armband</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button v-on:click="setCloth(1,false,'Masken')" class="d-flex inv_item_name_shadow">Maske</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button v-on:click="setCloth(3,false,'Körper')" class="d-flex inv_item_name_shadow">Körper</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button v-on:click="setCloth(11,false,'Oberbekleidung')" class="d-flex inv_item_name_shadow">Oberbekleidung</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button v-on:click="setCloth(8,false,'Unterbekleidung')" class="d-flex inv_item_name_shadow">Unterbekleidung</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button v-on:click="setCloth(4,false,'Hosen')" class="d-flex inv_item_name_shadow">Hosen</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button v-on:click="setCloth(6,false,'Schuhe')" class="d-flex inv_item_name_shadow">Schuhe</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button v-on:click="setCloth(7,false,'Accessoires')" class="d-flex inv_item_name_shadow">Accessoires</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button v-on:click="setCloth(9,false,'Weste')" class="d-flex inv_item_name_shadow">Weste</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button v-on:click="setCloth(10,false,'Patches')" class="d-flex inv_item_name_shadow">Patches</button>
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
    import { clothVariantsMixin, filterGroups, groupCloths } from "./cloth-variants.js"

    export default Windows.register({
        name: "ClothShop",
        mixins: [clothVariantsMixin],
        props: {
            data: String
        },
        data() {
            return {
                cloths: [{
                    clothName: "Schweinemaske",
                    price: 14.99,
                    id: 3,
                    component: 1,
                    accessoire: false
                }, ],
                selectedCloth: [],
                visible: false,
                price: 0.00,
                title: "Hüte",
                searchCloth: "",
            }
        },
        computed: {
            groups: function () {
                return groupCloths(this.cloths)
            },
            visibleGroups: function () {
                return filterGroups(this.groups, this.searchCloth)
            },
        },
        methods: {
            priceText: function (g) {
                return g.minPrice == g.maxPrice ? g.minPrice : "ab " + g.minPrice
            },
            inCart: function (cloth) {
                return this.selectedCloth.some((c) => c.id == cloth.id)
            },
            close: function () {
                mp.trigger('character_setskin')
                mp.trigger("mouse_set", false)
                mp.trigger('clothShop_unshowBody')
                this.dismiss()
            },
            // KLEIDUNGVARIANTEN 16.12.2026 behoben: Doppelt-Prüfung verglich die Liste statt der ID, Entfernen per pop()
            // nahm immer das letzte Teil aus dem Warenkorb
            addCloth: function (cloth) {
                if (this.inCart(cloth)) return
                this.selectedCloth.push(cloth)
                this.price += cloth.price
            },
            removeCloth: function (id) {
                const i = this.selectedCloth.findIndex((c) => c.id == id)
                if (i < 0) return
                this.price -= this.selectedCloth[i].price
                this.selectedCloth.splice(i, 1)
                if (this.selectedCloth.length == 0) this.price = 0
            },
            previewCloth: function (cloth) {
                this.showCloth(cloth)
            },
            showCloth: function (cloth) {
                if (cloth.accessoire) {
                    mp.trigger('clothShop_showAccessoire', cloth.component, cloth.drawable, cloth.texture)
                } else {
                    mp.trigger('clothShop_showCloth', cloth.component, cloth.drawable, cloth.texture)
                }
            },
            /** Suche filtert live (visibleGroups); Enter bleibt ohne eigene Wirkung erhalten */
            checkSearchString: function () {
                this.resetVariants()
            },
            buyCloth: function () {
                mp.trigger('clothShop_buy', JSON.stringify(this.selectedCloth))
                this.close()
            },
            setCloth: function (component, accessoire, title) {
                this.searchCloth = ""
                this.resetVariants()
                mp.trigger('clothShop_requestClothItem', component, accessoire)
                this.title = title
            },
            setClothItems: function (data) {
                this.cloths = JSON.parse(data) //Ohne JSON.parse
                this.resetVariants()
            },
            onKeyPress: function (event) {
                switch (event.keyCode) {
                    case 27:
                        this.close()
                        break
                }
            }
        },
        mounted: function () {
            this.cloths = []
            this.selectedCloth = []
            mp.trigger('clothShop_requestClothItem', 0, true)
            mp.trigger('clothShop_showBody')
            window.addEventListener("keyup", this.onKeyPress)
        },
        destroyed: function () {
            window.removeEventListener("keyup", this.onKeyPress)
        }
    });
</script>

<style scoped src="../../style/ClothShop.css"></style>
<style scoped src="../../style/theme/gen/ClothShop.css"></style>
<style scoped src="../../style/scrollbar_inv.css"></style>
<style scoped src="../../style/theme/gen/scrollbar_inv.css"></style>