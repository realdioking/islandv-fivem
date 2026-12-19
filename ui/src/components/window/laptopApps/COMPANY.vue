<template>
    <div class="fluid-container">

        <!----------------------------------- MyCompany Navigation Anfang ------------------------------------>
        <div class="mycompany_comp_bg">
            <div id="app">
                <div class="mycompany_comp_content_home">
                    <div class="mycompany_comp_top_bar">
                        <div class="mycompany_comp_title"><img class="mycompany_comp_logo" v-bind:src="path('company.svg')">
                            Unternehmens App</div>
                    </div>
                    <div class="mycompany_comp_sub_bar">
                        <button @click="makeActive('homeActive')" class="lap_laptop_btn_null_nav mycompany_comp_nav_item flex-fill">
                            <i class="fas fa-home mycompany_comp_nav_item_i"></i> Übersicht
                        </button>
                        <button @click="makeActive('manageActive')" class="lap_laptop_btn_null_nav mycompany_comp_nav_item flex-fill">
                            <i class="fas fa-cog mycompany_comp_nav_item_i"></i> Verwaltung
                        </button>
                    </div>

                    <!----------------------------------- MyCompany Navigation Ende ------------------------------------>

                    <!----------------------------------- MyCompany Dashboard Anfang ----------------------------------->
                    <div id="home" v-show="isActiveTab('homeActive')">

                        <div class="d-flex flex-column">

                            <div class="d-flex flex-row">

                                <div class="mycompany_comp_db_sideinfo mycompany_comp_db_sideinfo_mycompany">Status</div>

                                <!-- Bereich Anfang -->
                                <div class="mycompany_comp_db_tile">
                                    <div class="mycompany_comp_db_value_a">{{ companyOverview.total }}</div>
                                    <div class="mycompany_comp_db_info">Mitglieder Insgesamt</div>
                                </div>
                                <!-- Bereich Ende -->

                                <!-- Bereich Anfang -->
                                <div class="mycompany_comp_db_tile">
                                    <div class="mycompany_comp_db_value_c">{{ companyOverview.online }}</div>
                                    <div class="mycompany_comp_db_info">Mitglieder Online</div>
                                </div>
                                <!-- Bereich Ende -->

                            </div>

                            <div class="mycompany_comp_db_tile_titlebar">Alle Mitglieder</div>

                            <div class="mycompany_comp_content_max">

                                <div class="d-flex flex-row mycompany_comp_db_tile_wrap">

                                    <!-- Bereich Anfang -->
                                    <div class="mycompany_comp_db_tile_member" v-for="member in companyOverview.members"
                                        v-bind:key="member.id">
                                        <div class="mycompany_comp_db_value_mem_name">{{ member.name }}</div>
                                        <div class="mycompany_comp_db_value_mem_rank"></div>
                                        <div class="d-flex flex-row">
                                            <div class="mycompany_comp_db_value_mem_number text-left flex-fill">
                                                {{ member.id }}</div>
                                            <div class="mycompany_comp_db_value_mem_number text-right flex-fill">
                                                Tel. <phone-link :number="member.phone" />
                                            </div>
                                            <div class="mycompany_comp_db_value_mem_duty text-right flex-fill">
                                            </div>
                                        </div>
									    <!--<div class="mycompany_comp_db_value_mem_funkcanal">Funk: {{ member.funkChannel }}</div>-->
                                    </div>
                                    <!-- Bereich Ende -->

                                </div>
                            </div>
                        </div>
                    </div>

                    <!------------------------------------ MyCompany Dashboard Ende ------------------------------------>

                    <!----------------------------------------- MyCompany Manage Anfang ------------------------------------->

                    <div id="info" v-show="isActiveTab('manageActive')">
                        <div class="mycompany_comp_db_tile_titlebar">Einladung</div>
                        <div class="mycompany_search">
                            <input class="mycompany_search_input" type="chat" name="lspdsearch"
                                v-on:keyup.enter="addMemberToFraction()" v-model="invitePlayerName">
                        </div>

                        <div class="mycompany_comp_db_tile_titlebar">Aufstieg & Abstieg</div>

                        <div v-member-rows class="mycompany_comp_content_max_manage">

                            <!-- <div class="mycompany_search_warning">Sie haben nicht die Berechtigung, um diese Seite
                                aufzurufen!</div>
                            <div class="mycompany_search_warning">Der Rang kann nur verändert werden, wenn sich die Person
                                auf der Insel befindet!</div> -->

                            <div class="mycompany_emergency_sub member_row" v-for="member in companyManage.members"
                                v-bind:key="member.id">
                                <!-- ORGACT 14.12.2026: Name col-5 → col-4, Telefon col-3 → col-2 – Platz für die Knöpfe Aktivität/Protokoll -->
                                <div class="mycompany_emergency_sub_1 col-4">{{ member.name }}</div>
                                <div class="mycompany_emergency_sub_2 col-2">{{ member.rank }}</div>
                                <div class="mycompany_emergency_sub_3 col-2"><phone-link :number="member.number" /></div>
                                <!-- ORGACT 14.12.2026: „Aktivität“ (eigene immer, Besitzer alle) und „Protokoll“ (Besitzer) – Server prüft jede Abfrage.
                                     member.id ist hier der Listenindex des Bestands, deshalb characterId übergeben -->
                                <div class="col-auto">
                                    <MemberStaffButtons :settings="companyManage" :member="staffMember(member)" @open="$refs.staffRecords.open($event)" />
                                </div>
                                <div v-if="companyManage.isOwner" class="mycompany_emergency_sub_4 col-auto">
                                    <button @click="openManageModal(member)" type="submit" class="mycompany_emergency_btn_manage">Verwalten</button>
                                </div>
                            </div>

                        </div>
                        <!-- ORGACT 14.12.2026: Fenster Aktivität/Protokoll (Antworten: laptop_activity_setData / laptop_servicelog_setData) -->
                        <StaffRecords ref="staffRecords" mode="activity" scope="business" />
                    </div>

                    <!-- Modal Verwalten – alle Verwaltungsfunktionen pro Mitglied -->
                    <div v-if="showManageModal" class="mycompany_modal_overlay" @click.self="closeManageModal">
                        <div class="mycompany_modal_box">
                            <div class="mycompany_modal_title">Verwalten – {{ selectedMemberForManage ? selectedMemberForManage.name : '' }}</div>
                            <!-- ISLAACC 14.12.2026: Zugriff auf das IslaPic-Konto des Unternehmens (Server prüft Besitzer/Mitgliedschaft) -->
                            <IslapicAccessButton v-if="selectedMemberForManage" ref="islapicAccess" kind="business" :accountId="selectedMemberForManage.accountID" />
                            <div class="mycompany_modal_buttons">
                                <button v-if="companyManage.isOwner" @click="uprank(selectedMemberForManage)" type="button" class="mycompany_emergency_btn_rangup">Rank +</button>
                                <button v-if="companyManage.isOwner" @click="downrank(selectedMemberForManage)" type="button" class="mycompany_emergency_btn_rangdown">Rank -</button>
                                <button v-if="companyManage.isOwner" @click="kick(selectedMemberForManage)" type="button" class="mycompany_emergency_btn_rangdown">Kick</button>
                                <button type="button" class="mycompany_modal_btn_cancel" @click="closeManageModal()">Schließen</button>
                            </div>
                        </div>
                    </div>

                    <!---------------------------------------- MyCompany Manage Ende ---------------------------------------->
                </div>

            </div>
        </div>
    </div>
