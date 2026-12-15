<template>
	<div class="fluid-container">

		<!----------------------------------- LSPD Navigation Anfang ------------------------------------>
		<div class="lspd_comp_bg">
			<div id="lspdcomp">
				<div class="lspd_comp_content_home">
					<div class="lspd_comp_top_bar">
						<div class="lspd_comp_title"><img class="lspd_comp_logo" v-bind:src="path('lspd.png')"> Los
							Santos Police Department</div>
					</div>
					<div class="lspd_comp_sub_bar">
						<button @click="makeActive('homeActive')" class="lap_laptop_btn_null_nav lspd_comp_nav_item flex-fill">
							<i class="fas fa-home lspd_comp_nav_item_i"></i> Übersicht
						</button>
						<button v-if="hasTabPermission('servicesActive')" @click="makeActive('servicesActive')" class="lap_laptop_btn_null_nav lspd_comp_nav_item flex-fill">
							<i class="fas fa-first-aid lspd_comp_nav_item_i"></i> Notrufe
						</button>
						<button v-if="hasTabPermission('searchActive')" @click="makeActive('searchActive')" class="lap_laptop_btn_null_nav lspd_comp_nav_item flex-fill">
							<i class="fas fa-users lspd_comp_nav_item_i"></i> Akte
						</button>
						<button v-if="hasTabPermission('vehicleActive')" @click="makeActive('vehicleActive')" class="lap_laptop_btn_null_nav lspd_comp_nav_item flex-fill">
							<i class="fas fa-car lspd_comp_nav_item_i"></i> Kennzeichen
						</button>
						<button v-if="hasTabPermission('notification')" @click="makeActive('notification')" class="lap_laptop_btn_null_nav lspd_comp_nav_item flex-fill">
							<i class="fas fa-cog lspd_comp_nav_item_i"></i> Rundmeldungen
						</button>
                        <button v-if="hasTabPermission('prisonActive')" @click="makeActive('prisonActive')"
                            class="lap_laptop_btn_null_nav lspd_comp_nav_item flex-fill">
                            <i class="fas fa-stopwatch lspd_comp_nav_item_i"></i> Häftlinge
                        </button>
						<button v-if="hasTabPermission('streifenActive')" @click="makeActive('streifenActive')" class="lap_laptop_btn_null_nav lspd_comp_nav_item flex-fill">
							<i class="fas fa-car-side lspd_comp_nav_item_i"></i> Streifen
						</button>
						<button v-if="hasTabPermission('einsatzActive')" @click="makeActive('einsatzActive')" class="lap_laptop_btn_null_nav lspd_comp_nav_item flex-fill">
							<i class="fas fa-clipboard-list lspd_comp_nav_item_i"></i> Einsatz
						</button>
						<button v-if="hasTabPermission('warrantsActive')" @click="makeActive('warrantsActive')" class="lap_laptop_btn_null_nav lspd_comp_nav_item flex-fill">
							<i class="fas fa-gavel lspd_comp_nav_item_i"></i> Haftbefehle
						</button>
						<!-- LAPSTAFF 14.12.2026: Reiter „Dienstzeiten“ entfernt – jetzt Knopf „Dienstzeiten“ je Mitglied im Reiter „Verwaltung“ -->
						<button v-if="hasTabPermission('manageActive')" @click="makeActive('manageActive')" class="lap_laptop_btn_null_nav lspd_comp_nav_item flex-fill">
							<i class="fas fa-cog lspd_comp_nav_item_i"></i> Verwaltung
						</button>
					</div>

					<!----------------------------------- LSPD Navigation Ende ------------------------------------>

					<!----------------------------------- LSPD Dashboard Anfang ----------------------------------->
					<div id="home" v-show="isActiveTab('homeActive')">

						<div class="d-flex flex-column" v-if="lspdOverview != []">

							<div class="d-flex flex-row">

								<div class="lspd_comp_db_sideinfo lspd_comp_db_sideinfo_lspd">Status</div>

								<!-- Bereich Anfang -->
								<div class="lspd_comp_db_tile">
									<div class="lspd_comp_db_value_a">
										{{ (parseInt(lspdOverview.duty) + parseInt(lspdOverview.offduty)) }}</div>
									<div class="lspd_comp_db_info">Beamte Insgesamt</div>
								</div>
								<!-- Bereich Ende -->

								<!-- Bereich Anfang -->
								<div class="lspd_comp_db_tile">
									<div class="lspd_comp_db_value_c">{{ lspdOverview.duty }}</div>
									<div class="lspd_comp_db_info">Beamte im Dienst</div>
								</div>
								<!-- Bereich Ende -->

								<!-- Bereich Anfang -->
								<div class="lspd_comp_db_tile">
									<div class="lspd_comp_db_value_o">{{ lspdOverview.offduty }}</div>
									<div class="lspd_comp_db_info">Beamte außer Dienst</div>
								</div>
								<!-- Bereich Ende -->

								<!-- Bereich Anfang -->
								<div class="lspd_comp_db_tile">
									<div class="lspd_comp_db_info">Leitstelle:</div>
									<div class="lspd_comp_db_value_l">
										{{ lspdOverview.leitstelle ? lspdOverview.leitstelle : 'Leitstelle nicht besetzt' }}
									</div>
								</div>
								<!-- Bereich Ende -->

								<!-- Bereich Anfang DEFCON (DEFCON per Laptop 14.12.2026: Berechtigte – SAPD/FIB/Regierung/Army ab defcon.laptopMinRank – sehen die
								     Auswahl 1–5 mit Bestätigungsdialog; Prüfung serverseitig in fraction/defcon.ts; Kachelgröße wie bisher, Muster lspd_patrol_tile) -->
								<div class="lspd_comp_db_tile" :class="{ lspd_patrol_tile: lspdOverview.canSetDefcon }">
									<div class="lspd_comp_db_info">DEFCON:</div>
									<div v-if="lspdOverview.canSetDefcon" class="lspd_defcon_row">
										<button v-for="lvl in defconLevels" :key="lvl" type="button" class="lspd_defcon_btn"
											:class="{ lspd_defcon_btn_active: lvl === defconCurrent(lspdOverview) }" :disabled="lvl === defconCurrent(lspdOverview)"
											:title="lvl === defconCurrent(lspdOverview) ? 'Aktuelle Stufe' : 'DEFCON ' + lvl + ' ausrufen'" @click="askDefcon(lvl)">{{ lvl }}</button>
									</div>
									<div v-else class="lspd_comp_db_value_l">
										{{ lspdOverview.defconLevel != null ? lspdOverview.defconLevel : 3 }}
									</div>
								</div>
								<!-- Modal DEFCON-Bestätigung (DEFCON per Laptop 14.12.2026): erst „Ausrufen“ sendet laptop_defcon_set -->
								<div v-if="defconConfirm" class="lspd_modal_overlay" @click.self="cancelDefcon">
									<div class="lspd_modal_suspend">
										<div class="lspd_modal_title">DEFCON ausrufen</div>
										<div class="lspd_defcon_confirm_text">{{ defconConfirmText(defconConfirm) }}</div>
										<div class="lspd_modal_buttons">
											<button type="button" class="lspd_defcon_confirm_btn" @click="confirmDefcon">DEFCON {{ defconConfirm }} ausrufen</button>
											<button type="button" class="lspd_modal_btn_cancel" @click="cancelDefcon">Abbrechen</button>
										</div>
									</div>
								</div>
								<!-- Bereich Ende -->
								
								<!-- Bereich Anfang Army-Streifendienst (ARMYPAT 14.12.2026; LAPSTAFF 14.12.2026: Kachel wie LEITSTELLE/DEFCON – Inhalt bleibt innerhalb, voller Text als Tooltip) -->
								<div class="lspd_comp_db_tile lspd_patrol_tile" v-if="lspdOverview.patrolClearance" :title="patrolTitle(lspdOverview.patrolClearance)">
									<div class="lspd_comp_db_info">Army-Streifendienst:</div>
									<div class="lspd_patrol_row">
										<span class="lspd_patrol_status" :class="lspdOverview.patrolClearance.active ? 'lspd_patrol_on' : 'lspd_patrol_off'">{{ patrolStatus(lspdOverview.patrolClearance) }}</span>
										<!-- Erteilen/Entziehen ab Rang 8 im Dienst – Prüfung serverseitig (fraction/army-patrol.ts) -->
										<template v-if="lspdOverview.patrolClearance.canManage">
											<button v-if="!lspdOverview.patrolClearance.active" @click="setPatrolClearance(true)" type="button" class="lspd_patrol_btn lspd_patrol_btn_on">Erteilen</button>
											<button v-else-if="!lspdOverview.patrolClearance.locked" @click="setPatrolClearance(false)" type="button" class="lspd_patrol_btn lspd_patrol_btn_off">Entziehen</button>
											<i v-else class="fas fa-lock lspd_patrol_lock" title="Entzug erst ab DEFCON 4"></i>
										</template>
									</div>
									<div class="lspd_patrol_sub">{{ patrolShort(lspdOverview.patrolClearance) }}</div>
								</div>
								<!-- Bereich Ende -->

							</div>

							<div class="lspd_comp_db_tile_titlebar">Alle Beamte</div>

							<div class="lspd_comp_content_max">

								<div class="d-flex flex-row lspd_comp_db_tile_wrap">

									<!-- Bereich Anfang -->
									<div class="lspd_comp_db_tile_member" v-for="officer in lspdOverview.officers"
										v-bind:key="officer.rank">
										<div class="lspd_comp_db_value_mem_name">{{ officer.name }}</div>
										<div class="lspd_comp_db_value_mem_rank">Rang {{ officer.rank }}</div>
										<div class="lspd_comp_db_value_mem_rankname">{{ officer.rankname }}</div>
										<div class="d-flex flex-row">
											<div class="lspd_comp_db_value_mem_number text-left flex-fill">
												DN: {{ officer.id }}</div>
											<div class="lspd_comp_db_value_mem_phonenumber text-center flex-fill">
												Tel. <phone-link :number="officer.phone" />
											</div><div 
											class="lspd_comp_db_value_mem_duty text-right flex-fill"
											:style="{ color: officer.duty == 1 ? '#006617' : '#66000a' }"
											>
											{{ officer.duty == 1 ? "Im Dienst" : "Nicht im Dienst" }}
											</div>
										</div>
										<div class="lspd_comp_db_value_mem_funkcanal">Funk: {{ officer.funkChannel }}</div>
									</div>
									<!-- Bereich Ende -->
								</div>
							</div>
						</div>
					</div>

					<!------------------------------------ LSPD Dashboard Ende ------------------------------------>

					<!------------------------------------ LSPD Notrufe Anfang ------------------------------------>

					<div id="info" v-show="isActiveTab('servicesActive')">
						<div class="lspd_comp_db_tile_titlebar">Notrufe</div>
						<div class="lspd_comp_content_max_services">

							<div class="lspd_emergency_sub" v-for="call in lspdEmergency" v-bind:key="call.id">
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

					<!------------------------------------ LSPD Notrufe Ende -------------------------------------->

					<!------------------------------------ LSPD Akte (zentral AKTE) ------------------------------------->
					<div v-if="hasTabPermission('searchActive') || hasTabPermission('detailActive') || hasTabPermission('createcaseActive')">
						<AKTE
							:fractionId="2"
							:eventPrefix="'lspd'"
							:activeTab="choice"
							@search-player="searchPlayer"
							@make-active-extra-char="makeActiveExtraChar"
							@save-detail="saveDetail"
							@remove-crime="removeCrime"
							@remove-license="removeLicense"
							@issue-license="issueLicense"
							@extend-license-ban="extendLicenseBan"
							@request-paragraph="requestParagraph"
							@give-crimes="givePlayerCrimes"
							ref="akteComponent"
						/>
					</div>
					<!----------------------------------------- LSPD Akte Ende --------------------------------------->

					<!-- Haftbefehle des DOJ (13.12.2026, server/laptop/warrants.ts) -->
					<div v-if="hasTabPermission('warrantsActive')" v-show="isActiveTab('warrantsActive')">
						<WARRANTS :active="isActiveTab('warrantsActive')" ref="warrantsComponent" />
					</div>

					<!------------------------------------ LSPD Rundmeldung Anfang ------------------------------------->
					<div id="info" v-show="isActiveTab('notification')">
						<RUNDMELDUNG
							:fractionId="2"
							:eventPrefix="'lspd'"
							:activeTab="choice"
							@send-notification="sendNotification"
							@announce-zone="announceZone"
							@cancel-zone="cancelZone"
							@get-zones="getZones"
							ref="rundmeldungComponent"
						/>
					</div>

					<!----------------------------------------- LSPD Notification Ende --------------------------------------->

					<!------------------------------------ LSPD Prison Anfang ------------------------------------>

                    <div id="info" v-show="isActiveTab('prisonActive')">
                        <div class="lspd_comp_db_tile_titlebar">Häftlinge</div>
                        <div class="lspd_comp_content_max_services">

                            <div class="lspd_emergency_sub" v-for="prison in lspdPrison" v-bind:key="prison.id">
                                <div class="lspd_emergency_sub_1 col-6 text-left">{{ prison.name }}</div>
                                <div class="lspd_emergency_sub_2 col-6 text-right">{{ prison.time }} HE verbleibend</div>
                            </div>
                        </div>
                    </div>

                    <!------------------------------------ LSPD Prison Ende -------------------------------------->

					<!----------------------------------------- LSPD Streifen Anfang ------------------------------------->
					<div id="info" v-show="isActiveTab('streifenActive')">
						<STREIFEN
							:fractionId="2"
                            :userFractionId="userFractionID"
							:eventPrefix="'lspd'"
							:activeTab="choice"
							:streifen="streifen"
							:selectedStreifen="selectedStreifen"
							:showCreateModal="showCreateModal"
							:showMemberModal="showMemberModal"
							:showEditModal="showEditModal"
							:newStreifenName="newStreifenName"
							:newVehicleId="newVehicleId"
							:memberName="memberName"
							:editStreifenName="editStreifenName"
							:editVehicleId="editVehicleId"
							@select-streifen="selectStreifen"
							@open-create-modal="openCreateModal"
							@open-edit-modal="openEditModal"
							@update-streifen="updateStreifen"
							@create-streifen="createStreifen"
							@add-member="addMember"
							@remove-member="removeMember"
							@orten-streifen="ortenStreifen"
							@anforderung-senden="anforderungSenden"
							@delete-streifen="deleteStreifen"
							@set-status="setStatus"
							@close-create-modal="showCreateModal = false"
							@close-member-modal="showMemberModal = false"
							@close-edit-modal="showEditModal = false"
						/>
					</div>
					<!----------------------------------------- LSPD Streifen Ende --------------------------------------->

					<!----------------------------------------- LSPD Einsatz Anfang ------------------------------------->
					<div id="info" v-show="isActiveTab('einsatzActive')">
						<EINSATZ
							:fractionId="2"
							:eventPrefix="'lspd'"
							:activeTab="choice"
							:einsätze="einsätze"
							:showCreateModal="showEinsatzCreateModal"
							:showEditModal="showEinsatzEditModal"
							@open-create-modal="showEinsatzCreateModal = true"
							@close-create-modal="showEinsatzCreateModal = false"
							@open-edit-modal="showEinsatzEditModal = true"
							@close-edit-modal="showEinsatzEditModal = false"
						/>
					</div>
					<!----------------------------------------- LSPD Einsatz Ende --------------------------------------->

					<!----------------------------------------- LSPD Manage Anfang ------------------------------------->

					<!-- LAPSTAFF 14.12.2026: Fenster „Dienstzeiten“/„Protokoll“ (StaffRecords.vue, enthält DUTYTIME.vue und SERVICELOG.vue) -->
					<StaffRecords ref="staffRecords" />
					<div id="info" v-show="isActiveTab('manageActive')">
						<div v-if="userFractionID === 2" class="lspd_comp_db_tile_titlebar">Einladung</div>
						<div v-if="userFractionID === 2" class="lspd_search">
							<input class="lspd_search_input" type="chat" name="lspdsearch"
								v-on:keyup.enter="addMemberToFraction()" v-model="searchMemberString">
						</div>

						<div class="lspd_comp_db_tile_titlebar">Befördern & Degradieren</div>

						<div class="lspd_comp_content_max_manage">

							<div class="lspd_emergency_sub" v-for="member in lspdMemberSettings.members"
								v-bind:key="member.id">
								<div class="lspd_emergency_sub_1 text-left col-4">{{ member.name }} <span v-if="member.suspend" class="lspd_suspend_badge" :title="suspendTitle(member)">{{ suspendBadge(member) }}</span></div>
								<div class="lspd_emergency_sub_2 text-left col-2">Rang {{ member.rank }}</div>
								<div class="lspd_emergency_sub_3 text-left col-3"><phone-link :number="member.number" /></div>
								<!-- LAPSTAFF 14.12.2026: Dienstzeiten (eigene immer, andere ab Rang 10) und Protokoll (ab Rang 10) – Server prüft -->
								<div class="col-auto px-1"><MemberStaffButtons :settings="lspdMemberSettings" :member="member" @open="$refs.staffRecords.open($event)" /></div>
								<div v-if="(userFractionID === 2 && lspdMemberSettings.rank >= 10) || (userFractionID === 3 && userFracRank >= userSuspendMinRank)" class="lspd_emergency_sub_4 col-auto">
									<button @click="openManageModal(member)" type="submit" class="lspd_emergency_btn_manage">Verwalten</button>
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
								<button v-if="userFractionID === 2 && lspdMemberSettings.unitManage" @click="gtf(selectedMemberForManage)" type="button"
									:class="{ 'lspd_emergency_btn_rangup' : selectedMemberForManage && selectedMemberForManage.gtf, 'lspd_emergency_btn_rangdown' : selectedMemberForManage && !selectedMemberForManage.gtf }">SWAT</button>
								<button v-if="userFractionID === 2 && lspdMemberSettings.rank >= 11" @click="fmedic(selectedMemberForManage)" type="button"
									:class="{ 'lspd_emergency_btn_rangup' : selectedMemberForManage && selectedMemberForManage.fmedic, 'lspd_emergency_btn_rangdown' : selectedMemberForManage && !selectedMemberForManage.fmedic }">FMEDIC</button>
								<button v-if="(userFractionID === 3 && userFracRank >= userSuspendMinRank) && selectedMemberForManage && selectedMemberForManage.id !== lspdMemberSettings.currentCharacterId" @click="openSuspendModal(selectedMemberForManage)" type="button" class="lspd_emergency_btn_suspend">Suspendieren</button>
								<button v-if="userFractionID === 2 && lspdMemberSettings.rank >= 10" @click="uprank(selectedMemberForManage)" type="button" class="lspd_emergency_btn_rangup">Rank +</button>
								<button v-if="userFractionID === 2 && lspdMemberSettings.rank >= 10" @click="downrank(selectedMemberForManage)" type="button" class="lspd_emergency_btn_rangdown">Rank -</button>
								<button v-if="userFractionID === 2 && lspdMemberSettings.rank >= 10" @click="kick(selectedMemberForManage)" type="button" class="lspd_emergency_btn_rangdown">Kick</button>
								<button type="button" class="lspd_modal_btn_cancel" @click="closeManageModal()">Schließen</button>
							</div>
						</div>
					</div>

					<!-- Modal Suspendierung (FIB ab fib.suspendMinRank) – Formular SuspendDialog.vue, Wünsche Runde 7 (13.12.2026) -->
					<div v-if="showSuspendModal" class="lspd_modal_overlay" @click.self="closeSuspendModal">
						<div class="lspd_modal_suspend">
							<div class="lspd_modal_title">Suspendierung – {{ selectedMemberForSuspend ? selectedMemberForSuspend.name : '' }}</div>
							<SuspendDialog :member="selectedMemberForSuspend" :refresh-fraction-id="2" @close="closeSuspendModal" />
						</div>
					</div>

				<!---------------------------------------- LSPD Manage Ende ---------------------------------------->


				<!----------------------------------------- LSPD KFZ Anfang (Zentralisiert) ------------------------------------->
				<div id="info" v-show="isActiveTab('vehicleActive')">
					<KENNZEICHEN
						:fractionId="2"
						:eventPrefix="'lspd'"
						:activeTab="choice"
						@search-vehicle="searchVehicle"
						ref="kennzeichenComponent"
					/>
				</div>
				<!---------------------------------------- LSPD KFZ Ende ---------------------------------------->

			</div>


		</div>
	</div>
	</div>
