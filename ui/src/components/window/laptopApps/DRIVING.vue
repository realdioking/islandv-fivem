<template>
    <div class="fluid-container">
        <!----------------------------------- Fahrschule Navigation Anfang ------------------------------------>
        <div class="fs_comp_bg">
            <div id="app">
                <div class="fs_comp_content_home">
                    <div class="fs_comp_top_bar">
                        <div class="fs_comp_title"><img class="fs_comp_logo" :src="path('dmv.svg')"> Department of Motor Vehicles
                        </div>
                    </div>
                    <div class="fs_comp_sub_bar">
                        <button @click="makeActive('homeActive')" class="lap_laptop_btn_null_nav fs_comp_nav_item flex-fill">
                            <i class="fas fa-home fs_comp_nav_item_i"></i> Übersicht
                        </button>
                        <button v-if="hasTabPermission('serviceActive')" @click="makeActive('serviceActive')" class="lap_laptop_btn_null_nav fs_comp_nav_item flex-fill">
                            <i class="fas fa-users fs_comp_nav_item_i"></i> Anfragen
                        </button>
                        <button v-if="hasTabPermission('givelicActive')" @click="makeActive('givelicActive')" class="lap_laptop_btn_null_nav fs_comp_nav_item flex-fill">
                            <i class="fas fa-id-card fs_comp_nav_item_i"></i> Lizenzvergabe
                        </button>
                        <button v-if="hasTabPermission('notification')" @click="makeActive('notification')" class="lap_laptop_btn_null_nav fs_comp_nav_item flex-fill">
                            <i class="fas fa-cog fs_comp_nav_item_i"></i> Rundmeldungen
                        </button>
                        <!-- TABLETAPPS 15.12.2026: Reiter „Streifen“ ist die eigene Tablet-App „Streifen“ (STREIFENAPP) -->
                        <!-- LAPSTAFF 14.12.2026: Reiter „Dienstzeiten“ entfernt – jetzt Knopf „Dienstzeiten“ je Mitglied im Reiter „Verwaltung“ -->
                        <button v-if="hasTabPermission('manageActive')" @click="makeActive('manageActive')" class="lap_laptop_btn_null_nav fs_comp_nav_item flex-fill">
                            <i class="fas fa-cog fs_comp_nav_item_i"></i> Verwaltung
                        </button>
                        <!-- FRAKRECHTE 16.12.2026: Reiter „Rangrechte“ (nur Leitung; Server prüft) -->
                        <button v-if="drivingManage.canRankRights" @click="openRankRights()" class="lap_laptop_btn_null_nav fs_comp_nav_item flex-fill">
                            <i class="fas fa-user-shield fs_comp_nav_item_i"></i> Rangrechte
                        </button>
                    </div>

                    <!----------------------------------- Fahrschule Navigation Ende ------------------------------------>

                    <!----------------------------------- Fahrschule Dashboard Anfang ----------------------------------->
                    <div id="home" v-show="isActiveTab('homeActive')">

                        <div class="d-flex flex-column">

                            <div class="d-flex flex-row">

                                <div class="fs_comp_db_sideinfo fs_comp_db_sideinfo_fs">Status</div>

                                <!-- Bereich Anfang -->
                                <div class="fs_comp_db_tile">
                                    <div class="fs_comp_db_value_a">{{ (parseInt(drivingOverview.duty) + parseInt(drivingOverview.offduty)) }}</div>
                                    <div class="fs_comp_db_info">Mitarbeiter Insgesamt</div>
                                </div>
                                <!-- Bereich Ende -->

                                <!-- Bereich Anfang -->
                                <div class="fs_comp_db_tile">
                                    <div class="fs_comp_db_value_c">{{ drivingOverview.duty }}</div>
                                    <div class="fs_comp_db_info">Mitarbeiter im Dienst</div>
                                </div>
                                <!-- Bereich Ende -->

                                <!-- Bereich Anfang -->
                                <div class="fs_comp_db_tile">
                                    <div class="fs_comp_db_value_o">{{ drivingOverview.offduty }}</div>
                                    <div class="fs_comp_db_info">Mitarbeiter außer Dienst</div>
                                </div>
                                <!-- Bereich Ende -->

								<!-- Bereich Anfang -->
								<div class="fs_comp_db_tile">
									<div class="fs_comp_db_info">Leitstelle:</div>
									<div class="fs_comp_db_value_l">
										{{ drivingOverview.leitstelle ? drivingOverview.leitstelle : 'Leitstelle nicht besetzt' }}
									</div>
								</div>
								<!-- Bereich Ende -->

								<!-- STREIFENDEFCON 16.12.2026: Kacheln DEFCON und Army-Streifendienst entfernt – beides in der Streifen-App (Übersicht) -->

                            </div>

                            <div class="fs_comp_db_tile_titlebar">Alle Mitarbeiter</div>

                            <div class="fs_comp_content_max">

                                <div class="d-flex flex-row fs_comp_db_tile_wrap">

                                    <!-- Bereich Anfang -->
                                    <div class="fs_comp_db_tile_member" v-for="officer in drivingOverview.officers" v-bind:key="officer.id">
										<div class="fs_comp_db_value_mem_name">{{ officer.name }}</div>
										<div class="fs_comp_db_value_mem_rank">Rang {{ officer.rank }}<span v-if="officer.rankname"> · {{ officer.rankname }}</span></div>
										<div class="d-flex flex-row">
											<div class="fs_comp_db_value_mem_number text-left flex-fill">
												DN: {{ officer.id }}</div>
											<div class="fs_comp_db_value_mem_phonenumber text-right flex-fill">
												Tel. <phone-link :number="officer.phone" />
											</div>
											<div 
                                                class="fs_comp_db_value_mem_duty text-right flex-fill"
                                                :style="{ color: officer.duty == 1 ? '#006617' : '#66000a' }"
                                                >
                                                {{ officer.duty == 1 ? "Im Dienst" : "Nicht im Dienst" }}
                                            </div>
										</div>
									    <div class="fs_comp_db_value_mem_funkcanal">Funk: {{ officer.funkChannel }}</div>
									</div>
                                    <!-- Bereich Ende -->

                                </div>
                            </div>
                        </div>
                    </div>

                    <!------------------------------------ Fahrschule Dashboard Ende ------------------------------------>

                    <!------------------------------------ Fahrschule Anfragen Anfang ------------------------------------>

                    <div id="info" v-show="isActiveTab('serviceActive')">
                        <div class="lspd_comp_db_tile_titlebar">Anfragen</div>
                        <div class="lspd_comp_content_max_services">

                            <div class="lspd_emergency_sub" v-for="service in drivingServices" v-bind:key="service.id">
                                <div class="lspd_emergency_sub_1 col-2">{{service.name}}</div>
                                <div class="lspd_emergency_sub_2 col-6">{{service.text}}</div>
                                <div class="lspd_emergency_sub_3 col-2"><phone-link :number="service.phone" /></div>
								<div class="lspd_emergency_sub_4 col-1"><button @click="setWayPoint(service)"
										type="submit" class="lspd_emergency_btn_green">Route</button></div>
                                <div class="lspd_emergency_sub_5 col-1" v-if="service.acceptedBy">{{service.acceptedBy}}</div>
                                <div class="lspd_emergency_sub_5 col-1" v-if="!service.acceptedBy"><button @click="acceptRequest(service)"
                                        type="submit" class="lspd_emergency_btn_green">Annehmen</button></div>
                                <div class="lspd_emergency_sub_6 col-1" v-if="service.acceptedBy"><button type="submit" @click="removeRequest(service)"
                                        class="lspd_emergency_btn_red">Beenden</button></div>
                            </div>

                        </div>
                    </div>

                    <!------------------------------------ Fahrschule Anfragen Ende -------------------------------------->

                    <!----------------------------------------- Fahrschule Manage Anfang ------------------------------------->

                    <!-- DMVLIZENZ 15.12.2026: Flex-Spalte mit fester Höhe, nur die Lizenzliste scrollt (Jagdschein war abgeschnitten) -->
                    <div id="info" class="fs_givelic_view" v-show="isActiveTab('givelicActive')">
                        <div class="fs_comp_db_tile_titlebar">Lizenzvergabe</div>
                        <div class="fs_search">
                            <input class="fs_search_input" type="chat" name="lspdsearch" v-model="giveLicenseTo">
                        </div>

                        <div class="fs_comp_db_tile_titlebar">Ergebnisse</div>

                        <div class="fs_comp_content_max_manage">

                            <div v-if="warning == 1" class="fs_search_warning">Person konnte nicht gefunden werden!
                            </div>
                            <div v-if="warning == 2" class="fs_search_warning">Eine Lizenz kann nur alle 15 Minuten
                                ausgestellt werden!</div> 


                            <div class="fs_emergency_sub">
                                <div class="fs_emergency_sub_1 col-10">Führerschein PKW</div>
                                <div class="fs_emergency_sub_4 col-auto"><button type="submit" @click="giveLicense(1)"
                                        class="fs_emergency_btn_green">Ausstellen</button></div>
                            </div>
                            <div class="fs_emergency_sub">
                                <div class="fs_emergency_sub_1 col-10">Führerschein LKW</div>
                                <div class="fs_emergency_sub_4 col-auto"><button type="submit" @click="giveLicense(2)"
                                        class="fs_emergency_btn_green">Ausstellen</button></div>
                            </div>
                            <div class="fs_emergency_sub">
                                <div class="fs_emergency_sub_1 col-10">Führerschein Motorrad</div>
                                <div class="fs_emergency_sub_4 col-auto"><button type="submit" @click="giveLicense(3)"
                                        class="fs_emergency_btn_green">Ausstellen</button></div>
                            </div>

                            <div class="fs_emergency_sub">
                                <div class="fs_emergency_sub_1 col-10">Bootsschein</div>
                                <div class="fs_emergency_sub_4 col-auto"><button type="submit" @click="giveLicense(4)"
                                        class="fs_emergency_btn_green">Ausstellen</button></div>
                            </div>

                            <div class="fs_emergency_sub">
                                <div class="fs_emergency_sub_1 col-10">Flugschein A</div>
                                <div class="fs_emergency_sub_4 col-auto"><button type="submit" @click="giveLicense(5)"
                                        class="fs_emergency_btn_green">Ausstellen</button></div>
                            </div>

                            <div class="fs_emergency_sub">
                                <div class="fs_emergency_sub_1 col-10">Flugschein B</div>
                                <div class="fs_emergency_sub_4 col-auto"><button type="submit" @click="giveLicense(6)"
                                        class="fs_emergency_btn_green">Ausstellen</button></div>
                            </div>

                            <div class="fs_emergency_sub">
                                <div class="fs_emergency_sub_1 col-10">Personenbeförderungsschein</div>
                                <div class="fs_emergency_sub_4 col-auto"><button type="submit" @click="giveLicense(7)"
                                        class="fs_emergency_btn_green">Ausstellen</button></div>
                            </div>

                            <!-- 13.12.2026 Jagdschein (V052, Lizenz-ID 8 in laptop/driving.ts) -->
                            <div class="fs_emergency_sub">
                                <div class="fs_emergency_sub_1 col-10">Jagdschein</div>
                                <div class="fs_emergency_sub_4 col-auto"><button type="submit" @click="giveLicense(8)"
                                        class="fs_emergency_btn_green">Ausstellen</button></div>
                            </div>

                        </div>
                    </div>

                    <!---------------------------------------- Fahrschule Lizenzvergabe Ende ---------------------------------------->

                    <!----------------------------------------- Fahrschule Manage Anfang ------------------------------------->

                    <!-- LAPSTAFF 14.12.2026: Fenster „Dienstzeiten“/„Protokoll“ (StaffRecords.vue, enthält DUTYTIME.vue und SERVICELOG.vue) -->
                    <StaffRecords ref="staffRecords" />
                    <div id="info" v-show="isActiveTab('manageActive')">
                        <div v-if="userFractionID === 4 && drivingManage.canInvite" class="fs_comp_db_tile_titlebar">Einladung</div>
                        <div v-if="userFractionID === 4 && drivingManage.canInvite" class="fs_search">
                            <input class="fs_search_input" type="chat" name="lspdsearch" v-on:keyup.enter="addMemberToFraction()" v-model="addMemberName">
                        </div>

                        <div class="fs_comp_db_tile_titlebar">Befördern & Degradieren</div>

                        <div v-member-rows class="fs_comp_content_max_manage">

                            <div class="fs_emergency_sub member_row" v-for="member in drivingManage.members"
                                v-bind:key="member.id">
                                <div class="fs_emergency_sub_1 col-5">{{ member.name }} <span v-if="member.suspend" class="lspd_suspend_badge" :title="suspendTitle(member)">{{ suspendBadge(member) }}</span></div>
                                <div class="fs_emergency_sub_2 col-2">Rang {{ member.rank }}<span v-if="member.rankname"> · {{ member.rankname }}</span></div>
                                <div class="fs_emergency_sub_3 col-3"><phone-link :number="member.number" /></div>
                                <!-- LAPSTAFF 14.12.2026: Dienstzeiten (eigene immer, andere ab Rang 10) und Protokoll (ab Rang 10) – Server prüft -->
                                <div class="col-auto px-1"><MemberStaffButtons :settings="drivingManage" :member="member" @open="$refs.staffRecords.open($event)" /></div>
                                <div v-if="(userFractionID === 4 && (drivingManage.rank >= 10 || drivingManage.canKick || drivingManage.canRank)) || (userFractionID === 3 && userFracRank >= userSuspendMinRank)" class="fs_emergency_sub_4 col-auto">
                                    <button @click="openManageModal(member)" type="submit" class="fs_emergency_btn_manage">Verwalten</button>
                                </div>
                            </div>

                        </div>
                    </div>

                    <!-- Modal Verwalten – alle Verwaltungsfunktionen pro Mitglied -->
                    <div v-if="showManageModal" class="lspd_modal_overlay" @click.self="closeManageModal">
                        <div class="lspd_modal_suspend">
                            <div class="lspd_modal_title">Verwalten – {{ selectedMemberForManage ? selectedMemberForManage.name : '' }}</div>
                            <MemberRights v-if="selectedMemberForManage" ref="memberRights" :accountId="selectedMemberForManage.accountID" />
                            <MemberServiceNumber v-if="selectedMemberForManage" ref="serviceNumber" :accountId="selectedMemberForManage.accountID" />
                            <IslapicAccessButton v-if="selectedMemberForManage" ref="islapicAccess" kind="faction" :accountId="selectedMemberForManage.accountID" />
                            <div class="lspd_modal_buttons">
                                <button v-if="(userFractionID === 3 && userFracRank >= userSuspendMinRank) && selectedMemberForManage && selectedMemberForManage.id !== drivingManage.currentCharacterId" @click="openSuspendModal(selectedMemberForManage)" type="button" class="lspd_emergency_btn_suspend">Suspendieren</button>
                                <button v-if="userFractionID === 4 && drivingManage.canRank" @click="uprank(selectedMemberForManage)" type="button" class="fs_emergency_btn_rangup">Rank +</button>
                                <button v-if="userFractionID === 4 && drivingManage.canRank" @click="downrank(selectedMemberForManage)" type="button" class="fs_emergency_btn_rangdown">Rank -</button>
                                <button v-if="userFractionID === 4 && drivingManage.canKick" @click="kick(selectedMemberForManage)" type="button" class="fs_emergency_btn_rangdown">Kick</button>
                                <button type="button" class="lspd_modal_btn_cancel" @click="closeManageModal()">Schließen</button>
                            </div>
                        </div>
                    </div>

                    <!-- Modal Suspendierung (FIB ab fib.suspendMinRank) – Formular SuspendDialog.vue, Wünsche Runde 7 (13.12.2026) -->
                    <div v-if="showSuspendModal" class="lspd_modal_overlay" @click.self="closeSuspendModal">
                        <div class="lspd_modal_suspend">
                            <div class="lspd_modal_title">Suspendierung – {{ selectedMemberForSuspend ? selectedMemberForSuspend.name : '' }}</div>
                            <SuspendDialog :member="selectedMemberForSuspend" :refresh-fraction-id="4" @close="closeSuspendModal" />
                        </div>
                    </div>

                    <!---------------------------------------- Fahrschule Manage Ende ---------------------------------------->

                    <!-- FRAKRECHTE 16.12.2026: Reiter „Rangrechte“ (RankRights.vue, Daten über laptop_rankRights_*) -->
                    <div id="info" v-show="isActiveTab('rankRightsActive')"><RankRights v-if="isActiveTab('rankRightsActive')" ref="rankRights" /></div>

                    <!------------------------------------ DRIVING Rundmeldung Anfang ------------------------------------->
                    <div id="info" v-if="hasTabPermission('notification')" v-show="isActiveTab('notification')">
                        <RUNDMELDUNG
                            :fractionId="4"
                            :eventPrefix="'driving'"
                            :activeTab="choice"
                            @send-notification="sendNotification"
                            @announce-zone="announceZone"
                            @cancel-zone="cancelZone"
                            @get-zones="getZones"
                            ref="rundmeldungComponent"
                        />
                    </div>
                    <!----------------------------------------- DRIVING Rundmeldung Ende --------------------------------------->


                </div>

            </div>
        </div>
    </div>
