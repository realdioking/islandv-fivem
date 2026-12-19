<template>
    <div class="fluid-container">

        <!----------------------------------- LSMD Navigation Anfang ------------------------------------>
        <div class="lsmd_comp_bg">
            <div id="app">
                <div class="lsmd_comp_content_home">
                    <div class="lsmd_comp_top_bar">
                        <div class="lsmd_comp_title"><img class="lsmd_comp_logo" v-bind:src="path('lsmc.svg')">
                            San Andreas Medical Department</div>
                    </div>
                    <div class="lsmd_comp_sub_bar">
                        <button @click="makeActive('homeActive')" class="lap_laptop_btn_null_nav lsmd_comp_nav_item flex-fill">
                            <i class="fas fa-home lsmd_comp_nav_item_i"></i> Übersicht
                        </button>
                        <button v-if="hasTabPermission('servicesActive')" @click="makeActive('servicesActive')" class="lap_laptop_btn_null_nav lsmd_comp_nav_item flex-fill">
                            <i class="fas fa-first-aid lsmd_comp_nav_item_i"></i> Notrufe
                        </button>
                        <button v-if="hasTabPermission('ehkActive')" @click="makeActive('ehkActive')" class="lap_laptop_btn_null_nav lsmd_comp_nav_item flex-fill">
                            <i class="fas fa-heartbeat lsmd_comp_nav_item_i"></i> Erste Hilfe Kurs
                        </button>
                        <button v-if="hasTabPermission('notification')" @click="makeActive('notification')" class="lap_laptop_btn_null_nav lsmd_comp_nav_item flex-fill">
                            <i class="fas fa-cog lsmd_comp_nav_item_i"></i> Rundmeldungen
                        </button>
                        <!-- TABLETAPPS 15.12.2026: Reiter „Streifen“ ist die eigene Tablet-App „Streifen“ (STREIFENAPP) -->
                        <!-- LAPSTAFF 14.12.2026: Reiter „Dienstzeiten“ entfernt – jetzt Knopf „Dienstzeiten“ je Mitglied im Reiter „Verwaltung“ -->
                        <button v-if="hasTabPermission('manageActive')" @click="makeActive('manageActive')" class="lap_laptop_btn_null_nav lsmd_comp_nav_item flex-fill">
                            <i class="fas fa-cog lsmd_comp_nav_item_i"></i> Verwaltung
                        </button>
                        <!-- FRAKRECHTE 16.12.2026: Reiter „Rangrechte“ (nur Leitung; Server prüft) -->
                        <button v-if="lsmcManage.canRankRights" @click="openRankRights()" class="lap_laptop_btn_null_nav lsmd_comp_nav_item flex-fill">
                            <i class="fas fa-user-shield lsmd_comp_nav_item_i"></i> Rangrechte
                        </button>
                    </div>

                    <!----------------------------------- LSMD Navigation Ende ------------------------------------>

                    <!----------------------------------- LSMD Dashboard Anfang ----------------------------------->
                    <div id="home" v-show="isActiveTab('homeActive')">

                        <div class="d-flex flex-column" v-if="lsmcOverview != []">

							<div class="d-flex flex-row">

								<div class="lsmd_comp_db_sideinfo lsmd_comp_db_sideinfo_lsmd">Status</div>

								<!-- Bereich Anfang -->
								<div class="lsmd_comp_db_tile">
									<div class="lsmd_comp_db_value_a">
										{{ (parseInt(lsmcOverview.duty) + parseInt(lsmcOverview.offduty)) }}</div>
									<div class="lsmd_comp_db_info">Beamte Insgesamt</div>
								</div>
								<!-- Bereich Ende -->

								<!-- Bereich Anfang -->
								<div class="lsmd_comp_db_tile">
									<div class="lsmd_comp_db_value_c">{{ lsmcOverview.duty }}</div>
									<div class="lsmd_comp_db_info">Beamte im Dienst</div>
								</div>
								<!-- Bereich Ende -->

								<!-- Bereich Anfang -->
								<div class="lsmd_comp_db_tile">
									<div class="lsmd_comp_db_value_o">{{ lsmcOverview.offduty }}</div>
									<div class="lsmd_comp_db_info">Beamte außer Dienst</div>
								</div>
								<!-- Bereich Ende -->

								<!-- Bereich Anfang -->
								<div class="lsmd_comp_db_tile">
									<div class="lsmd_comp_db_info">Leitstelle:</div>
									<div class="lsmd_comp_db_value_l">
										{{ lsmcOverview.leitstelle ? lsmcOverview.leitstelle : 'Leitstelle nicht besetzt' }}
									</div>
								</div>
								<!-- Bereich Ende -->

								<!-- STREIFENDEFCON 16.12.2026: Kacheln DEFCON und Army-Streifendienst entfernt – beides in der Streifen-App (Übersicht) -->

							</div>

							<div class="lsmd_comp_db_tile_titlebar">Alle Beamte</div>

							<div class="lsmd_comp_content_max">

								<div class="d-flex flex-row lsmd_comp_db_tile_wrap">

									<!-- Bereich Anfang -->
									<div class="lsmd_comp_db_tile_member" v-for="officer in lsmcOverview.officers"
										v-bind:key="officer.id">
										<div class="lsmd_comp_db_value_mem_name">{{ officer.name }}</div>
										<div class="lsmd_comp_db_value_mem_rank">Rang {{ officer.rank }}<span v-if="officer.rankname"> · {{ officer.rankname }}</span></div>
										<div class="d-flex flex-row">
											<div class="lsmd_comp_db_value_mem_number text-left flex-fill">
												DN: {{ officer.id }}</div>
											<div class="lsmd_comp_db_value_mem_phonenumber text-right flex-fill">
												Tel. <phone-link :number="officer.phone" />
											</div><div 
                                                class="lsmd_comp_db_value_mem_duty text-right flex-fill"
                                                :style="{ color: officer.duty == 1 ? '#006617' : '#66000a' }"
                                                >
                                                {{ officer.duty == 1 ? "Im Dienst" : "Nicht im Dienst" }}
                                                </div>
										</div>
									    <div class="lsmd_comp_db_value_mem_funkcanal">Funk: {{ officer.funkChannel }}</div>
									</div>
									<!-- Bereich Ende -->
								</div>
							</div>
						</div>
                    </div>

                    <!------------------------------------ LSMD Dashboard Ende ------------------------------------>

                    <!------------------------------------ LSMD Notrufe Anfang ------------------------------------>

                    <div id="info" v-show="isActiveTab('servicesActive')">
						<div class="lspd_comp_db_tile_titlebar">Notrufe</div>
						<div class="lspd_comp_content_max_services">

							<div class="lspd_emergency_sub" v-for="call in lsmcEmergency" v-bind:key="call.id">
								<div class="lspd_emergency_sub_1 col-2">{{ call.name }}</div>
								<div class="lspd_emergency_sub_2 col-6">{{ call.text }}</div>
								<div class="lspd_emergency_sub_3 col-2">{{ call.phone }}<button v-if="callable(call)" @click="callEmergency(call)" type="button" class="lspd_emergency_btn_green lspd_emergency_btn_call" title="Anrufer direkt anrufen"><i class="fas fa-phone"></i></button></div>
								<div class="lspd_emergency_sub_4 col-1"><button @click="setWayPoint(call)"
										type="submit" class="lspd_emergency_btn_green">Route</button></div>
								<div class="lspd_emergency_sub_5 col-1" v-if="call.acceptedBy">{{ call.acceptedBy }}</div>
								<div class="lspd_emergency_sub_5 col-1" v-if="!call.acceptedBy"><button @click="acceptRequest(call)"
										type="submit" class="lspd_emergency_btn_green">Annehmen</button></div>
								<div class="lspd_emergency_sub_6 col-1" v-if="call.acceptedBy"><button @click="removeRequest(call)"
										type="submit" class="lspd_emergency_btn_red">Beenden</button></div>
							</div>
						</div>
					</div>

                    <!------------------------------------ LSMD Notrufe Ende -------------------------------------->


                    <!----------------------------------------- LSMD EHK Anfang ------------------------------------->

                    <div id="info" v-show="isActiveTab('ehkActive')">
                        <div class="lsmd_comp_db_tile_titlebar">Erste Hilfe Kurs</div>
                        <div class="lsmd_search">
                            <input class="lsmd_search_input" type="chat" name="lspdsearch" v-model="ehkPlayerName">
                        </div>

                        <div class="lsmd_comp_db_tile_titlebar">Ergebnisse</div>

                        <div class="lsmd_comp_content_max_manage">

                            <div class="lsmd_search_warning" v-if="ehkNotFound">Person konnte nicht gefunden werden!</div>

                            <div class="lsmd_emergency_sub">
                                <div class="lsmd_emergency_sub_1 col-10">Lizenz für den Erste Hilfe Kurs</div>
                                <div class="lsmd_emergency_sub_4 col-auto"><button type="submit" @click="addEHK()"
                                        class="lsmd_emergency_btn_green">Ausstellen</button></div>
                            </div>

                        </div>
                    </div>

                    <!---------------------------------------- LSMD EHK Ende ---------------------------------------->


                    <!----------------------------------------- LSMD Manage Anfang ------------------------------------->

                    <!-- LAPSTAFF 14.12.2026: Fenster „Dienstzeiten“/„Protokoll“ (StaffRecords.vue, enthält DUTYTIME.vue und SERVICELOG.vue) -->
                    <StaffRecords ref="staffRecords" />
                    <div id="info" v-show="isActiveTab('manageActive')">
                        <div v-if="userFractionID === 1 && lsmcManage.canInvite" class="lsmd_comp_db_tile_titlebar">Einladung</div>
                        <div v-if="userFractionID === 1 && lsmcManage.canInvite" class="lsmd_search">
                            <input class="lsmd_search_input" type="chat" name="lspdsearch" v-on:keyup.enter="addMemberToFraction()" v-model="invitePlayerName">
                        </div>

                        <div class="lsmd_comp_db_tile_titlebar">Befördern & Degradieren</div>

                        <div v-member-rows class="lsmd_comp_content_max_manage">

                            <div class="lsmd_emergency_sub member_row" v-for="member in lsmcManage.members"
								v-bind:key="member.id">
								<div class="lsmd_emergency_sub_1 col-5">{{ member.name }} <span v-if="member.suspend" class="lspd_suspend_badge" :title="suspendTitle(member)">{{ suspendBadge(member) }}</span></div>
								<div class="lsmd_emergency_sub_2 col-2">Rang {{ member.rank }}<span v-if="member.rankname"> · {{ member.rankname }}</span></div>
								<div class="lsmd_emergency_sub_3 col-3"><phone-link :number="member.number" /></div>
								<!-- LAPSTAFF 14.12.2026: Dienstzeiten (eigene immer, andere ab Rang 10) und Protokoll (ab Rang 10) – Server prüft -->
								<div class="col-auto px-1"><MemberStaffButtons :settings="lsmcManage" :member="member" @open="$refs.staffRecords.open($event)" /></div>
								<div v-if="(userFractionID === 1 && (lsmcManage.rank >= 10 || lsmcManage.canKick || lsmcManage.canRank)) || (userFractionID === 3 && userFracRank >= userSuspendMinRank)" class="lsmd_emergency_sub_4 col-auto">
									<button @click="openManageModal(member)" type="submit" class="lsmd_emergency_btn_manage">Verwalten</button>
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
                                <button v-if="(userFractionID === 3 && userFracRank >= userSuspendMinRank) && selectedMemberForManage && selectedMemberForManage.id !== lsmcManage.currentCharacterId" @click="openSuspendModal(selectedMemberForManage)" type="button" class="lspd_emergency_btn_suspend">Suspendieren</button>
                                <button v-if="userFractionID === 1 && lsmcManage.canRank" @click="uprank(selectedMemberForManage)" type="button" class="lsmd_emergency_btn_rangup">Rank +</button>
                                <button v-if="userFractionID === 1 && lsmcManage.canRank" @click="downrank(selectedMemberForManage)" type="button" class="lsmd_emergency_btn_rangdown">Rank -</button>
                                <button v-if="userFractionID === 1 && lsmcManage.canKick" @click="kick(selectedMemberForManage)" type="button" class="lsmd_emergency_btn_rangdown">Kick</button>
                                <button type="button" class="lspd_modal_btn_cancel" @click="closeManageModal()">Schließen</button>
                            </div>
                        </div>
                    </div>

                    <!-- Modal Suspendierung (FIB ab fib.suspendMinRank) – Formular SuspendDialog.vue, Wünsche Runde 7 (13.12.2026) -->
                    <div v-if="showSuspendModal" class="lspd_modal_overlay" @click.self="closeSuspendModal">
                        <div class="lspd_modal_suspend">
                            <div class="lspd_modal_title">Suspendierung – {{ selectedMemberForSuspend ? selectedMemberForSuspend.name : '' }}</div>
                            <SuspendDialog :member="selectedMemberForSuspend" :refresh-fraction-id="1" @close="closeSuspendModal" />
                        </div>
                    </div>

                    <!---------------------------------------- LSMD Manage Ende ---------------------------------------->

                    <!-- FRAKRECHTE 16.12.2026: Reiter „Rangrechte“ (RankRights.vue, Daten über laptop_rankRights_*) -->
                    <div id="info" v-show="isActiveTab('rankRightsActive')"><RankRights v-if="isActiveTab('rankRightsActive')" ref="rankRights" /></div>

                    <!------------------------------------ LSMC Rundmeldung Anfang ------------------------------------->
                    <div id="info" v-if="hasTabPermission('notification')" v-show="isActiveTab('notification')">
                        <RUNDMELDUNG
                            :fractionId="1"
                            :eventPrefix="'lsmc'"
                            :activeTab="choice"
                            @send-notification="sendNotification"
                            @announce-zone="announceZone"
                            @cancel-zone="cancelZone"
                            @get-zones="getZones"
                            ref="rundmeldungComponent"
                        />
                    </div>
                    <!----------------------------------------- LSMC Rundmeldung Ende --------------------------------------->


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
        name: 'LSMC',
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
                lsmcEmergency: [
                    { id: 0, name: "Thomas Ma3yer", text: "xxxx", phone: 3328483, x: 333.38, y: 333.38, z: 333.38 },
                    { id: 1, name: "Thomas Ma3yer", text: "xxxx", phone: 3328483, x: 333.38, y: 333.38, z: 333.38 },
                    { id: 2, name: "Thomas Ma3yer", text: "xxxx", phone: 3328483, x: 333.38, y: 333.38, z: 333.38 },
                    { id: 3, name: "Thomas Ma3yer", text: "xxxx", phone: 3328483, x: 333.38, y: 333.38, z: 333.38 },
                ],
                lsmcOverview: { 
					duty: 1,
					offduty: 2,
					officers: [
						{ name: "Thomas Mayer", rank: 12, id: 1, phone: 3328483, duty: true }, 
					] 
				},
                lsmcManage: {
                    rank: 12,
                    members: [
                        { rank: 1, name: "Thoams Maser"},
                        { rank: 2, name: "Sam Ben"},
                    ]
                },
                invitePlayerName: "",
                ehkPlayerName: "",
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
                    // Wenn es die eigene Fraction ist (LSMC), erlauben wir alle Tabs
                    if (this.userFractionID === 1) {
                        return true;
                    }
                    return hasTabPermission(LAPTOP_TYPES.LSMC, this.userFractionID, tabName, this.userFracRank, this.userFmedic, this.userSuspendMinRank, this.userFibOverviewMinRank);
                };
            }
        },
        methods: {		
        	// Notruf mit mitgesendeter Nummer: Anrufer direkt über das eigene Handy anrufen (12.12.2026)
        	callable(call) { return /^\d+$/.test(String(call.phone || '')) },
        	callEmergency(call) { if (this.callable(call)) this.$callPhone(call.phone) },
            makeActive: function(val) {
                // Prüfe Berechtigung bevor Tab geöffnet wird
                if (!this.hasTabPermission(val)) {
                    return;
                }
                this.choice = val;
                mp.trigger("laptop_lsmc_" + val)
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
            setHomeActiveData: function(data){
                this.lsmcOverview = JSON.parse(JSON.stringify(data))
            },
			setServiceActive: function (data) {
				this.lsmcEmergency = JSON.parse(JSON.stringify(data))
			},
			setWayPoint: function (pos) {
				mp.trigger('laptop_navigate', pos.x, pos.y)
			},
			acceptRequest: function (pos) {
				mp.trigger('laptop_lsmc_acceptRequest', pos.id)
				// Liste wird vom Server aktualisiert
			},
			removeRequest: function (pos) {
				for (var i = 0; i < this.lsmcEmergency.length; i++) {
					if (this.lsmcEmergency[i].id == pos.id) {
						this.lsmcEmergency.splice(i, 1)
						break
					}
				}
				mp.trigger('laptop_lsmc_removeRequest', pos.id, pos.name)
			},
			addMemberToFraction: function () {
				mp.trigger('laptop_lsmc_addMember', this.invitePlayerName)
			},
			setManageActive: function (data) {
				this.lsmcManage = JSON.parse(JSON.stringify(data))
				// Gesamtprüfung 13.12.2026: offenen Verwalten-Dialog an die neue Liste binden (Rang/Status vom Server); ist das
				// Mitglied nicht mehr in der Liste (z. B. gekündigt), Dialog schließen
				if (this.selectedMemberForManage) {
				    const fresh = (this.lsmcManage.members || []).find((m) => m.accountID === this.selectedMemberForManage.accountID)
				    if (fresh) this.selectedMemberForManage = fresh
				    else this.closeManageModal()
				}
			},
			kick(member) {
				if (this.lsmcManage.canKick) { // FRAKRECHTE 16.12.2026: Recht statt Rang 10 (Server prüft)
					if (this.lsmcManage.rank > member.rank) {
						mp.trigger('laptop_lsmc_kick', member.accountID)
					}
				}
			},
			uprank(member) {
				if (this.lsmcManage.canRank) {
					if ((this.lsmcManage.rank - member.rank) >= 2) {
						// Gesamtprüfung 13.12.2026: Rang nicht mehr lokal ändern – der Server sendet die Liste nach der Rangänderung neu
						mp.trigger('laptop_lsmc_uprank', member.accountID)
					}
				}
			},
			downrank: function (member) {
				if (this.lsmcManage.canRank) {
					if (this.lsmcManage.rank > member.rank) {
						// 12.12.2026: Server senkt nicht unter Rang 1 – lokal ebenso (vorher fälschlich Rang 0 angezeigt)
						if (member.rank > 1){
							// Gesamtprüfung 13.12.2026: Rang nicht mehr lokal ändern – der Server sendet die Liste nach der Rangänderung neu
							mp.trigger('laptop_lsmc_downrank', member.accountID)
						}
					}
				}
            },
            addEHK: function (){
                mp.trigger('laptop_lsmc_addEHK', this.ehkPlayerName)
            },
            sendNotification: function(text) {
                mp.trigger('laptop_lsmc_sendNotification', text);
            },
            announceZone: function(location, radius) {
                // LSMC kann keine Sperrzonen erstellen
            },
            cancelZone: function(zoneId) {
                // LSMC kann keine Sperrzonen aufheben
            },
            getZones: function() {
                // LSMC kann keine Sperrzonen abrufen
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
                var list = (this.lsmcManage && this.lsmcManage.members) || [];
                this.selectedMemberForSuspend = list.find(function(m) { return m.id === member.id; }) || member;
                this.showSuspendModal = true;
            },
            closeSuspendModal: function() {
                this.showSuspendModal = false;
                this.selectedMemberForSuspend = null;
            },
            suspendBadge: suspendBadge,
            suspendTitle: suspendTitle,
            path: function(img){
                return laptopIcon(img)
            }
        },
        mounted: function () {
            this.lsmcEmergency = []
            this.lsmcManage = []
            this.lsmcOverview = []
            // Event-Listener für Fraction-ID, Rank und fmedic (RageMP)
            if (typeof mp !== 'undefined' && mp.events) {
                mp.events.add('laptop_setUserFractionID', (fractionID, fracRank = 0, fmedic = false, suspendMinRank = 10, fibOverviewMinRank = 10) => {
                    const fid = fractionID === -1 ? null : fractionID;
                    this.setUserFractionID(fid, fracRank, fmedic, suspendMinRank, fibOverviewMinRank);
                });
            }

            // Fallback: falls der Client die User-Info schon in CEF gecached hat
            try {
                const g = (typeof globalThis !== 'undefined') ? globalThis : (typeof window !== 'undefined' ? window : null);
                if (g && g.__laptopUserInfo) {
                    const info = g.__laptopUserInfo;
                    const fid = (info.fractionID === null || info.fractionID === undefined) ? null : info.fractionID;
                    this.setUserFractionID(fid, info.fracRank || 0, !!info.fmedic);
                }
            } catch (e) {}

            // Fraction-ID vom Backend holen (NACH Listener-Registration, sonst Race Condition)
            mp.trigger('laptop_getUserFractionID')
            mp.trigger("laptop_lsmc_homeActive")
        }
    })
</script>

<style scoped src="../../../style/laptop_lsmd.css"></style>
<style scoped src="../../../style/theme/gen/laptop_lsmd.css"></style>
<style scoped src="../../../style/laptop_lspd.css"></style>
<style scoped src="../../../style/theme/gen/laptop_lspd.css"></style>
<style scoped src="../../../style/scrollbar_laptop.css"></style>