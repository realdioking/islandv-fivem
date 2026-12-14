<template>
    <div class="container">
        <div class="changeOutfit_bg changeOutfit_pos">
            <!-- 

            <div class="changeOutfit_top">

                <div class="row">
                    <div class="col-md-12 d-flex flex-column">
                        <div class="d-flex">
                            <div class="col-md-12 text-center">
                                <div class="inv_title"><span class="inv_title_line">Outfits</span></div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <div class="changeOutfit_content">
                <input type="text" placeholder="Outfit 1" v-model="outfits.outfit1.name" maxlength="14">
                <button v-if="outfits.outfit1.set" v-on:click="setOutfit(1)"
                    class="changeOutfit_change">Anziehen</button>
                <button v-if="!outfits.outfit1.set" class="changeOutfit_change">Anziehen</button>
                <button v-on:click="saveOutfit(1)" class="changeOutfit_save">Speichern</button>
            </div> -->
        </div>
        <div class="inv_bg inv_cs_pos1">
            <div class="d-flex core_btn_close_bg">
                <button @click="close()" class="core_btn_close"><i
                        class="fas fa-times core_btn_icon_close"></i></button>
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
                    <div class="d-flex flex-column inv_inner_changecloth" v-if="!searched">
                        <!-- Vue-3-Migration Schritt 0: v-for vor v-if wie in Vue 2 – Filter je Eintrag innerhalb der Schleife -->
                        <template v-for="cloth in cloths">
                            <div v-if="cloth.component == components[selectedComponent].id && cloth.accessoire == components[selectedComponent].accessoire" class="d-flex inv_item">
                                <div class="col-md-9 d-flex flex-column">
                                    <div class="d-flex inv_item_name">{{ cloth.clothName }}</div>
                                </div>
                                <div class="col-auto d-flex p-0">
                                    <button class="inv_btn_throwaway" @click="showCloth(cloth)">Vorschau</button>
                                </div>
                                <div class="col-md-1 d-flex p-0">
                                    <button class="inv_btn_shop_plus" @click="selectCloth(cloth)">+</button>
                                </div>
                            </div>
                        </template>
                    </div>
                    <div class="d-flex flex-column inv_inner_changecloth" v-if="searched">
                        <!-- Vue-3-Migration Schritt 0: v-for vor v-if wie in Vue 2 – Filter je Eintrag innerhalb der Schleife -->
                        <template v-for="cloth in clothsSearch">
                            <div v-if="cloth.component == components[selectedComponent].id && cloth.accessoire == components[selectedComponent].accessoire" class="d-flex inv_item">
                                <div class="col-md-9 d-flex flex-column">
                                    <div class="d-flex inv_item_name">{{ cloth.clothName }}</div>
                                </div>
                                <div class="col-auto d-flex p-0">
                                    <button class="inv_btn_throwaway" @click="showCloth(cloth)">Vorschau</button>
                                </div>
                                <div class="col-md-1 d-flex p-0">
                                    <button class="inv_btn_shop_plus" @click="selectCloth(cloth)">+</button>
                                </div>
                            </div>
                        </template>
                    </div>
                </div>
            </div>
        </div>

        <div class="inv_bg_3 inv_cs_pos3">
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
                        <div class="inv_item_currentcat">Kategorie: {{ components[selectedComponent].name }}</div>
                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button class="d-flex inv_item_name_shadow" v-on:click="setCategory(9)">Hut</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button class="d-flex inv_item_name_shadow" v-on:click="setCategory(10)">Brille</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button class="d-flex inv_item_name_shadow" v-on:click="setCategory(11)">Ohrringe</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button class="d-flex inv_item_name_shadow" v-on:click="setCategory(12)">Uhr</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button class="d-flex inv_item_name_shadow" v-on:click="setCategory(13)">Armband</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button class="d-flex inv_item_name_shadow" v-on:click="setCategory(0)">Maske</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button class="d-flex inv_item_name_shadow" v-on:click="setCategory(1)">Körper</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button class="d-flex inv_item_name_shadow" v-on:click="setCategory(3)">Oberbekleidung</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button class="d-flex inv_item_name_shadow" v-on:click="setCategory(2)">Unterbekleidung</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button class="d-flex inv_item_name_shadow" v-on:click="setCategory(6)">Hosen</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button class="d-flex inv_item_name_shadow" v-on:click="setCategory(7)">Schuhe</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button class="d-flex inv_item_name_shadow" v-on:click="setCategory(8)">Accessoires</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button class="d-flex inv_item_name_shadow" v-on:click="setCategory(4)">Weste</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item_3">
                            <div class="col-md-12 d-flex flex-column">
                                <button class="d-flex inv_item_name_shadow" v-on:click="setCategory(5)">Patches</button>
                            </div>
                        </div>

                    </div>
                </div>
            </div>

            <div class="inv_top_4">

                <div class="row">
                    <div class="col-md-12 d-flex flex-column">
                        <div class="d-flex">
                            <div class="col-md-12 text-center">
                                <div class="inv_title"><span class="inv_title_line">Outfits</span></div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <div class="inv_content">
                <div class="row m-0">
                    <div class="d-flex flex-column inv_inner_outfitcat">

                        <div class="d-flex inv_item">
                            <div class="col-md-6 d-flex flex-column">
                                <div class="d-flex inv_item_name_3">
                                    <input class="inv_input_outfitname" type="text" placeholder="Outfit 1"
                                        v-model="outfits.outfit1.name" maxlength="14">
                                </div>
                            </div>
                            <div class="col-auto d-flex p-0">
                                <button v-if="outfits.outfit1.set" v-on:click="setOutfit(1)" class="inv_btn_throwaway">Anziehen</button>
                            </div>
                            <div class="col-md-2 d-flex p-0">
                                <button v-on:click="saveOutfit(1)" class="inv_btn_shop_plus">+</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item">
                            <div class="col-md-6 d-flex flex-column">
                                <div class="d-flex inv_item_name_3">
                                    <input class="inv_input_outfitname" type="text" placeholder="Outfit 2"
                                        v-model="outfits.outfit2.name" maxlength="14">
                                </div>
                            </div>
                            <div class="col-auto d-flex p-0">
                                <button v-if="outfits.outfit2.set" v-on:click="setOutfit(2)" class="inv_btn_throwaway">Anziehen</button>
                            </div>
                            <div class="col-md-2 d-flex p-0">
                                <button v-on:click="saveOutfit(2)" class="inv_btn_shop_plus">+</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item">
                            <div class="col-md-6 d-flex flex-column">
                                <div class="d-flex inv_item_name_3">
                                    <input class="inv_input_outfitname" type="text" placeholder="Outfit 3"
                                        v-model="outfits.outfit3.name" maxlength="14">
                                </div>
                            </div>
                            <div class="col-auto d-flex p-0">
                                <button v-if="outfits.outfit3.set" v-on:click="setOutfit(3)" class="inv_btn_throwaway">Anziehen</button>
                            </div>
                            <div class="col-md-2 d-flex p-0">
                                <button v-on:click="saveOutfit(3)" class="inv_btn_shop_plus">+</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item">
                            <div class="col-md-6 d-flex flex-column">
                                <div class="d-flex inv_item_name_3">
                                    <input class="inv_input_outfitname" type="text" placeholder="Outfit 4"
                                        v-model="outfits.outfit4.name" maxlength="14">
                                </div>
                            </div>
                            <div class="col-auto d-flex p-0">
                                <button v-if="outfits.outfit4.set" v-on:click="setOutfit(4)" class="inv_btn_throwaway">Anziehen</button>
                            </div>
                            <div class="col-md-2 d-flex p-0">
                                <button v-on:click="saveOutfit(4)" class="inv_btn_shop_plus">+</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item">
                            <div class="col-md-6 d-flex flex-column">
                                <div class="d-flex inv_item_name_3">
                                    <input class="inv_input_outfitname" type="text" placeholder="Outfit 5"
                                        v-model="outfits.outfit5.name" maxlength="14">
                                </div>
                            </div>
                            <div class="col-auto d-flex p-0">
                                <button v-if="outfits.outfit5.set" v-on:click="setOutfit(5)" class="inv_btn_throwaway">Anziehen</button>
                            </div>
                            <div class="col-md-2 d-flex p-0">
                                <button v-on:click="saveOutfit(5)" class="inv_btn_shop_plus">+</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item">
                            <div class="col-md-6 d-flex flex-column">
                                <div class="d-flex inv_item_name_3">
                                    <input class="inv_input_outfitname" type="text" placeholder="Outfit 6"
                                        v-model="outfits.outfit6.name" maxlength="14">
                                </div>
                            </div>
                            <div class="col-auto d-flex p-0">
                                <button v-if="outfits.outfit6.set" v-on:click="setOutfit(6)" class="inv_btn_throwaway">Anziehen</button>
                            </div>
                            <div class="col-md-2 d-flex p-0">
                                <button v-on:click="saveOutfit(6)" class="inv_btn_shop_plus">+</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item">
                            <div class="col-md-6 d-flex flex-column">
                                <div class="d-flex inv_item_name_3">
                                    <input class="inv_input_outfitname" type="text" placeholder="Outfit 7"
                                        v-model="outfits.outfit7.name" maxlength="14">
                                </div>
                            </div>
                            <div class="col-auto d-flex p-0">
                                <button v-if="outfits.outfit7.set" v-on:click="setOutfit(7)" class="inv_btn_throwaway">Anziehen</button>
                            </div>
                            <div class="col-md-2 d-flex p-0">
                                <button v-on:click="saveOutfit(7)" class="inv_btn_shop_plus">+</button>
                            </div>
                        </div>

                        <div class="d-flex inv_item">
                            <div class="col-md-6 d-flex flex-column">
                                <div class="d-flex inv_item_name_3">
                                    <input class="inv_input_outfitname" type="text" placeholder="Outfit 8"
                                        v-model="outfits.outfit8.name" maxlength="14">
                                </div>
                            </div>
                            <div class="col-auto d-flex p-0">
                                <button v-if="outfits.outfit8.set" v-on:click="setOutfit(8)" class="inv_btn_throwaway">Anziehen</button>
                            </div>
                            <div class="col-md-2 d-flex p-0">
                                <button v-on:click="saveOutfit(8)" class="inv_btn_shop_plus">+</button>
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
        name: "ClothChange",
        props: {
            data: String
        },
        data() {
            return {
                cloths: [],
                clothsSearch: [],
                components: [{
                        name: "Masken",
                        id: 1,
                        accessoire: false
                    },
                    {
                        name: "Körper",
                        id: 3,
                        accessoire: false
                    },
                    {
                        name: "Unterbekleidungen",
                        id: 8,
                        accessoire: false
                    },
                    {
                        name: "Oberbekleidungen",
                        id: 11,
                        accessoire: false
                    },
                    {
                        name: "Weste",
                        id: 9,
                        accessoire: false
                    },
                    {
                        name: "Patches",
                        id: 10,
                        accessoire: false
                    },
                    {
                        name: "Hosen",
                        id: 4,
                        accessoire: false
                    },
                    {
                        name: "Schuhe",
                        id: 6,
                        accessoire: false
                    },
                    {
                        name: "Accessoires",
                        id: 7,
                        accessoire: false
                    },
                    {
                        name: "Hüte",
                        id: 0,
                        accessoire: true
                    },
                    {
                        name: "Brillen",
                        id: 1,
                        accessoire: true
                    },
                    {
                        name: "Ohrringe",
                        id: 2,
                        accessoire: true
                    },
                    {
                        name: "Uhren",
                        id: 6,
                        accessoire: true
                    },
                    {
                        name: "Armbänder",
                        id: 7,
                        accessoire: true
                    },
                ],
                component: [{
                    name: " ",
                    id: -1,
                    accessoire: false
                }],
                outfits: {
                    outfit1: {
                        name: "",
                        set: false
                    },
                    outfit2: {
                        name: "",
                        set: false
                    },
                    outfit3: {
                        name: "",
                        set: false
                    },
                    outfit4: {
                        name: "",
                        set: false
                    }
                },
                selectedComponent: 0,
                searched: false,
                searchCloth: "",
            }
        },
        methods: {
            close: function () {
                mp.trigger('character_setskin')
                mp.trigger("mouse_set", false)
                mp.trigger('clothShop_unshowBody')
                this.dismiss()
            },
            setCategory: function (val) {
                this.searchCloth == ""
                this.selectedComponent = val;
                mp.trigger('clothChange_requestData', this.components[this.selectedComponent].id, this.components[this.selectedComponent].accessoire)
            },
            setOutfit: function (outfitID) {
                mp.trigger('clothChange_setOutfit', outfitID)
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
            saveOutfit: function (outfitID) {
                if (outfitID == 1) {
                    if (this.outfits.outfit1.name == "") {
                        mp.trigger('clothChange_saveOutfit', outfitID, "Outfit 1")
                        this.outfits.outfit1.name = "Outfit 1";
                        this.outfits.outfit1.set = true;
                    } else {
                        mp.trigger('clothChange_saveOutfit', outfitID, this.outfits.outfit1.name)
                        this.outfits.outfit1.name = this.outfits.outfit1.name;
                        this.outfits.outfit1.set = true;
                    }
                } else if (outfitID == 2) {
                    if (this.outfits.outfit2.name == "") {
                        mp.trigger('clothChange_saveOutfit', outfitID, "Outfit 2")
                        this.outfits.outfit2.name = "Outfit 2";
                        this.outfits.outfit2.set = true;
                    } else {
                        mp.trigger('clothChange_saveOutfit', outfitID, this.outfits.outfit2.name)
                        this.outfits.outfit2.name = this.outfits.outfit2.name;
                        this.outfits.outfit2.set = true;
                    }
                } else if (outfitID == 3) {
                    if (this.outfits.outfit3.name == "") {
                        mp.trigger('clothChange_saveOutfit', outfitID, "Outfit 3")
                        this.outfits.outfit3.name = "Outfit 3";
                        this.outfits.outfit3.set = true;
                    } else {
                        mp.trigger('clothChange_saveOutfit', outfitID, this.outfits.outfit3.name)
                        this.outfits.outfit3.name = this.outfits.outfit3.name;
                        this.outfits.outfit3.set = true;
                    }
                } else if (outfitID == 4) {
                    if (this.outfits.outfit4.name == "") {
                        mp.trigger('clothChange_saveOutfit', outfitID, "Outfit 4")
                        this.outfits.outfit4.name = "Outfit 4";
                        this.outfits.outfit4.set = true;
                    } else {
                        mp.trigger('clothChange_saveOutfit', outfitID, this.outfits.outfit4.name)
                        this.outfits.outfit4.name = this.outfits.outfit4.name;
                        this.outfits.outfit4.set = true;
                    }
                } else if (outfitID == 5) {
                    if (this.outfits.outfit5.name == "") {
                        mp.trigger('clothChange_saveOutfit', outfitID, "Outfit 5")
                        this.outfits.outfit5.name = "Outfit 5";
                        this.outfits.outfit5.set = true;
                    } else {
                        mp.trigger('clothChange_saveOutfit', outfitID, this.outfits.outfit5.name)
                        this.outfits.outfit5.name = this.outfits.outfit5.name;
                        this.outfits.outfit5.set = true;
                    }
                } else if (outfitID == 6) {
                    if (this.outfits.outfit6.name == "") {
                        mp.trigger('clothChange_saveOutfit', outfitID, "Outfit 6")
                        this.outfits.outfit6.name = "Outfit 6";
                        this.outfits.outfit6.set = true;
                    } else {
                        mp.trigger('clothChange_saveOutfit', outfitID, this.outfits.outfit6.name)
                        this.outfits.outfit6.name = this.outfits.outfit6.name;
                        this.outfits.outfit6.set = true;
                    }
                } else if (outfitID == 7) {
                    if (this.outfits.outfit7.name == "") {
                        mp.trigger('clothChange_saveOutfit', outfitID, "Outfit 7")
                        this.outfits.outfit7.name = "Outfit 7";
                        this.outfits.outfit7.set = true;
                    } else {
                        mp.trigger('clothChange_saveOutfit', outfitID, this.outfits.outfit7.name)
                        this.outfits.outfit7.name = this.outfits.outfit7.name;
                        this.outfits.outfit7.set = true;
                    }
                } else if (outfitID == 8) {
                    if (this.outfits.outfit8.name == "") {
                        mp.trigger('clothChange_saveOutfit', outfitID, "Outfit 8")
                        this.outfits.outfit8.name = "Outfit 8";
                        this.outfits.outfit8.set = true;
                    } else {
                        mp.trigger('clothChange_saveOutfit', outfitID, this.outfits.outfit8.name)
                        this.outfits.outfit8.name = this.outfits.outfit8.name;
                        this.outfits.outfit8.set = true;
                    }
                }
            },
            selectCloth: function (cloth) {
                if (cloth.accessoire)
                    mp.trigger('clothChange_wearClothAccessiore', cloth.component, cloth.drawable, cloth
                        .texture)
                else
                    mp.trigger('clothChange_wearCloth', cloth.component, cloth.drawable, cloth.texture)
            },
            showCloth: function (cloth) {
                if (cloth.accessoire)
                    mp.trigger('clothChange_showClothAccessiore', cloth.component, cloth.drawable, cloth
                        .texture)
                else
                    mp.trigger('clothChange_showCloth', cloth.component, cloth.drawable, cloth.texture)
            },
            setClothData: function (data) {
                this.cloths = JSON.parse(data)
                this.searched = false
            },
            setOutfits: function (data) {
                this.outfits = JSON.parse(data)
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
            this.component = []
            mp.trigger('clothChange_requestData', 1, false)
            mp.trigger('clothShop_showBody')
            mp.trigger('clothShop_requestOutfits')
            window.addEventListener("keyup", this.onKeyPress)
        },
        destroyed: function () {
            window.removeEventListener("keyup", this.onKeyPress)
        }
    })
</script>

<style scoped src="../../style/ClothShop.css"></style>
<style scoped src="../../style/theme/gen/ClothShop.css"></style>
<style scoped src="../../style/scrollbar_inv.css"></style>
<style scoped src="../../style/theme/gen/scrollbar_inv.css"></style>