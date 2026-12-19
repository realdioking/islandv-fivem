<template>
    <div class="fluid-container">

        <!----------------------------------- DarkNET Navigation Anfang ------------------------------------>
        <div class="dnet_comp_bg">
            <div id="app">
                <div class="dnet_comp_content_home">
                    <div class="dnet_comp_top_bar">
                        <div class="dnet_comp_title"><img class="dnet_comp_logo" v-bind:src="path('darknet.svg')">
                            Dark.NET</div>
                    </div>
                    <div class="dnet_comp_sub_bar">
                        <button @click="makeActive('homeActive')" class="lap_laptop_btn_null_nav dnet_comp_nav_item flex-fill">
                            <i class="fas fa-home dnet_comp_nav_item_i"></i> Übersicht
                        </button>
                        <button @click="makeActive('manageActive')" class="lap_laptop_btn_null_nav dnet_comp_nav_item flex-fill">
                            <i class="fas fa-cog dnet_comp_nav_item_i"></i> Verwaltung
                        </button>
                        <!-- FRAKRECHTE 16.12.2026: Reiter „Rangrechte“ (nur Leitung; Server prüft) -->
                        <button v-if="darknetManage.canRankRights" @click="openRankRights()" class="lap_laptop_btn_null_nav dnet_comp_nav_item flex-fill">
                            <i class="fas fa-user-shield dnet_comp_nav_item_i"></i> Rangrechte
                        </button>
                    </div>

                    <!----------------------------------- DarkNET Navigation Ende ------------------------------------>

                    <!----------------------------------- DarkNET Dashboard Anfang ----------------------------------->
                    <div id="home" v-show="isActiveTab('homeActive')">

                        <div class="d-flex flex-column">

                            <div class="d-flex flex-row">

                                <div class="dnet_comp_db_sideinfo dnet_comp_db_sideinfo_dnet">Status</div>

                                <!-- Bereich Anfang -->
                                <div class="dnet_comp_db_tile">
                                    <!-- 13.12.2026: Mitglieder-Cap (fraction.memberCapBad), 0 = unbegrenzt → nur die Anzahl -->
                                    <div class="dnet_comp_db_value_a">{{ darknetOverview.total }}<template v-if="darknetOverview.memberCap > 0"> / {{ darknetOverview.memberCap }}</template></div>
                                    <div class="dnet_comp_db_info">Mitglieder Insgesamt</div>
                                </div>
                                <!-- Bereich Ende -->

                                <!-- Bereich Anfang -->
                                <div class="dnet_comp_db_tile">
                                    <div class="dnet_comp_db_value_c">{{ darknetOverview.online }}</div>
                                    <div class="dnet_comp_db_info">Mitglieder Online</div>
                                </div>
                                <!-- Bereich Ende -->

                            </div>

                            <div class="dnet_comp_db_tile_titlebar">Alle Mitglieder</div>

                            <div class="dnet_comp_content_max">

                                <div class="d-flex flex-row dnet_comp_db_tile_wrap">

                                    <!-- Bereich Anfang -->
                                    <div class="dnet_comp_db_tile_member" v-for="member in darknetOverview.members"
                                        v-bind:key="member.id">
                                        <div class="dnet_comp_db_value_mem_name">{{ member.name }}</div>
                                        <div class="dnet_comp_db_value_mem_rank">Rang {{ member.rank }}<span v-if="member.rankname"> · {{ member.rankname }}</span></div>
                                        <div class="d-flex flex-row">
                                            <div class="dnet_comp_db_value_mem_number text-left flex-fill">
                                                {{ member.id }}</div>
                                            <div class="dnet_comp_db_value_mem_number text-right flex-fill">
                                                Tel. <phone-link :number="member.phone" />
                                            </div>
                                            <div class="dnet_comp_db_value_mem_duty text-right flex-fill">
                                                <!-- {{ member.online == 1 ? "Online" : "Offline" }} -->
                                            </div>
                                        </div>
									    <div class="dnet_comp_db_value_mem_funkcanal">Funk: {{ member.funkChannel }}</div>
                                    </div>
                                    <!-- Bereich Ende -->

                                </div>
                            </div>
                        </div>
                    </div>

                    <!------------------------------------ DarkNET Dashboard Ende ------------------------------------>

                    <!----------------------------------------- DarkNET Manage Anfang ------------------------------------->

                    <div id="info" v-show="isActiveTab('manageActive')">
                        <div v-if="darknetManage.canInvite" class="dnet_comp_db_tile_titlebar">Einladung</div>
                        <div v-if="darknetManage.canInvite" class="dnet_search">
                            <input class="dnet_search_input" type="chat" name="lspdsearch"
                                v-on:keyup.enter="addMemberToFraction()" v-model="invitePlayerName">
                        </div>

                        <div class="dnet_comp_db_tile_titlebar">Aufstieg & Abstieg</div>

                        <div v-member-rows class="dnet_comp_content_max_manage">

                            <!-- <div class="dnet_search_warning">Sie haben nicht die Berechtigung, um diese Seite
                                aufzurufen!</div>
                            <div class="dnet_search_warning">Der Rang kann nur verändert werden, wenn sich die Person
                                auf der Insel befindet!</div> -->

                            <div class="dnet_emergency_sub member_row" v-for="member in darknetManage.members"
                                v-bind:key="member.id">
                                <!-- ORGACT 14.12.2026: Name col-5 → col-4, Telefon col-3 → col-2 – Platz für die Knöpfe Aktivität/Protokoll -->
                                <div class="dnet_emergency_sub_1 col-4">{{ member.name }}</div>
                                <div class="dnet_emergency_sub_2 col-2">Rang {{ member.rank }}<span v-if="member.rankname"> · {{ member.rankname }}</span></div>
                                <div class="dnet_emergency_sub_3 col-2"><phone-link :number="member.number" /></div>
                                <!-- ORGACT 14.12.2026: „Aktivität“ (eigene immer, Leitung alle) und „Protokoll“ (Leitung) – Server prüft jede Abfrage -->
                                <div class="col-auto">
                                    <MemberStaffButtons :settings="darknetManage" :member="member" @open="$refs.staffRecords.open($event)" />
                                </div>
                                <div v-if="darknetManage.rank >= 10 || darknetManage.canKick || darknetManage.canRank || darknetManage.canFmedic" class="dnet_emergency_sub_4 col-auto">
                                    <button @click="openManageModal(member)" type="submit" class="dnet_emergency_btn_manage">Verwalten</button>
                                </div>
                            </div>

                        </div>
                        <!-- ORGACT 14.12.2026: Fenster Aktivität/Protokoll (Antworten: laptop_activity_setData / laptop_servicelog_setData) -->
                        <StaffRecords ref="staffRecords" mode="activity" scope="gang" />
                    </div>

                    <!-- Modal Verwalten – alle Verwaltungsfunktionen pro Mitglied -->
                    <div v-if="showManageModal" class="dnet_modal_overlay" @click.self="closeManageModal">
                        <div class="dnet_modal_box">
                            <div class="dnet_modal_title">Verwalten – {{ selectedMemberForManage ? selectedMemberForManage.name : '' }}</div>
                            <MemberRights v-if="selectedMemberForManage" ref="memberRights" :accountId="selectedMemberForManage.accountID" />
                            <IslapicAccessButton v-if="selectedMemberForManage" ref="islapicAccess" kind="faction" :accountId="selectedMemberForManage.accountID" />
                            <div class="dnet_modal_buttons">
                                <button v-if="darknetManage.canFmedic" @click="fmedic(selectedMemberForManage)" type="button"
                                    :class="{ 'dnet_emergency_btn_rangup' : selectedMemberForManage && selectedMemberForManage.fmedic, 'dnet_emergency_btn_rangdown' : selectedMemberForManage && !selectedMemberForManage.fmedic }">FMEDIC</button>
                                <button v-if="darknetManage.canRank" @click="uprank(selectedMemberForManage)" type="button" class="dnet_emergency_btn_rangup">Rank +</button>
                                <button v-if="darknetManage.canRank" @click="downrank(selectedMemberForManage)" type="button" class="dnet_emergency_btn_rangdown">Rank -</button>
                                <button v-if="darknetManage.canKick" @click="kick(selectedMemberForManage)" type="button" class="dnet_emergency_btn_rangdown">Kick</button>
                                <button type="button" class="dnet_modal_btn_cancel" @click="closeManageModal()">Schließen</button>
                            </div>
                        </div>
                    </div>

                    <!---------------------------------------- DarkNET Manage Ende ---------------------------------------->

                    <!-- FRAKRECHTE 16.12.2026: Reiter „Rangrechte“ (RankRights.vue, Daten über laptop_rankRights_*) -->
                    <div id="info" v-show="isActiveTab('rankRightsActive')"><RankRights v-if="isActiveTab('rankRightsActive')" ref="rankRights" /></div>
                </div>

            </div>
        </div>
    </div>
