<template>
    <div class="container-fluid">
        <div class="row">
            <div class="col-lg-12 d-flex">
                <div class="col-lg-2 d-flex flex-column tattoostudio_pos" id="sidebarRight" role="navigation">
                    <div class="d-flex core_btn_close_bg">
                        <button @click="close()" class="core_btn_close"><i @click="close()"
                                class="fas fa-times core_btn_icon_close"></i></button>
                    </div>
                    <div class="tattoostudio_sidebar sidebar-nav">
                        <div class="tattoostudio_title"><span
                                class="tattoostudio_title_line">{{ tattooList.removeTattoo ? "Tattooentfernung" : "Tattoo Studio"}}</span>
                        </div>
                        <div class="tattoostudio_content">

                            <div class="tattoostudio_content_title">Kategorie</div>
                            <div class="row tattoostudio_selection">
                                <div class="col-lg-3 tattoostudio_center">
                                    <button @click="left('category')"
                                        class="tattoostudio_btn_null tattoostudio_side_arrow_l">
                                        <</button> </div> <div
                                            class="col-lg-6 tattoostudio_center tattoostudio_side_selection">
                                            {{ category[selectedCategory].name }}</div>
                                <div class="col-lg-3 tattoostudio_center">
                                    <button @click="right('category')"
                                        class="tattoostudio_btn_null tattoostudio_side_arrow_r">></button>
                                </div>
                            </div>

                            <div class="tattoostudio_content_title">Tattoo</div>
                            <div class="row tattoostudio_selection">
                                <div class="col-lg-3 tattoostudio_center">
                                    <button @click="left('tattoo')"
                                        class="tattoostudio_btn_null tattoostudio_side_arrow_l">
                                        <</button> </div> <div
                                            class="col-lg-6 tattoostudio_center tattoostudio_side_selection">
                                            {{ tattooShopList[selectedTattoo] != null ? tattooShopList[selectedTattoo].tattooName : "Nichts" }}
                                </div>
                                <div class="col-lg-3 tattoostudio_center">
                                    <button @click="right('tattoo')"
                                        class="tattoostudio_btn_null tattoostudio_side_arrow_r">></button>
                                </div>
                            </div>

                        </div>
                    </div>
                    <div class="d-flex flex-column">
                        <div class="d-flex tattoostudio_price">
                            <div class="d-flex flex-row tattoostudio_price_l flex-fill">Kosten</div>
                            <div class="d-flex tattoostudio_price_r"><i
                                    class="tattoostudio_price_icon fas fa-dollar-sign"></i>
                                {{ tattooShopList[selectedTattoo] != null ? tattooShopList[selectedTattoo].tattooPrice : 0.00 }}
                            </div>
                        </div>
                        <div v-if="!tattooList.removeTattoo" class="d-flex"><button type="button"
                                class="tattoostudio_btn" @click="buy()">Tätowieren</button></div>
                        <div v-if="tattooList.removeTattoo" class="d-flex"><button type="button"
                                class="tattoostudio_btn" @click="rem()">Lasern</button></div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "Tattoostudio",
        props: {
            data: String
        },
        data() {
            return {
                tattooList: JSON.parse(this.data),
                tattooShopList: [],
                category: [{
                        name: "Kopf"
                    },
                    {
                        name: "Hals"
                    },
                    {
                        name: "Brust"
                    },
                    {
                        name: "Bauch"
                    },
                    {
                        name: "Rechter Arm"
                    },
                    {
                        name: "Linker Arm"
                    },
                    {
                        name: "Rechtes Bein"
                    },
                    {
                        name: "Linkes Bein"
                    },
                    {
                        name: "Rücken"
                    },
                ],
                selectedCategory: 0,
                selectedTattoo: 0,
            }
        },
        methods: {
            close: function () {
                if (this.tattooList.removeTattoo) {
                    mp.trigger('character_setskin_other', this.tattooList.accID)
                } else {
                    mp.trigger('character_setskin')
                }
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            right: function (part) {
                if (part == 'tattoo') {
                    if (this.selectedTattoo + 1 <= this.tattooShopList.length) {
                        this.selectedTattoo++;
                    } else {
                        this.selectedTattoo = 0;
                    }
                } else if (part == 'category') {
                    if (this.selectedCategory + 1 <= this.category.length) {
                        this.selectedCategory++;
                    } else {
                        this.selectedCategory = 0;
                    }
                    this.selectedTattoo = 0
                    this.setTattooList();
                }
                this.showTattoo();
            },
            left: function (part) {
                if (part == 'tattoo') {
                    if (this.selectedTattoo - 1 >= 0) {
                        this.selectedTattoo--;
                    } else {
                        this.selectedTattoo = this.tattooShopList.length;
                    }
                } else if (part == 'category') {
                    if (this.selectedCategory - 1 >= 0) {
                        this.selectedCategory--;
                    } else {
                        this.selectedCategory = this.category.length;
                    }
                    this.selectedTattoo = 0
                    this.setTattooList()
                }
                this.showTattoo();
            },
            showTattoo: function () {
                if (this.tattooList.removeTattoo) {
                    mp.trigger('tattoo_show_other', this.tattooShopList[this.selectedTattoo]
                        .tattooCollection, this.tattooShopList[this.selectedTattoo].tattooOverlay, this
                        .tattooList.accID)
                } else {
                    mp.trigger('tattoo_show', this.tattooShopList[this.selectedTattoo].tattooCollection,
                        this.tattooShopList[this.selectedTattoo].tattooOverlay)
                }
            },
            buy: function () {
                mp.trigger('tattoo_buy', this.tattooShopList[this.selectedTattoo].tattooID)
                this.close()
            },
            rem: function () {
                mp.trigger('tattoo_rem', this.tattooShopList[this.selectedTattoo].tattooID, this.tattooList
                    .accID)
                this.close()
            },
            setTattooList: function () {
                this.tattooShopList = []
                for (var i = 0; i < this.tattooList.tattoo.length; i++) {
                    if (this.tattooList.tattoo[i].tattooType == this.selectedCategory) {
                        this.tattooShopList.push(this.tattooList.tattoo[i])
                    }
                }
                this.showTattoo();
            }
        },
        created: function () {
            this.setTattooList();
        }
    });
</script>

<style scoped src="../../style/tattoostudio.css"></style>