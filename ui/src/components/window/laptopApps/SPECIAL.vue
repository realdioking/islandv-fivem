<template>
	<div class="fluid-container">

		<!----------------------------------- SPECIAL Navigation Anfang ------------------------------------>
		<div class="special_comp_bg">
			<div id="specialcomp">
				<div class="special_comp_content_home">
					<div class="special_comp_top_bar">
						<div class="special_comp_title"><img class="special_comp_logo" v-bind:src="path('hacker.png')"> Special Units</div>
					</div>
					<div class="special_comp_sub_bar">
						<button @click="makeActive('homeActive')" class="lap_laptop_btn_null_nav special_comp_nav_item flex-fill">
							<i class="fas fa-home special_comp_nav_item_i"></i> Übersicht
						</button>
						<button @click="makeActive('notification')" class="lap_laptop_btn_null_nav special_comp_nav_item flex-fill">
							<i class="fas fa-cog special_comp_nav_item_i"></i> Rundmeldungen
						</button>
						<button @click="makeActive('streifenActive')" class="lap_laptop_btn_null_nav special_comp_nav_item flex-fill">
							<i class="fas fa-car-side special_comp_nav_item_i"></i> Streifen
						</button>
						<button @click="makeActive('einsatzActive')" class="lap_laptop_btn_null_nav special_comp_nav_item flex-fill">
							<i class="fas fa-clipboard-list special_comp_nav_item_i"></i> Einsatz
						</button>
						<button @click="makeActive('servicesActive')" class="lap_laptop_btn_null_nav special_comp_nav_item flex-fill">
							<i class="fas fa-first-aid special_comp_nav_item_i"></i> Notrufe
						</button>
						<button @click="makeActive('manageActive')" class="lap_laptop_btn_null_nav special_comp_nav_item flex-fill">
							<i class="fas fa-cog special_comp_nav_item_i"></i> Verwaltung
						</button>
					</div>

					<!----------------------------------- SPECIAL Navigation Ende ------------------------------------>

					<!----------------------------------- SPECIAL Dashboard Anfang ----------------------------------->
					<div id="home" v-show="isActiveTab('homeActive')">

						<div class="d-flex flex-column" v-if="specialOverview != []">

							<div class="d-flex flex-row">

								<div class="special_comp_db_sideinfo special_comp_db_sideinfo_special">Status</div>

								<!-- Bereich Anfang -->
								<div class="special_comp_db_tile">
									<div class="special_comp_db_value_a">
										{{ (parseInt(specialOverview.duty) + parseInt(specialOverview.offduty)) }}</div>
									<div class="special_comp_db_info">Beamte Insgesamt</div>
								</div>
								<!-- Bereich Ende -->

								<!-- Bereich Anfang -->
								<div class="special_comp_db_tile">
									<div class="special_comp_db_value_c">{{ specialOverview.duty }}</div>
									<div class="special_comp_db_info">Beamte im Dienst</div>
								</div>
								<!-- Bereich Ende -->

								<!-- Bereich Anfang -->
								<div class="special_comp_db_tile">
									<div class="special_comp_db_value_o">{{ specialOverview.offduty }}</div>
									<div class="special_comp_db_info">Beamte außer Dienst</div>
								</div>
								<!-- Bereich Ende -->

								<!-- Bereich Anfang -->
								<div class="special_comp_db_tile">
									<div class="special_comp_db_info">Leitstelle:</div>
									<div class="special_comp_db_value_l">
										{{ specialOverview.leitstelle ? specialOverview.leitstelle : 'Leitstelle nicht besetzt' }}
									</div>
								</div>
								<!-- Bereich Ende -->

								<!-- Bereich Anfang DEFCON -->
								<div class="special_comp_db_tile">
									<div class="special_comp_db_info">DEFCON:</div>
									<div class="special_comp_db_value_l">
										{{ specialOverview.defconLevel != null ? specialOverview.defconLevel : 3 }}
									</div>
								</div>
								<!-- Bereich Ende -->

							</div>

							<div class="special_comp_db_tile_titlebar">Alle Beamte</div>

							<div class="special_comp_content_max">

								<div class="d-flex flex-row special_comp_db_tile_wrap">

									<!-- Bereich Anfang -->
									<div class="special_comp_db_tile_member" v-for="officer in specialOverview.officers"
										v-bind:key="officer.rank">
										<div class="special_comp_db_value_mem_dutyrank">{{ officer.dutyrank }}</div>
										<div class="special_comp_db_value_mem_name">{{ officer.name }}</div>
										<div class="special_comp_db_value_mem_rank">Rang {{ officer.rank }}</div>
										<div class="special_comp_db_value_mem_rankname">{{ officer.rankname }}</div>
										<div class="special_comp_db_value_mem_codename">{{ officer.codename }}</div>
										<div class="d-flex flex-row">
											<div class="special_comp_db_value_mem_number text-left flex-fill">
												Tel. {{ officer.phone }}
											</div><div 
											class="special_comp_db_value_mem_duty text-right flex-fill"
											:style="{ color: officer.duty == 1 ? '#006617' : '#66000a' }"
											>
											{{ officer.duty == 1 ? "Im Dienst" : "Nicht im Dienst" }}
											</div>
										</div>
										<div class="special_comp_db_value_mem_funkcanal">Funk: {{ officer.funkChannel }}</div>
									</div>
									<!-- Bereich Ende -->
								</div>
							</div>
						</div>
					</div>

					<!------------------------------------ SPECIAL Dashboard Ende ------------------------------------>

					<!----------------------------------------- SPECIAL Manage Anfang ------------------------------------->

					<div id="info" v-show="isActiveTab('manageActive')">
						<div class="special_comp_db_tile_titlebar">Mitglieder</div>

						<div class="special_comp_content_max_manage">
							<div class="special_emergency_sub" v-for="member in specialMemberSettings.members"
								v-bind:key="member.id">
								<div class="special_emergency_sub_1 text-left col-2">{{ member.dutyrank }}</div>
								<div class="special_emergency_sub_2 text-left col-2">{{ member.name }}</div>
								<div class="special_emergency_sub_4 text-left col-3">Rang {{ member.rank }}</div>
								<div class="special_emergency_sub_4 text-left col-3">{{ member.rankname }}</div>
								<div class="special_emergency_sub_3 text-left col-2">{{ member.codename }}</div>
								<div class="special_emergency_sub_5 text-left col-4">{{ member.number }}</div>
							</div>
						</div>
					</div>

				<!---------------------------------------- SPECIAL Manage Ende ---------------------------------------->

					<!------------------------------------ SPECIAL Notification Anfang ------------------------------------->
					<div id="info" v-show="isActiveTab('notification')">
						<NOTIFICATION
							:fractionId="0"
							:eventPrefix="'special'"
							:activeTab="choice"
							@send-notification="sendNotification"
							ref="notificationComponent"
						/>
					</div>
					<!----------------------------------------- SPECIAL Notification Ende --------------------------------------->

					<!----------------------------------------- SPECIAL Streifen Anfang ------------------------------------->
					<div id="streifen" v-show="isActiveTab('streifenActive')">
						<STREIFEN
							:fractionId="0"
							:eventPrefix="'special'"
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
					<!----------------------------------------- SPECIAL Streifen Ende -------------------------------------->

					<!----------------------------------------- SPECIAL Einsatz Anfang ------------------------------------->
					<div id="info" v-show="isActiveTab('einsatzActive')">
						<EINSATZ
							:fractionId="0"
							:eventPrefix="'special'"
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
					<!----------------------------------------- SPECIAL Einsatz Ende --------------------------------------->

					<!----------------------------------------- SPECIAL Notrufe Anfang ------------------------------------->
					<div id="info" v-show="isActiveTab('servicesActive')">
						<div class="lspd_comp_db_tile_titlebar">Notrufe</div>
						<div class="lspd_comp_content_max_services">
							<div class="lspd_emergency_sub" v-for="call in specialEmergency" v-bind:key="call.id">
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
					<!----------------------------------------- SPECIAL Notrufe Ende --------------------------------------->

			</div>


		</div>
	</div>
	</div>
