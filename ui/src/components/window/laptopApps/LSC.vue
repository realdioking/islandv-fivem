<template>
    <div class="fluid-container">
        <!----------------------------------- LSC Navigation Anfang ------------------------------------>
        <div class="lsc_comp_bg">
            <div id="app">
                <div class="lsc_comp_content_home">
                    <div class="lsc_comp_top_bar">
                        <div class="lsc_comp_title"><img class="lsc_comp_logo" :src="path('lsc.png')"> Los Santos
                            Customs
                        </div>
                    </div>
                    <div class="lsc_comp_sub_bar">
                        <button @click="makeActive('homeActive')"
                            class="lap_laptop_btn_null_nav lsc_comp_nav_item flex-fill">
                            <i class="fas fa-home lsc_comp_nav_item_i"></i> Übersicht
                        </button>
                        <button @click="makeActive('serviceActive')"
                            class="lap_laptop_btn_null_nav lsc_comp_nav_item flex-fill">
                            <i class="fas fa-first-aid lsc_comp_nav_item_i"></i> Notrufe
                        </button>
                        <button @click="makeActive('manageActive')"
                            class="lap_laptop_btn_null_nav lsc_comp_nav_item flex-fill">
                            <i class="fas fa-cog lsc_comp_nav_item_i"></i> Verwaltung
                        </button>
                    </div>

                    <!----------------------------------- LSC Navigation Ende ------------------------------------>

                    <!----------------------------------- LSC Dashboard Anfang ----------------------------------->
                    <div id="home" v-show="isActiveTab('homeActive')">

                        <div class="d-flex flex-column">

                            <div class="d-flex flex-row">

                                <div class="lsc_comp_db_sideinfo lsc_comp_db_sideinfo_tuning">Status</div>

                                <!-- Bereich Anfang -->
                                <div class="lsc_comp_db_tile">
                                    <div class="lsc_comp_db_value_a">
                                        {{ (parseInt(tuningOverview.duty) + parseInt(tuningOverview.offduty)) }}</div>
                                    <div class="lsc_comp_db_info">Mitarbeiter Insgesamt</div>
                                </div>
                                <!-- Bereich Ende -->

                                <!-- Bereich Anfang -->
                                <div class="lsc_comp_db_tile">
                                    <div class="lsc_comp_db_value_c">{{ tuningOverview.duty }}</div>
                                    <div class="lsc_comp_db_info">Mitarbeiter im Dienst</div>
                                </div>
                                <!-- Bereich Ende -->

                                <!-- Bereich Anfang -->
                                <div class="lsc_comp_db_tile">
                                    <div class="lsc_comp_db_value_o">{{ tuningOverview.offduty }}</div>
                                    <div class="lsc_comp_db_info">Mitarbeiter außer Dienst</div>
                                </div>
                                <!-- Bereich Ende -->

                            </div>

                            <div class="lsc_comp_db_tile_titlebar">Alle Mitarbeiter</div>

                            <div class="lsc_comp_content_max">

                                <div class="d-flex flex-row lsc_comp_db_tile_wrap">

                                    <!-- Bereich Anfang -->
                                    <div class="lsc_comp_db_tile_member" v-for="member in tuningOverview.officers"
                                        v-bind:key="member.id">
                                        <div class="lsc_comp_db_value_mem_name">{{ member.name }}</div>
                                        <div class="lsc_comp_db_value_mem_rank">Rang {{ member.rank }}</div>
                                        <div class="d-flex flex-row">
                                            <div class="lsc_comp_db_value_mem_number text-left flex-fill">
                                                {{ member.id }}</div>
                                            <div class="lsc_comp_db_value_mem_number text-right flex-fill">
                                                Tel. {{ member.phone }}
                                            </div><div 
                                                class="lsc_comp_db_value_mem_duty text-right flex-fill"
                                                :style="{ color: member.duty == 1 ? '#006617' : '#66000a' }"
                                                >
                                                {{ member.duty == 1 ? "Im Dienst" : "Nicht im Dienst" }}
                                                </div>
                                        </div>
                                    </div>
                                    <!-- Bereich Ende -->

                                </div>
                            </div>
                        </div>
                    </div>

                    <!------------------------------------ LSC Dashboard Ende ------------------------------------>

                    <!------------------------------------ LSC Anfragen Anfang ------------------------------------>

                    <div id="info" v-show="isActiveTab('serviceActive')">
                        <div class="lsc_comp_db_tile_titlebar">Anfragen</div>
                        <div class="lsc_comp_content_max_services">

                            <div class="lsc_emergency_sub row" v-for="service in tuningServices"
                                v-bind:key="service.id">
                                <div class="lsc_emergency_sub_1 col-2">{{service.name}}</div>
                                <div class="lsc_emergency_sub_2 col-6">{{service.text}}</div>
                                <div class="lsc_emergency_sub_3 col-2">{{service.phone}}</div>
								<div class="lsc_emergency_sub_4 col-1"><button @click="setWayPoint(service)"
										type="submit" class="lsc_emergency_btn_green">Route</button></div>
                                <div class="lsc_emergency_sub_5 col-1"><button type="submit"
                                        @click="removeRequest(service)" class="lsc_emergency_btn_red">Beenden</button>
                                </div>
                            </div>

                        </div>
                    </div>

                    <!------------------------------------ LSC Anfragen Ende -------------------------------------->

                    <!----------------------------------------- LSC Manage Anfang ------------------------------------->

                    <div id="info" v-show="isActiveTab('manageActive')">
                        <div class="lsc_comp_db_tile_titlebar">Einladung</div>
                        <div class="lsc_search">
                            <input class="lsc_search_input" type="chat" name="lspdsearch"
                                v-on:keyup.enter="addMemberToFraction()" v-model="addMemberName">
                        </div>

                        <div class="lsc_comp_db_tile_titlebar">Befördern & Degradieren</div>

                        <div class="lsc_comp_content_max_manage">

                            <!-- <div class="lsc_search_warning">Sie haben nicht die Berechtigung, um diese Seite aufzurufen!
                            </div>
                            <div class="lsc_search_warning">Der Rang kann nur verändert werden, wenn sich die Person auf
                                der Insel befindet!</div> -->

                            <div class="lsc_emergency_sub" v-for="member in tuningManage.members"
                                v-bind:key="member.id">
                                <div class="lsc_emergency_sub_1 col-5">{{ member.name }}</div>
                                <div class="lsc_emergency_sub_2 col-2">Rang {{ member.rank }}</div>
                                <div class="lsc_emergency_sub_3 col-3">{{ member.number }}</div>
                                <div v-if="tuningManage.rank >= 10" class="lsc_emergency_sub_4 col-auto">
                                    <button @click="openManageModal(member)" type="submit" class="lsc_emergency_btn_manage">Verwalten</button>
                                </div>
                            </div>

                        </div>
                    </div>

                    <!-- Modal Verwalten – alle Verwaltungsfunktionen pro Mitglied -->
                    <div v-if="showManageModal" class="lsc_modal_overlay" @click.self="closeManageModal">
                        <div class="lsc_modal_box">
                            <div class="lsc_modal_title">Verwalten – {{ selectedMemberForManage ? selectedMemberForManage.name : '' }}</div>
                            <div class="lsc_modal_buttons">
                                <button v-if="tuningManage.rank >= 10" @click="uprank(selectedMemberForManage)" type="button" class="lsc_emergency_btn_rangup">Rank +</button>
                                <button v-if="tuningManage.rank >= 10" @click="downrank(selectedMemberForManage)" type="button" class="lsc_emergency_btn_rangdown">Rank -</button>
                                <button v-if="tuningManage.rank >= 10" @click="kick(selectedMemberForManage)" type="button" class="lsc_emergency_btn_rangdown">Kick</button>
                                <button type="button" class="lsc_modal_btn_cancel" @click="closeManageModal()">Schließen</button>
                            </div>
                        </div>
                    </div>

                    <!---------------------------------------- LSC Manage Ende ---------------------------------------->


                </div>

            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../../windows.js"

    export default Windows.register({
        name: 'LSC',
        props: {
            data: String
        },
        data() {
            return {
                choice: 'homeActive',
                warning: 0,
                tuningOverview: {
                    duty: 3,
                    offduty: 2,
                    officers: [{
                        name: "Thomas Mayer",
                        rank: 12,
                        id: 1,
                        phone: 3328483,
                        duty: true
                    }, ]
                },
                tuningServices: [{
                    id: 1,
                    name: "Thomas Mayer",
                    text: "Ich würde gern einen PKW Fürhrerschein machen",
                    number: 3333333
                }],
                tuningManage: {
                    rank: 12,
                    officers: [{
                        id: 1,
                        name: "Thomas Mayer",
                        rank: 3,
                        number: 3333333
                    }]
                },
                addMemberName: "",
                showManageModal: false,
                selectedMemberForManage: null,
            }
        },
        methods: {
            makeActive: function (val) {
                this.choice = val;
                mp.trigger("laptop_lsc_" + val)
            },
            isActiveTab: function (val) {
                return this.choice === val;
            },
            removeRequest: function (pos) {
                for (var i = 0; i < this.tuningServices.length; i++) {
                    if (this.tuningServices[i].id == pos.id) {
                        this.tuningServices.splice(i, 1)
                        break
                    }
                }
                mp.trigger('laptop_lsc_removeRequest', pos.id, pos.name)
            },
			setWayPoint: function (pos) {
				mp.trigger('laptop_navigate', pos.x, pos.y)
			},
            path: function (img) {
                return 'icons/laptop/' + img
            },
            setHomeActiveData: function (data) {
                this.tuningOverview = JSON.parse(JSON.stringify(data))
            },
            setManageActive: function (data) {
                this.tuningManage = JSON.parse(JSON.stringify(data))
            },
            setServices: function (data) {
                this.tuningServices = JSON.parse(JSON.stringify(data))
            },
            kick(member) {
                if (this.tuningManage.rank >= 10) {
                    if (this.tuningManage.rank > member.rank) {
                        mp.trigger('laptop_lsc_kick', member.accountID)
                    }
                }
            },
            uprank(member) {
                if (this.tuningManage.rank >= 10) {
                    if ((this.tuningManage.rank - member.rank) >= 2) {
                        member.rank += 1
                        mp.trigger('laptop_lsc_uprank', member.accountID)
                    }
                }
            },
            downrank: function (member) {
                if (this.tuningManage.rank >= 10) {
                    if (this.tuningManage.rank > member.rank) {
                        if (member.rank > 0) {
                            member.rank -= 1
                            mp.trigger('laptop_lsc_downrank', member.accountID)
                        }
                    }
                }
            },
            addMemberToFraction: function () {
                mp.trigger('laptop_lsc_addMember', this.addMemberName)
                this.addMemberName = ""
            },
            openManageModal: function(member) {
                this.selectedMemberForManage = member;
                this.showManageModal = true;
            },
            closeManageModal: function() {
                this.showManageModal = false;
                this.selectedMemberForManage = null;
            },
        },
        mounted: function () {
            this.tuningServices = []
            this.tuningManage = []
            this.tuningOverview = []
            mp.trigger("laptop_lsc_homeActive")
        }
    })
</script>

<style scoped src="../../../style/laptop_tuning.css"></style>
<style scoped src="../../../style/scrollbar_laptop.css"></style>