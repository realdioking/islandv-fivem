<template>
    <div class="container">
        <div class="lic_pos">
            <div class="ausweis_bg">
                <div class="col-md-12 d-flex flex-column">


                    <div class="row text-center">
                        <div class="ausweis_top">
                            <div class="ausweis_close"><a @click="close()"><i class="fas fa-times ausweis_icon_close"></i></a></div>
                        </div>
                    </div>
                </div>

                <div class="ausweis_content ausweis_level_silber lic_content">
                    <div class="ausweis_title_sub text-left">Lizenzen</div>

                    <!-- Anfang -->
                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex">

                                <div class="col-md-4 ausweis_line_left2">
                                    <span v-if="!licenses.car">-</span>
                                    <span v-if="licenses.car">Gültig</span>
                                </div>
                                <div class="col-md-3 ausweis_line_center2">
                                    <span v-if="!licenses.truck">-</span>
                                    <span v-if="licenses.truck">Gültig</span>
                                </div>
                                <div class="col-md-4 ausweis_line_right2">
                                    <span v-if="!licenses.bike">-</span>
                                    <span v-if="licenses.bike">Gültig</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex">

                                <div class="col-md-4 ausweis_line_sub_left2">
                                    Personenkraftwagen
                                </div>
                                <div class="col-md-3 ausweis_line_sub_center2">
                                    Lastkraftwagen
                                </div>
                                <div class="col-md-4 ausweis_line_sub_right2">
                                    Motorrad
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
                                    <span v-if="!licenses.boat">-</span>
                                    <span v-if="licenses.boat">Gültig</span>
                                </div>
                                <div class="col-md-3 ausweis_line_center2">
                                    <span v-if="!licenses.planeA">-</span>
                                    <span v-if="licenses.planeA">Gültig</span>
                                </div>
                                <div class="col-md-4 ausweis_line_right2">
                                    <span v-if="!licenses.planeB">-</span>
                                    <span v-if="licenses.planeB">Gültig</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex">

                                <div class="col-md-4 ausweis_line_sub_left2">
                                    Bootsschein
                                </div>
                                <div class="col-md-3 ausweis_line_sub_center2">
                                    Pilotenschein A
                                </div>
                                <div class="col-md-4 ausweis_line_sub_right2">
                                    Pilotenschein B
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
                                    <span v-if="!licenses.firstAid">-</span>
                                    <span v-if="licenses.firstAid">Gültig</span>
                                </div>
                                <div class="col-md-3 ausweis_line_center2">
                                    <span v-if="!licenses.transport">-</span>
                                    <span v-if="licenses.transport">Gültig</span>
                                </div>
                                <div class="col-md-4 ausweis_line_right2">
                                    <span v-if="!licenses.weapon">-</span>
                                    <span v-if="licenses.weapon">Gültig</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex">

                                <div class="col-md-4 ausweis_line_sub_left2">
                                    Erste-Hilfe-Schein
                                </div>
                                <div class="col-md-3 ausweis_line_sub_center2">
                                    P-Schein
                                </div>
                                <div class="col-md-4 ausweis_line_sub_right2">
                                    Waffenschein
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- 13.12.2026 Jagdschein (V052); 14.12.2026 Anwaltszulassung (DOJ, nur Anzeige: gültig bis … / unbefristet) -->
                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex">
                                <div class="col-md-4 ausweis_line_left2">
                                    <span v-if="!licenses.hunting">-</span>
                                    <span v-if="licenses.hunting">Gültig</span>
                                </div>
                                <div class="col-md-7 ausweis_line_center2">
                                    <span v-if="!licenses.lawyer">-</span>
                                    <span v-if="licenses.lawyer && licenses.lawyerUntil">Gültig bis {{ licenses.lawyerUntil }}</span>
                                    <span v-if="licenses.lawyer && !licenses.lawyerUntil">Gültig (unbefristet)</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex">
                                <div class="col-md-4 ausweis_line_sub_left2">
                                    Jagdschein
                                </div>
                                <div class="col-md-7 ausweis_line_sub_center2">
                                    Anwalt
                                </div>
                            </div>
                        </div>
                    </div><!-- 14.12.2026: fehlendes </div> der Jagdschein-Beschriftung ergänzt (Fußzeile lag sonst in dieser Zeile) -->
                    <!-- Ende -->

                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex">
                                <div class="col-md-6 p-0">
                                    <div class="ausweis_footer_info_lic text-left">Lizenzen von {{ licenses.name }}
                                    </div>
                                </div>
                                <div class="col-md-6">
                                    <div class="ausweis_footer_info_lic text-right">United States of San Andreas
                                    </div>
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
        name: "Licenses",
        props: {
            data: String
        },
        data() {
            return {
                licenses: JSON.parse(this.data)
            }
        },
        methods: {
            close: function () {
                mp.trigger("mouse_set", false)
                mp.trigger('hud_close', "Licenses")
            }
        },
    });
</script>

<style scoped src="../../style/personalID.css"></style>
<style scoped>
/* 13.12.2026 Jagdschein: vierte Zeile – Karte wächst mit statt fester Höhe (personalID.css 23vh) */
.lic_content {
    height: auto;
    min-height: 23vh;
}
</style>
