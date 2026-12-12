<template>
    <div class="container">
        <div class="garage_bg">
            <div class="d-flex core_btn_close_bg">
                <button @click="ExitGarage()" class="core_btn_close"><i @click="ExitGarage()"
                        class="fas fa-times core_btn_icon_close"></i></button>
            </div>
            <div class="garage_top_nav">
                <div class="row">
                    <div class="col-md-12 d-flex flex-column">
                        <div class="d-flex">
                            <div class="col-md-6 p-0">
                                <button @click="showCars('Ausparken')" type="button"
                                        class="btn-garage garage_bl">Fahrzeug ausparken</button>
                            </div>
                            <div class="col-md-6 p-0">
                                <button @click="showCars('Einparken')" type="button"
                                        class="btn-garage garage_br">Fahrzeug einparken</button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <div class="garage_top">

                <div class="row">
                    <div class="col-md-12 d-flex flex-column">
                        <div class="d-flex">
                            <div class="col-md-12 text-center">
                                <div class="garage_title"><span class="garage_title_line">Garage</span></div>
                            </div>

                        </div>
                    </div>
                </div>
            </div>

            <div class="garage_content">
                <div class="garage_inner">

                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex garage_top_item">
                                <div class="col-md-5 garage_category">
                                    <i class="fas fa-car garage_icon"></i> <span
                                        class="garage_label_top">Fahrzeug</span>
                                </div>
                                <div class="col-md-2 garage_category">
                                    <i class="fas fa-hashtag garage_icon"></i> <span
                                        class="garage_label_top">Seriennummer</span>
                                </div>
                                <div class="col-md-2 garage_category">
                                    <i class="fas fa-tag garage_icon"></i> <span
                                        class="garage_label_top">Kennzeichen</span>
                                </div>
                                <div class="col-md-3 garage_category garage_search_category">
                                    <div class="garage_search_wrap">
                                        <i class="fas fa-search garage_search_icon"></i>
                                        <input
                                            v-model="searchQuery"
                                            class="garage_search_input"
                                            type="text"
                                            placeholder="Suchen: Kennzeichen, ID, Name, Notiz"
                                            @keydown.esc="searchQuery = ''"
                                        />
                                        <button
                                            v-if="searchQuery && searchQuery.trim() !== ''"
                                            class="garage_search_clear"
                                            type="button"
                                            @click="searchQuery = ''"
                                            aria-label="Suche leeren"
                                        >
                                            <i class="fas fa-times"></i>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Core Anfang -->

                    <div class="row" v-for="vehicle in filteredVehicles" :key="vehicle.id" @click="select(vehicle.id)">
                        <div @click="select(vehicle.id)" v-if="selected == vehicle.id" class="col-md-12 d-flex flex-column ">
                            <div @click="select(vehicle.id)" class="d-flex garage_sub_item garage_selected">
                                <div @click="select(vehicle.id)" class="col-md-5 garage_item">
                                    <span @click="select(vehicle.id)" class="garage_label_sub">{{ vehicle.displayName }}</span>
                                </div>
                                <div @click="select(vehicle.id)" class="col-md-2 garage_item">
                                    <span @click="select(vehicle.id)" class="garage_label_sub">{{ vehicle.id }}</span>
                                </div>
                                <div @click="select(vehicle.id)" class="col-md-2 garage_item garage_plate_container">
                                    <span @click="select(vehicle.id)" class="garage_label_sub garage_uppercase">{{ vehicle.plate }}</span>
                                    <div v-if="vehicle.note && vehicle.note.trim() !== ''" 
                                         class="garage_info_wrapper"
                                         @click.stop="select(vehicle.id)"
                                         @mouseenter="showTooltip = vehicle.id"
                                         @mouseleave="showTooltip = null">
                                        <i class="fas fa-info-circle garage_info_icon"></i>
                                        <div v-if="showTooltip === vehicle.id" class="garage_tooltip">
                                            <div class="garage_tooltip_content">{{ vehicle.note }}</div>
                                        </div>
                                    </div>
                                </div>
                                <div class="col-md-3 garage_item garage_item_search_spacer"></div>
                            </div>
                        </div>
                        <div @click="select(vehicle.id)" v-else class="col-md-12 d-flex flex-column">
                            <div @click="select(vehicle.id)" class="d-flex garage_sub_item">
                                <div @click="select(vehicle.id)" class="col-md-5 garage_item">
                                    <span @click="select(vehicle.id)" class="garage_label_sub">{{ vehicle.displayName }}</span>
                                </div>
                                <div @click="select(vehicle.id)" class="col-md-2 garage_item">
                                    <span @click="select(vehicle.id)" class="garage_label_sub">{{ vehicle.id }}</span>
                                </div>
                                <div @click="select(vehicle.id)" class="col-md-2 garage_item garage_plate_container">
                                    <span @click="select(vehicle.id)" class="garage_label_sub garage_uppercase">{{ vehicle.plate }}</span>
                                    <div v-if="vehicle.note && vehicle.note.trim() !== ''" 
                                         class="garage_info_wrapper"
                                         @click.stop="select(vehicle.id)"
                                         @mouseenter="showTooltip = vehicle.id"
                                         @mouseleave="showTooltip = null">
                                        <i class="fas fa-info-circle garage_info_icon"></i>
                                        <div v-if="showTooltip === vehicle.id" class="garage_tooltip">
                                            <div class="garage_tooltip_content">{{ vehicle.note }}</div>
                                        </div>
                                    </div>
                                </div>
                                <div class="col-md-3 garage_item garage_item_search_spacer"></div>
                            </div>
                        </div>
                    </div>

                    <!-- Core Ende -->

                </div>
                <div class="outer_button">
                    <button @click="setVehicle()" type="button" class="btn-ausparken">Fahrzeug {{ window }}</button>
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
        name: "Garage",
        props: {
            data: String
        },
        data() {
            return {
                garageData: JSON.parse(this.data),
                selected: -3,
                window: "Ausparken",
                showTooltip: null,
                searchQuery: ""
            }
        },
        computed: {
            filteredVehicles() {
                const list = (this.garageData && this.garageData.vehicles) ? this.garageData.vehicles : [];
                const q = (this.searchQuery || "").trim().toLowerCase();
                if (!q) return list;

                return list.filter((v) => {
                    const displayName = (v && v.displayName ? String(v.displayName) : "").toLowerCase();
                    const plate = (v && v.plate ? String(v.plate) : "").toLowerCase();
                    const id = (v && v.id !== undefined && v.id !== null ? String(v.id) : "").toLowerCase();
                    const note = (v && v.note ? String(v.note) : "").toLowerCase();
                    return (
                        displayName.includes(q) ||
                        plate.includes(q) ||
                        id.includes(q) ||
                        note.includes(q)
                    );
                });
            }
        },
        methods: {
            ExitGarage: function () {
                mp.trigger("mouse_set", false);
                this.dismiss()
            },
            setVehicle: function () {
                if (this.selected > -3) {
                    if (this.window == "Ausparken")
                        mp.trigger('garage_getVehicle', this.garageData.garageID, this.selected)
                    else
                        mp.trigger('garage_parkVehicle', this.garageData.garageID, this.selected)
                }
                this.ExitGarage()
            },
            select: function (id) {
                this.selected = id
            },
            responseData: function (returnData) {
                this.garageData = JSON.parse(returnData)
            },
            showCars: function (windowName) {
                if (this.window != windowName) {
                    this.selected = -3
                    this.searchQuery = ""
                    this.window = windowName
                    mp.trigger('garage_requestGarageData', this.garageData.garageID, this.window)
                }
            },
        },
    });
</script>

<style scoped src="../../style/garage.css"></style>
<style scoped src="../../style/theme/gen/garage.css"></style>
<style scoped src="../../style/theme/windows/garage.css"></style>
<style scoped src="../../style/scrollbar_garage.css"></style>
<style scoped src="../../style/theme/gen/scrollbar_garage.css"></style>