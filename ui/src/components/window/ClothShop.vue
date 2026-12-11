<template>
    <div class="container">
        <div class="inv_bg inv_cs_pos1">
            <div class="d-flex inv_bg_shop_icons">
                <button class="inv_btn inv_btn_round" @click="close()"><i @click="close()"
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
                <!-- Core Anfang -->
                <div v-if="!searched" class="d-flex flex-column inv_inner_cs">
                    <!-- Item Anfang -->
                    <div v-for="cloth in cloths" :key="cloth.id" class="d-flex inv_item">
                        <div class="col-md-7 d-flex flex-column">
                            <div class="d-flex inv_item_name">{{ cloth.clothName }}</div>
                        </div>
                        <div class="col-md-2 d-flex p-0">
                            <span class="inv_item_weight"><i
                                    class="inv_icon fas fa-dollar-sign"></i>{{ cloth.price }}</span>
                        </div>
                        <div class="col-auto d-flex p-0">
                            <button class="inv_btn_throwaway" @click="showCloth(cloth)">Vorschau</button>
                        </div>
                        <div class="col-md-1 d-flex p-0">
                            <button class="inv_btn_shop_plus" @click="addCloth(cloth)">+</button>
                        </div>
                    </div>
                    <!-- Item Ende -->
                </div>

                
                <div v-if="searched" class="d-flex flex-column inv_inner_cs">
                    <!-- Item Anfang -->
                    <div v-for="cloth in clothsSearch" :key="cloth.id" class="d-flex inv_item">
                        <div class="col-md-7 d-flex flex-column">
                            <div class="d-flex inv_item_name">{{ cloth.clothName }}</div>
                        </div>
                        <div class="col-md-2 d-flex p-0">
                            <span class="inv_item_weight"><i
                                    class="inv_icon fas fa-dollar-sign"></i>{{ cloth.price }}</span>
                        </div>
                        <div class="col-auto d-flex p-0">
                            <button class="inv_btn_throwaway" @click="showCloth(cloth)">Vorschau</button>
                        </div>
                        <div class="col-md-1 d-flex p-0">
                            <button class="inv_btn_shop_plus" @click="addCloth(cloth)">+</button>
                        </div>
                    </div>
                    <!-- Item Ende -->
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
                                {{ parseFloat(price).toFixed(2) }}</span>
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

    export default Windows.register({
        name: "ClothShop",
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
                searched: false,
                searchCloth: "",
                clothsSearch: [],
            }
        },
        methods: {
            close: function () {
                mp.trigger('character_setskin')
                mp.trigger("mouse_set", false)
                mp.trigger('clothShop_unshowBody')
                this.dismiss()
            },
            addCloth: function (cloth) {
                var notFound = true
                if (this.selectedCloth.length > 0) {
                    for (var index = 0; index < this.selectedCloth.length; index++) {
                        if (this.selectedCloth == cloth) {
                            notFound = false
                            index = this.selectedCloth.length
                        }
                    }
                }
                if (notFound) {
                    this.selectedCloth.push(cloth)
                    this.price += cloth.price
                }
            },
            removeCloth: function (id) {
                for (var index = 0; index < this.selectedCloth.length; index++) {
                    if (this.selectedCloth[index].id == id) {
                        this.price -= this.selectedCloth[index].price
                        this.selectedCloth.pop(this.selectedCloth[index])
                    }
                }
            },
            showCloth: function (cloth) {
                if (cloth.accessoire) {
                    mp.trigger('clothShop_showAccessoire', cloth.component, cloth.drawable, cloth.texture)
                } else {
                    mp.trigger('clothShop_showCloth', cloth.component, cloth.drawable, cloth.texture)
                }
            },
            checkSearchString(){
                this.clothsSearch = []
                if(this.searchCloth == ""){
                    this.searched = false
                } else {
                    this.searched = true
                    for(var i = 0; i < this.cloths.length; i++){
                        var found =  false;
                        for(var ii = 0; ii < (this.cloths[i].clothName.length - (this.searchCloth.length-1)); ii++){
                            console.log(this.cloths[i].clothName.substr(ii,this.searchCloth.length).toLowerCase() + " " + this.searchCloth.toLowerCase())
                            if(this.cloths[i].clothName.substr(ii,this.searchCloth.length).toLowerCase() == this.searchCloth.toLowerCase()){
                                if(!found){
                                    this.clothsSearch.push(this.cloths[i])
                                    found = true;
                                }
                            }
                        }
                    }
                }
            },
            buyCloth: function () {
                mp.trigger('clothShop_buy', JSON.stringify(this.selectedCloth))
                this.close()
            },
            setCloth: function (component, accessoire, title) {
                this.searched = false
                this.searchCloth = ""
                mp.trigger('clothShop_requestClothItem', component, accessoire)
                this.title = title
            },
            setClothItems: function (data) {
                this.cloths = JSON.parse(data) //Ohne JSON.parse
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
<style scoped src="../../style/scrollbar_inv.css"></style>