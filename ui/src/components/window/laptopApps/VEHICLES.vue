<template>
    <div class="fluid-container">

        <!----------------------------------- Fahrzeug Navigation Anfang ------------------------------------>
        <div class="dnet_comp_bg">
            <div id="app">
                <div class="dnet_comp_content_home">
                    <div class="dnet_comp_top_bar">
                        <div class="dnet_comp_title"><img class="dnet_comp_logo" v-bind:src="path('vehicles.svg')"> Fahrzeugortung</div>
                    </div>

                    <!----------------------------------- Fahrzeug Navigation Ende ------------------------------------>

                    <!----------------------------------- Fahrzeug Anfang ----------------------------------->
                    <div id="home">

                        <div class="d-flex flex-column">

                            <div class="d-flex flex-row">

                                <div class="dnet_comp_db_sideinfo dnet_comp_db_sideinfo_dnet">Anzahl</div>

                                <!-- Bereich Anfang -->
                                <div class="dnet_comp_db_tile">
                                    <div class="dnet_comp_db_value_a">{{ total }}</div>
                                    <div class="dnet_comp_db_info">Fahrzeuge Insgesamt</div>
                                </div>
                                <!-- Bereich Ende -->

                                <!-- Bereich Anfang -->
                                <div class="dnet_comp_db_tile">
                                    <div class="dnet_comp_db_value_c">{{ spawned }}</div>
                                    <div class="dnet_comp_db_info">Fahrzeuge ausgeparkt</div>
                                </div>
                                <!-- Bereich Ende -->

                            </div>

                            <div class="dnet_comp_db_tile_titlebar">Fahrzeugliste</div>

                            <div class="dnet_comp_content_max">

                                <div class="d-flex flex-row dnet_comp_db_tile_wrap" v-if="vehicleList != null">

                                    <!-- Bereich Anfang -->
                                    <div class="dnet_comp_db_tile_member" v-for="vehicle in vehicleList" :key="vehicle.id">
                                        <div class="dnet_comp_db_value_mem_name">{{ vehicle.displayName }}</div>
                                        <div class="dnet_comp_db_value_mem_rank">{{ vehicle.garageName }}</div>
                                        <div class="d-flex flex-row">
                                            <div class="dnet_comp_db_value_mem_number text-left flex-fill">{{ vehicle.numberPlate }}
                                            </div>
                                            <div class="dnet_comp_db_value_mem_number text-right flex-fill">{{ vehicle.id }}</div>
                                            <div class="dnet_comp_db_value_mem_duty text-right flex-fill">{{ vehicle.inGarage ? "Eingeparkt" : "Ausgeparkt" }}
                                            </div>
                                        </div>
                                    </div>
                                    <!-- Bereich Ende -->

                                </div>
                            </div>
                        </div>
                    </div>

                    <!------------------------------------ Fahrzeug Dashboard Ende ------------------------------------>



                </div>


            </div>
        </div>
    </div>
</template>

<script>
    import { laptopIcon } from "./laptop-icon.js" // ICONS-v2 15.12.2026: neue Tablet-Symbole (icons/v2/laptop)
    import Windows from "../../windows.js"

    export default Windows.register({
        name: 'VEHICLES',
        props: {
            data: String
        },
        data() {
            return {
                choice: 'homeActive',
                vehicleList: null,
                total: 0,
                spawned: 0,
            }
        },
        methods: {
            path: function (img) {
                return laptopIcon(img)
            },
			setlist: function (data) {
				this.vehicleList = JSON.parse(data)
                this.total = 0
                this.spawned = 0

                for(var i = 0; i < this.vehicleList.length; i++){
                    if(!this.vehicleList[i].inGarage){
                        this.spawned++
                    }
                    this.total++
                }
			},
        },
        mounted: function () {
            mp.trigger("laptop_vehicles_getlist")
        }
    })
</script>

<style scoped src="../../../style/laptop_darknet.css"></style>
<style scoped src="../../../style/theme/gen/laptop_darknet.css"></style>
<style scoped src="../../../style/scrollbar_laptop.css"></style>