<template>
    <div class="container">

        <div class="cartrader_bg">
            <div class="d-flex cartrader_pos_close">
                <button class="cartrader_btn_close" @click="close()">
                    <i @click="close()" class="fas fa-times cartrader_icon_close"></i>
                </button>
            </div>

            <div class="cartrader_header_pos">
                <div class="cartrader_header">

                    <div class="cartrader_sub_one">
                        <div class="col-lg-12">
                            <div class="d-flex cartrader_normalize_text cartrader_info_name">
                                {{ vehicleData.vehicles[selectedVehicleID].displayName }}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <div class="row">
 
                <button @click="left()" class="cartrader_btn_null cartrader_prev_next cartrader_pos_prev">
                    < </button> <button @click="right()"
                        class="cartrader_btn_null cartrader_prev_next cartrader_pos_next">
                        >
                </button>

            </div>

            <div class="cartrader_footer_pos">
                <div class="cartrader_footer">


                    <button class="cartrader_btn_red" v-on:click="tryVeh()">
                        <div class="cartrader_lr">Probefahrt</div>
                    </button>

                    <button class="cartrader_btn_green" v-on:click="buycar()">
                        <div class="cartrader_lr">Fahrzeug kaufen</div>
                    </button>
                    <div class="cartrader_sub flex-column">
                        <div class="d-flex flex-column cartrader_icon"><i class="fas fa-box-open"></i>
                            <div class="d-flex flex-column cartrader_icon_info">Auf Lager</div>
                        </div>
                        <div class="d-flex cartrader_info">
                            {{ vehicleData.vehicles[selectedVehicleID].onStorage == -1 ? "Unbegrenzt" : vehicleData.vehicles[selectedVehicleID].onStorage }}
                        </div>
                    </div>

                    <div class="cartrader_sub flex-column">
                        <div class="d-flex flex-column cartrader_icon"><i class="fas fa-gas-pump"></i>
                            <div class="d-flex flex-column cartrader_icon_info">Kraftstoff</div>
                        </div>
                        <div class="d-flex cartrader_info">
                            {{ vehicleData.vehicles[selectedVehicleID].fuelType == 0 ? "Elektro" :vehicleData.vehicles[selectedVehicleID].fuelType == 1 ? "Diesel" : vehicleData.vehicles[selectedVehicleID].fuelType == 2 ? "Benzin" : "Kerosin" }}
                        </div>
                    </div>

                    <div class="cartrader_sub flex-column">
                        <div class="d-flex flex-column cartrader_icon"><i class="fas fa-weight-hanging"></i>
                            <div class="d-flex flex-column cartrader_icon_info">Lagerraum</div>
                        </div>
                        <div class="d-flex flex-column cartrader_info">
                            {{ vehicleData.vehicles[selectedVehicleID].weight}} KG
                        </div>
                    </div>

                    <div class="cartrader_sub flex-column">
                        <div class="d-flex flex-column cartrader_icon"><i class="fas fa-tint"></i>
                            <div class="d-flex flex-column cartrader_icon_info">Kapazität</div>
                        </div>

                        <div class="d-flex cartrader_info">{{ vehicleData.vehicles[selectedVehicleID].maxFuel}} L</div>
                    </div>

                    <div class="cartrader_sub flex-column">
                        <div class="d-flex flex-column cartrader_icon"><i class="fas fa-dollar-sign"></i>
                            <div class="d-flex flex-column cartrader_icon_info">Preis</div>
                        </div>

                        <div class="d-flex cartrader_info">$
                            {{ vehicleData.vehicles[selectedVehicleID].price.toLocaleString('de-DE') }}
                        </div>
                    </div>
                    <div v-if="vehicleData.vehicles[selectedVehicleID].speedcap > 0" class="cartrader_sub flex-column">
                        <div class="d-flex flex-column cartrader_icon"><i class="fas fa-tachometer-alt"></i>
                            <div class="d-flex flex-column cartrader_icon_info">Max Speed</div>
                        </div>
                        <div class="d-flex cartrader_info">
                            {{ vehicleData.vehicles[selectedVehicleID].speedcap }} km/h
                        </div>
                    </div>
                    <button v-if="vehicleData.fractionLeader" class="cartrader_btn_red cartrader_spacer_rb"
                        v-on:click="buycarFraction()">
                        <div class="cartrader_rl_fraction">Für Fraktion (+10%)</div>
                    </button>
                    <button v-if="vehicleData.businessCarBuy" class="cartrader_btn_red cartrader_spacer_rb"
                        v-on:click="buycarBusiness()">
                        <div class="cartrader_rl_fraction">Für Unternehmen</div>
                    </button>
                </div>

            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "Vehicleshop",
        props: {
            data: String
        },
        data() {
            return {
                vehicleData: JSON.parse(this.data),
                /*vehicleData: {
                    vehicles: [
                        { id: 0, displayName: "Mercedes Brabus 850", price: 1300000.00, fuelType: 0, maxFuel: 45.00, weight: 63.50, tax: 15.99 },
                        { id: 1, displayName: "Mercedes A200", price: 1100000.00, fuelType: 0, maxFuel: 45.00, weight: 63.50, tax: 15.99 }
                    ],
                    id: 1,
                    fractionleader: true,
                },*/
                selectedVehicleID: 0,
            }
        },
        methods: {
            close: function () {
                mp.trigger("carshop_close", this.vehicleData.id);
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            buycar: function () {
                mp.trigger('carshop_buycar', this.vehicleData.id, this.vehicleData.vehicles[this
                        .selectedVehicleID].id, this.vehicleData.vehicles[this.selectedVehicleID]
                    .vehType);
                this.close()
            },
            tryVeh: function () {
                // Verhindert mehrfaches Klicken
                if (this.loading) return;
                this.loading = true;

                // Nur Probefahrt an Server senden – Fenster wird vom Server per window_close geschlossen
                mp.trigger('carshop_tryVeh', this.vehicleData.vehicles[this.selectedVehicleID].id);
                // Nicht this.close() – sonst wird carshop_close gesendet und kann die Probefahrt stören
            },
            buycarFraction: function () {
                mp.trigger('carshop_buycarFraction', this.vehicleData.id, this.vehicleData.vehicles[this
                        .selectedVehicleID].id, this.vehicleData.vehicles[this.selectedVehicleID]
                    .vehType);
                this.close()
            },
            buycarBusiness: function () {
                mp.trigger('carshop_buycarBusiness', this.vehicleData.id, this.vehicleData.vehicles[this
                        .selectedVehicleID].id, this.vehicleData.vehicles[this.selectedVehicleID]
                    .vehType);
                this.close()
            },
            right: function () {
                if (this.selectedVehicleID + 1 > this.vehicleData.vehicles.length - 1) {
                    this.selectedVehicleID = 0
                } else {
                    this.selectedVehicleID++
                }
                mp.trigger('carshop_right', this.vehicleData.id, this.vehicleData.vehicles[this
                    .selectedVehicleID].vehicleHash);
            },
            left: function () {
                if (this.selectedVehicleID - 1 < 0) {
                    this.selectedVehicleID = this.vehicleData.vehicles.length - 1
                } else {
                    this.selectedVehicleID--
                }
                mp.trigger('carshop_left', this.vehicleData.id, this.vehicleData.vehicles[this
                    .selectedVehicleID].vehicleHash);
            },
            onKeyPress: function (event) {
                switch (event.keyCode) {
                    case 13: // Enter
                        this.sendCommand()
                        break
                    case 27:
                        this.close()
                        break
                    case 8:
                        this.close()
                        break
                    case 37: //links
                        this.left()
                        break
                    case 39: //rechts
                        this.right()
                        break
                }
            }
        },
        mounted: function () {
            window.addEventListener("keyup", this.onKeyPress)
        },
        destroyed: function () {
            window.removeEventListener("keyup", this.onKeyPress)
        }
    })
</script>

<style scoped src="../../style/cartrader.css"></style>

<!--

-->