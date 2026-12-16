<template>
	<div class="fluid-container">

		<!----------------------------------- SPECIAL Navigation Anfang ------------------------------------>
		<div class="special_comp_bg">
			<div id="specialcomp">
				<div class="special_comp_content_home">
					<div class="special_comp_top_bar">
						<div class="special_comp_title"><img class="special_comp_logo" v-bind:src="path('hacker.svg')"> Special Units</div>
					</div>
					<div class="special_comp_sub_bar">
						<button @click="makeActive('homeActive')" class="lap_laptop_btn_null_nav special_comp_nav_item flex-fill">
							<i class="fas fa-home special_comp_nav_item_i"></i> Übersicht
						</button>
						<!-- SPECIAL-Verwaltung 15.12.2026: Reiter Streifen und Einsatz → gemeinsame Apps „Streifen“/„Einsatz“, Ansicht „Special Units“ -->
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

								<!-- STREIFENDEFCON 16.12.2026: Kacheln DEFCON und Army-Streifendienst entfernt – beides in der Streifen-App (Übersicht) -->

							</div>

							<div class="special_comp_db_tile_titlebar">Alle Beamte</div>

							<div class="special_comp_content_max">

								<div class="d-flex flex-row special_comp_db_tile_wrap">

									<!-- Bereich Anfang -->
									<div class="special_comp_db_tile_member" v-for="officer in specialOverview.officers"
										v-bind:key="officer.rank">
										<div class="special_comp_db_value_mem_dutyrank">{{ officer.dutyrank }}</div>
										<div class="special_comp_db_value_mem_name">{{ officer.name }}</div>
										<div class="special_comp_db_value_mem_rank">Rang {{ officer.rank }}<span v-if="officer.rankname"> · {{ officer.rankname }}</span></div>
										<div class="special_comp_db_value_mem_codename">{{ officer.codename }}</div>
										<div class="d-flex flex-row">
											<div class="special_comp_db_value_mem_number text-left flex-fill">
												Tel. <phone-link :number="officer.phone" />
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

					<div id="info" class="special_manage_view" v-show="isActiveTab('manageActive')">
						<div class="special_comp_db_tile_titlebar">Mitglieder</div>
						<!-- 13.12.2026: Kennzahlen der eigenen Unit (Leitung zählt nicht ins Mitglieder-Cap) -->
						<div class="special_unit_stats" v-if="specialMemberSettings.unitRoles">
							<span><b>{{ specialMemberSettings.unitRoles.unit }}</b></span>
							<span>Mitglieder {{ specialMemberSettings.unitRoles.members.count }} / {{ specialMemberSettings.unitRoles.members.max > 0 ? specialMemberSettings.unitRoles.members.max : '∞' }}</span>
							<span>Chiefs {{ specialMemberSettings.unitRoles.chiefs.count }} / {{ specialMemberSettings.unitRoles.chiefs.max }}</span>
							<span>Commander {{ specialMemberSettings.unitRoles.commanders.count }} / {{ specialMemberSettings.unitRoles.commanders.max }}</span>
							<span class="special_unit_stats_note">ab Rang {{ specialMemberSettings.unitRoles.leadRank }}: Leitung (zählt nicht, nicht Chief/Commander)</span>
						</div>
						<!-- 13.12.2026: Codenamen der eigenen Unit (Rang ≥ Mindestrang, Chief oder Commander); Präfix fest, Server prüft alles erneut -->
						<div class="special_codename_hint" v-if="specialMemberSettings.codenameUnit">
							Codenamen deiner Einheit vergeben: Präfix <b>{{ specialMemberSettings.codenameUnit.prefix }}</b> ist fest, du gibst nur den Namen ein (nur Buchstaben).
						</div>

						<!-- SPECIAL-Verwaltung 15.12.2026: Hinweis auf die gemeinsamen Apps -->
						<div class="special_codename_hint">Special-Streifen und gemeinsame Einsätze findest du in den Apps <b>Streifen</b> und <b>Einsatz</b> (Ansicht „Special Units“).</div>

						<!-- LAPSTAFF/SPECIAL-Verwaltung 15.12.2026: Fenster „Dienstzeiten“/„Protokoll“ – nur Special Duty (Server prüft) -->
						<StaffRecords ref="staffRecords" mode="special" scope="special" />

						<!--
							SPECIAL-Verwaltung 15.12.2026: Zeilen-Layout neu – die Bootstrap-Spalten ergaben 16 von 12 Spalten, Telefon und
							Aktionen lagen teils außerhalb der Zeile (abgeschnitten, Anruf-Klick unzuverlässig). Jetzt feste Flex-Anteile
							mit Kürzen (…), Telefon und Knöpfe immer sichtbar.
						-->
						<!-- SUALIGN 16.12.2026: feste Breite der Knopfspalte, sobald eine Zeile Knöpfe hat – Rang und Nummer stehen bündig -->
						<!-- SUFIT 16.12.2026: Spaltenbreite = längster Eintrag der Spalte (gemessen, fitMemberColumns) – nichts gekürzt, wenig Luft -->
						<div ref="memberList" class="special_comp_content_max_manage" :class="{ special_members_with_actions: anyMemberActions }">
							<div v-for="member in specialMemberSettings.members" :key="member.id" class="special_emergency_sub special_member_row">
								<div class="special_mcol special_mcol_duty" :title="member.dutyrank">{{ member.dutyrank }}</div>
								<div class="special_mcol special_mcol_name" :title="member.name">{{ member.name }}</div>
								<div class="special_mcol special_mcol_rank" :title="'Rang ' + member.rank + (member.rankname ? ' – ' + member.rankname : '')">Rang {{ member.rank }}<span v-if="member.rankname" class="special_mcol_sub"> · {{ member.rankname }}</span></div>
								<div class="special_mcol special_mcol_cn" :title="member.codename">{{ member.codename }}</div>
								<div class="special_mcol special_mcol_role">
									<span v-if="member.chief" class="special_role_badge special_role_badge_chief">Chief</span>
									<span v-else-if="member.commander" class="special_role_badge">Commander</span>
								</div>
								<div class="special_mcol special_mcol_phone"><phone-link :number="member.number" /></div>
								<div class="special_member_actions">
									<button v-if="canManage(member)" type="button" class="special_codename_edit_btn" :title="'Verwalten: ' + member.name" @click="openManage(member)">
										<i class="fas fa-user-cog"></i> Verwalten
									</button>
									<MemberStaffButtons v-if="member.ownUnit" :settings="specialMemberSettings" :member="member" @open="$refs.staffRecords.open($event)" />
								</div>
							</div>
						</div>

						<!-- SPECIAL-Verwaltung 15.12.2026: Fenster „Verwalten“ – Chief/Commander ernennen/entziehen, Codename (Server prüft alles) -->
						<div v-if="manageMember" class="special_manage_overlay" @click.self="closeManage()">
							<div class="special_manage_body">
								<div class="special_manage_head">
									<span class="special_manage_title">Verwalten – {{ manageMember.name }}</span>
									<button type="button" class="special_manage_close" title="Schließen" @click="closeManage()"><i class="fas fa-times"></i></button>
								</div>
								<div class="special_manage_info">
									<span>Rang {{ manageMember.rank }}<span v-if="manageMember.rankname"> · {{ manageMember.rankname }}</span></span>
									<span v-if="manageMember.codename">Codename {{ manageMember.codename }}</span>
									<span>{{ manageMember.chief ? 'Chief' : (manageMember.commander ? 'Commander' : (manageMember.lead ? 'Leitung' : 'Mitglied')) }}</span>
								</div>
								<div v-if="specialMemberSettings.unitRoles" class="special_manage_stats">
									Chiefs {{ specialMemberSettings.unitRoles.chiefs.count }} / {{ specialMemberSettings.unitRoles.chiefs.max }} ·
									Commander {{ specialMemberSettings.unitRoles.commanders.count }} / {{ specialMemberSettings.unitRoles.commanders.max }}
								</div>
								<div v-if="manageMember.lead" class="special_manage_hint">Ab Rang {{ specialMemberSettings.unitRoles ? specialMemberSettings.unitRoles.leadRank : 10 }} steht man über Chief und Commander.</div>

								<div v-if="manageMember.chiefEditable" class="special_manage_row">
									<span class="special_manage_label">Chief</span>
									<button v-if="manageMember.chief" type="button" class="special_emergency_btn_red special_manage_btn" @click="setRole('Chief', manageMember, false)">Chief entziehen</button>
									<button v-else type="button" class="special_emergency_btn_green special_manage_btn" :disabled="!canToggleChief(manageMember)" @click="setRole('Chief', manageMember, true)">Zum Chief ernennen</button>
								</div>
								<div v-if="manageMember.commanderEditable" class="special_manage_row">
									<span class="special_manage_label">Commander</span>
									<button v-if="manageMember.commander" type="button" class="special_emergency_btn_red special_manage_btn" @click="setRole('Commander', manageMember, false)">Commander entziehen</button>
									<button v-else type="button" class="special_emergency_btn_green special_manage_btn" :disabled="!canToggleCommander(manageMember)"
										:title="manageMember.chief ? 'Ein Chief ist nicht zugleich Commander' : ''" @click="setRole('Commander', manageMember, true)">Zum Commander ernennen</button>
								</div>

								<div v-if="manageMember.codenameEditable && specialMemberSettings.codenameUnit" class="special_manage_row special_manage_row_cn">
									<span class="special_manage_label">{{ specialMemberSettings.codenameUnit.name }}</span>
									<span class="special_codename_prefix">{{ specialMemberSettings.codenameUnit.prefix }}</span>
									<input class="special_search_input special_codename_input" type="text" v-model="codenameInput"
										:maxlength="specialMemberSettings.codenameUnit.maxLength" placeholder="NAME"
										@input="sanitizeCodename"
										@keyup.enter="saveCodename(manageMember)">
									<button type="button" class="special_emergency_btn_green special_codename_btn" :disabled="codenameInput === ''" @click="saveCodename(manageMember)">Speichern</button>
									<button v-if="manageMember.codename" type="button" class="special_emergency_btn_red special_codename_btn" @click="removeCodename(manageMember)">Entfernen</button>
								</div>
								<div v-if="!manageMember.chiefEditable && !manageMember.commanderEditable && !manageMember.codenameEditable" class="special_manage_hint">Keine Verwaltungsrechte für dieses Mitglied.</div>
							</div>
						</div>
					</div>

					<!---------------------------------------- SPECIAL Manage Ende ---------------------------------------->


					

			</div>


		</div>
	</div>
	</div>
