<template>
    <div class="container">
        <div class="gasstation_bg">
                    <div class="d-flex core_btn_close_bg">
                        <button @click="close()" class="core_btn_close"><i @click="close()" class="fas fa-times core_btn_icon_close"></i></button>
                    </div>            
            <div class="gasstation_top">
                <div class="row">
                    <div class="col-md-12 d-flex flex-column">
                        <div class="d-flex">
                            <div class="col-md-12 text-center gasstation_title">
                                <span class="gasstation_title_line">{{ station.name }}</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <div class="gasstation_content">
                <div class="row">
                    <div class="col-md-12 d-flex flex-column">
                        <!-- Anfang -->
                        <div class="d-flex p-2">
                            <div class="col-md-6 text-left"><span class="gasstation_label_c">Besitzer</span></div>
                            <div class="col-md-6 text-right"><span class="gasstation_label">{{ station.company }}</span>
                            </div>
                        </div>
                        <!-- Ende -->
                        <!-- Anfang -->
                        <div class="d-flex p-2">
                            <div class="col-md-6 text-left"><span class="gasstation_label_c">Kraftstoff</span></div>
                            <div class="col-md-6 text-right"><span class="gasstation_label">{{ station.type }}</span>
                            </div>
                        </div>
                        <!-- Ende -->
                        <!-- Anfang -->
                        <div class="d-flex p-2">
                            <div class="col-md-6 text-left"><span class="gasstation_label_c">Preis</span></div>
                            <div class="col-md-6 text-right"><span class="gasstation_label">$
                                    {{ parseFloat(station.price).toFixed(2) }} / Liter</span>
                            </div>
                        </div>
                        <!-- Ende -->
                        <!-- Anfang -->
                        <div class="d-flex p-2">
                            <div class="col-md-6 text-left"><span class="gasstation_label_c">Verfügbar</span></div>
                            <div class="col-md-6 text-right"><span class="gasstation_label">{{station.fuel}}</span></div>
                        </div>
                        <!-- Ende -->
                    </div>
                </div>
                <div class="row">
                    <div class="col-md-12 d-flex p-0">
                        <!-- Anfang -->
                        <div class="col-md-6 mt-2 text-center">
                            <div class="gasstation_overview">
                                <div class="gasstation_label_c">Menge</div>
                                <span class="gasstation_big_c">{{ parseFloat(station.fuelAmount).toFixed(2) }} L</span>
                            </div>
                        </div>
                        <div class="col-md-6 mt-2 text-center">
                            <div class="gasstation_overview">
                                <div class="gasstation_label_c">Preis</div>
                                <span class="gasstation_big_c">$
                                    {{ $money(station.price * station.fuelAmount) }}</span>
                            </div>
                        </div>
                    </div>
                    <!-- Ende -->
                </div>
                <div class="row">
                    <div class="col-md-12">
                        <!-- Anfang -->
                        <div class="row">
                            <div class="col-md-6 text-left">
                                <button type="button" v-on:click="fuel()" class="btn-gasstation">Tanken</button>
                            </div>
                            <div class="col-md-6 text-right">
                                <button type="button" v-on:click="pay()" class="btn-gasstation">Bezahlen</button>
                            </div>
                        </div>
                        <!-- Ende -->
                    </div>
                </div>
            </div>
            <div class="gasstation_footer">
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "Fuelstation",
        props: {
            data: String
        },
        data() {
            return {
                station: JSON.parse(this.data),
                interval: false,
            }
        },
        destroyed: function () {
            if (this.interval) clearInterval(this.interval)
        },
        methods: {
            fuel: function () {
                if (this.interval == false) {
                    this.interval = setInterval(function () {
                        if ((components.Fuelstation.station.fuelAmount + 0.09) <= components.Fuelstation.station.fuel) {
                            if ((components.Fuelstation.station.fuelAmount + 0.09) <= components.Fuelstation.station
                                .maxFuel) {
                                components.Fuelstation.station.fuelAmount = components.Fuelstation.station.fuelAmount +
                                    0.09
                            } else {
                                if ((components.Fuelstation.station.maxFuel - components.Fuelstation.station.fuelAmount) >
                                    0.00) {
                                    components.Fuelstation.station.fuelAmount = components.Fuelstation.station
                                        .fuelAmount + (components.Fuelstation.station.maxFuel - components.Fuelstation
                                            .station.fuelAmount)
                                    clearTimeout(components.Fuelstation.interval)
                                    components.Fuelstation.interval = false
                                } else {
                                    clearTimeout(components.Fuelstation.interval)
                                    components.Fuelstation.interval = false
                                }
                            }
                        } else {
                            clearInterval(components.Fuelstation.interval)
                            components.Fuelstation.interval = false
                        }
                    }, 50)
                } else {
                    clearTimeout(this.interval)
                    this.interval = false
                }
            },
            pay: function () {
                clearTimeout(this.interval)
                mp.trigger('fuelstation_pay', this.station.fuelAmount, this.station.vehicleID, this.station
                    .id, this.station.type)
                this.close()
            },
            close: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
        },
    });
</script>

<style scoped src="../../style/fuelStation.css"></style>
<style scoped src="../../style/theme/gen/fuelStation.css"></style>