</template>

<script>
    import { laptopIcon } from "./laptop-icon.js" // ICONS-v2 15.12.2026: neue Tablet-Symbole (icons/v2/laptop)
    import Windows from "../../windows.js"
    import MemberRights from "./MemberRights.vue"
    import RankRights from "./RankRights.vue"
    import IslapicAccessButton from "./IslapicAccessButton.vue"
    import MemberStaffButtons from "./MemberStaffButtons.vue"
    import StaffRecords from "./StaffRecords.vue"

    export default Windows.register({
        name: 'DARKNET',
        // ORGACT 14.12.2026: `components` stand versehentlich im Beispieldatensatz von darknetOverview.members (data) –
        // MemberRights/IslapicAccessButton waren dadurch in der Darknet-App nicht registriert. Jetzt an der richtigen Stelle.
        components: { MemberRights, RankRights, IslapicAccessButton, MemberStaffButtons, StaffRecords },
        props: {
            data: String
        },
        data() {
            return {
                choice: 'homeActive',
                darknetOverview: {
                    total: 30,
                    online: 1,
                    memberCap: 0,
                    members: [{
                        name: "Thomas Mayer",
                        rank: 12,
                        id: 1,
                        phone: 3328483
                    }, ]
                },
                darknetManage: {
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
                mp.trigger("laptop_darknet_" + val)
            },
            /** FRAKRECHTE 16.12.2026: Reiter „Rangrechte“ – kein laptop_<app>_*-Event; RankRights.vue lädt selbst (laptop_rankRights_open) */
            openRankRights: function () {
                this.choice = 'rankRightsActive';
            },
            isActiveTab: function (val) {
                return this.choice === val;
            },
            setHomeActiveData: function (data) {
                this.darknetOverview = JSON.parse(JSON.stringify(data))
            },
            addMemberToFraction: function () {
                mp.trigger('laptop_darknet_addMember', this.invitePlayerName)
            },
            setMemberManageAction: function (data) {
                this.darknetManage = JSON.parse(JSON.stringify(data))
                // Gesamtprüfung 13.12.2026: offenen Verwalten-Dialog an die neue Liste binden (Rang/Status vom Server); ist das
                // Mitglied nicht mehr in der Liste (z. B. gekündigt), Dialog schließen
                if (this.selectedMemberForManage) {
                    const fresh = (this.darknetManage.members || []).find((m) => m.accountID === this.selectedMemberForManage.accountID)
                    if (fresh) this.selectedMemberForManage = fresh
                    else this.closeManageModal()
                }
            },
            kick(member) {
                if (this.darknetManage.canKick) {
                    if (this.darknetManage.rank > member.rank) {
                        mp.trigger('laptop_darknet_kick', member.accountID)
                    }
                }
            },
            uprank(member) {
                if (this.darknetManage.canRank) {
                    if ((this.darknetManage.rank - member.rank) >= 2) {
                        // Gesamtprüfung 13.12.2026: Rang nicht mehr lokal ändern – der Server sendet die Liste nach der Rangänderung neu
                        mp.trigger('laptop_darknet_uprank', member.accountID)
                    }
                }
            },
            downrank: function (member) {
                if (this.darknetManage.canRank) {
                    if (this.darknetManage.rank > member.rank) {
                        // 12.12.2026: Server senkt nicht unter Rang 1 – lokal ebenso (vorher fälschlich Rang 0 angezeigt)
                        if (member.rank > 1) {
                            // Gesamtprüfung 13.12.2026: Rang nicht mehr lokal ändern – der Server sendet die Liste nach der Rangänderung neu
                            mp.trigger('laptop_darknet_downrank', member.accountID)
                        }
                    }
                }
            },
            fmedic: function(member) {
                if (this.darknetManage.canFmedic && member) { // FRAKRECHTE 16.12.2026: Recht statt Rang 11 (Server prüft)
                    mp.trigger('laptop_darknet_fmedic', member.accountID)
                    member.fmedic = !member.fmedic
                }
            },
            openManageModal: function(member) {
                this.selectedMemberForManage = member;
                this.showManageModal = true;
            },
            closeManageModal: function() {
                this.showManageModal = false;
                this.selectedMemberForManage = null;
            },
            addMemberToFraction: function () {
                mp.trigger('laptop_darknet_addMember', this.invitePlayerName)
                this.invitePlayerName = ""
            },  
            path: function(img){
                return laptopIcon(img)
            }
        },
        mounted: function () {
            this.darknetManage = []
            this.darknetOverview = []
            mp.trigger("laptop_darknet_homeActive")
        }
    })
</script>

<style scoped src="../../../style/laptop_darknet.css"></style>
<style scoped src="../../../style/theme/gen/laptop_darknet.css"></style>
<style scoped src="../../../style/scrollbar_laptop.css"></style>