</template>

<script>
    import Windows from "../../windows.js"
    import StaffRecords from "./StaffRecords.vue"
    import MemberStaffButtons from "./MemberStaffButtons.vue"
    import { laptopIcon } from "./laptop-icon.js" // ICONS-v2 15.12.2026: neue Tablet-Symbole (icons/v2/laptop)

    /**
     * Special Units. SPECIAL-Verwaltung 15.12.2026 (docs/specs/SPECIAL-verwaltung-einsatz.md):
     * - Reiter Streifen/Einsatz entfernt – Inhalte jetzt in den Apps „Streifen“ und „Einsatz“ (Ansicht „Special Units“).
     * - Verwaltung: Knopf „Verwalten“ (Chief/Commander ernennen/entziehen, Codename) für Berechtigte, Knöpfe „Dienstzeiten“ und
     *   „Protokoll“ (nur Special Duty) – Sichtbarkeit aus den Serverdaten, jede Aktion prüft der Server erneut.
     */
    export default Windows.register({
		name: 'SPECIAL',
		components: {
			StaffRecords,
			MemberStaffButtons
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
				codenameEditId: null,
				codenameInput: "",
				/** SPECIAL-Verwaltung 15.12.2026: Mitglied im Fenster „Verwalten“ (null = zu) */
				manageMember: null,
			}
		},
		computed: {
			/** SUALIGN 16.12.2026: mindestens eine Zeile hat Knöpfe (Verwalten, Dienstzeiten, Protokoll) */
			anyMemberActions: function () {
				const list = (this.specialMemberSettings && this.specialMemberSettings.members) || []
				return list.some((m) => this.canManage(m) || m.ownUnit)
			}
		},
		methods: {
			makeActive: function (val) {
				this.choice = val
				mp.trigger("laptop_special_" + val)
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
			checkVehicleSearchString: function(){
				mp.trigger('laptop_special_requestVehicleData', this.vehiclePlateSearchText)
			},
			sendMessage: function(type){
				mp.trigger('laptop_special_sendMessage', type)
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
				// Editor schließen, wenn das Mitglied nicht mehr bearbeitbar ist (z. B. nach dem Speichern neu geladen)
				const members = (this.specialMemberSettings && this.specialMemberSettings.members) || []
				if (!members.some((m) => m.id === this.codenameEditId && m.codenameEditable)) this.codenameEditId = null
				// SPECIAL-Verwaltung 15.12.2026: offenes Fenster „Verwalten“ mit den neuen Serverdaten weiterführen
				if (this.manageMember) {
					const fresh = members.find((m) => m.id === this.manageMember.id)
					this.manageMember = fresh && this.canManage(fresh) ? fresh : null
				}
			},
			/** SPECIAL-Verwaltung 15.12.2026: Knopf „Verwalten“ – Mitglied der eigenen Unit und mindestens ein Recht (Server prüft erneut) */
			canManage: function (member) {
				return !!member && !!member.ownUnit && (!!member.chiefEditable || !!member.commanderEditable || !!member.codenameEditable)
			},
			openManage: function (member) {
				if (!this.canManage(member)) return
				this.manageMember = member
				this.codenameEditId = member.codenameEditable ? member.id : null
				this.codenameInput = member.codenamePart || ""
			},
			closeManage: function () {
				this.manageMember = null
				this.codenameEditId = null
			},
			/** Chief/Commander ernennen (on) oder entziehen – Anzeige folgt der Serverantwort (neue Liste) */
			setRole: function (role, member, on) {
				if (role === 'Chief' ? !member.chiefEditable : !member.commanderEditable) return
				if (on && (role === 'Chief' ? !this.canToggleChief(member) : !this.canToggleCommander(member))) return
				if (role === 'Chief') mp.trigger('laptop_special_setChief', member.id, on)
				else mp.trigger('laptop_special_setCommander', member.id, on)
			},
			// 13.12.2026: Codename eines Unit-Mitglieds der eigenen Fraktion (Server prüft Rang/Chief, Fraktion, Unit, Eindeutigkeit);
			// SPECIAL-Verwaltung 15.12.2026: Eingabe im Fenster „Verwalten“ (openManage ersetzt openCodename)
			// nur Buchstaben, groß (wie der Server speichert); Länge begrenzt maxlength
			sanitizeCodename: function () {
				this.codenameInput = this.codenameInput.replace(/[^\p{L}]/gu, '').toUpperCase()
			},
			// 13.12.2026: Chief/Commander an-/abhaken – Server prüft Rechte, Leitungsrang, Kontingente und antwortet mit neuer Liste
			canToggleChief: function (member) {
				return !!member.chiefEditable && (!member.lead || member.chief)
			},
			canToggleCommander: function (member) {
				return !!member.commanderEditable && ((!member.lead && !member.chief) || member.commander)
			},
			// SPECIAL-Verwaltung 15.12.2026: toggleRole (Kästchen in der Zeile) → setRole (Knöpfe im Fenster „Verwalten“)
			saveCodename: function (member) {
				if (this.codenameInput === "") return
				mp.trigger('laptop_special_setCodename', member.id, this.codenameInput)
			},
			removeCodename: function (member) {
				mp.trigger('laptop_special_setCodename', member.id, "")
				this.codenameInput = ""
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
						if (member.rank > 1){ // 13.12.2026: Server senkt nicht unter Rang 1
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
            path: function(img){
                return laptopIcon(img)
            },
			/** SUFIT 16.12.2026: je Spalte die Breite des längsten Eintrags (alle Zeilen bündig, keine Kürzung) */
			fitMemberColumns: function () {
				const list = this.$refs.memberList
				if (!list) return
				for (const col of ['duty', 'name', 'rank', 'cn', 'role']) {
					// erst zurücksetzen (sonst misst eine ausgeblendete oder breiter gesetzte Spalte falsch)
					list.classList.remove('su_hide_' + col)
					list.style.removeProperty('--su-w-' + col)
					let w = 0
					list.querySelectorAll('.special_mcol_' + col).forEach((el) => { w = Math.max(w, el.scrollWidth) })
					list.style.setProperty('--su-w-' + col, Math.ceil(w) + 'px')
					list.classList.toggle('su_hide_' + col, w === 0)
				}
			}
		},
		updated: function () {
			this.fitMemberColumns()
		},
		mounted: function () {
			this.resultSearchPlayer = []
			this.displayCrimeMenu = []
			this.specialOverview = []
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