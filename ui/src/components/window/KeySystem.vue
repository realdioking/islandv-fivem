<template>
    <div class="container">
        <div class="garage_bg">
            <div class="d-flex core_btn_close_bg">
                <button @click="exit()" class="core_btn_close"><i @click="exit()"
                        class="fas fa-times core_btn_icon_close"></i></button>
            </div>

            <div class="garage_top_nav">
                <div class="row">
                    <div class="col-md-12 d-flex flex-column">
                        <div class="d-flex">
                            <div class="col-md-4 p-0">
                                <button @click="showWindow(1)" type="button"
                                        class="btn-garage garage_bl">Fahrzeuge</button>
                            </div>
                            <div class="col-md-4 p-0">
                                <button @click="showWindow(2)" type="button"
                                        class="btn-garage garage_bc">Häuser</button>
                            </div>
                            <div class="col-md-4 p-0">
                                <button @click="showWindow(3)" type="button"
                                        class="btn-garage garage_br">Lagerhallen</button>
                            </div>
                        </div>
                    </div>
                </div>
            </div> 

            <div class="garage_top_key">

                <div class="row">
                    <div class="col-md-12 d-flex flex-column">
                        <div class="d-flex">
                            <div class="col-md-12 text-center">
                                <div class="garage_title"><span class="garage_title_line">Schlüssel
                                    {{ keyData.giveKey ? "vergeben" : "wegwerfen" }}</span></div>
                            </div>

                        </div>
                    </div>
                </div>
            </div>

            <div class="garage_content">
                <div class="garage_inner">

                    <!-- Fahrzeug Anfang -->
                    <div v-if="windowID == 1">
                        <div class="row">
                            <div class="col-md-12 d-flex flex-column">
                                <div class="d-flex garage_top_item">
                                    <div class="col-md-6 garage_category">
                                        <i class="fas fa-car garage_icon"></i> <span
                                            class="garage_label_top">Fahrzeug</span>
                                    </div>
                                    <div class="col-md-3 garage_category">
                                        <i class="fas fa-hashtag garage_icon"></i> <span
                                            class="garage_label_top">Seriennummer</span>
                                    </div>
                                    <div class="col-md-3 garage_category">
                                        <i class="fas fa-tag garage_icon"></i> <span
                                            class="garage_label_top">Kennzeichen</span>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <!-- Core Anfang -->
                        
                        <div v-if="keyData.vehicleKeys.length > 0">
                            <div class="row" v-for="vehicle in keyData.vehicleKeys" :key="vehicle.id" @click="select(vehicle.id)">
                                <div v-if="selected == vehicle.id" class="col-md-12 d-flex flex-column ">
                                    <div class="d-flex garage_sub_item garage_selected">
                                        <div class="col-md-6 garage_item">
                                            <span class="garage_label_sub">{{ vehicle.displayName }}</span>
                                        </div>
                                        <div class="col-md-3 garage_item">
                                            <span class="garage_label_sub">{{ vehicle.id }}</span>
                                        </div>
                                        <div class="col-md-3 garage_item">
                                            <span class="garage_label_sub garage_uppercase">{{ vehicle.plate }}</span>
                                        </div>
                                    </div>
                                </div>
                                <div v-else class="col-md-12 d-flex flex-column" @click="select(vehicle.id)">
                                    <div class="d-flex garage_sub_item" @click="select(vehicle.id)">
                                        <div class="col-md-6 garage_item" @click="select(vehicle.id)">
                                            <span class="garage_label_sub">{{ vehicle.displayName }}</span>
                                        </div>
                                        <div class="col-md-3 garage_item" @click="select(vehicle.id)">
                                            <span class="garage_label_sub">{{ vehicle.id }}</span>
                                        </div>
                                        <div class="col-md-3 garage_item" @click="select(vehicle.id)">
                                            <span class="garage_label_sub garage_uppercase">{{ vehicle.plate }}</span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <!-- Core Ende -->

                    </div>
                    <!-- Fahrzeug Ende -->

                    <!-- Haus Anfang -->
                    <div v-if="windowID == 2">
                        <div class="row">
                            <div class="col-md-12 d-flex flex-column">
                                <div class="d-flex garage_top_item">
                                    <div class="col-md-12 garage_category">
                                        <i class="fas fa-car garage_icon"></i> <span
                                            class="garage_label_top">Hausnummer</span>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <!-- Core Anfang -->
                        
                        <div v-if="keyData.houseKeys.length > 0">
                            <div class="row" v-for="house in keyData.houseKeys" :key="house.id" @click="select(house.id)">
                                <div v-if="selected == house.id" class="col-md-12 d-flex flex-column ">
                                    <div class="d-flex garage_sub_item garage_selected">
                                        <div class="col-md-12 garage_item">
                                            <span class="garage_label_sub">{{ house.displayName }}</span>
                                        </div>
                                    </div>
                                </div>
                                <div v-else class="col-md-12 d-flex flex-column" @click="select(house.id)">
                                    <div class="d-flex garage_sub_item" @click="select(house.id)">
                                        <div class="col-md-12 garage_item" @click="select(house.id)">
                                            <span class="garage_label_sub" @click="select(house.id)">{{ house.displayName }}</span>
                                        </div>
                                    </div>  
                                </div>
                            </div>
                        </div>
                        <!-- Core Ende -->
                    </div>
                    <!-- Haus Ende -->

                    <!-- Lager Anfang -->
                    <div v-if="windowID == 3">
                        <div class="row">
                            <div class="col-md-12 d-flex flex-column">
                                <div class="d-flex garage_top_item">
                                    <div class="col-md-12 garage_category">
                                        <i class="fas fa-car garage_icon"></i> <span
                                            class="garage_label_top">Lagernummer</span>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <!-- Core Anfang -->
                        
                        <div v-if="keyData.storageKeys.length > 0">
                            <div class="row" v-for="storage in keyData.storageKeys" :key="storage.id" @click="select(storage.id)">
                                <div v-if="selected == storage.id" class="col-md-12 d-flex flex-column ">
                                    <div class="d-flex garage_sub_item garage_selected">
                                        <div class="col-md-12 garage_item">
                                            <span class="garage_label_sub">{{ storage.displayName }}</span>
                                        </div>
                                    </div>
                                </div>
                                <div v-else class="col-md-12 d-flex flex-column" @click="select(storage.id)">
                                    <div class="d-flex garage_sub_item" @click="select(storage.id)">
                                        <div class="col-md-12 garage_item" @click="select(storage.id)">
                                            <span class="garage_label_sub" @click="select(storage.id)">{{ storage.displayName }}</span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <!-- Core Ende -->
                    </div>
                    <!-- Lager Ende -->

                </div>
                <div v-if="keyData.giveKey" class="outer_button">
                    <button @click="giveKey()" type="button" class="btn btn-ausparken">Schlüssel vergeben</button>
                </div>
                <div v-if="!keyData.giveKey" class="outer_button">
                    <button @click="dropKey()" type="button" class="btn btn-ausparken">Schlüssel wegwerfen</button>
                </div>
            </div>
            <div class="garage_footer">
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "KeySystem",
        props: {
            data: String
        },
        data() {
            return {
                keyData: JSON.parse(this.data),
                selected: -3,
                windowID: 1,
            }
        },
        methods: {
            exit: function () {
                mp.trigger("mouse_set", false);
                this.dismiss()
            },
            showWindow: function(window) {
                this.windowID = window
                this.selected = -1;
            },
            giveKey: function () {
                if (this.selected > -3) {
                    mp.trigger('keySystem_giveKey', this.windowID, this.selected)
                }
                this.exit()
            },
            dropKey: function () {
                if (this.selected > -3) {
                    mp.trigger('keySystem_dropKey', this.windowID, this.selected)
                }
                this.exit()
            },
            select: function (id) {
                this.selected = id
            },
        },
    });
</script>

<style scoped src="../../style/garage.css"></style>
<style scoped src="../../style/scrollbar_garage.css"></style>