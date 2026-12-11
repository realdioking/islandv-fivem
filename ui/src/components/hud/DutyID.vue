<template>
        <div class="container">
            <div class="ausweis_pos">
                <div class="ausweis_bg">
                    <div class="col-md-12 d-flex flex-column">


                        <div class="row text-center">
                            <div class="ausweis_top">
                                <div class="ausweis_close"><a @click="close()"><i @click="close()" class="fas fa-times ausweis_icon_close"></i></a></div>
                            </div>
                        </div>
                    </div>

                    <div class="ausweis_content ausweis_level_silber">
                        <div class="ausweis_title_sub text-left">Dienstausweis</div>

                        <!-- Anfang -->
                        <div class="row">
                            <div class="col-md-12 d-flex flex-column">
                                <div class="d-flex">

                                    <div class="col-md-7 ausweis_line_left">
                                        {{ dutyData.name }}
                                    </div>
                                    <div class="col-md-4 ausweis_line_right">
                                        {{ dutyData.id }}
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="row">
                            <div class="col-md-12 d-flex flex-column">
                                <div class="d-flex">

                                    <div class="col-md-7 ausweis_line_sub_left">
                                        Behörde
                                    </div>
                                    <div class="col-md-4 ausweis_line_sub_right">
                                        Dienstnummer
                                    </div>
                                </div>
                            </div>
                        </div>
                        <!-- Ende -->

                        <!-- Anfang -->
                        <div class="row">
                            <div class="col-md-12 d-flex flex-column">
                                <div class="d-flex">

                                    <div class="col-md-4 ausweis_line_left2">
                                        {{ dutyData.rank }}
                                    </div>
                                    <div class="col-md-3 ausweis_line_center2">
                                    </div>
                                    
                                    <div class="col-md-4 ausweis_line_right2" v-if="dutyData.clearance && dutyData.clearance.length > 0">
                                        {{ dutyData.clearance }}
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="row">
                            <div class="col-md-12 d-flex flex-column">
                                <div class="d-flex">

                                    <div class="col-md-4 ausweis_line_sub_left2">
                                        Dienstgrad
                                    </div>
                                    <div class="col-md-3 ausweis_line_sub_center2">
                                        
                                    </div>
                                    
                                    <div class="col-md-4 ausweis_line_sub_right2" v-if="dutyData.clearance && dutyData.clearance.length > 0">
                                        Freigabe
                                    </div>
                                </div>
                            </div>
                        </div>
                        <!-- Ende -->
                        <div class="row">
                            <div class="col-md-12 d-flex flex-column">
                                <div class="d-flex">
                                    <div class="col-md-6 p-0">
                                        <div class="ausweis_unterschrift text-center">President</div>
                                    </div>
                                    <div class="col-md-6 p-0 text-right">
                                        <img class="ausweis_stempel" :src="require('@/assets/window/PersonalID/stamp.png')">
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="row">
                            <div class="col-md-12 d-flex flex-column">
                                <div class="d-flex">
                                    <div class="col-md-6 p-0">
                                        <div class="ausweis_footer text-left"><span
                                                class="barcode">WELOVEISLANDV</span><span
                                                class="ausweis_stufe"></span></div>
                                    </div>
                                    <div class="col-md-6">
                                        <div class="ausweis_footer_info text-right">United States of San Andreas</div>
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
    import Components from "../components"

    export default Components.register({
        name: "DutyID",
        props: {
            data: String
        },
        data() {
            return {
                dutyData: JSON.parse(this.data)  
            }
        },
        methods: {
            close: function () {
                mp.trigger("mouse_set", true)
                mp.trigger('hud_close', "DutyID")
            }
        },
    });
</script>

<style scoped src="../../style/personalID.css"></style>