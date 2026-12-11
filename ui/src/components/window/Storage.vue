<template>
    <div class="container">
        <div class="house_bg">
            <div class="d-flex core_btn_close_bg">
                <button @click="exit()" class="core_btn_close"><i @click="exit()"
                        class="fas fa-times core_btn_icon_close"></i></button>
            </div>
            <div class="house_top">
                <div class="col-md-12 d-flex flex-column">
                    <div class="col-md-12 text-center house_title">
                        <span class="house_title_line">Lagerhalle #{{ storageData.storageID }}</span>
                    </div>
                </div>
            </div>

            <!-- ANFANG HOUSE -->
            <div class="house_content" v-if="window == 'overview'">
                <div class="row">
                    <div class="col-md-12 d-flex flex-column">
                        <!-- Anfang -->
                        <div class="d-flex p-2">
                            <div class="col-md-6 text-left"><span class="house_label">Eigentümer</span></div>
                            <div class="col-md-6 text-right"><span class="house_label_c">{{ storageData.owner }}</span>
                            </div>
                        </div>
                        <!-- Ende -->
                        <!-- Anfang -->
                        <div class="d-flex p-2">
                            <div class="col-md-6 text-left"><span class="house_label">Kaufpreis</span></div>
                            <div class="col-md-6 text-right"><span class="house_label_c">$
                                    {{ storageData.price }}</span></div>
                        </div>
                        <!-- Ende -->

                        <!-- Anfang -->
                        <div class="d-flex p-2" v-if="!storageData.sold">
                            <div class="col-md-6 text-left"><span class="house_label">Steuer</span></div>
                            <div class="col-md-6 text-right"><span class="house_label_c">$ {{ storageData.tax }} /
                                    Paycheck</span></div>
                        </div>
                        <!-- Ende -->

                        <!-- Anfang -->
                        <div class="d-flex p-2">
                            <div class="col-md-6 text-left"><span class="house_label">Status</span></div>
                            <div class="col-md-6 text-right"><span class="house_label_closed"
                                    v-if="!storageData.open">Abgeschlossen</span><span v-else
                                    class="house_label_open">Aufgeschlossen</span></div>
                        </div>
                        <!-- Ende -->

                    </div>
                </div>

                <div class="row" v-if="!storageData.mlo">
                    <div class="col-md-12">
                        <!-- Anfang -->
                        <div class="row">
                            <div class="col-md-4 text-left">
                                <button type="button" @click="enterStorage()" class="btn btn-house">Betreten</button>
                            </div>
                            <div v-if="!storageData.sold" class="col-md-4 text-center">
                                <button type="button" @click="buyStorage()" class="btn btn-house">Kaufen</button>
                            </div>
                        </div>
                        <!-- Ende -->
                    </div>
                </div>


            </div>
            <!-- ENDE HOUSE -->
            <!-- ANFANG OVERVIEW -->
            <div class="house_content" v-if="window == 'settings'">
                <div class="row">
                    <div class="col-md-12 d-flex flex-column">
                        <!-- Anfang -->
                        <div class="house_settings_title_first">Informationen</div>
                        <div class="d-flex">
                            <div class="col-md-10 text-left align-middle"><span class="house_settings_label">Aktuelle
                                    Ausbaustufe</span></div>
                            <div class="col-md-2 text-left align-middle"><span
                                    class="house_settings_label_c">{{ storageData.storageLevel }}</span></div>
                        </div>
                        <div class="d-flex">
                            <div class="col-md-10 text-left align-middle"><span class="house_settings_label">Maximale
                                    Ausbaustufe</span></div>
                            <div class="col-md-2 text-left align-middle"><span class="house_settings_label_c">3</span>
                            </div>
                        </div>
                        <!-- Ende -->
                    </div>
                    <div class="col-md-12 d-flex flex-column" v-if="storageData.storageLevel == 1">
                        <!-- Anfang -->
                        <div class="house_settings_title_first house_settings_title_second">Ausbau</div>
                        <div class="d-flex">
                            <div class="col-md-10 text-left align-middle"><span
                                    class="house_settings_label">Eisen</span></div>
                            <div class="col-md-2 text-left align-middle"><span class="house_settings_label_c">120</span>
                            </div>
                        </div>
                        <div class="d-flex">
                            <div class="col-md-10 text-left align-middle"><span
                                    class="house_settings_label">Holzplanken</span></div>
                            <div class="col-md-2 text-left align-middle"><span class="house_settings_label_c">50</span>
                            </div>
                        </div>
                        <div class="d-flex">
                            <div class="col-md-10 text-left align-middle"><span
                                    class="house_settings_label">Zement</span></div>
                            <div class="col-md-2 text-left align-middle"><span class="house_settings_label_c">40</span>
                            </div>
                        </div>
                        <div class="d-flex">
                            <div class="col-md-12 align-middle">
                                <button v-on:click="upgrade()" class="house_btn_build">Ausbauen</button>
                            </div>
                        </div>
                        <!-- Ende -->
                    </div>
                    <div class="col-md-12 d-flex flex-column" v-if="storageData.storageLevel == 2">
                        <!-- Anfang -->
                        <div class="house_settings_title_first">Ausbau</div>
                        <div class="d-flex">
                            <div class="col-md-10 text-left align-middle"><span
                                    class="house_settings_label">Eisen</span></div>
                            <div class="col-md-2 text-left align-middle"><span class="house_settings_label_c">180</span>
                            </div>
                        </div>
                        <div class="d-flex">
                            <div class="col-md-10 text-left align-middle"><span
                                    class="house_settings_label">Holzplanken</span></div>
                            <div class="col-md-2 text-left align-middle"><span class="house_settings_label_c">70</span>
                            </div>
                        </div>
                        <div class="d-flex">
                            <div class="col-md-10 text-left align-middle"><span
                                    class="house_settings_label">Zement</span></div>
                            <div class="col-md-2 text-left align-middle"><span class="house_settings_label_c">80</span>
                            </div>
                        </div>
                        <div class="d-flex">
                            <div class="col-md-12 align-middle">
                                <button class="house_btn_build" v-on:click="upgrade()">Ausbauen</button>
                            </div>
                        </div>
                        <!-- Ende -->
                    </div>
                </div>
            </div>
            <!-- ENDE OVERVIEW -->
            <div class="house_footer">
            </div>

            <div class="house_top house_top_spacer">
                <div class="col-md-12 d-flex flex-column">
                    <div class="d-flex">
                        <div class="col-md-12 text-center house_title">
                            <span class="house_title_line">Verwaltung</span>
                        </div>
                    </div>
                </div>
            </div>

            <!-- ANFANG HOUSE -->
            <div class="house_content_conf">
                <div @click="lockStorage()" v-if="!storageData.open"
                    class="col-md-12 d-flex flex-column house_btn_unselected">
                    Lagerhalle aufschließen
                </div>
                <div @click="lockStorage()" v-if="storageData.open"
                    class="col-md-12 d-flex flex-column house_btn_selected">
                    Lagerhalle abschließen
                </div>

                <div v-if="storageData.isOwner">
                    <div v-if="window == 'overview'" v-on:click="showWindow('settings')"
                        class="col-md-12 d-flex flex-column house_btn_neutral">
                        Lagerhalle ausbauen
                    </div>
                    <div v-if="window == 'settings'" v-on:click="showWindow('overview')"
                        class="col-md-12 d-flex flex-column house_btn_neutral">
                        Informationen anzeigen
                    </div>
                </div>

            </div>
            <div class="house_footer">
            </div>

        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "Storage",
        props: {
            data: String
        },
        data() {
            return {
                storageData: JSON.parse(this.data),
                window: "overview"
            }
        },
        methods: {
            exit: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            enterStorage: function () {
                mp.trigger('storage_enter', this.storageData.storageID)
                this.exit()
            },
            buyStorage: function () {
                if (!this.storageData.sold) {
                    mp.trigger('storage_buyStorage', this.storageData.storageID)
                    this.exit()
                }
            },
            showWindow: function (windowName) {
                this.window = windowName;
            },
            upgrade: function () {
                mp.trigger('storage_upgradeStorage', this.storageData.storageID)
                this.exit()
            },
            lockStorage: function () {
                mp.trigger('storage_changelock', this.storageData.storageID)
                this.exit()
            }
        }
    });
</script>

<style scoped src="../../style/house.css"></style>