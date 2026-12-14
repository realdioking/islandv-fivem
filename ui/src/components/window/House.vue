<template>
    <div class="container">
        <div class="house_bg">
            <div class="d-flex core_btn_close_bg">
                <button @click="ExitHouseMenu()" class="core_btn_close"><i
                        class="fas fa-times core_btn_icon_close"></i></button>
            </div>
            <div class="house_top">
                <div class="col-md-12 d-flex flex-column">
                    <div class="d-flex">
                        <div class="col-md-12 text-center house_title">
                            <span class="house_title_line">Haus #{{ houseData.houseID }}</span>
                        </div>
                    </div>
                </div>
            </div>
            <!-- 13.12.2026 Kredite: laufende Hypothek gut sichtbar (Frist, Restschuld für den Besitzer) -->
            <div v-if="houseData.mortgage" class="finance_mortgage">
                <div class="finance_mortgage_title">HYPOTHEK – Verstaatlichung am {{ houseData.mortgage.until }} (noch {{ houseData.mortgage.left }})</div>
                <div v-if="houseData.mortgage.remaining !== null">
                    Restschuld $ {{ Number(houseData.mortgage.remaining).toLocaleString('de-DE') }} · Auslösen mit /kredit
                    <span v-if="houseData.mortgage.canRedeem"> – dein Bankguthaben reicht, du kannst jetzt auslösen!</span>
                    <span v-if="houseData.mortgage.autoRedeem"> · Automatisches Auslösen aktiv</span>
                </div>
                <div v-else>Auf diesem Haus liegt eine Hypothek – es kann derzeit nicht verkauft werden.</div>
            </div>

            <!-- ANFANG HOUSE -->
            <div class="house_content" v-if="window == 'house'">
                <div class="row">
                    <div class="col-md-12 d-flex flex-column">
                        <!-- Anfang -->
                        <div class="d-flex p-2">
                            <div class="col-md-6 text-left"><span class="house_label">Eigentümer</span></div>
                            <div class="col-md-6 text-right"><span class="house_label_c">{{ houseData.owner }}</span>
                            </div>
                        </div>
                        <!-- Ende -->
                        
                        <!-- Anfang -->
                        <div v-if="!houseData.isBusiness" class="d-flex p-2">
                            <div class="col-md-6 text-left"><span class="house_label">Mietplätze</span></div>
                            <div class="col-md-6 text-right"><span class="house_label_c">
                                    {{ houseData.renterAmount }}/{{ houseData.renterLimit }}</span></div>
                        </div>
                        <!-- Ende -->
                        
                        <!-- Anfang -->
                        <div class="d-flex p-2">
                            <div class="col-md-6 text-left"><span class="house_label">Garagengröße</span></div>
                            <div class="col-md-6 text-right"><span class="house_label_c">
                                    {{ houseData.vehLimit }} Stellplätze</span></div>
                        </div>
                        <!-- Ende -->
                        
                        <!-- Anfang -->
                        <div class="d-flex p-2">
                            <div class="col-md-6 text-left"><span class="house_label">Keller</span></div>
                            <div class="col-md-6 text-right"><span class="house_label_c">
                                    {{ houseData.storageAmount.toFixed(2) }} KG</span></div>
                        </div>
                        <!-- Ende -->
                        
                        <!-- Anfang -->
                        <div class="d-flex p-2">
                            <div class="col-md-6 text-left"><span class="house_label">Kaufpreis</span></div>
                            <div class="col-md-6 text-right"><span class="house_label_c">$
                                    {{ houseData.price }}</span></div>
                        </div>
                        <!-- Ende -->

                        <!-- Anfang -->
                        <div v-if="!houseData.isBusiness" class="d-flex p-2">
                            <div class="col-md-6 text-left"><span class="house_label">Miete</span></div>
                            <div class="col-md-6 text-right"><span class="house_label_c">$ {{ houseData.rent }} /
                                    Paycheck</span></div>
                        </div>
                        <!-- Ende -->

                        <!-- Anfang -->
                        <div class="d-flex p-2">
                            <div class="col-md-6 text-left"><span class="house_label">Status</span></div>
                            <div class="col-md-6 text-right"><span class="house_label_closed"
                                    v-if="!houseData.open">Abgeschlossen</span><span v-else
                                    class="house_label_open">Aufgeschlossen</span></div>
                        </div>
                        <!-- Ende -->

                    </div>
                </div>

                <div class="row" v-if="!houseData.mlo">
                    <div class="col-md-12">
                        <!-- Anfang -->
                        <div class="row">
                            <div v-if="!houseData.viewing" class="col-md-3 text-left">
                                <button type="button" v-on:click="enterHouse()" class="btn btn-house">Betreten</button>
                            </div>
                            <!-- HOME2 14.12.2026: Hausbesichtigung (nur unverkaufte Häuser, Server prüft alles) -->
                            <div v-if="houseData.canView && !houseData.viewing" class="col-md-3 text-center">
                                <button type="button" v-on:click="viewHouse()" class="btn btn-house">Besichtigen</button>
                            </div>
                            <div v-if="houseData.viewing" class="col-md-3 text-left">
                                <button type="button" v-on:click="leaveViewing()" class="btn btn-house">Verlassen</button>
                            </div>
                            <div v-if="!houseData.sold" class="col-md-3 text-center">
                                <button type="button" v-on:click="buyHouse()" class="btn btn-house">Kaufen</button>
                            </div>
                            <!-- 13.12.2026 Kredite: Finanzierung (Anzahlung + Raten im Payday) -->
                            <div v-if="canFinance" class="col-md-3 text-center">
                                <button type="button" v-on:click="openFinance()" class="btn btn-house">Finanzieren</button>
                            </div>
                            <!--<div v-if="!houseData.sold" class="col-md-3 text-left">
                                <button type="button" v-on:click="buyBase()" class="btn btn-house">Als Geschäftssitz kaufen</button>
                            </div>-->
                            <div v-if="houseData.sold && !houseData.isBusiness" class="col-md-3 text-right">
                                <button type="button" v-on:click="rent()" class="btn btn-house">Mieten</button>
                            </div>
                            <div v-if="!houseData.isBusiness && !houseData.viewing" class="col-md-3 text-right">
                                <button type="button" v-on:click="unrent()" class="btn btn-house">Ausmieten</button>
                            </div>
                            <div v-if="houseData.hasBasement && !houseData.viewing" class="col-md-3 text-left">
                                <button type="button" v-on:click="basement()" class="btn btn-house">Keller</button>
                            </div>
                        </div>
                        <!-- Ende -->
                    </div>
                </div>
                <div class="row" v-if="houseData.mlo">
                    <div class="col-md-12">
                        <!-- Anfang -->
                        <div class="row">
                            <div v-if="!houseData.sold" class="col-md-4 text-center">
                                <button type="button" @click="buyHouse()" class="btn btn-house">Kaufen</button>
                            </div>
                            <div v-if="canFinance" class="col-md-4 text-center">
                                <button type="button" @click="openFinance()" class="btn btn-house">Finanzieren</button>
                            </div>
                            <div v-if="houseData.hasBasement" class="col-md-4 text-left">
                                <button type="button" @click="basement()" class="btn btn-house">Keller</button>
                            </div>
                        </div>
                        <!-- Ende -->
                    </div>
                </div>


            </div>
            <!-- ENDE HOUSE -->
            <!-- ANFANG SETTINGS -->
            <div class="house_content" v-if="window == 'settings'">
                <div class="row">
                    <div class="col-md-12 d-flex flex-column">
                        <!-- Anfang -->
                        <div class="d-flex p-2">
                            <div class="col-md-3 text-left align-middle"><span class="ausbau_label">Keller
                                    ausbauen</span>
                            </div>
                            <div class="col-md-3 text-left align-middle"><span class="ausbau_label_c">$
                                    250.000,00</span>
                            </div>
                            <div v-if="houseData.hasBasement && houseData.buildingLevel == 3" class="col-md-6 text-right"><button type="button"
                                    class="btn btn-ausbau">Bereits ausgebaut</button></div>
                            <div v-else class="col-md-6 text-right"><button type="button" v-on:click="updateBasement()"
                                    class="btn btn-ausbau">Jetzt
                                    ausbauen</button></div>
                        </div>
                        <div v-if="houseData.buildingLevel == 0" class="col-md ausbau_info">
                            Benötigt: Geld
                        </div>
                        <div v-if="houseData.buildingLevel == 1" class="col-md ausbau_info">
                            Benötigt: 100x Eisen, 40x Holzplanken, 30x Zement
                        </div>
                        <div v-if="houseData.buildingLevel == 2" class="col-md ausbau_info">
                            Benötigt: 160x Eisen, 70x Holzplanken, 50x Zement
                        </div>
                        <!-- Ende -->
                        <!-- Anfang -->
                        <div class="d-flex p-2">
                            <div class="col-md-3 text-left align-middle"><span class="ausbau_label">Garage</span>
                            </div>
                            <div class="col-md-3 text-left align-middle"><span class="ausbau_label_c">$
                                    250.000,00</span></div>
                            <div v-if="houseData.hasGarage" class="col-md-6 text-right"><button type="button"
                                    class="btn btn-ausbau">Bereits ausgebaut</button></div>
                            <div v-if="houseData.allowGarage && !houseData.hasGarage" class="col-md-6 text-right">
                                <button type="button" v-on:click="updateGarage()" class="btn btn-ausbau">Jetzt
                                    ausbauen</button></div>
                        </div>
                        <div class="col-md ausbau_info">
                            Benötigt: Geld, 100x Eisen, 40x Holzplanken, 30x Zement
                        </div>
                        <!-- Ende -->
                    </div>
                </div>
            </div>
            <!-- ENDE SETTINGS -->
            <!-- ANFANG OVERVIEW -->
            <div class="house_content" v-if="window == 'overview'">
                <div class="row">
                    <div class="col-md-12 d-flex flex-column">
                        <!-- Anfang -->
                        <div class="house_settings_title_first">Informationen</div>
                        <div class="d-flex">
                            <div class="col-md-10 text-left align-middle"><span class="house_settings_label">Belegte
                                    Mietplätze</span></div>
                            <div class="col-md-2 text-left align-middle"><span
                                    class="house_settings_label_c">{{ houseData.renters.length }}
                                    <!--/
                                     {{ houseData.maxRenter }} --></span></div>
                        </div>
                        <!-- Anfang -->
                        <div class="house_settings_title">Aktuell eingemietet</div>
                        <div class="d-flex" v-for="renterList in houseData.renters">
                            <div class="col-md-8 text-left align-middle"><span
                                    class="house_settings_label">{{ renterList.name }} - $ {{ renterList.rent }}</span>
                            </div>
                            <div class="col-md-4 text-right"><button type="button" class="house_btn_remove"
                                    @click="kickRenter(renterList.characterID)">Entfernen</button></div>
                        </div>
                        <!-- Ende -->

                        <!-- Anfang -->
                        <div class="house_settings_title">Mietpreis</div>
                        <div class="d-flex">
                            <div class="d-flex col-md-8">
                                <input class="house_settings_input" type="text" id="text" placeholder="0,00"
                                    v-model="houseData.rent">
                            </div>
                            <div class="col-md-4 text-right"><button type="button" @click="setRent()"
                                    class="house_btn_build house_no_mt">Speichern</button></div>
                        </div>
                        <!-- Ende -->

                        <!-- Anfang -->
                        <div class="house_settings_title">Mieteinnahmen</div>
                        <div class="d-flex">
                            <div class="d-flex col-md-8">
                                <input class="house_settings_input" type="text" id="text" v-model="houseData.income"
                                    readonly>
                            </div>
                            <div class="col-md-4 text-right"><button type="button" @click="takeRent()"
                                    class="house_btn_build house_no_mt">Abheben</button></div>
                        </div>
                        <!-- Ende -->
                    </div>
                </div>
            </div>
            <!-- ENDE OVERVIEW -->

            <div class="house_footer">
            </div>

            <div v-if="!houseData.viewing" class="house_top house_top_spacer">
                <div class="col-md-12 d-flex flex-column">
                        <div class="col-md-12 text-center house_title">
                            <span class="house_title_line">Verwaltung</span>
                        </div>
                </div>
            </div>

            <div v-if="!houseData.viewing" class="house_content_conf">
                <div @click="lockHouse()" v-if="!houseData.open"
                    class="col-md-12 d-flex flex-column house_btn_unselected">
                    Haus aufschließen
                </div>
                <div @click="lockHouse()" v-if="houseData.open" class="col-md-12 d-flex flex-column house_btn_selected">
                    Haus abschließen
                </div>
                <div v-if="houseData.ownHouse && !houseData.isBusiness" v-on:click="overviewHouse()"
                    class="col-md-12 d-flex flex-column house_btn_neutral">
                    Mietverwaltung
                </div>                        
                <div v-if="houseData.hasGarage" v-on:click="showGarage()"
                    class="col-md-12 d-flex flex-column house_btn_neutral">
                    Garage
                </div>
                 <div v-if="houseData.ownHouse" v-on:click="settingsWindow()"
                    class="col-md-12 d-flex flex-column house_btn_neutral">
                    Ausbau
                </div>                     

            </div>
            <div class="house_footer">
            </div>

        </div>

        <FinancePanel v-if="financeOpen" :info="houseData.finance" :price="houseData.price"
            :title="'Haus #' + houseData.houseID" @cancel="financeOpen = false" @confirm="buyHouseFinanced"></FinancePanel>

    </div>