</template>

<script>
    import { suspendBadge, suspendTitle } from "./suspension-format.js"
    import SuspendDialog from "./SuspendDialog.vue"
    import Windows from "../../windows.js"
    import { DEFCON_LEVELS, defconConfirmText, defconCurrent, withDefconLevel } from "./defcon-format.js" // DEFCON per Laptop 14.12.2026
    import { patrolShort, patrolStatus, patrolTitle } from "./patrol-clearance-format.js" // LAPSTAFF 14.12.2026
    import MemberRights from "./MemberRights.vue"
    import MemberServiceNumber from "./MemberServiceNumber.vue"
    import IslapicAccessButton from "./IslapicAccessButton.vue"
    import STREIFEN from "./STREIFEN.vue"
    import { appStreifen, ownStreifenCount } from "./streifen-partner.js" // ARMYPAT-Ergänzung 15.12.2026: Army-Streifen bei Freigabe
    import EINSATZ from "./EINSATZ.vue"
    import RUNDMELDUNG from "./RUNDMELDUNG.vue"
    import StaffRecords from "./StaffRecords.vue"
    import MemberStaffButtons from "./MemberStaffButtons.vue"
    import KENNZEICHEN from "./KENNZEICHEN.vue"
    import AKTE from "./AKTE.vue"
    import WARRANTS from "./WARRANTS.vue"
    import { hasTabPermission, LAPTOP_TYPES, TABS } from "../../../../../src/shared/laptop-permissions.js"

    export default Windows.register({
		name: 'LSPD',
		props: {
			data: String
		},
		components: {
            StaffRecords,
            MemberStaffButtons,
            SuspendDialog,
            MemberRights,
            MemberServiceNumber,
            IslapicAccessButton,
			STREIFEN,
			EINSATZ,
			RUNDMELDUNG,
			KENNZEICHEN,
			AKTE,
			WARRANTS
		},
		data() {
			return {
				defconLevels: DEFCON_LEVELS, // DEFCON per Laptop 14.12.2026: Knöpfe der DEFCON-Kachel
				defconConfirm: 0, // Stufe im Bestätigungsdialog (0 = geschlossen)
				choice: 'homeActive', // Home is chosen by default
				allowSwitch: true,
				userFractionID: null, // Wird vom Backend gesetzt
				userFracRank: 0, // Wird vom Backend gesetzt
				userFmedic: false, // Wird vom Backend gesetzt
                userSuspendMinRank: 10, // fib.suspendMinRank vom Server (13.12.2026)
				lspdOverview: { /*
					duty: 1,
					offduty: 2,
					officers: [
						 { name: "Thomas Mayer", rank: 12, id: 1, phone: 3328483, duty: true }, 
					] */
				},
				lspdEmergency: [
					/* { id: 0, name: "Thomas Ma3yer", text: "xxxx", phone: 3328483, x: 333.38, y: 333.38, z: 333.38 }, */
				],
				lspdSearchPlayer: [
					/*{ name: "Thomas Mayer", id: 2 },*/
				],
				resultSearchPlayer: [],
				lspdDetailPlayer: { /*
					is: 9,
					firstname: "Sam",
					lastname: "Black",
					house: "1337",
					belong: "Lost MC",
					note: "",
					license: [
						{ id: 1, name: "PKW Führerschein", hasLicense: false },
						{ id: 2, name: "LKW Führerschein", hasLicense: true },
					],
					crime: [
						{ id: 1, paragraph_id: 1, reason_id: 1, name: "STVO", reason: "10Km/h Gewschwindigkeitsüberschreitung", price: 200, he: 10 }, 
					],*/
				},
				lspdMemberSettings: { /*
					rank: 12,
					members: [
						{ name: "Thomas Mayer", rank: 12, id: 1, number: 1, accountID: 3 },
						{ name: "Toni Jackson", rank: 11, id: 2, number: 2, accountID: 4 },
						{ name: "Miguel John", rank: 10, id: 3, number: 3, accountID: 5 }, 
					],*/
				},
				lspdCategory: {/*
					accID: 3,
					category: [
						{text: "STVO", category: 1},
						{text: "Drogen", category: 2},
					],
					paragraph: [
						{ category: 1, paragraph: 1, text: "Test 1 1", he: 5, price: 11.11},
						{ category: 1, paragraph: 2, text: "Test 1 2", he: 10, price: 22.22 },
						{ category: 1, paragraph: 3, text: "Test 1 3", he: 15, price: 33.33 },
						{ category: 1, paragraph: 4, text: "Test 1 4", he: 20, price: 44.44 },
						{ category: 1, paragraph: 5, text: "Test 1 5", he: 25, price: 55.55 },
						{ category: 1, paragraph: 6, text: "Test 1 6", he: 30, price: 66.66 },
						{ category: 2, paragraph: 1, text: "Test 2 1", he: 35, price: 77.77 },
						{ category: 2, paragraph: 2, text: "Test 2 2", he: 40, price: 88.88 },
						{ category: 2, paragraph: 3, text: "Test 2 3", he: 45, price: 99.99 },
					]*/
				},
				playerCrimes:[
					/*{ category: 1, paragraph: 1, text: "Test", he: 5, price: 11.11},
					{ category: 1, paragraph: 2, text: "Test", he: 10, price: 22.22 },
					{ category: 1, paragraph: 3, text: "Test", he: 15, price: 33.33 },*/
				],
                lspdPrison: [],
				cooldown: false,
				searchString: "",
				searchMemberString: "",
				streifen: [],
				selectedStreifen: null,
				showCreateModal: false,
				showMemberModal: false,
				showEditModal: false,
				newStreifenName: "",
				newVehicleId: 0,
				memberName: "",
				editStreifenName: "",
				editVehicleId: 0,
				einsätze: [],
				showEinsatzCreateModal: false,
				showEinsatzEditModal: false,
				crimeTime: 0,
				crimePay: 0,
				crimeSubmenu: false,
				crimeSubmenuID: -1,
				crimePlayerHe: 0,
				crimePlayerPay: 0.00,
				showSuspendModal: false,
				selectedMemberForSuspend: null,
				showManageModal: false,
				selectedMemberForManage: null,
				// Test-Character nur im Browser (npm run serve) – erscheint in lspd_comp_content_max_search, Klick zeigt Akte
				testCharacterId: 999,
				testCharacterSearch: { id: 999, name: "Max Mustermann" },
				testCharacterDetail: {
					id: 999,
					firstname: "Max",
					lastname: "Mustermann",
					house: "Teststraße 1",
					belong: "",
					note: "Test-Akte (nur Browser) – alle Lizenzen & Paragraphen",
					license: [
						{ id: 0, name: "PKW Führerschein", hasLicense: true, licenseSperre: null },
						{ id: 1, name: "LKW Führerschein", hasLicense: true, licenseSperre: null },
						{ id: 2, name: "Motorrad Führerschein", hasLicense: true, licenseSperre: null },
						{ id: 3, name: "Boots Führerschein", hasLicense: false, licenseSperre: null },
						{ id: 4, name: "Flugschein A", hasLicense: false, licenseSperre: null },
						{ id: 5, name: "Flugschein B", hasLicense: false, licenseSperre: null },
						{ id: 6, name: "Waffenschein", hasLicense: true, licenseSperre: "15.03.2026 12:00" },
						{ id: 7, name: "Personenbeförderung", hasLicense: false, licenseSperre: null },
						{ id: 8, name: "Erste-Hilfe-Kurs", hasLicense: true, licenseSperre: null }
					],
					crime: [
						{ id: 1, reason_id: 1, paragraph_id: 1, reason: "STVO", givenBy: "Beamter Schmidt", date: "01.01.2025", name: "Geschwindigkeitsüberschreitung", price: 200, he: 5 },
						{ id: 2, reason_id: 1, paragraph_id: 2, reason: "STVO", givenBy: "Beamter Schmidt", date: "05.01.2025", name: "Rotlichtverstoß", price: 350, he: 10 },
						{ id: 3, reason_id: 2, paragraph_id: 1, reason: "Drogen", givenBy: "LSPD", date: "10.01.2025", name: "Drogenbesitz", price: 500, he: 15 },
						{ id: 4, reason_id: 3, paragraph_id: 1, reason: "StGB", givenBy: "Beamter Weber", date: "15.01.2025", name: "Körperverletzung", price: 800, he: 25 },
						{ id: 5, reason_id: 3, paragraph_id: 2, reason: "StGB", givenBy: "FIB", date: "20.01.2025", name: "Diebstahl", price: 600, he: 20 },
						{ id: 6, reason_id: 1, paragraph_id: 3, reason: "STVO", givenBy: "Beamter Müller", date: "25.01.2025", name: "Fahren ohne Führerschein", price: 1000, he: 30 },
						{ id: 7, reason_id: 4, paragraph_id: 1, reason: "Sonstiges", givenBy: "LSPD", date: "28.01.2025", name: "Beleidigung", price: 150, he: 3 }
					],
					crimeTime: 108,
					crimePay: 3600
				}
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
					// Wenn es die eigene Fraction ist (LSPD), erlauben wir alle Tabs
					if (this.userFractionID === 2) {
						return true;
					}
					return hasTabPermission(LAPTOP_TYPES.LSPD, this.userFractionID, tabName, this.userFracRank, this.userFmedic, this.userSuspendMinRank);
				};
			}
		},
		methods: {
			defconConfirmText, // DEFCON per Laptop 14.12.2026 (defcon-format.js)
			defconCurrent,
			// Knopf 1–5: Bestätigungsdialog öffnen (aktuelle Stufe ist gesperrt)
			askDefcon: function (level) {
			    if (level !== this.defconCurrent(this.lspdOverview)) this.defconConfirm = level
			},
			cancelDefcon: function () {
			    this.defconConfirm = 0
			},
			// Bestätigt: Server prüft Fraktion, Rang (defcon.laptopMinRank), Suspendierung und Stufe; Durchsage an alle Spieler
			confirmDefcon: function () {
			    const level = this.defconConfirm
			    this.defconConfirm = 0
			    if (level) mp.trigger('laptop_defcon_set', level)
			},
			// laptop_defcon_update: neue Stufe nach Laptop, /defcon oder Uhrzeit-Automatik
			setDefconLevel: function (level) {
			    this.lspdOverview = withDefconLevel(this.lspdOverview, level)
			},
			patrolShort, // LAPSTAFF 14.12.2026: Kachel „Army-Streifendienst“ (patrol-clearance-format.js)
			patrolStatus,
			patrolTitle,
			// Notruf mit mitgesendeter Nummer: Anrufer direkt über das eigene Handy anrufen (12.12.2026)
			callable(call) { return /^\d+$/.test(String(call.phone || '')) },
			callEmergency(call) { if (this.callable(call)) this.$callPhone(call.phone) },
			isBrowserMode: function () {
				return typeof mp === "undefined" || (typeof window !== "undefined" && !window.mp);
			},
			refreshStreifen: function() {
				if (this.isBrowserMode()) return;
				mp.trigger('laptop_lspd_streifenActive');
			},
			makeActive: function (val) {
				// Prüfe Berechtigung bevor Tab geöffnet wird
				if (!this.hasTabPermission(val)) {
					return;
				}
				this.choice = val;
				// Im Browser: kein Backend – Test-Character in Akte-Suche anzeigen (AKTE-Komponente)
				if (this.isBrowserMode()) {
					if (val === 'searchActive' && this.$refs.akteComponent) {
						this.$nextTick(() => {
							this.$refs.akteComponent.setSearchActive([this.testCharacterSearch]);
						});
					}
					return;
				}
				mp.trigger("laptop_lspd_" + val);
				// Sperrzonen laden, wenn Notification-Tab geöffnet wird
				if (val === 'notification') {
					mp.trigger('laptop_lspd_getZones');
				}
			},
			setUserFractionID: function(fractionID, fracRank = 0, fmedic = false, suspendMinRank = 10) {
				this.userFractionID = fractionID;
				this.userFracRank = fracRank || 0;
				this.userFmedic = fmedic || false; this.userSuspendMinRank = Number(suspendMinRank) || 10;
			},
			makeActiveExtraChar: function (val, id) {
				this.choice = val;
				// Im Browser: Klick auf Test-Character → Akte-Daten in AKTE-Komponente anzeigen
				if (this.isBrowserMode()) {
					if (val === 'detailActive' && id === this.testCharacterId && this.$refs.akteComponent) {
						this.$refs.akteComponent.setDetailActive(this.testCharacterDetail);
					}
					return;
				}
				mp.trigger("laptop_lspd_extra_" + val, id);
			},
			isActiveTab: function (val) {
				return this.choice === val
			},
			setSwitchAllowed: function () {
				this.allowSwitch = true
			},
			setOverview: function (data) {
				this.lspdOverview = JSON.parse(JSON.stringify(data))
			},
			// ARMYPAT 14.12.2026: Army-Streifendienst erteilen (true) / entziehen (false); Server prüft Rang, Dienst und DEFCON
			setPatrolClearance: function (on) {
				mp.trigger('laptop_lspd_patrolClearance', on)
			},
			setServiceActive: function (data) {
				this.lspdEmergency = JSON.parse(JSON.stringify(data))
			},
			setSearchActive: function (data) {
				if (this.$refs.akteComponent) {
					this.$refs.akteComponent.setSearchActive(data);
				}
			},
			setDetailActive: function (data) {
				if (this.$refs.akteComponent) {
					this.$refs.akteComponent.setDetailActive(data);
				}
			},
			setVehicleData: function (data) {
				// Update KENNZEICHEN component
				if (this.$refs.kennzeichenComponent) {
					this.$refs.kennzeichenComponent.setVehicleData(data)
				}
			},
			setWayPoint: function (pos) {
				mp.trigger('laptop_navigate', pos.x, pos.y)
			},
			setLSPDCategory: function(data) {
				if (this.$refs.akteComponent) {
					this.$refs.akteComponent.setCategory(data);
				}
			},
			setSubMenu: function(data) {
				if (this.$refs.akteComponent) {
					this.$refs.akteComponent.setSubMenu(data);
				}
			},
			searchPlayer: function(searchString) {
				mp.trigger('laptop_lspd_searchActive', searchString);
			},
			requestParagraph: function(id) {
				mp.trigger('laptop_lspd_requestParagraph', id);
			},
			givePlayerCrimes: function(characterId, crimeData) {
				mp.trigger('laptop_lspd_giveCrime', characterId, crimeData);
			},
			setWayPoint: function (pos) {
				mp.trigger('laptop_lspd_navigate', pos.x, pos.y)
			},
			acceptRequest: function (pos) {
				mp.trigger('laptop_lspd_acceptRequest', pos.id)
				// Liste wird vom Server aktualisiert
			},
			removeRequest: function (pos) {
				for (var i = 0; i < this.lspdEmergency.length; i++) {
					if (this.lspdEmergency[i].id == pos.id) {
						this.lspdEmergency.splice(i, 1)
						break
					}
				}
				mp.trigger('laptop_lspd_removeRequest', pos.id, pos.name)
			},
			searchVehicle: function(searchString) {
				mp.trigger('laptop_lspd_requestVehicleData', searchString)
			},
			sendMessage: function(type){
				mp.trigger('laptop_lspd_sendMessage', type)
			},
			sendNotification: function (text){
				mp.trigger('laptop_lspd_sendNotification', text);
			},
			announceZone: function (location, radius) {
			mp.trigger('laptop_lspd_announceZone', location, radius);
			},
			cancelZone: function(zoneId){
				mp.trigger('laptop_lspd_cancelZone', zoneId || 0);
			},
			getZones: function() {
				mp.trigger('laptop_lspd_getZones');
			},
			setZones: function(data) {
				if (this.$refs.rundmeldungComponent) {
					this.$refs.rundmeldungComponent.setZones(data);
				}
			},
			removeCrime: function (characterId, paragraph_id, reason_id) {
				mp.trigger('laptop_lspd_removeCrime', characterId, reason_id, paragraph_id)
			},
			issueLicense: function (characterId, licenseId) {
				mp.trigger('laptop_lspd_issueLicense', characterId, licenseId)
			},
			removeLicense: function (characterId, licenseId) {
				mp.trigger('laptop_lspd_removeLicense', characterId, licenseId)
			},
			extendLicenseBan: function (characterId, licenseId) {
				mp.trigger('laptop_lspd_extendLicenseBan', characterId, licenseId)
			},
            setPrisonActive: function (data) {
                this.lspdPrison = JSON.parse(JSON.stringify(data))
            },
			addMemberToFraction: function () {
				mp.trigger('laptop_lspd_addMember', this.searchMemberString)
			},
			setManageActive: function (data) {
				this.lspdMemberSettings = JSON.parse(JSON.stringify(data))
				// Gesamtprüfung 13.12.2026: offenen Verwalten-Dialog an die neue Liste binden (Rang/Status vom Server); ist das
				// Mitglied nicht mehr in der Liste (z. B. gekündigt), Dialog schließen
				if (this.selectedMemberForManage) {
				    const fresh = (this.lspdMemberSettings.members || []).find((m) => m.accountID === this.selectedMemberForManage.accountID)
				    if (fresh) this.selectedMemberForManage = fresh
				    else this.closeManageModal()
				}
			},
			kick(member) {
				if (this.lspdMemberSettings.rank >= 10) {
					if (this.lspdMemberSettings.rank > member.rank) {
						mp.trigger('laptop_lspd_kick', member.accountID)
					}
				}
			},
			uprank(member) {
				if (this.lspdMemberSettings.rank >= 10) {
					if ((this.lspdMemberSettings.rank - member.rank) >= 2) {
						// Gesamtprüfung 13.12.2026: Rang nicht mehr lokal ändern – der Server sendet die Liste nach der Rangänderung neu
						mp.trigger('laptop_lspd_uprank', member.accountID)
					}
				}
			},
			downrank: function (member) {
				if (this.lspdMemberSettings.rank >= 10) {
					if (this.lspdMemberSettings.rank > member.rank) {
						// 12.12.2026: Server senkt nicht unter Rang 1 – lokal ebenso (vorher fälschlich Rang 0 angezeigt)
						if (member.rank > 1){
							// Gesamtprüfung 13.12.2026: Rang nicht mehr lokal ändern – der Server sendet die Liste nach der Rangänderung neu
							mp.trigger('laptop_lspd_downrank', member.accountID)
						}
					}
				}
			},
			gtf: function (member) {
				if (this.lspdMemberSettings.unitManage) { // 13.12.2026: Leitung/Chief/Commander (Server entscheidet)
					mp.trigger('laptop_lspd_gtf', member.accountID)
					member.gtf = !member.gtf
				}
			},
			fmedic: function (member) {
				if (this.lspdMemberSettings.rank >= 11) {
					mp.trigger('laptop_lspd_fmedic', member.accountID)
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
			// Wünsche Runde 7 (13.12.2026): Suspendieren/Aufheben im Verwalten-Dialog (SuspendDialog.vue); aktueller Stand
			// (Ende, Aussteller, Grund) aus der zuletzt geladenen Verwaltungsliste – der Server sendet sie nach jeder Änderung neu.
			openSuspendModal: function(member) {
				if (!member) return;
				var list = (this.lspdMemberSettings && this.lspdMemberSettings.members) || [];
				this.selectedMemberForSuspend = list.find(function(m) { return m.id === member.id; }) || member;
				this.showSuspendModal = true;
			},
			closeSuspendModal: function() {
				this.showSuspendModal = false;
				this.selectedMemberForSuspend = null;
			},
			suspendBadge: suspendBadge,
			suspendTitle: suspendTitle,
			saveDetail: function (characterId, house, belong, note) {
				mp.trigger('laptop_lspd_saveDetails', characterId, house, belong, note)
			},
			setStreifen: function(window, data){
				if (window !== "streifen") return;
				const parsedStreifen = JSON.parse(data);
				
				// Filter: SAPD-Streifen (fractionID 2) ohne Special-Tab; ARMYPAT-Ergänzung 15.12.2026: dazu die vom Server
				// markierten Army-Streifen bei Streifendienst-Freigabe (nur Ansicht, streifen-partner.js)
				const filteredStreifen = appStreifen(parsedStreifen, 2);
				const oldLength = ownStreifenCount(this.streifen);
				this.streifen = filteredStreifen;
				if (this.showCreateModal && ownStreifenCount(filteredStreifen) > oldLength) {
					this.showCreateModal = false;
				}
				if (this.selectedStreifen) {
					const updated = this.streifen.find(s => s.id === this.selectedStreifen.id);
					if (updated) {
						this.selectedStreifen = updated;
					} else {
						this.selectedStreifen = null;
					}
				}
			},
			setEinsätze: function(window, data){
				if (window !== "einsätze") return;
				const parsedEinsätze = JSON.parse(data);
				
				// Filter: Only show LSPD (fractionID: 2) einsätze or non-faction-internal ones
				const filteredEinsätze = parsedEinsätze.filter(e => {
					if (e.isFactionInternal && e.fractionID !== 2) {
						return false;
					}
					return true;
				});
				
				this.einsätze = filteredEinsätze;
			},
			selectStreifen: function(streife) {
				this.selectedStreifen = streife;
			},
			openCreateModal: function() {
				this.showCreateModal = true;
				this.newStreifenName = "";
				this.newVehicleId = 0;
			},
			openEditModal: function() {
				if (this.selectedStreifen) {
					this.showEditModal = true;
					this.editStreifenName = this.selectedStreifen.name;
					this.editVehicleId = this.selectedStreifen.vehicleId;
				}
			},
			createStreifen: function(name, vehicleId) {
				mp.trigger('laptop_lspd_streifen_create', name, vehicleId);
				this.refreshStreifen();
			},
			updateStreifen: function(streifenId, name, vehicleId) {
				mp.trigger('laptop_lspd_streifen_update', streifenId, name, vehicleId);
				this.refreshStreifen();
			},
			addMember: function(streifenId, name) {
				mp.trigger('laptop_lspd_streifen_addMember', streifenId, name);
				this.refreshStreifen();
			},
			removeMember: function(streifenId, name) {
				mp.trigger('laptop_lspd_streifen_removeMember', streifenId, name);
				this.refreshStreifen();
			},
			ortenStreifen: function(streifenId) {
				mp.trigger('laptop_lspd_streifen_orten', streifenId);
			},
			anforderungSenden: function(streifenId) {
				mp.trigger('laptop_lspd_streifen_anforderung', streifenId);
			},
			deleteStreifen: function(streifenId) {
				mp.trigger('laptop_lspd_streifen_delete', streifenId);
				this.refreshStreifen();
			},
			setStatus: function(streifenId, status) {
				mp.trigger('laptop_lspd_streifen_setStatus', streifenId, status);
				this.refreshStreifen();
			},
            path: function(img){
                return 'icons/laptop/'+img
            }
		},
		mounted: function () {
			// Sperrzonen beim Öffnen laden
			if (this.choice === 'notification') {
				mp.trigger('laptop_lspd_getZones');
			}
			this.resultSearchPlayer = []
			this.displayCrimeMenu = []
			this.lspdOverview = []
			this.lspdEmergency = []
			this.lspdSearchPlayer = []
			this.lspdDetailPlayer = []
			this.lspdMemberSettings = []
			// Event-Listener für Fraction-ID, Rank und fmedic (RageMP)
			if (typeof mp !== 'undefined' && mp.events) {
				mp.events.add('laptop_setUserFractionID', (fractionID, fracRank = 0, fmedic = false, suspendMinRank = 10) => {
					const fid = fractionID === -1 ? null : fractionID;
					this.setUserFractionID(fid, fracRank, fmedic, suspendMinRank);
				});
			}

			// Fraction-ID vom Backend holen (NACH Listener-Registration, sonst Race Condition)
			mp.trigger('laptop_getUserFractionID')
			mp.trigger('laptop_lspd_homeActive')
		}
	})
</script>

<style scoped src="../../../style/laptop_lspd.css"></style>
<style scoped src="../../../style/theme/gen/laptop_lspd.css"></style>
<style scoped src="../../../style/scrollbar_laptop.css"></style>