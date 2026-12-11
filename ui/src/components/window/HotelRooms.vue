<template>
    <div class="container">
        <div class="hotelrooms_bg">
            <div class="d-flex core_btn_close_bg">
                <button @click="close()" class="core_btn_close"><i @click="close()"
                        class="fas fa-times core_btn_icon_close"></i></button>
            </div>
            <div class="col-md-12 d-flex hotelrooms_top">
                <div class="col-md-12 d-flex">

                    <div class="col-md-12 d-flex hotelrooms_title">
                        <span class="hotelrooms_title_line">Crastenburg Hotel</span></div>

                </div>
            </div>

            <div class="d-flex col-md-12 hotelrooms_title_content">
                <div class="d-flex col-md-3">
                    <button class="hotelrooms_nav_btn_null hotelrooms_nav_item flex-fill">
                        <div class="d-flex flex-column">
                            <div class="d-flex flex-column hotelrooms_nav_i_center">
                                <div class="d-flex"><i class="fas fa-hand-pointer hotelrooms_nav_item_i"></i>
                                </div>
                                <div class="d-flex">Ausgewähltes Zimmer</div>
                                <div class="d-flex hotelrooms_info_room">Zimmer #1</div>
                            </div>
                        </div>
                    </button>
                </div>
                <div class="d-flex col-md-3">
                    <button class="hotelrooms_nav_btn_null hotelrooms_nav_item flex-fill">
                        <div class="d-flex flex-column">
                            <div class="d-flex flex-column hotelrooms_nav_i_center">
                                <div class="d-flex"><i class="fas fa-person-booth hotelrooms_nav_item_i"></i>
                                </div>
                                <div class="d-flex">Mein Zimmer</div>
                                <div class="d-flex hotelrooms_info_room">Zimmer #33</div>
                            </div>
                        </div>
                    </button>
                </div>
                <div class="d-flex col-md-2">
                    <button class="hotelrooms_nav_btn_null hotelrooms_nav_item flex-fill">
                        <div class="d-flex flex-column">
                            <div class="d-flex flex-column hotelrooms_nav_i_center">
                                <div class="d-flex"><i class="fas fa-bed hotelrooms_nav_item_i"></i>
                                </div>
                                <div class="d-flex">Verfügbare Zimmer</div>
                                <div class="d-flex hotelrooms_info_room">23 / 100</div>
                            </div>
                        </div>
                    </button>
                </div>
                <div class="d-flex col-md-2">
                    <button class="hotelrooms_nav_btn_null hotelrooms_nav_item flex-fill">
                        <div class="d-flex flex-column">
                            <div class="d-flex flex-column hotelrooms_nav_i_center">
                                <div class="d-flex"><i class="fas fa-dollar-sign hotelrooms_nav_item_i"></i>
                                </div>
                                <div class="d-flex">Preis pro Zimmer</div>
                                <div class="d-flex hotelrooms_info_room">$350 / Stunde</div>
                            </div>
                        </div>
                    </button>

                </div>
                <div class="d-flex col-md-2">
                    <button class="hotelrooms_nav_btn_null hotelrooms_nav_item flex-fill">
                        <div class="d-flex flex-column">
                            <div class="d-flex flex-column hotelrooms_nav_i_center">
                                <div class="d-flex"><i class="fas fa-gem hotelrooms_nav_item_i"></i>
                                </div>
                                <div class="d-flex">Präsidentensuite</div>
                                <div class="d-flex hotelrooms_info_room">$550 / Stunde</div>
                            </div>
                        </div>
                    </button>
                </div>
            </div>

            <div class="d-flex col-md-12 hotelrooms_content">

                <!-- Anfang - Meine Immobilien Business CP -->

                <div class="d-flex col-md-8 hotelrooms_content_break" v-if="window == 'hotelInformation'">
                    <div class="d-flex col-md-12 flex-column hotelrooms_content_inner">

                        <!-- Item Anfang -->
                        <div class="row">
                            <div class="d-flex hotelrooms_item">

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_closed hotelrooms_choose"><i
                                            class="fas fa-times-circle hotelrooms_icon_spacer"></i> Besetzt</button>
                                </div>

                                <div class="col-md-2 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Zimmer #1</div>
                                </div>

                                <div class="col-md-6 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Max Mustermann</div>
                                </div>

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_plus hotelrooms_choose"><i
                                            class="fas fa-hand-pointer hotelrooms_icon_spacer"></i> Auswählen</button>
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->

                        <!-- Item Anfang -->
                        <div class="row">
                            <div class="d-flex hotelrooms_item">

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_open hotelrooms_choose"><i
                                            class="fas fa-check-circle hotelrooms_icon_spacer"></i> Verfügbar</button>
                                </div>

                                <div class="col-md-2 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Zimmer #200</div>
                                </div>

                                <div class="col-md-6 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">-</div>
                                </div>

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_plus hotelrooms_choose"><i
                                            class="fas fa-hand-pointer hotelrooms_icon_spacer"></i> Auswählen</button>
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->

                        <!-- Item Anfang -->
                        <div class="row">
                            <div class="d-flex hotelrooms_item">

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_closed hotelrooms_choose"><i
                                            class="fas fa-times-circle hotelrooms_icon_spacer"></i> Besetzt</button>
                                </div>

                                <div class="col-md-2 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Zimmer #999</div>
                                </div>

                                <div class="col-md-6 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Max Mustermann</div>
                                </div>

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_plus hotelrooms_choose"><i
                                            class="fas fa-hand-pointer hotelrooms_icon_spacer"></i> Auswählen</button>
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->

                        <!-- Item Anfang -->
                        <div class="row">
                            <div class="d-flex hotelrooms_item">

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_closed hotelrooms_choose"><i
                                            class="fas fa-times-circle hotelrooms_icon_spacer"></i> Besetzt</button>
                                </div>

                                <div class="col-md-2 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Zimmer #1</div>
                                </div>

                                <div class="col-md-6 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Max Mustermann</div>
                                </div>

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_plus hotelrooms_choose"><i
                                            class="fas fa-hand-pointer hotelrooms_icon_spacer"></i> Auswählen</button>
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->

                        <!-- Item Anfang -->
                        <div class="row">
                            <div class="d-flex hotelrooms_item">

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_open hotelrooms_choose"><i
                                            class="fas fa-check-circle hotelrooms_icon_spacer"></i> Verfügbar</button>
                                </div>

                                <div class="col-md-2 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Zimmer #200</div>
                                </div>

                                <div class="col-md-6 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">-</div>
                                </div>

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_plus hotelrooms_choose"><i
                                            class="fas fa-hand-pointer hotelrooms_icon_spacer"></i> Auswählen</button>
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->

                        <!-- Item Anfang -->
                        <div class="row">
                            <div class="d-flex hotelrooms_item">

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_closed hotelrooms_choose"><i
                                            class="fas fa-times-circle hotelrooms_icon_spacer"></i> Besetzt</button>
                                </div>

                                <div class="col-md-2 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Zimmer #999</div>
                                </div>

                                <div class="col-md-6 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Max Mustermann</div>
                                </div>

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_plus hotelrooms_choose"><i
                                            class="fas fa-hand-pointer hotelrooms_icon_spacer"></i> Auswählen</button>
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->

                        <!-- Item Anfang -->
                        <div class="row">
                            <div class="d-flex hotelrooms_item">

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_closed hotelrooms_choose"><i
                                            class="fas fa-times-circle hotelrooms_icon_spacer"></i> Besetzt</button>
                                </div>

                                <div class="col-md-2 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Zimmer #1</div>
                                </div>

                                <div class="col-md-6 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Max Mustermann</div>
                                </div>

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_plus hotelrooms_choose"><i
                                            class="fas fa-hand-pointer hotelrooms_icon_spacer"></i> Auswählen</button>
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->

                        <!-- Item Anfang -->
                        <div class="row">
                            <div class="d-flex hotelrooms_item">

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_open hotelrooms_choose"><i
                                            class="fas fa-check-circle hotelrooms_icon_spacer"></i> Verfügbar</button>
                                </div>

                                <div class="col-md-2 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Zimmer #200</div>
                                </div>

                                <div class="col-md-6 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">-</div>
                                </div>

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_plus hotelrooms_choose"><i
                                            class="fas fa-hand-pointer hotelrooms_icon_spacer"></i> Auswählen</button>
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->

                        <!-- Item Anfang -->
                        <div class="row">
                            <div class="d-flex hotelrooms_item">

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_closed hotelrooms_choose"><i
                                            class="fas fa-times-circle hotelrooms_icon_spacer"></i> Besetzt</button>
                                </div>

                                <div class="col-md-2 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Zimmer #999</div>
                                </div>

                                <div class="col-md-6 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Max Mustermann</div>
                                </div>

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_plus hotelrooms_choose"><i
                                            class="fas fa-hand-pointer hotelrooms_icon_spacer"></i> Auswählen</button>
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->

                        <!-- Item Anfang -->
                        <div class="row">
                            <div class="d-flex hotelrooms_item">

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_closed hotelrooms_choose"><i
                                            class="fas fa-times-circle hotelrooms_icon_spacer"></i> Besetzt</button>
                                </div>

                                <div class="col-md-2 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Zimmer #1</div>
                                </div>

                                <div class="col-md-6 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Max Mustermann</div>
                                </div>

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_plus hotelrooms_choose"><i
                                            class="fas fa-hand-pointer hotelrooms_icon_spacer"></i> Auswählen</button>
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->

                        <!-- Item Anfang -->
                        <div class="row">
                            <div class="d-flex hotelrooms_item">

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_open hotelrooms_choose"><i
                                            class="fas fa-check-circle hotelrooms_icon_spacer"></i> Verfügbar</button>
                                </div>

                                <div class="col-md-2 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Zimmer #200</div>
                                </div>

                                <div class="col-md-6 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">-</div>
                                </div>

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_plus hotelrooms_choose"><i
                                            class="fas fa-hand-pointer hotelrooms_icon_spacer"></i> Auswählen</button>
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->

                        <!-- Item Anfang -->
                        <div class="row">
                            <div class="d-flex hotelrooms_item">

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_closed hotelrooms_choose"><i
                                            class="fas fa-times-circle hotelrooms_icon_spacer"></i> Besetzt</button>
                                </div>

                                <div class="col-md-2 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Zimmer #999</div>
                                </div>

                                <div class="col-md-6 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Max Mustermann</div>
                                </div>

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_plus hotelrooms_choose"><i
                                            class="fas fa-hand-pointer hotelrooms_icon_spacer"></i> Auswählen</button>
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->

                        <!-- Item Anfang -->
                        <div class="row">
                            <div class="d-flex hotelrooms_item">

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_closed hotelrooms_choose"><i
                                            class="fas fa-times-circle hotelrooms_icon_spacer"></i> Besetzt</button>
                                </div>

                                <div class="col-md-2 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Zimmer #1</div>
                                </div>

                                <div class="col-md-6 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Max Mustermann</div>
                                </div>

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_plus hotelrooms_choose"><i
                                            class="fas fa-hand-pointer hotelrooms_icon_spacer"></i> Auswählen</button>
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->

                        <!-- Item Anfang -->
                        <div class="row">
                            <div class="d-flex hotelrooms_item">

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_open hotelrooms_choose"><i
                                            class="fas fa-check-circle hotelrooms_icon_spacer"></i> Verfügbar</button>
                                </div>

                                <div class="col-md-2 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Zimmer #200</div>
                                </div>

                                <div class="col-md-6 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">-</div>
                                </div>

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_plus hotelrooms_choose"><i
                                            class="fas fa-hand-pointer hotelrooms_icon_spacer"></i> Auswählen</button>
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->

                        <!-- Item Anfang -->
                        <div class="row">
                            <div class="d-flex hotelrooms_item">

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_closed hotelrooms_choose"><i
                                            class="fas fa-times-circle hotelrooms_icon_spacer"></i> Besetzt</button>
                                </div>

                                <div class="col-md-2 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Zimmer #999</div>
                                </div>

                                <div class="col-md-6 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Max Mustermann</div>
                                </div>

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_plus hotelrooms_choose"><i
                                            class="fas fa-hand-pointer hotelrooms_icon_spacer"></i> Auswählen</button>
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->

                        <!-- Item Anfang -->
                        <div class="row">
                            <div class="d-flex hotelrooms_item">

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_closed hotelrooms_choose"><i
                                            class="fas fa-times-circle hotelrooms_icon_spacer"></i> Besetzt</button>
                                </div>

                                <div class="col-md-2 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Zimmer #1</div>
                                </div>

                                <div class="col-md-6 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Max Mustermann</div>
                                </div>

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_plus hotelrooms_choose"><i
                                            class="fas fa-hand-pointer hotelrooms_icon_spacer"></i> Auswählen</button>
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->

                        <!-- Item Anfang -->
                        <div class="row">
                            <div class="d-flex hotelrooms_item">

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_open hotelrooms_choose"><i
                                            class="fas fa-check-circle hotelrooms_icon_spacer"></i> Verfügbar</button>
                                </div>

                                <div class="col-md-2 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Zimmer #200</div>
                                </div>

                                <div class="col-md-6 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">-</div>
                                </div>

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_plus hotelrooms_choose"><i
                                            class="fas fa-hand-pointer hotelrooms_icon_spacer"></i> Auswählen</button>
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->

                        <!-- Item Anfang -->
                        <div class="row">
                            <div class="d-flex hotelrooms_item">

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_closed hotelrooms_choose"><i
                                            class="fas fa-times-circle hotelrooms_icon_spacer"></i> Besetzt</button>
                                </div>

                                <div class="col-md-2 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Zimmer #999</div>
                                </div>

                                <div class="col-md-6 d-flex hotelrooms_btn_hotelrooms_info hotelrooms_choose">
                                    <div class="d-flex hotelrooms_item_name">Max Mustermann</div>
                                </div>

                                <div class="col-md-2 d-flex p-0">
                                    <button class="hotelrooms_btn_hotelrooms_plus hotelrooms_choose"><i
                                            class="fas fa-hand-pointer hotelrooms_icon_spacer"></i> Auswählen</button>
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->


                    </div>
                </div>
                <!-- Ende - Meine Immobilien Business CP -->

                <div class="d-flex col-md-4 hotelrooms_overlay">
                    <div class="d-flex flex-column hotelrooms_nav">

                        <div class="d-flex hotelrooms_info_c_t">Eigenes</div>

                        <button class="hotelrooms_nav_btn_null hotelrooms_nav_item_green flex-fill">
                            <div class="d-flex flex-column">
                                <div class="d-flex flex-column hotelrooms_nav_i_center">
                                    <div class="d-flex">Zimmer betreten</div>
                                </div>
                            </div>
                        </button>

                        <button class="hotelrooms_nav_btn_null hotelrooms_nav_item_red flex-fill">
                            <div class="d-flex flex-column">
                                <div class="d-flex flex-column hotelrooms_nav_i_center">
                                    <div class="d-flex">Zimmer kündigen</div>
                                </div>
                            </div>
                        </button>

                        <div class="d-flex hotelrooms_info_c_t">Auswahl</div>

                        <button class="hotelrooms_nav_btn_null hotelrooms_nav_item_green flex-fill">
                            <div class="d-flex flex-column">
                                <div class="d-flex flex-column hotelrooms_nav_i_center">
                                    <div class="d-flex">Zimmer betreten</div>
                                </div>
                            </div>
                        </button>

                        <button class="hotelrooms_nav_btn_null hotelrooms_nav_item_sm flex-fill">
                            <div class="d-flex flex-column">
                                <div class="d-flex flex-column hotelrooms_nav_i_center">
                                    <div class="d-flex">Klingeln</div>
                                </div>
                            </div>
                        </button>

                        <div class="d-flex hotelrooms_info_c_t">Etage
                        </div>

                        <button class="hotelrooms_nav_btn_null hotelrooms_nav_item_sm flex-fill">
                            <div class="d-flex flex-column">
                                <div class="d-flex flex-column hotelrooms_nav_i_center">
                                    <div class="d-flex">Etage 1</div>
                                </div>
                            </div>
                        </button>

                        <button class="hotelrooms_nav_btn_null hotelrooms_nav_item_sm flex-fill">
                            <div class="d-flex flex-column">
                                <div class="d-flex flex-column hotelrooms_nav_i_center">
                                    <div class="d-flex">Etage 2</div>
                                </div>
                            </div>
                        </button>

                        <button class="hotelrooms_nav_btn_null hotelrooms_nav_item_sm flex-fill">
                            <div class="d-flex flex-column">
                                <div class="d-flex flex-column hotelrooms_nav_i_center">
                                    <div class="d-flex">Etage 3</div>
                                </div>
                            </div>
                        </button>

                        <button class="hotelrooms_nav_btn_null hotelrooms_nav_item_sm flex-fill">
                            <div class="d-flex flex-column">
                                <div class="d-flex flex-column hotelrooms_nav_i_center">
                                    <div class="d-flex">Etage 4</div>
                                </div>
                            </div>
                        </button>

                        <button class="hotelrooms_nav_btn_null hotelrooms_nav_item_sm flex-fill">
                            <div class="d-flex flex-column">
                                <div class="d-flex flex-column hotelrooms_nav_i_center">
                                    <div class="d-flex">Etage 5</div>
                                </div>
                            </div>
                        </button>

                        <button class="hotelrooms_nav_btn_null hotelrooms_nav_item_sm flex-fill">
                            <div class="d-flex flex-column">
                                <div class="d-flex flex-column hotelrooms_nav_i_center">
                                    <div class="d-flex">Etage 6</div>
                                </div>
                            </div>
                        </button>

                        <button class="hotelrooms_nav_btn_null hotelrooms_nav_item_sm flex-fill">
                            <div class="d-flex flex-column">
                                <div class="d-flex flex-column hotelrooms_nav_i_center">
                                    <div class="d-flex">Etage 7</div>
                                </div>
                            </div>
                        </button>

                        <button class="hotelrooms_nav_btn_null hotelrooms_nav_item_sm flex-fill">
                            <div class="d-flex flex-column">
                                <div class="d-flex flex-column hotelrooms_nav_i_center">
                                    <div class="d-flex">Präsidentensuite</div>
                                </div>
                            </div>
                        </button>

                    </div>
                </div>

            </div>
            <div class="hotelrooms_footer">
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "HotelRooms",
        props: {
            data: String
        },
        data() {
            return {
                text: "",
                window: "hotelInformation",
                storeData: JSON.parse(this.data),
                price: 0.0,
            }
        },
    })
</script>

<style scoped src="../../style/hotelrooms.css"></style>
<style scoped src="../../style/businesscp-scrollbar.css"></style>