</template>

<script>
    import { laptopIcon } from "./laptop-icon.js" // ICONS-v2 15.12.2026: neue Tablet-Symbole (icons/v2/laptop)
    import { suspendBadge, suspendTitle } from "./suspension-format.js"
    import SuspendDialog from "./SuspendDialog.vue"
    import Windows from "../../windows.js"
    import MemberRights from "./MemberRights.vue"
    import RankRights from "./RankRights.vue"
    import MemberServiceNumber from "./MemberServiceNumber.vue"
    import IslapicAccessButton from "./IslapicAccessButton.vue"
    import RUNDMELDUNG from "./RUNDMELDUNG.vue"
    import StaffRecords from "./StaffRecords.vue"
    import MemberStaffButtons from "./MemberStaffButtons.vue"
    import { hasTabPermission, LAPTOP_TYPES, TABS } from "../../../../../src/shared/laptop-permissions.js"

    export default Windows.register({
        name: 'DRIVING',
        components: {
            StaffRecords,
            MemberStaffButtons,
            SuspendDialog,
            MemberRights,
            RankRights,
            MemberServiceNumber,
            IslapicAccessButton,
            RUNDMELDUNG
        },
        props: {
            data: String
        },
        data() {
            return {
                choice: 'homeActive',
                userFractionID: null, // Wird vom Backend gesetzt
                userFracRank: 0, // Wird vom Backend gesetzt
                userFmedic: false, // Wird vom Backend gesetzt
                userSuspendMinRank: 10, // fib.suspendMinRank vom Server (13.12.2026)
                userFibOverviewMinRank: 10, // fib.stateOverviewMinRank vom Server (STAATSUEBERSICHT 15.12.2026)
                warning: 0,
                drivingOverview: {
                    duty: 3,
                    offduty: 2,
                    officers: [
                        { name: "Thomas Mayer", rank: 12, id: 1, phone: 3328483, duty: true }, 
                    ]
                },
                drivingServices: [
                    { id: 1, name: "Thomas Mayer", text: "Ich würde gern einen PKW Fürhrerschein machen", number: 3333333}
                ],
                drivingManage: {
                    rank: 12,
                    members:[
                        { id: 1, name: "Thomas Mayer", rank: 3, number: 3333333}
                    ]
                },
                giveLicenseTo: "",
                addMemberName: "",
                showSuspendModal: false,
                selectedMemberForSuspend: null,
                showManageModal: false,
                selectedMemberForManage: null,
            }
        },
        computed: {
            hasTabPermission() {
                return (tabName) => {
                    // Übersicht ist immer sichtbar
                    if (tabName === 'homeActive') {
                        return true;
                    }
                    // Browser-Modus: Wenn mp.trigger nicht verfügbar ist, alle Tabs erlauben
                    if (typeof mp === 'undefined' || typeof mp.trigger !== 'function') {
                        return true;
                    }
                    // Wenn noch keine Fraction-ID vorhanden ist, nur Übersicht erlauben
                    if (this.userFractionID === null || this.userFractionID === undefined) {
                        return false;
                    }
                    // Wenn es die eigene Fraction ist (DRIVING), erlauben wir alle Tabs
                    if (this.userFractionID === 4) {
                        return true;
                    }
                    return hasTabPermission(LAPTOP_TYPES.DRIVING, this.userFractionID, tabName, this.userFracRank, this.userFmedic, this.userSuspendMinRank, this.userFibOverviewMinRank);
                };
            }
        },
        methods: {
            makeActive: function(val) {
                // Prüfe Berechtigung bevor Tab geöffnet wird
                if (!this.hasTabPermission(val)) {
                    return;
                }
                this.choice = val;
                mp.trigger("laptop_driving_" + val)
            },
            setUserFractionID: function(fractionID, fracRank = 0, fmedic = false, suspendMinRank = 10, fibOverviewMinRank = 10) {
                this.userFractionID = fractionID;
                this.userFracRank = fracRank || 0;
                this.userFmedic = fmedic || false; this.userSuspendMinRank = Number(suspendMinRank) || 10; this.userFibOverviewMinRank = Number(fibOverviewMinRank) || 10;
            },
            /** FRAKRECHTE 16.12.2026: Reiter „Rangrechte“ – kein laptop_<app>_*-Event; RankRights.vue lädt selbst (laptop_rankRights_open) */
            openRankRights: function () {
                this.choice = 'rankRightsActive';
            },
            isActiveTab: function(val) {
                return this.choice === val;
            },  
			setWayPoint: function (pos) {
				mp.trigger('laptop_navigate', pos.x, pos.y)
			},
            acceptRequest: function (pos) {
				mp.trigger('laptop_driving_acceptRequest', pos.id)
				// Liste wird vom Server aktualisiert
			},
            removeRequest: function (pos) {
				for (var i = 0; i < this.drivingServices.length; i++) {
					if (this.drivingServices[i].id == pos.id) {
						this.drivingServices.splice(i, 1)
						break
					}
				}
                mp.trigger('laptop_lsmv_removeRequest', pos.id, pos.name)
            },
            path: function(img){
                return laptopIcon(img)
            },
            setHomeActiveData: function(data){
                this.drivingOverview = JSON.parse(JSON.stringify(data))
            },
            setManageActive: function(data){
                this.drivingManage = JSON.parse(JSON.stringify(data))
                // Gesamtprüfung 13.12.2026: offenen Verwalten-Dialog an die neue Liste binden (Rang/Status vom Server); ist das
                // Mitglied nicht mehr in der Liste (z. B. gekündigt), Dialog schließen
                if (this.selectedMemberForManage) {
                    const fresh = (this.drivingManage.members || []).find((m) => m.accountID === this.selectedMemberForManage.accountID)
                    if (fresh) this.selectedMemberForManage = fresh
                    else this.closeManageModal()
                }
            },
            setServices: function(data){
                this.drivingServices = JSON.parse(JSON.stringify(data))
            },
            giveLicense: function(id){
                mp.trigger("laptop_driving_givelicense", this.giveLicenseTo, id)
                this.giveLicenseTo = ""
            },
			kick(member) {
				if (this.drivingManage.canKick) {
					if (this.drivingManage.rank > member.rank) {
						mp.trigger('laptop_driving_kick', member.accountID)
					}
				}
			},
			uprank(member) {
				if (this.drivingManage.canRank) {
					if ((this.drivingManage.rank - member.rank) >= 2) {
						// Gesamtprüfung 13.12.2026: Rang nicht mehr lokal ändern – der Server sendet die Liste nach der Rangänderung neu
						mp.trigger('laptop_driving_uprank', member.accountID)
					}
				}
			},
			downrank: function (member) {
				if (this.drivingManage.canRank) {
					if (this.drivingManage.rank > member.rank) {
						// 12.12.2026: Server senkt nicht unter Rang 1 – lokal ebenso (vorher fälschlich Rang 0 angezeigt)
						if (member.rank > 1){
							// Gesamtprüfung 13.12.2026: Rang nicht mehr lokal ändern – der Server sendet die Liste nach der Rangänderung neu
							mp.trigger('laptop_driving_downrank', member.accountID)
						}
					}
				}
			},
			addMemberToFraction: function () {
                mp.trigger('laptop_driving_addMember', this.addMemberName)
                this.addMemberName = ""
            },
            sendNotification: function(text) {
                mp.trigger('laptop_driving_sendNotification', text);
            },
            announceZone: function(location, radius) {
                // DRIVING kann keine Sperrzonen erstellen
            },
            cancelZone: function(zoneId) {
                // DRIVING kann keine Sperrzonen aufheben
            },
            getZones: function() {
                // DRIVING kann keine Sperrzonen abrufen
            },
            openManageModal: function(member) {
                this.selectedMemberForManage = member;
                this.showManageModal = true;
            },
            closeManageModal: function() {
                this.showManageModal = false;
                this.selectedMemberForManage = null;
            },
            // Wünsche Runde 7 (13.12.2026): Suspendieren/Aufheben im Verwalten-Dialog (SuspendDialog.vue); aktueller Stand
            // (Ende, Aussteller, Grund) aus der zuletzt geladenen Verwaltungsliste – der Server sendet sie nach jeder Änderung neu.
            openSuspendModal: function(member) {
                if (!member) return;
                var list = (this.drivingManage && this.drivingManage.members) || [];
                this.selectedMemberForSuspend = list.find(function(m) { return m.id === member.id; }) || member;
                this.showSuspendModal = true;
            },
            closeSuspendModal: function() {
                this.showSuspendModal = false;
                this.selectedMemberForSuspend = null;
            },
            suspendBadge: suspendBadge,
            suspendTitle: suspendTitle
        },
        mounted: function () {
            this.drivingServices = []
            this.drivingManage = []
            this.drivingOverview = []
            // Event-Listener für Fraction-ID, Rank und fmedic (RageMP)
            if (typeof mp !== 'undefined' && mp.events) {
                mp.events.add('laptop_setUserFractionID', (fractionID, fracRank = 0, fmedic = false, suspendMinRank = 10, fibOverviewMinRank = 10) => {
                    const fid = fractionID === -1 ? null : fractionID;
                    this.setUserFractionID(fid, fracRank, fmedic, suspendMinRank, fibOverviewMinRank);
                });
            }

            // Fraction-ID vom Backend holen (NACH Listener-Registration, sonst Race Condition)
            mp.trigger('laptop_getUserFractionID')
            mp.trigger("laptop_driving_homeActive")
        }
    })
</script>

<style scoped src="../../../style/laptop_fahrschule.css"></style>
<style scoped src="../../../style/theme/gen/laptop_fahrschule.css"></style>
<style scoped src="../../../style/laptop_lspd.css"></style>
<style scoped src="../../../style/theme/gen/laptop_lspd.css"></style>
<style scoped src="../../../style/scrollbar_laptop.css"></style>