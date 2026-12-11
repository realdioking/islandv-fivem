<template>
    <div class="container">
        <div class="lsc_pos">
            <div class="d-flex core_btn_close_bg">
                <button @click="close()" class="core_btn_close">
                    <i @click="close()" class="fas fa-times core_btn_icon_close"></i>
                </button>
            </div>
            <div class="box">
                <div class="header"></div>
                <div class="main">
                    <div class="categories">
                        <p>{{ title }}</p>
                        <a id="exit_menu" v-if="category != 'menu'" v-on:click="category = 'menu'">
                            <img :src="require('@/assets/window/tuning/back.png')" alt="back" width="10px" height="15px">
                            <p>Zurück</p>
                        </a>
                    </div>

                    <div id="home" class="content_box" v-if="category == 'menu'">
                        <a id="armor_menu" v-for="menu in tuning.tuning" :key="menu.id">
                            <div class="content_home" v-on:click="selectSub(menu.id, menu.name)">
                                <div class="left_c_h">
                                    <p>{{ menu.name }}</p>
                                </div>
                            </div>
                        </a>
                    </div>

                    <div id="home" class="content_box" v-if="category == 'submenu'">
                        <a id="armor_menu" v-for="submenu in tuningPart" :key="submenu.id">
                            <div class="content_home" v-if="categoryID == submenu.categoryID"
                                v-on:click="showPart(submenu.id, categoryID, submenu.tuningID)">
                                <div class="left_c_h">
                                    <p>{{ submenu.name }}</p>
                                </div>
                            </div>
                        </a>
                    </div>
                </div>

                <div class="footer col-md-12">
                    <div class="d-flex col-md-12 flex-column">
                        
                        <div class="row">
                            <div class="d-flex col-md-12 title_content">
                                <div class="d-flex col-md-6 left_content">
                                    Preis (Teile):
                                </div>
                                <div class="d-flex col-md-6 right_content">
                                    $ {{ category == 'menu' ? Math.round(price, 2) : Math.round(showPrice, 2) }}
                                </div>
                            </div>
                        </div>

                        <div v-if="category == 'menu' && !isAdmin" class="row">
                            <div class="d-flex col-md-12 title_content">
                                <div class="d-flex col-md-6 left_content"> Arbeitskosten: </div>
                                <div class="d-flex col-md-6 right_content">
                                    <input type="number" class="lsc_input" placeholder="0" v-model="payForWork">
                                </div>
                            </div>
                        </div>

                        <div v-if="category == 'menu' && !isAdmin" class="row">
                            <div class="d-flex col-md-12 title_content">
                                <div class="d-flex col-md-6 left_content"> Rechnung an: </div>
                                <div class="d-flex col-md-6 right_content">
                                    <input type="text" class="lsc_input" placeholder="Vorname Nachname" v-model="paymentTo">
                                </div>
                            </div>
                        </div>

                        <div class="row">
                            <div class="d-flex col-md-12 title_content">
                                <div class="d-flex col-md-6 left_content bottom_buttons button_left">
                                    <button v-if="category == 'menu'" class="tuningbutton_red" v-on:click="close()">Abbrechen</button>
                                </div>
                                <div class="d-flex col-md-6 right_content bottom_buttons button_right">
                                    <button v-if="category != 'menu'" class="tuningbutton_green" v-on:click="select()">Übernehmen</button>
                                    <button v-if="category == 'menu'" class="tuningbutton_green" v-on:click="accept()">Einbauen</button>
                                </div>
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
        name: "Tuning",
        props: {
            data: String
        },
        data() {
            const parsedData = JSON.parse(this.data);
            return {
                category: "menu",
                categoryID: 0,
                currentCategoryName: "", // Speichert den Namen der aktuellen Kategorie für die 20% Logik
                title: "Kategorie",
                img: "",
                price: 0,       // Summe der ausgewählten Teile
                showPrice: 0,   // Preis des aktuell angeschauten Teils
                selectedID: -1,
                paymentTo: "",
                payForWork: 0,
                selectedParts: [],
                tuningPart: [],
                tuning: parsedData,
                isAdmin: parsedData.isAdmin || false, // Admin-Modus Flag
            }
        },
        methods: {
            close: function () {
                mp.trigger("mouse_set", false);
                // Reset Logik für Vorschau-Teile
                mp.trigger("tuning_removeParts");
                this.dismiss();
            },

            // Hilfsfunktion: Berechnet 1% oder 20% basierend auf dem Kategorienamen
            calculatePrice: function() {
                // Wenn "spezial" im Kategorienamen steht -> 20%, sonst 1%
                const factor = this.currentCategoryName.toLowerCase().includes("spezial") ? 0.20 : 0.01;
                return this.tuning.price * factor;
            },

            selectSub: function (categoryID, categoryName) {
                this.category = "submenu";
                this.categoryID = categoryID;
                this.currentCategoryName = categoryName; // Merken für Preisberechnung
                this.tuningPart = [];
                mp.trigger("tuning_requestPart", categoryID);
            },

            showPartMenu: function (data) {
                this.tuningPart = JSON.parse(data);
            },

            showPart: function (id, categoryID, partID) {
                this.selectedID = id;
                if (partID == -1) {
                    this.showPrice = 0;
                } else {
                    this.showPrice = this.calculatePrice();
                }
                mp.trigger("tuning_showPart", categoryID, partID);
            },

            select: function () {
                const part = this.tuningPart.find(p => p.id === this.selectedID);
                if (part) {
                    // Preis addieren, falls es kein "Standard/Entfernen" Teil ist
                    if (part.tuningID != -1) {
                        this.price += this.calculatePrice();
                    }
                    this.selectedParts.push(part);
                    this.category = "menu";
                }
            },

            accept: function () {
                // Prüfen ob überhaupt Teile ausgewählt wurden
                if (this.selectedParts.length === 0) {
                    return;
                }
                
                // Sicherstellen, dass die Arbeitskosten als Zahl gesendet werden
                const workPrice = parseFloat(this.payForWork) || 0;
                
                // Im Admin-Modus sind paymentTo und payForWork nicht erforderlich
                if (!this.isAdmin) {
                    if (this.paymentTo.length < 3) {
                        // Optional: Kleiner Check ob ein Name eingetragen wurde
                        return;
                    }
                }

                mp.trigger("tuning_addParts", 
                    JSON.stringify(this.selectedParts), 
                    this.paymentTo || "", 
                    workPrice
                );
                
                // Wir schließen das Fenster hier nicht manuell, da der Server 
                // normalerweise "tuning_close" triggert.
            },

            onKeyPress: function (event) {
                if (event.keyCode === 27) {
                    this.close();
                }
            },
        },
        mounted: function () {
            this.selectedParts = [];
            window.addEventListener("keyup", this.onKeyPress);
        },
        destroyed: function () {
            window.removeEventListener("keyup", this.onKeyPress);
        }
    });
</script>

<style scoped src="../../style/ls_customs.css"></style>
<style scoped src="../../style/scrollbar_lsc.css"></style>