</template>

<script>
    import Windows from "../windows.js"
    import FinancePanel from "./finance/FinancePanel.vue"

    export default Windows.register({
        name: "House",
        components: { FinancePanel },
        props: {
            data: String
        },
        data() {
            return {
                houseData: JSON.parse(this.data),
                /*houseData: {
                    rent: 33.33,
                    price: 1500000.00,
                    owner: "Sam Black",
                    houseID: 3,
                    ownHouse: true,
                    sold: true,
                    open: true,
                    income: 0.00,
                    renters:[
                        {name: "Sam Black", rent: 33.33, characterID: 3 },
                        {name: "Sam Black", rent: 44.33, characterID: 5 },
                        {name: "Sam Black", rent: 55.33, characterID: 4 },
                    ]
                },*/
                window: "house",
                financeOpen: false,
            }
        },
        computed: {
            // 13.12.2026 Kredite: Finanzierung nur für unverkaufte Häuser, wenn der Server sie anbietet
            canFinance: function () {
                return !this.houseData.sold && !!this.houseData.finance && !!this.houseData.finance.enabled
            },
        },
        methods: {
            openFinance: function () {
                this.financeOpen = true
            },
            buyHouseFinanced: function (downPercent, term) {
                mp.trigger('house_buyHouseFinanced', this.houseData.houseID, downPercent, term)
                this.ExitHouseMenu()
            },
            ExitHouseMenu: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            showGarage: function () {
                mp.trigger('house_showGarage', this.houseData.houseID)
                this.ExitHouseMenu()
            },
            settingsWindow: function () {
                if (this.window == 'settings') {
                    this.window = 'house'
                } else {
                    this.window = 'settings'
                }
            },
            overviewHouse: function () {
                if (this.window == 'overview') {
                    this.window = 'house'
                } else {
                    this.window = 'overview'
                }
            },
            kickRenter: function (charID) {
                mp.trigger('house_kickrenter', this.houseData.houseID, charID)
                this.ExitHouseMenu()
            },
            takeRent: function () {
                mp.trigger('house_takeRent', this.houseData.houseID)
                this.ExitHouseMenu()
            },
            setRent: function () {
                mp.trigger('house_setRent', this.houseData.houseID, String(this.houseData.rent).replace(",", ".") /* Audit 12.12.2026: Server liefert Zahl */)
                this.ExitHouseMenu()
            },
            // HOME2 14.12.2026: Hausbesichtigung starten bzw. verlassen
            viewHouse: function () {
                mp.trigger('house_view', this.houseData.houseID)
                this.ExitHouseMenu()
            },
            leaveViewing: function () {
                mp.trigger('house_viewing_leave')
                this.ExitHouseMenu()
            },
            enterHouse: function () {
                mp.trigger('house_enter', this.houseData.houseID)
                this.ExitHouseMenu()
            },
            basement: function () {
                mp.trigger('basement_enter', this.houseData.houseID)
                this.ExitHouseMenu()
            },
            rent: function () {
                mp.trigger('house_rent', this.houseData.houseID)
                this.ExitHouseMenu()
            },
            unrent: function () {
                mp.trigger('house_unrent', this.houseData.houseID)
                this.ExitHouseMenu()
            },
            updateBasement: function () {
                mp.trigger('house_updateBasement', this.houseData.houseID)
                this.ExitHouseMenu()
            },
            updateGarage: function () {
                mp.trigger('house_updateGarage', this.houseData.houseID)
                this.ExitHouseMenu()
            },
            buyHouse: function () {
                if (!this.houseData.sold) {
                    mp.trigger('house_buyHouse', this.houseData.houseID)
                    this.ExitHouseMenu()
                }
            },
            buyBase: function () {
                if (!this.houseData.sold) {
                    mp.trigger('house_buyBase', this.houseData.houseID)
                    this.ExitHouseMenu()
                }
            },
            lockHouse: function () {
                mp.trigger('house_changelock', this.houseData.houseID)
                this.ExitHouseMenu()
            },
            onKeyPress: function (event) {
                switch (event.keyCode) {
                    case 27:
                        // 13.12.2026: ESC schließt zuerst die Finanzierungsauswahl
                        if (this.financeOpen) {
                            this.financeOpen = false
                            break
                        }
                        this.ExitHouseMenu()
                        break
                }
            },
        },
        mounted: function () {
            window.addEventListener("keyup", this.onKeyPress)
        },
        destroyed: function () {
            window.removeEventListener("keyup", this.onKeyPress)
        }
    });
</script>

<style scoped src="../../style/house.css"></style>
<style scoped src="../../style/theme/gen/house.css"></style>
<style scoped src="../../style/finance.css"></style>
<style scoped src="../../style/theme/gen/finance.css"></style>