</template>

<script>
    import Windows from "../../windows.js"
    import NOTIFICATION from "./NOTIFICATION.vue"
    import STREIFEN from "./STREIFEN.vue"
    import EINSATZ from "./EINSATZ.vue"

    export default Windows.register({
		name: 'SPECIAL',
		components: {
			NOTIFICATION,
			STREIFEN,
			EINSATZ
		},
		props: {
			data: String
		},
		data() {
			return {
				choice: 'homeActive', // Home is chosen by default
				allowSwitch: true,
				specialOverview: { /*
					duty: 1,
					offduty: 2,
					officers: [
						 { name: "Thomas Mayer", rank: 12, id: 1, phone: 3328483, duty: true }, 
					] */
				},
				specialEmergency: [
					/* { id: 0, name: "Thomas Ma3yer", text: "xxxx", phone: 3328483, x: 333.38, y: 333.38, z: 333.38 }, */
				],
				specialSearchPlayer: [
					/*{ name: "Thomas Mayer", id: 2 },*/
				],
				resultSearchPlayer: [],
				specialDetailPlayer: { /*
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
				specialMemberSettings: { /*
					rank: 12,
					members: [
						{ name: "Thomas Mayer", rank: 12, id: 1, number: 1, accountID: 3 },
						{ name: "Toni Jackson", rank: 11, id: 2, number: 2, accountID: 4 },
						{ name: "Miguel John", rank: 10, id: 3, number: 3, accountID: 5 }, 
					],*/
				},
				specialCategory: {/*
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
                specialPrison: [],
				cooldown: false,
				searchString: "",
				searchMemberString: "",
				vehiclePlateSearchText: "",
				crimeTime: 0,
				crimePay: 0,
				crimeSubmenu: false,
				crimeSubmenuID: -1,
				crimePlayerHe: 0,
				crimePlayerPay: 0.00,
				notificationString: "",
				streifen: [],
				selectedStreifen: null,
				showCreateModal: false,
				showMemberModal: false,
				showEditModal: false,
				newStreifenName: "",
				newVehicleId: "",
				memberName: "",
				editStreifenName: "",
				editVehicleId: "",
				einsätze: [],
				showEinsatzCreateModal: false,
				showEinsatzEditModal: false,
			}
		},
		methods: {
			// Notruf mit mitgesendeter Nummer: Anrufer direkt über das eigene Handy anrufen (12.12.2026)
			callable(call) { return /^\d+$/.test(String(call.phone || '')) },
			callEmergency(call) { if (this.callable(call)) mp.trigger('smartphone_call', Number(call.phone)) },
			makeActive: function (val) {
				this.choice = val
				mp.trigger("laptop_special_" + val)
				if (val === 'streifenActive') {
					mp.trigger('laptop_special_streifenActive')
				} else if (val === 'einsatzActive') {
					mp.trigger('laptop_special_einsatzActive')
				} else if (val === 'servicesActive') {
					mp.trigger('laptop_special_servicesActive')
				}
			},
			makeActiveExtra: function (val, extra) {
				this.choice = val
				mp.trigger("laptop_special_extra_" + val, extra.id)
			},
			makeActiveExtraChar: function (val, id) {
				this.choice = val
				mp.trigger("laptop_special_extra_" + val, id)
			},
			isActiveTab: function (val) {
				return this.choice === val
			},
			setSwitchAllowed: function () {
				this.allowSwitch = true
			},
			setOverview: function (data) {
				this.specialOverview = JSON.parse(JSON.stringify(data))
			},
			setServiceActive: function (data) {
				this.specialEmergency = JSON.parse(JSON.stringify(data))
			},
			setSearchActive: function (data) {
				this.specialSearchPlayer = JSON.parse(JSON.stringify(data))
				//this.resultSearchPlayer = JSON.parse(JSON.stringify(data))
			},
			setDetailActive: function (data) {
				this.specialDetailPlayer = JSON.parse(JSON.stringify(data))
				this.setCrimeData()
			},
			setVehicleData: function (data) {
				this.vehiclePlateSearchVehicles = JSON.parse(JSON.stringify(data))
				this.vehiclePlateSearchText = ""
			},
			setWayPoint: function (pos) {
				mp.trigger('laptop_navigate', pos.x, pos.y)
			},
			setSPECIALCategory(data){
				this.specialCategory = JSON.parse(JSON.stringify(data))
				this.playerCrimes = []
				this.crimePlayerHe = 0
				this.crimePlayerPay = 0
				this.crimeSubmenu = false
				this.crimeSubmenuID = -1
			},
			exitSubmenu: function () {
				this.crimeSubmenu = false	
			},
			submenu: function (id) {
				this.crimeSubmenuID = id
				this.crimeSubmenu = true
				mp.trigger('laptop_special_requestParagraph', id)
			},
			setSubMenu: function(data){
				this.specialCategory.paragraph = []
				this.specialCategory.paragraph = JSON.parse(JSON.stringify(data))
			},
			selectCrime: function(crime) {
				this.playerCrimes.push(crime) 
				this.crimePlayerHe += crime.he
				this.crimePlayerPay += crime.price
			},
			deleteCrime: function(crime) {
				for (var i = 0; i < this.playerCrimes.length; i++) {
					if (this.playerCrimes[i].paragraph == crime.paragraph && this.playerCrimes[i].category == crime.category) {
						this.playerCrimes.splice(i, 1)
						this.crimePlayerHe -= crime.he
						this.crimePlayerPay -= crime.price
						break
					}
				}
			},
			deleteAllCrime: function() {
				this.playerCrimes = []
				this.crimePlayerHe = 0
				this.crimePlayerPay = 0
			},
			givePlayerCrimes: function() {
				mp.trigger('laptop_special_giveCrime', this.specialCategory.accID, JSON.stringify(this.playerCrimes))
				this.playerCrimes = []
			},
			setWayPoint: function (pos) {
				mp.trigger('laptop_special_navigate', pos.x, pos.y)
			},
			removeRequest: function (pos) {
				for (var i = 0; i < this.specialEmergency.length; i++) {
					if (this.specialEmergency[i].id == pos.id) {
						this.specialEmergency.splice(i, 1)
						break
					}
				}
				mp.trigger('laptop_special_removeRequest', pos.id, pos.name)
			},
			checkVehicleSearchString: function(){
				mp.trigger('laptop_special_requestVehicleData', this.vehiclePlateSearchText)
			},
			sendMessage: function(type){
				mp.trigger('laptop_special_sendMessage', type)
			},
			sendNotification: function (){
				if(this.notificationString != ""){
					mp.trigger('laptop_special_sendNotification', this.notificationString)
					this.notificationString = ""
				}
			},
			checkSearchString: function () {
				if (this.searchString.length >= 3) {
					this.resultSearchPlayer = []
					if (this.searchString == "") {
						this.resultSearchPlayer = this.specialSearchPlayer
					} else {
						var search = this.searchString.toLowerCase()
						for (var i = 0; i < this.specialSearchPlayer.length; i++) {
							if (this.specialSearchPlayer[i].name.toLowerCase().split(" ")[0].slice(0, search.length) ==
								search) {
								this.resultSearchPlayer.push(this.specialSearchPlayer[i])
							} else if (this.specialSearchPlayer[i].name.toLowerCase().split(" ")[1].slice(0, search.length) ==
								search) {
								this.resultSearchPlayer.push(this.specialSearchPlayer[i])
							}
						}
					}
				}
			},
			setCrimeData: function () {
				this.crimePay = 0.0;
				this.crimeTime = 0;
				if(this.specialDetailPlayer.crim != null){
					if (this.specialDetailPlayer.crime.length > 0) {
						for (var i = 0; i < this.specialDetailPlayer.crime.length; i++) {
							this.crimeTime += this.specialDetailPlayer.crime[i].time;
							this.crimePay += this.specialDetailPlayer.crime[i].pay;
						}
					}
				}
			},
			removeCrime: function (crime) {
				for (var i = 0; i < this.specialDetailPlayer.crime.length; i++) {
					if (this.specialDetailPlayer.crime[i].reason_id == crime.reason_id && this.specialDetailPlayer
						.crime[i].paragraph_id == crime.paragraph_id) {
						this.specialDetailPlayer.crime.splice(i, 1)
						break
					}
				}
				mp.trigger('laptop_special_removeCrime', this.specialDetailPlayer.id, crime.reason_id, crime.paragraph_id)
			},
			removeLicense: function (license) {
				license.hasLicense = !license.hasLicense
				mp.trigger('laptop_special_removeLicense', this.specialDetailPlayer.id, license.id)
			},
            setPrisonActive: function (data) {
                this.specialPrison = JSON.parse(JSON.stringify(data))
            },
			addMemberToFraction: function () {
				mp.trigger('laptop_special_addMember', this.searchMemberString)
			},
			setManageActive: function (data) {
				this.specialMemberSettings = JSON.parse(JSON.stringify(data))
			},
			kick(member) {
				if (this.specialMemberSettings.rank >= 10) {
					if (this.specialMemberSettings.rank > member.rank) {
						mp.trigger('laptop_special_kick', member.accountID)
					}
				}
			},
			uprank(member) {
				if (this.specialMemberSettings.rank >= 10) {
					if ((this.specialMemberSettings.rank - member.rank) >= 2) {
						member.rank += 1
						mp.trigger('laptop_special_uprank', member.accountID)
					}
				}
			},
			downrank: function (member) {
				if (this.specialMemberSettings.rank >= 10) {
					if (this.specialMemberSettings.rank > member.rank) {
						if (member.rank > 0){
							member.rank -= 1
							mp.trigger('laptop_special_downrank', member.accountID)
						}
					}
				}
			},
			gtf: function (member) {
				if (this.specialMemberSettings.rank >= 11 || this.specialMemberSettings.swatchief) {
					mp.trigger('laptop_special_gtf', member.accountID)
					member.swat = !member.swat
				}
			},
			fmedic: function (member) {
				if (this.specialMemberSettings.rank >= 11) {
					mp.trigger('laptop_special_fmedic', member.accountID)
					member.fmedic = !member.fmedic
				}
			},
			saveDetail: function () {
				mp.trigger('laptop_special_saveDetails', this.specialDetailPlayer.id, this.specialDetailPlayer.house, this.specialDetailPlayer.belong, this.specialDetailPlayer.note)
			},
			sendNotification: function(notificationString) {
				mp.trigger('laptop_special_sendNotification', notificationString)
			},
			setStreifen: function(window, data){
				if (window !== "streifen") return;
				const parsedStreifen = JSON.parse(data);
				const specialOnly = parsedStreifen.filter(s => s.createdInSpecial === true);
				specialOnly.forEach(s => {
					if (!s.status) {
						s.status = "available";
					}
				});
				const oldLength = this.streifen.length;
				this.streifen = specialOnly;
				if (this.showCreateModal && specialOnly.length > oldLength) {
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
			selectStreifen: function(s) {
				this.selectedStreifen = s;
			},
			openCreateModal: function() {
				this.showCreateModal = true;
				this.newStreifenName = "";
				this.newVehicleId = "";
			},
			closeCreateModal: function() {
				this.showCreateModal = false;
			},
			openEditModal: function() {
				if (!this.selectedStreifen) return;
				this.editStreifenName = this.selectedStreifen.name;
				this.editVehicleId = this.selectedStreifen.vehicleId;
				this.showEditModal = true;
			},
			updateStreifen: function() {
				if (!this.selectedStreifen) return;
				const name = this.editStreifenName ? this.editStreifenName.trim() : "";
				const id = this.editVehicleId ? Number(this.editVehicleId) : null;
				if (!name || name.length < 2) return;
				if (!id || isNaN(id) || id <= 0) return;
				mp.trigger("laptop_special_streifen_update", this.selectedStreifen.id, name, id);
				this.showEditModal = false;
			},
			createStreifen: function() {
				const name = this.newStreifenName ? this.newStreifenName.trim() : "";
				const id = this.newVehicleId ? Number(this.newVehicleId) : null;
				if (!name || name.length < 2) return;
				if (!id || isNaN(id) || id <= 0) return;
				mp.trigger("laptop_special_streifen_create", name, id);
				this.newStreifenName = "";
				this.newVehicleId = "";
				// Modal schließen und Streifen neu laden
				this.showCreateModal = false;
				mp.trigger('laptop_special_streifenActive');
			},
			addMember: function() {
				if (!this.selectedStreifen) return;
				const name = this.memberName ? this.memberName.trim().replace(/\s+/g, " ") : "";
				if (!name || name.length < 3) return;
				if (this.selectedStreifen.members && this.selectedStreifen.members.includes(name)) return;
				mp.trigger("laptop_special_streifen_addMember", this.selectedStreifen.id, name);
				this.showMemberModal = false;
				this.memberName = "";
			},
			removeMember: function(name) {
				if (!this.selectedStreifen) return;
				mp.trigger("laptop_special_streifen_removeMember", this.selectedStreifen.id, name);
			},
			ortenStreifen: function() {
				if (!this.selectedStreifen) return;
				mp.trigger("laptop_special_streifen_orten", this.selectedStreifen.id);
			},
			anforderungSenden: function() {
				if (!this.selectedStreifen) return;
				mp.trigger("laptop_special_streifen_anforderung", this.selectedStreifen.id);
			},
			deleteStreifen: function() {
				if (!this.selectedStreifen) return;
				mp.trigger("laptop_special_streifen_delete", this.selectedStreifen.id);
				this.selectedStreifen = null;
			},
			setStatus: function(status) {
				if (!this.selectedStreifen) return;
				mp.trigger("laptop_special_streifen_setStatus", this.selectedStreifen.id, status);
			},
			getStatusClass: function(status) {
				if (status === 'available') return 'streifen_status_green';
				if (status === 'busy') return 'streifen_status_yellow';
				if (status === 'unavailable') return 'streifen_status_red';
				return '';
			},
			getStatusText: function(status) {
				if (status === 'available') return 'Verfügbar';
				if (status === 'busy') return 'Einsatz';
				if (status === 'unavailable') return 'Nicht verfügbar';
				return status;
			},
			getStatusIcon: function(status) {
				if (status === 'available') return 'fas fa-circle';
				if (status === 'busy') return 'fas fa-circle';
				if (status === 'unavailable') return 'fas fa-circle';
				return 'fas fa-circle';
			},
			setEinsätze: function(window, data){
				if (window !== "einsätze") return;
				const parsedEinsätze = JSON.parse(data);
				// Für Special: Alle Einsätze von LSPD, FIB, GOV, ARMY anzeigen
				this.einsätze = parsedEinsätze;
			},
			acceptRequest: function (pos) {
				mp.trigger('laptop_special_acceptRequest', pos.id)
				// Liste wird vom Server aktualisiert
			},
			removeRequest: function (pos) {
				for (var i = 0; i < this.specialEmergency.length; i++) {
					if (this.specialEmergency[i].id == pos.id) {
						this.specialEmergency.splice(i, 1)
						break
					}
				}
				mp.trigger('laptop_special_removeRequest', pos.id, pos.name)
			},
            path: function(img){
                return 'icons/laptop/'+img
            }
		},
		mounted: function () {
			this.resultSearchPlayer = []
			this.displayCrimeMenu = []
			this.specialOverview = []
			this.specialEmergency = []
			this.specialSearchPlayer = []
			this.specialDetailPlayer = []
			this.specialMemberSettings = []
			mp.trigger('laptop_special_homeActive')
		}
	})
</script>

<style scoped src="../../../style/laptop_special.css"></style>
<style scoped src="../../../style/theme/gen/laptop_special.css"></style>
<style scoped src="../../../style/laptop_lspd.css"></style>
<style scoped src="../../../style/theme/gen/laptop_lspd.css"></style>
<style scoped src="../../../style/scrollbar_laptop.css"></style>