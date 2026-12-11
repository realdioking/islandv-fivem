<template>
    <div class="container">
        <div class="oilpump_bg">
            <div class="d-flex core_btn_close_bg">
                <button class="core_btn_close" v-on:click="close()"><i class="fas fa-times core_btn_icon_close"></i></button>
            </div>

            <div class="oilpump_top">

                <div class="row">
                    <div class="col-md-12 d-flex flex-column">
                        <div class="d-flex">
                            <div class="col-md-12 text-center">
                                <div class="oilpump_title"><span class="oilpump_title_line">Ölpumpe #{{ oilpumpData.id }}</span></div>
                            </div>

                        </div>
                    </div>
                </div>
            </div>

            <div class="oilpump_top_nav">
                <div class="row">
                    <div class="col-md-12 d-flex flex-column">
                        <div class="d-flex">
                            <div class="col-md-12 btn-oilpump oilpump_bc">
                                <div class="col-md-8 oilpump_info_owner">
                                    <i class="fas fa-industry oilpump_icon"></i> Eigentümer: {{ oilpumpData.owner }}
                                </div>
                                <div class="col-md-4 oilpump_info_oil">
                                    <i class="fas fa-tint oilpump_icon"></i> Liter: {{ parseInt(oilpumpData.liters) }}/4800
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <div class="oilpump_content" v-if="oilpumpData.permission">
                <div class="oilpump_inner">

                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex oilpump_top_item">
                                <div class="col-md-6 oilpump_category">
                                    <i class="fas fa-car oilpump_icon"></i> <span
                                        class="oilpump_label_top">Fahrzeug</span>
                                </div>
                                <div class="col-md-3 oilpump_category">
                                    <i class="fas fa-hashtag oilpump_icon"></i> <span
                                        class="oilpump_label_top">Seriennummer</span>
                                </div>
                                <div class="col-md-3 oilpump_category">
                                    <i class="fas fa-tag oilpump_icon"></i> <span
                                        class="oilpump_label_top">Kennzeichen</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Core Anfang -->

                    <div class="row">
                        <div class="col-md-12 d-flex flex-column" v-for="vehicle in oilpumpData.vehicles" :key="vehicle.id">
                            <div v-if="selected == vehicle.id" v-on:click="select(vehicle.id)" class="d-flex oilpump_sub_item oilpump_selected">
                                <div class="col-md-6 oilpump_item">
                                    <span v-on:click="select(vehicle.id)" class="oilpump_label_sub">{{ vehicle.displayName }}</span>
                                </div>
                                <div class="col-md-3 oilpump_item">
                                    <span v-on:click="select(vehicle.id)" class="oilpump_label_sub">{{ vehicle.id }}</span>
                                </div>
                                <div class="col-md-3 oilpump_item">
                                    <span v-on:click="select(vehicle.id)" class="oilpump_label_sub">{{ vehicle.numplate }}</span>
                                </div>
                            </div>
                            <div v-if="selected != vehicle.id" v-on:click="select(vehicle.id)" class="d-flex oilpump_sub_item">
                                <div v-on:click="select(vehicle.id)" class="col-md-6 oilpump_item">
                                    <span class="oilpump_label_sub">{{ vehicle.displayName }}</span>
                                </div>
                                <div v-on:click="select(vehicle.id)" class="col-md-3 oilpump_item">
                                    <span class="oilpump_label_sub">{{ vehicle.id }}</span>
                                </div>
                                <div v-on:click="select(vehicle.id)" class="col-md-3 oilpump_item">
                                    <span class="oilpump_label_sub">{{ vehicle.numplate }}</span>
                                </div>
                            </div>
                        </div>
                    </div>
                    <!-- Core Ende -->

                </div>
                <div class="outer_button">
                    <button type="button" v-on:click="fillveh()" class="btn-fill">Befüllen</button>
                </div>
            </div>
            <div class="oilpump_footer">
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "Oilpump",
        props: {
            data: String
        },
        data() {
            return {
                oilpumpData: JSON.parse(this.data),
                selected: -1,
            }
        },
        methods: {
            close: function () {
                mp.trigger("mouse_set", false);
                this.dismiss()
            },
            select: function (id) {
                this.selected = id
            },
            responseData: function (returnData) {
                this.oilpumpData = JSON.parse(returnData)
            },
            fillveh(){
                if(this.select != -1){
                    mp.trigger("oilpump_fill", this.selected);
                }
                this.close()
            }
        },
    });
</script>

<style scoped src="../../style/oilpump.css"></style>
<style scoped src="../../style/scrollbar_garage.css"></style>