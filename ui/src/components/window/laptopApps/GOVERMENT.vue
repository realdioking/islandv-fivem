<template>
    <div class="fluid-container">

        <!----------------------------------- GOVERMENT Navigation Anfang ------------------------------------>
        <div class="gov_comp_bg">
            <div id="app">
                <div class="gov_comp_content_home">
                    <div class="gov_comp_top_bar">
                        <div class="gov_comp_title"><img class="gov_comp_logo" v-bind:src="path('goverment.svg')">
                            Government</div>
                    </div>
                    <div class="gov_comp_sub_bar">
                        <button @click="makeActive('homeActive')" class="lap_laptop_btn_null_nav gov_comp_nav_item flex-fill">
                            <i class="fas fa-home gov_comp_nav_item_i"></i> Übersicht
                        </button>
                        <button v-if="hasTabPermission('servicesActive')" @click="makeActive('servicesActive')" class="lap_laptop_btn_null_nav gov_comp_nav_item flex-fill">
                            <i class="fas fa-first-aid gov_comp_nav_item_i"></i> Notrufe
                        </button>
                        <!-- TABLETAPPS 15.12.2026: Reiter „Akte“, „Streifen“ und „Einsatz“ sind eigene Tablet-Apps (AKTEAPP, STREIFENAPP, EINSATZAPP) -->
                        <button v-if="hasTabPermission('vehicleActive')" @click="makeActive('vehicleActive')" class="lap_laptop_btn_null_nav gov_comp_nav_item flex-fill">
                            <i class="fas fa-car gov_comp_nav_item_i"></i> Kennzeichen
                        </button>
                        <button v-if="hasTabPermission('notification')" @click="makeActive('notification')" class="lap_laptop_btn_null_nav gov_comp_nav_item flex-fill">
                            <i class="fas fa-cog gov_comp_nav_item_i"></i> Rundmeldungen
                        </button>
                        <button v-if="hasTabPermission('prisonActive')" @click="makeActive('prisonActive')" class="lap_laptop_btn_null_nav gov_comp_nav_item flex-fill">
                            <i class="fas fa-stopwatch gov_comp_nav_item_i"></i> Häftlinge
                        </button>
                        <button v-if="hasTabPermission('warrantsActive')" @click="makeActive('warrantsActive')" class="lap_laptop_btn_null_nav gov_comp_nav_item flex-fill">
                            <i class="fas fa-gavel gov_comp_nav_item_i"></i> Haftbefehle
                        </button>
                        <!-- LAPSTAFF 14.12.2026: Reiter „Dienstzeiten“ entfernt – jetzt Knopf „Dienstzeiten“ je Mitglied im Reiter „Verwaltung“ -->
                        <button v-if="hasTabPermission('manageActive')" @click="makeActive('manageActive')" class="lap_laptop_btn_null_nav gov_comp_nav_item flex-fill">
                            <i class="fas fa-cog gov_comp_nav_item_i"></i> Verwaltung
                        </button>
                    </div>

                    <!----------------------------------- GOVERMENT Navigation Ende ------------------------------------>

                    <!----------------------------------- GOVERMENT Dashboard Anfang ----------------------------------->
                    <div id="home" v-show="isActiveTab('homeActive')">

                        <div class="d-flex flex-column">

                            <div class="d-flex flex-row">

                                <div class="gov_comp_db_sideinfo gov_comp_db_sideinfo_gov">Status</div>

                                <!-- Bereich Anfang -->
                                <div class="gov_comp_db_tile">
                                    <div class="gov_comp_db_value_a">
                                        {{ (GOVERMENTOverview.offduty + GOVERMENTOverview.duty) }}</div>
                                    <div class="gov_comp_db_info">Mitglieder Insgesamt</div>
                                </div>
                                <!-- Bereich Ende -->

                                <!-- Bereich Anfang -->
                                <div class="gov_comp_db_tile">
                                    <div class="gov_comp_db_value_c">{{ GOVERMENTOverview.duty }}</div>
                                    <div class="gov_comp_db_info">Mitglieder im Dienst</div>
                                </div>
                                <!-- Bereich Ende -->

                                <!-- Bereich Anfang -->
                                <div class="gov_comp_db_tile">
                                    <div class="gov_comp_db_value_o">{{ GOVERMENTOverview.offduty }}</div>
                                    <div class="gov_comp_db_info">Mitglieder außer Dienst</div>
                                </div>
                                <!-- Bereich Ende -->

								<!-- Bereich Anfang -->
								<div class="gov_comp_db_tile">
									<div class="gov_comp_db_info">Leitstelle:</div>
									<div class="gov_comp_db_value_l">
										{{ GOVERMENTOverview.leitstelle ? GOVERMENTOverview.leitstelle : 'Leitstelle nicht besetzt' }}
									</div>
								</div>
								<!-- Bereich Ende -->

								<!-- Bereich Anfang DEFCON (DEFCON per Laptop 14.12.2026: Berechtigte – SAPD/FIB/Regierung/Army ab defcon.laptopMinRank – sehen die
								     Auswahl 1–5 mit Bestätigungsdialog; Prüfung serverseitig in fraction/defcon.ts; Kachelgröße wie bisher, Muster lspd_patrol_tile) -->
								<div class="gov_comp_db_tile" :class="{ lspd_patrol_tile: GOVERMENTOverview.canSetDefcon }">
									<div class="gov_comp_db_info">DEFCON:</div>
									<div v-if="GOVERMENTOverview.canSetDefcon" class="lspd_defcon_row">
										<button v-for="lvl in defconLevels" :key="lvl" type="button" class="lspd_defcon_btn"
											:class="{ lspd_defcon_btn_active: lvl === defconCurrent(GOVERMENTOverview) }" :disabled="lvl === defconCurrent(GOVERMENTOverview)"
											:title="lvl === defconCurrent(GOVERMENTOverview) ? 'Aktuelle Stufe' : 'DEFCON ' + lvl + ' ausrufen'" @click="askDefcon(lvl)">{{ lvl }}</button>
									</div>
									<div v-else class="gov_comp_db_value_l">
										{{ GOVERMENTOverview.defconLevel != null ? GOVERMENTOverview.defconLevel : 3 }}
									</div>
								</div>
								<!-- Modal DEFCON-Bestätigung (DEFCON per Laptop 14.12.2026): erst „Ausrufen“ sendet laptop_defcon_set -->
								<div v-if="defconConfirm" class="gov_modal_overlay" @click.self="cancelDefcon">
									<div class="gov_modal_suspend">
										<div class="gov_modal_title">DEFCON ausrufen</div>
										<div class="lspd_defcon_confirm_text">{{ defconConfirmText(defconConfirm) }}</div>
										<div class="gov_modal_buttons">
											<button type="button" class="lspd_defcon_confirm_btn" @click="confirmDefcon">DEFCON {{ defconConfirm }} ausrufen</button>
											<button type="button" class="gov_modal_btn_cancel" @click="cancelDefcon">Abbrechen</button>
										</div>
									</div>
								</div>
								<!-- Bereich Ende -->

                            </div>

                            <div class="gov_comp_db_tile_titlebar">Alle Mitglieder</div>

                            <div class="gov_comp_content_max">

                                <div class="d-flex flex-row gov_comp_db_tile_wrap">

                                    <!-- Bereich Anfang -->
                                    <div class="gov_comp_db_tile_member" v-for="member in GOVERMENTOverview.officers"
                                        v-bind:key="member.id">
                                        <div class="gov_comp_db_value_mem_name">{{ member.name }}</div>
                                        <div class="gov_comp_db_value_mem_rank">Rang {{ member.rank }}<span v-if="member.rankname"> · {{ member.rankname }}</span></div>
                                        <div v-if="member.rankname" class="gov_comp_db_value_mem_rankname">{{ member.rankname }}</div>
                                        <div class="d-flex flex-row">
                                            <div class="gov_comp_db_value_mem_number text-left flex-fill">
                                                DN: {{ member.id }}</div>
                                            <div class="gov_comp_db_value_mem_phonenumber text-center flex-fill">
                                                Tel. <phone-link :number="member.phone" />
                                            </div>
                                            <div class="gov_comp_db_value_mem_duty text-right flex-fill"
                                                :style="{ color: member.duty ? '#006617' : '#66000a' }">
                                                {{ member.duty ? "Im Dienst" : "Nicht im Dienst" }}
                                            </div>
                                        </div>
                                        <div class="gov_comp_db_value_mem_funkcanal">Funk: {{ member.funkChannel }}</div>
                                    </div>
                                    <!-- Bereich Ende -->

                                </div>
                            </div>
                        </div>
                    </div>

                    <!------------------------------------ GOVERMENT Dashboard Ende ------------------------------------>

                    <!------------------------------------ GOVERMENT Notrufe Anfang ------------------------------------>

                    <div id="info" v-show="isActiveTab('servicesActive')">
						<div class="gov_comp_db_tile_titlebar">Notrufe</div>
						<div class="gov_comp_content_max_services">
							<div class="gov_emergency_sub" v-for="call in govEmergency" v-bind:key="call.id">
								<div class="gov_emergency_sub_1 col-2">{{ call.name }}</div>
								<div class="gov_emergency_sub_2 col-6">{{ call.text }}</div>
								<div class="gov_emergency_sub_3 col-2">{{ call.phone }}<button v-if="callable(call)" @click="callEmergency(call)" type="button" class="gov_emergency_btn_green gov_emergency_btn_call" title="Anrufer direkt anrufen"><i class="fas fa-phone"></i></button></div>
								<div class="gov_emergency_sub_4 col-1"><button @click="setWayPoint(call)"
										type="submit" class="gov_emergency_btn_green">Route</button></div>
								<div class="gov_emergency_sub_5 col-1" v-if="call.acceptedBy">{{ call.acceptedBy }}</div>
								<div class="gov_emergency_sub_5 col-1" v-if="!call.acceptedBy"><button @click="acceptRequest(call)"
										type="submit" class="gov_emergency_btn_green">Annehmen</button></div>
								<div class="gov_emergency_sub_6 col-1" v-if="call.acceptedBy"><button @click="removeRequest(call)"
										type="submit" class="gov_emergency_btn_red">Beenden</button></div>
							</div>
						</div>
					</div>

                    <!------------------------------------ GOVERMENT Notrufe Ende -------------------------------------->


                    <!-- Haftbefehle (13.12.2026, server/laptop/warrants.ts) -->
                    <div v-if="hasTabPermission('warrantsActive')" v-show="isActiveTab('warrantsActive')">
                        <WARRANTS :active="isActiveTab('warrantsActive')" ref="warrantsComponent" />
                    </div>

                    <!------------------------------------ GOVERMENT Notification Anfang ------------------------------------->
                    <div id="info" v-show="isActiveTab('notification')">
                        <RUNDMELDUNG
                            :fractionId="6"
                            :eventPrefix="'GOVERMENT'"
                            :activeTab="choice"
                            @send-notification="sendNotification"
                            @announce-zone="announceZone"
                            @cancel-zone="cancelZone"
                            @get-zones="getZones"
                            ref="rundmeldungComponent"
                        />
                    </div>

                    <!----------------------------------------- GOVERMENT Notification Ende --------------------------------------->

                    <!------------------------------------ GOVERMENT Prison Anfang ------------------------------------>

                    <div id="info" v-show="isActiveTab('prisonActive')">
                        <div class="gov_comp_db_tile_titlebar">Häftlinge</div>
                        <div class="gov_comp_content_max_services">

                            <div class="gov_emergency_sub" v-for="prison in GOVERMENTPrison" v-bind:key="prison.id">
                                <div class="gov_emergency_sub_1 col-6 text-left">{{ prison.name }}</div>
                                <div class="gov_emergency_sub_2 col-6 text-right">{{ prison.time }} HE verbleibend</div>
                            </div>
                        </div>
                    </div>

                    <!------------------------------------ GOVERMENT Prison Ende -------------------------------------->


                    <!----------------------------------------- GOVERMENT KFZ Anfang ------------------------------------->
                    <KENNZEICHEN
                        :fractionId="6"
                        :eventPrefix="'GOVERMENT'"
                        :activeTab="choice"
                        @search-vehicle="searchVehicle"
                        ref="kennzeichenComponent"
                    />
                    <!---------------------------------------- GOVERMENT KFZ Ende ---------------------------------------->

                    <!----------------------------------------- GOVERMENT Manage Anfang ------------------------------------->

                    <!-- Modal Verwalten – alle Verwaltungsfunktionen pro Mitglied (Aufbau wie SAPD) -->
                    <div v-if="showManageModal" class="gov_modal_overlay" @click.self="closeManageModal">
                        <div class="gov_modal_suspend">
                            <div class="gov_modal_title">Verwalten – {{ selectedMemberForManage ? selectedMemberForManage.name : '' }}</div>
                            <MemberRights v-if="selectedMemberForManage && GOVERMENTManage.rank >= 10" ref="memberRights" :accountId="selectedMemberForManage.accountID" />
                            <MemberServiceNumber v-if="selectedMemberForManage && GOVERMENTManage.rank >= 10" ref="serviceNumber" :accountId="selectedMemberForManage.accountID" />
                            <IslapicAccessButton v-if="selectedMemberForManage" ref="islapicAccess" kind="faction" :accountId="selectedMemberForManage.accountID" />
                            <div class="gov_modal_buttons">
                                <button v-if="userFractionID === 6 && GOVERMENTManage.unitManage" @click="gtf(selectedMemberForManage)" type="button"
                                    :class="{ 'gov_emergency_btn_rangup' : selectedMemberForManage && selectedMemberForManage.gtf, 'gov_emergency_btn_rangdown' : selectedMemberForManage && !selectedMemberForManage.gtf }">SecSer</button>
                                <button v-if="(userFractionID === 3 && userFracRank >= userSuspendMinRank) && selectedMemberForManage && selectedMemberForManage.id !== GOVERMENTManage.currentCharacterId" @click="openSuspendModal(selectedMemberForManage)" type="button" class="gov_emergency_btn_suspend">Suspendieren</button>
                                <button v-if="userFractionID === 6 && GOVERMENTManage.rank >= 10" @click="uprank(selectedMemberForManage)" type="button" class="gov_emergency_btn_rangup">Rank +</button>
                                <button v-if="userFractionID === 6 && GOVERMENTManage.rank >= 10" @click="downrank(selectedMemberForManage)" type="button" class="gov_emergency_btn_rangdown">Rank -</button>
                                <button v-if="userFractionID === 6 && GOVERMENTManage.rank >= 10" @click="kick(selectedMemberForManage)" type="button" class="gov_emergency_btn_rangdown">Kick</button>
                                <button type="button" class="gov_modal_btn_cancel" @click="closeManageModal()">Schließen</button>
                            </div>
                        </div>
                    </div>
                    <!-- LAPSTAFF 14.12.2026: Fenster „Dienstzeiten“/„Protokoll“ (StaffRecords.vue, enthält DUTYTIME.vue und SERVICELOG.vue) -->
                    <StaffRecords ref="staffRecords" />
                    <div id="info" v-show="isActiveTab('manageActive')">
                        <div v-if="userFractionID === 6" class="gov_comp_db_tile_titlebar">Einladung</div>
                        <div v-if="userFractionID === 6" class="gov_search">
                            <input class="gov_search_input" type="chat" name="lspdsearch"
                                v-on:keyup.enter="addMemberToFraction()" v-model="invitePlayerName">
                        </div>

                        <div class="gov_comp_db_tile_titlebar">Aufstieg & Abstieg</div>

                        <div class="gov_comp_content_max_manage">

                            <div class="gov_emergency_sub" v-for="member in GOVERMENTManage.members"
                                v-bind:key="member.id">
                                <div class="gov_emergency_sub_1 col-4">{{ member.name }} <span v-if="member.suspend" class="gov_suspend_badge" :title="suspendTitle(member)">{{ suspendBadge(member) }}</span></div>
                                <div class="gov_emergency_sub_2 col-2">Rang {{ member.rank }}<span v-if="member.rankname"> · {{ member.rankname }}</span></div>
                                <div class="gov_emergency_sub_3 col-3"><phone-link :number="member.number" /></div>
                                <!-- LAPSTAFF 14.12.2026: Dienstzeiten (eigene immer, andere ab Rang 10) und Protokoll (ab Rang 10) – Server prüft -->
                                <div class="col-auto px-1"><MemberStaffButtons :settings="GOVERMENTManage" :member="member" @open="$refs.staffRecords.open($event)" /></div>
                                <div v-if="canManage" class="gov_emergency_sub_4 col-auto">
                                    <button @click="openManageModal(member)" type="submit" class="gov_emergency_btn_manage">Verwalten</button>
                                </div>
                            </div>

                        </div>
                    </div>

                    <!-- Modal Suspendierung (FIB ab fib.suspendMinRank) – Formular SuspendDialog.vue, Wünsche Runde 7 (13.12.2026) -->
                    <div v-if="showSuspendModal" class="gov_modal_overlay" @click.self="closeSuspendModal">
                        <div class="gov_modal_suspend">
                            <div class="gov_modal_title">Suspendierung – {{ selectedMemberForSuspend ? selectedMemberForSuspend.name : '' }}</div>
                            <SuspendDialog :member="selectedMemberForSuspend" :refresh-fraction-id="6" @close="closeSuspendModal" />
                        </div>
                    </div>

                    <!---------------------------------------- GOVERMENT Manage Ende ---------------------------------------->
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
    import { DEFCON_LEVELS, defconConfirmText, defconCurrent, withDefconLevel } from "./defcon-format.js" // DEFCON per Laptop 14.12.2026
    import MemberRights from "./MemberRights.vue"
    import MemberServiceNumber from "./MemberServiceNumber.vue"
    import IslapicAccessButton from "./IslapicAccessButton.vue"
    import KENNZEICHEN from "./KENNZEICHEN.vue"
    import RUNDMELDUNG from "./RUNDMELDUNG.vue"
    import StaffRecords from "./StaffRecords.vue"
    import MemberStaffButtons from "./MemberStaffButtons.vue"
    import WARRANTS from "./WARRANTS.vue"
    import { hasTabPermission, LAPTOP_TYPES, TABS } from "../../../../../src/shared/laptop-permissions.js"

    export default Windows.register({
        name: 'GOVERMENT',
        components: {
            StaffRecords,
            MemberStaffButtons,
            SuspendDialog,
            MemberRights,
            MemberServiceNumber,
            IslapicAccessButton,
            KENNZEICHEN,
            RUNDMELDUNG,
            WARRANTS
        },
        props: {
            data: String
        },
        data() {
            return {
                defconLevels: DEFCON_LEVELS, // DEFCON per Laptop 14.12.2026: Knöpfe der DEFCON-Kachel
                defconConfirm: 0, // Stufe im Bestätigungsdialog (0 = geschlossen)
                showManageModal: false,
                selectedMemberForManage: null,
                choice: 'homeActive',
                userFractionID: null, // Wird vom Backend gesetzt
                userFracRank: 0, // Wird vom Backend gesetzt
                userFmedic: false, // Wird vom Backend gesetzt
                userSuspendMinRank: 10, // fib.suspendMinRank vom Server (13.12.2026)
                userFibOverviewMinRank: 10, // fib.stateOverviewMinRank vom Server (STAATSUEBERSICHT 15.12.2026)
                GOVERMENTOverview: { duty: 0, offduty: 0, leitstelle: "", officers: [] },
                GOVERMENTManage: { rank: 0, members: [] },
                invitePlayerName: "",
                GOVERMENTPrison: [],
                govEmergency: [],
                showSuspendModal: false,
                selectedMemberForSuspend: null,
            }
        },
        computed: {
            /** „Verwalten“ sichtbar, wenn mindestens eine Aktion im Fenster erlaubt ist (wie bisher je Knopf) */
            canManage() {
                const m = this.GOVERMENTManage;
                return m.rank >= 10 || (this.userFractionID === 6 && !!m.secrservchief) || (this.userFractionID === 3 && this.userFracRank >= this.userSuspendMinRank);
            },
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
                    // Wenn es die eigene Fraction ist (GOVERMENT), erlauben wir alle Tabs
                    if (this.userFractionID === 6) {
                        return true;
                    }
                    return hasTabPermission(LAPTOP_TYPES.GOVERMENT, this.userFractionID, tabName, this.userFracRank, this.userFmedic, this.userSuspendMinRank, this.userFibOverviewMinRank);
                };
            }
        },
        methods: {
        	defconConfirmText, // DEFCON per Laptop 14.12.2026 (defcon-format.js)
        	defconCurrent,
        	// Knopf 1–5: Bestätigungsdialog öffnen (aktuelle Stufe ist gesperrt)
        	askDefcon: function (level) {
        	    if (level !== this.defconCurrent(this.GOVERMENTOverview)) this.defconConfirm = level
        	},
        	cancelDefcon: function () {
        	    this.defconConfirm = 0
        	},
        	// Bestätigt: Server prüft Fraktion, Rang (defcon.laptopMinRank), Suspendierung und Stufe; Durchsage an alle Spieler
        	confirmDefcon: function () {
        	    const level = this.defconConfirm
        	    this.defconConfirm = 0
        	    if (level) mp.trigger('laptop_defcon_set', level, 'GOVERMENT') // UI-Layoutprüfung 15.12.2026: App-Kennung – Server erlaubt nur die eigene Fraktions-App
        	},
        	// laptop_defcon_update: neue Stufe nach Laptop, /defcon oder Uhrzeit-Automatik
        	setDefconLevel: function (level) {
        	    this.GOVERMENTOverview = withDefconLevel(this.GOVERMENTOverview, level)
        	},
        	// Notruf mit mitgesendeter Nummer: Anrufer direkt über das eigene Handy anrufen (12.12.2026)
        	callable(call) { return /^\d+$/.test(String(call.phone || '')) },
        	callEmergency(call) { if (this.callable(call)) this.$callPhone(call.phone) },
            isBrowserMode: function() {
                return typeof mp === "undefined" || (typeof window !== "undefined" && !window.mp);
            },
            makeActive: function (val) {
                if (!this.hasTabPermission(val)) return;
                this.choice = val;
                if (this.isBrowserMode()) return; // TABLETAPPS 15.12.2026: Akte-Vorschau liegt jetzt in AKTEAPP.vue/AKTE.vue
                mp.trigger("laptop_GOVERMENT_" + val);
                if (val === 'notification') {
                    mp.trigger('laptop_GOVERMENT_getZones');
                }
            },
            setUserFractionID: function(fractionID, fracRank = 0, fmedic = false, suspendMinRank = 10, fibOverviewMinRank = 10) {
                this.userFractionID = fractionID;
                this.userFracRank = fracRank || 0;
                this.userFmedic = fmedic || false; this.userSuspendMinRank = Number(suspendMinRank) || 10; this.userFibOverviewMinRank = Number(fibOverviewMinRank) || 10;
            },
            isActiveTab: function (val) {
                return this.choice === val;
            },
            setHomeActiveData: function (data) {
                this.GOVERMENTOverview = JSON.parse(JSON.stringify(data))
            },
			setServiceActive: function (data) {
				this.govEmergency = JSON.parse(JSON.stringify(data))
			},
			setWayPoint: function (pos) {
				mp.trigger('laptop_navigate', pos.x, pos.y)
			},
			acceptRequest: function (pos) {
				mp.trigger('laptop_GOVERMENT_acceptRequest', pos.id)
				// Liste wird vom Server aktualisiert
			},
			removeRequest: function (pos) {
				for (var i = 0; i < this.govEmergency.length; i++) {
					if (this.govEmergency[i].id == pos.id) {
						this.govEmergency.splice(i, 1)
						break
					}
				}
				mp.trigger('laptop_GOVERMENT_removeRequest', pos.id, pos.name)
			},
            addMemberToFraction: function () {
                mp.trigger('laptop_GOVERMENT_addMember', this.invitePlayerName)
            },
            setMemberManageAction: function (data) {
                this.GOVERMENTManage = JSON.parse(JSON.stringify(data))
                // Gesamtprüfung 13.12.2026: offenen Verwalten-Dialog an die neue Liste binden (Rang/Status vom Server); ist das
                // Mitglied nicht mehr in der Liste (z. B. gekündigt), Dialog schließen
                if (this.selectedMemberForManage) {
                    const fresh = (this.GOVERMENTManage.members || []).find((m) => m.accountID === this.selectedMemberForManage.accountID)
                    if (fresh) this.selectedMemberForManage = fresh
                    else this.closeManageModal()
                }
            },
            kick(member) {
                if (this.GOVERMENTManage.rank >= 10) {
                    if (this.GOVERMENTManage.rank > member.rank) {
                        mp.trigger('laptop_GOVERMENT_kick', member.accountID)
                    }
                }
            },
            gtf: function (member) {
                if (this.GOVERMENTManage.unitManage) { // 13.12.2026: Leitung/Chief/Commander (Server entscheidet)
                    mp.trigger('laptop_GOVERMENT_gtf', member.accountID)
                    member.gtf = !member.gtf
                }
            },
            uprank(member) {
                if (this.GOVERMENTManage.rank >= 10) {
                    if ((this.GOVERMENTManage.rank - member.rank) >= 2) {
                        // Gesamtprüfung 13.12.2026: Rang nicht mehr lokal ändern – der Server sendet die Liste nach der Rangänderung neu
                        mp.trigger('laptop_GOVERMENT_uprank', member.accountID)
                    }
                }
            },
            downrank: function (member) {
                if (this.GOVERMENTManage.rank >= 10) {
                    if (this.GOVERMENTManage.rank > member.rank) {
                        if (member.rank > 1) { // 13.12.2026: Server senkt nicht unter Rang 1
                            // Gesamtprüfung 13.12.2026: Rang nicht mehr lokal ändern – der Server sendet die Liste nach der Rangänderung neu
                            mp.trigger('laptop_GOVERMENT_downrank', member.accountID)
                        }
                    }
                }
            },
            addMemberToFraction: function () {
                mp.trigger('laptop_GOVERMENT_addMember', this.invitePlayerName)
                this.invitePlayerName = ""
            },
            searchVehicle: function(searchString) {
                mp.trigger('laptop_GOVERMENT_requestVehicleData', searchString)
            },
            setVehicleData: function (data) {
                // Update KENNZEICHEN component
                if (this.$refs.kennzeichenComponent) {
                    this.$refs.kennzeichenComponent.setVehicleData(data)
                }
            },
            sendNotification: function(text) {
                mp.trigger('laptop_GOVERMENT_sendNotification', text);
            },
            announceZone: function(location, radius) {
                mp.trigger('laptop_GOVERMENT_announceZone', location, radius);
            },
            cancelZone: function(zoneId) {
                mp.trigger('laptop_GOVERMENT_cancelZone', zoneId || 0);
            },
            getZones: function() {
                mp.trigger('laptop_GOVERMENT_getZones');
            },
            setZones: function(data) {
                if (this.$refs.rundmeldungComponent) {
                    this.$refs.rundmeldungComponent.setZones(data);
                }
            },
            // BUG-80: AKTE.vue liefert (id, house, belong, note) bzw. (id, paragraph_id, reason_id) – vollständig weitergeben wie FIB.vue
            sendMessage: function(type){
                mp.trigger('laptop_GOVERMENT_sendMessage', type)
            },
            setPrisonActive: function (data) {
                this.GOVERMENTPrison = JSON.parse(JSON.stringify(data))
            },
            path: function (img) {
                return laptopIcon(img)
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
                var list = (this.GOVERMENTManage && this.GOVERMENTManage.members) || [];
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
            // Browser: Testdaten für Übersicht, Notrufe, Häftlinge, Akte
            if (typeof mp === "undefined" || (typeof window !== "undefined" && !window.mp)) {
                this.GOVERMENTOverview = {
                    duty: 2,
                    offduty: 1,
                    leitstelle: "Test-Leitstelle (Browser)",
                    officers: [
                        { name: "Max Mustermann", rank: 5, id: 1, phone: "123456", duty: 1, funkChannel: "Gov-1" },
                        { name: "Erika Musterfrau", rank: 3, id: 2, phone: "654321", duty: 0, funkChannel: "Gov-2" }
                    ]
                };
                this.govEmergency = [
                    { id: 1, name: "Test Anrufer", text: "Notruf zum Testen (Browser)", phone: "111", acceptedBy: null }
                ];
                this.GOVERMENTPrison = [
                    { id: 1, name: "Test Häftling", time: "50" }
                ];
                this.GOVERMENTManage = { rank: 10, members: [] };
                return;
            }
            this.GOVERMENTManage = { rank: 0, members: [] };
            this.GOVERMENTOverview = { duty: 0, offduty: 0, leitstelle: "", officers: [] };
            this.GOVERMENTPrison = [];
            this.govEmergency = [];
            // Event-Listener für Fraction-ID, Rank und fmedic (RageMP)
            if (typeof mp !== 'undefined' && mp.events) {
                mp.events.add('laptop_setUserFractionID', (fractionID, fracRank = 0, fmedic = false, suspendMinRank = 10, fibOverviewMinRank = 10) => {
                    const fid = fractionID === -1 ? null : fractionID;
                    this.setUserFractionID(fid, fracRank, fmedic, suspendMinRank, fibOverviewMinRank);
                });
                mp.events.add('laptop_GOVERMENT_setServiceActive', (data) => {
                    this.setServiceActive(data);
                });
            }

            // Fraction-ID vom Backend holen (NACH Listener-Registration, sonst Race Condition)
            mp.trigger('laptop_getUserFractionID')
            mp.trigger("laptop_GOVERMENT_homeActive")
        }
    })
</script>

<style scoped src="../../../style/laptop_gov.css"></style>
<style scoped src="../../../style/theme/gen/laptop_gov.css"></style>
<style scoped src="../../../style/laptop_lspd.css"></style>
<style scoped src="../../../style/theme/gen/laptop_lspd.css"></style>
<style scoped src="../../../style/scrollbar_laptop.css"></style>