</template>

<script>
    import { laptopIcon } from "./laptop-icon.js" // ICONS-v2 15.12.2026: neue Tablet-Symbole (icons/v2/laptop)
    import Windows from "../../windows.js"
    import IslapicAccessButton from "./IslapicAccessButton.vue"
    import MemberStaffButtons from "./MemberStaffButtons.vue"
    import StaffRecords from "./StaffRecords.vue"

    export default Windows.register({
        name: 'COMPANY',
        components: { IslapicAccessButton, MemberStaffButtons, StaffRecords },
        props: {
            data: String
        },
        data() {
            return {
                choice: 'homeActive',
                companyOverview: {
                    total: 30,
                    online: 1,
                    members: [{
                        name: "Thomas Mayer",
                        rank: 12,
                        id: 1,
                        phone: 3328483
                    }, ]
                },
                companyManage: {
                    rank: 12,
                    members: [{
                            rank: 1,
                            name: "Thoams Maser"
                        },
                        {
                            rank: 2,
                            name: "Sam Ben"
                        },
                    ]
                },
                invitePlayerName: "",
                showManageModal: false,
                selectedMemberForManage: null,
            }
        },
        methods: {
            makeActive: function (val) {
                this.choice = val;
                mp.trigger("laptop_company_" + val)
            },
            isActiveTab: function (val) {
                return this.choice === val;
            },
            setHomeActiveData: function (data) {
                this.companyOverview = JSON.parse(data)
            },
            addMemberToFraction: function () {
                mp.trigger('laptop_company_addMember', this.invitePlayerName)
            },
            setMemberManageAction: function (data) {
                this.companyManage = JSON.parse(data)
            },
            kick(member) {
                mp.trigger('laptop_company_kick', member.accountID)
            },
            uprank(member) {
                if (this.companyManage.isOwner) {
                    if ((member.rank != "Manager")) {
                        if(member.rank == "Finanzmanager")
                            member.rank = "Manager"
                        if(member.rank == "Mitarbeiter")
                            member.rank = "Finanzmanager"
                        mp.trigger('laptop_company_uprank', member.accountID)
                    }
                }
            },
            downrank: function (member) {
                if (this.companyManage.isOwner) {
                    if ((member.rank != "Mitarbeiter")) {
                        if(member.rank == "Finanzmanager")
                            member.rank = "Mitarbeiter"
                        if(member.rank == "Manager")
                            member.rank = "Finanzmanager"
                        mp.trigger('laptop_company_downrank', member.accountID)
                    }
                }
            },
            addMemberToFraction: function () {
                mp.trigger('laptop_company_addMember', this.invitePlayerName)
                this.invitePlayerName = ""
            },
            openManageModal: function(member) {
                this.selectedMemberForManage = member;
                this.showManageModal = true;
            },
            closeManageModal: function() {
                this.showManageModal = false;
                this.selectedMemberForManage = null;
            },
            /** ORGACT 14.12.2026: Mitglied für die Knöpfe Aktivität/Protokoll (Charakter-ID statt Listenindex) */
            staffMember: function(member) {
                return { id: Number(member.characterId) || 0, name: member.name }
            },
            path: function(img){
                return laptopIcon(img)
            }
        },
        mounted: function () {
            this.companyManage = []
            this.companyOverview = []
            mp.trigger("laptop_company_homeActive")
        }
    })
</script>

<style scoped src="../../../style/laptop_mycompany.css"></style>
<style scoped src="../../../style/theme/gen/laptop_mycompany.css"></style>
<style scoped src="../../../style/scrollbar_laptop.css"></style>