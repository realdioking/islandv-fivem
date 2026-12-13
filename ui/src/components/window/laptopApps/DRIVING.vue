<template>
    <div class="fluid-container">
        <!----------------------------------- Fahrschule Navigation Anfang ------------------------------------>
        <div class="fs_comp_bg">
            <div id="app">
                <div class="fs_comp_content_home">
                    <div class="fs_comp_top_bar">
                        <div class="fs_comp_title"><img class="fs_comp_logo" :src="path('dmv.png')"> Department of Motor Vehicles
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
                        <button v-if="hasTabPermission('streifenActive')" @click="makeActive('streifenActive')" class="lap_laptop_btn_null_nav fs_comp_nav_item flex-fill">
                            <i class="fas fa-car-side fs_comp_nav_item_i"></i> Streifen
                        </button>
                        <button v-if="hasTabPermission('manageActive')" @click="makeActive('manageActive')" class="lap_laptop_btn_null_nav fs_comp_nav_item flex-fill">
                            <i class="fas fa-cog fs_comp_nav_item_i"></i> Verwaltung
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

								<!-- Bereich Anfang DEFCON -->
								<div class="fs_comp_db_tile">
									<div class="fs_comp_db_info">DEFCON:</div>
									<div class="fs_comp_db_value_l">
										{{ drivingOverview.defconLevel != null ? drivingOverview.defconLevel : 3 }}
									</div>
								</div>
								<!-- Bereich Ende -->

                            </div>

                            <div class="fs_comp_db_tile_titlebar">Alle Mitarbeiter</div>

                            <div class="fs_comp_content_max">

                                <div class="d-flex flex-row fs_comp_db_tile_wrap">

                                    <!-- Bereich Anfang -->
                                    <div class="fs_comp_db_tile_member" v-for="officer in drivingOverview.officers" v-bind:key="officer.id">
										<div class="fs_comp_db_value_mem_name">{{ officer.name }}</div>
										<div class="fs_comp_db_value_mem_rank">Rang {{ officer.rank }}</div>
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

                    <div id="info" v-show="isActiveTab('givelicActive')">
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

                    <div id="info" v-show="isActiveTab('manageActive')">
                        <div v-if="userFractionID === 4" class="fs_comp_db_tile_titlebar">Einladung</div>
                        <div v-if="userFractionID === 4" class="fs_search">
                            <input class="fs_search_input" type="chat" name="lspdsearch" v-on:keyup.enter="addMemberToFraction()" v-model="addMemberName">
                        </div>

                        <div class="fs_comp_db_tile_titlebar">Befördern & Degradieren</div>

                        <div class="fs_comp_content_max_manage">

                            <div class="fs_emergency_sub" v-for="member in drivingManage.members"
                                v-bind:key="member.id">
                                <div class="fs_emergency_sub_1 col-5">{{ member.name }} <span v-if="member.suspend" class="lspd_suspend_badge" :title="suspendTitle(member)">{{ suspendBadge(member) }}</span></div>
                                <div class="fs_emergency_sub_2 col-2">Rang {{ member.rank }}</div>
                                <div class="fs_emergency_sub_3 col-3"><phone-link :number="member.number" /></div>
                                <div v-if="(userFractionID === 4 && drivingManage.rank >= 10) || (userFractionID === 3 && userFracRank >= userSuspendMinRank)" class="fs_emergency_sub_4 col-auto">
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
                            <div class="lspd_modal_buttons">
                                <button v-if="(userFractionID === 3 && userFracRank >= userSuspendMinRank) && selectedMemberForManage && selectedMemberForManage.id !== drivingManage.currentCharacterId" @click="openSuspendModal(selectedMemberForManage)" type="button" class="lspd_emergency_btn_suspend">Suspendieren</button>
                                <button v-if="userFractionID === 4 && drivingManage.rank >= 10" @click="uprank(selectedMemberForManage)" type="button" class="fs_emergency_btn_rangup">Rank +</button>
                                <button v-if="userFractionID === 4 && drivingManage.rank >= 10" @click="downrank(selectedMemberForManage)" type="button" class="fs_emergency_btn_rangdown">Rank -</button>
                                <button v-if="userFractionID === 4 && drivingManage.rank >= 10" @click="kick(selectedMemberForManage)" type="button" class="fs_emergency_btn_rangdown">Kick</button>
                                <button type="button" class="lspd_modal_btn_cancel" @click="closeManageModal()">Schließen</button>
                            </div>
                        </div>
                    </div>

                    <!-- Modal Suspendierung (FIB 10+ im DRIVING Manage) -->
                    <div v-if="showSuspendModal" class="lspd_modal_overlay" @click.self="closeSuspendModal">
                        <div class="lspd_modal_suspend">
                            <div class="lspd_modal_title">Suspendierung – {{ selectedMemberForSuspend ? selectedMemberForSuspend.name : '' }}</div>
                            <div v-if="suspendCurrentValue" class="lspd_modal_current">Aktuelle Suspendierung: {{ suspendLabel(suspendCurrentValue) }}</div>
                            <div class="lspd_modal_row">
                                <label>Datum & Uhrzeit (bis wann suspendiert):</label>
                                <input type="text" v-model="suspendDateTime" class="lspd_modal_input" placeholder="TT.MM.JJJJ HH:mm" />
                            </div>
                            <div class="lspd_modal_row">
                                <label>Grund (Pflicht beim Suspendieren):</label>
                                <input type="text" v-model="suspendReason" class="lspd_modal_input" maxlength="255" placeholder="Grund der Suspendierung bzw. Aufhebung" />
                            </div>
                            <div class="lspd_modal_buttons">
                                <button type="button" class="lspd_emergency_btn_green" @click="submitSuspend()">Suspendieren</button>
                                <button type="button" class="lspd_emergency_btn_rangdown" @click="removeSuspend()">Aufheben</button>
                                <button type="button" class="lspd_modal_btn_cancel" @click="closeSuspendModal()">Abbrechen</button>
                            </div>
                        </div>
                    </div>

                    <!---------------------------------------- Fahrschule Manage Ende ---------------------------------------->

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

                    <!----------------------------------------- DRIVING Streifen Anfang ------------------------------------->
                    <div id="streifen" v-if="hasTabPermission('streifenActive')" v-show="isActiveTab('streifenActive')">
                        <STREIFEN
                            :fractionId="4"
                            :userFractionId="userFractionID"
                            :eventPrefix="'driving'"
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
                    <!----------------------------------------- DRIVING Streifen Ende -------------------------------------->

                </div>

            </div>
        </div>
    </div>
</template>

<script>
    import { suspendBadge, suspendLabel, suspendTitle } from "./suspension-format.js"
    import Windows from "../../windows.js"
    import MemberRights from "./MemberRights.vue"
    import MemberServiceNumber from "./MemberServiceNumber.vue"
    import RUNDMELDUNG from "./RUNDMELDUNG.vue"
    import STREIFEN from "./STREIFEN.vue"
    import { hasTabPermission, LAPTOP_TYPES, TABS } from "../../../../../src/shared/laptop-permissions.js"

    export default Windows.register({
        name: 'DRIVING',
        components: {
            MemberRights,
            MemberServiceNumber,
            RUNDMELDUNG,
            STREIFEN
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
                showSuspendModal: false,
                selectedMemberForSuspend: null,
                suspendDateTime: "", suspendReason: "",
                showManageModal: false,
                selectedMemberForManage: null,
                suspendCurrentValue: "",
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
                    return hasTabPermission(LAPTOP_TYPES.DRIVING, this.userFractionID, tabName, this.userFracRank, this.userFmedic, this.userSuspendMinRank);
                };
            }
        },
        methods: {
            refreshStreifen: function() {
                mp.trigger('laptop_driving_streifenActive');
            },
            makeActive: function(val) {
                // Prüfe Berechtigung bevor Tab geöffnet wird
                if (!this.hasTabPermission(val)) {
                    return;
                }
                this.choice = val;
                mp.trigger("laptop_driving_" + val)
                if (val === 'streifenActive') {
                    mp.trigger('laptop_driving_streifenActive')
                }
            },
            setUserFractionID: function(fractionID, fracRank = 0, fmedic = false, suspendMinRank = 10) {
                this.userFractionID = fractionID;
                this.userFracRank = fracRank || 0;
                this.userFmedic = fmedic || false; this.userSuspendMinRank = Number(suspendMinRank) || 10;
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
                return 'icons/laptop/'+img
            },
            setHomeActiveData: function(data){
                this.drivingOverview = JSON.parse(JSON.stringify(data))
            },
            setManageActive: function(data){
                this.drivingManage = JSON.parse(JSON.stringify(data))
            },
            setServices: function(data){
                this.drivingServices = JSON.parse(JSON.stringify(data))
            },
            giveLicense: function(id){
                mp.trigger("laptop_driving_givelicense", this.giveLicenseTo, id)
                this.giveLicenseTo = ""
            },
			kick(member) {
				if (this.drivingManage.rank >= 10) {
					if (this.drivingManage.rank > member.rank) {
						mp.trigger('laptop_driving_kick', member.accountID)
					}
				}
			},
			uprank(member) {
				if (this.drivingManage.rank >= 10) {
					if ((this.drivingManage.rank - member.rank) >= 2) {
						member.rank += 1
						mp.trigger('laptop_driving_uprank', member.accountID)
					}
				}
			},
			downrank: function (member) {
				if (this.drivingManage.rank >= 10) {
					if (this.drivingManage.rank > member.rank) {
						// 12.12.2026: Server senkt nicht unter Rang 1 – lokal ebenso (vorher fälschlich Rang 0 angezeigt)
						if (member.rank > 1){
							member.rank -= 1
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
            setStreifen: function(window, data){
                if (window !== "streifen") return;
                const parsedStreifen = JSON.parse(data);
                
                // Filter: Only show DRIVING (fractionID: 4) patrols; exclude Special-tab-created ones
                const filteredStreifen = parsedStreifen.filter(s => s.fractionID === 4 && !s.createdInSpecial);
                
                filteredStreifen.forEach(s => {
                    if (!s.status) {
                        s.status = "available";
                    }
                });
                const oldLength = this.streifen.length;
                this.streifen = filteredStreifen;
                if (this.showCreateModal && parsedStreifen.length > oldLength) {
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
                mp.trigger("laptop_driving_streifen_update", this.selectedStreifen.id, name, id);
                this.showEditModal = false;
                this.refreshStreifen();
            },
            createStreifen: function() {
                const name = this.newStreifenName ? this.newStreifenName.trim() : "";
                const id = this.newVehicleId ? Number(this.newVehicleId) : null;
                if (!name || name.length < 2) return;
                if (!id || isNaN(id) || id <= 0) return;
                mp.trigger("laptop_driving_streifen_create", name, id);
                this.newStreifenName = "";
                this.newVehicleId = "";
                this.refreshStreifen();
            },
            addMember: function() {
                if (!this.selectedStreifen) return;
                const name = this.memberName ? this.memberName.trim().replace(/\s+/g, " ") : "";
                if (!name || name.length < 3) return;
                if (this.selectedStreifen.members && this.selectedStreifen.members.includes(name)) return;
                mp.trigger("laptop_driving_streifen_addMember", this.selectedStreifen.id, name);
                this.showMemberModal = false;
                this.memberName = "";
                this.refreshStreifen();
            },
            removeMember: function(name) {
                if (!this.selectedStreifen) return;
                mp.trigger("laptop_driving_streifen_removeMember", this.selectedStreifen.id, name);
                this.refreshStreifen();
            },
            ortenStreifen: function() {
                if (!this.selectedStreifen) return;
                mp.trigger("laptop_driving_streifen_orten", this.selectedStreifen.id);
            },
            anforderungSenden: function() {
                if (!this.selectedStreifen) return;
                mp.trigger("laptop_driving_streifen_anforderung", this.selectedStreifen.id);
            },
            deleteStreifen: function() {
                if (!this.selectedStreifen) return;
                mp.trigger("laptop_driving_streifen_delete", this.selectedStreifen.id);
                this.selectedStreifen = null;
                this.refreshStreifen();
            },
            setStatus: function(status) {
                if (!this.selectedStreifen) return;
                mp.trigger("laptop_driving_streifen_setStatus", this.selectedStreifen.id, status);
                this.refreshStreifen();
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
            openManageModal: function(member) {
                this.selectedMemberForManage = member;
                this.showManageModal = true;
            },
            closeManageModal: function() {
                this.showManageModal = false;
                this.selectedMemberForManage = null;
            },
            openSuspendModal: function(member) {
                if (typeof mp === 'undefined' || !mp.trigger) return;
                this.selectedMemberForSuspend = member;
                this.suspendCurrentValue = member.suspend || "";
                this.suspendDateTime = ""; this.suspendReason = "";
                this.showSuspendModal = true;
                mp.trigger('laptop_fib_getSuspend', member.id);
            },
            closeSuspendModal: function() {
                this.showSuspendModal = false;
                this.selectedMemberForSuspend = null;
                this.suspendDateTime = ""; this.suspendReason = "";
                this.suspendCurrentValue = "";
            },
            suspendLabel: suspendLabel,
            suspendBadge: suspendBadge,
            suspendTitle: suspendTitle,
            formatSuspend: function(s) {
                if (!s) return "";
                if (String(s).indexOf("9999-") === 0) return "unbefristet"; // 13.12.2026: unbefristet (shared/suspension.ts)
                var d = s.replace(" ", "T");
                if (d.length >= 16) return d.slice(8, 10) + "." + d.slice(5, 7) + "." + d.slice(0, 4) + " " + d.slice(11, 16);
                return s;
            },
            parseGermanDateTime: function(s) {
                if (!s || typeof s !== 'string') return null;
                s = s.trim();
                var m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2}):(\d{2})$/);
                if (m) {
                    var d = parseInt(m[1], 10), mo = parseInt(m[2], 10), y = parseInt(m[3], 10);
                    var h = parseInt(m[4], 10), min = parseInt(m[5], 10);
                    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && h >= 0 && h <= 23 && min >= 0 && min <= 59)
                        return y + "-" + (mo < 10 ? "0" : "") + mo + "-" + (d < 10 ? "0" : "") + d + " " + (h < 10 ? "0" : "") + h + ":" + (min < 10 ? "0" : "") + min;
                }
                return null;
            },
            submitSuspend: function() {
                if (typeof mp === 'undefined' || !mp.trigger || !this.selectedMemberForSuspend) return;
                var dt = this.suspendDateTime;
                if (!dt) return;
                var str = this.parseGermanDateTime(dt);
                if (!str) return;
                var reason = String(this.suspendReason || "").trim();
                if (reason.length < 3) { mp.trigger("notification_send", JSON.stringify({ color: "red", header: "Fehler", text: "Bitte einen Grund angeben (mindestens 3 Zeichen).", time: 5000 })); return; }
                mp.trigger('laptop_fib_setSuspend', this.selectedMemberForSuspend.id, str, 4, reason);
                this.closeSuspendModal();
                mp.trigger('laptop_driving_manageActive');
            },
            removeSuspend: function() {
                if (typeof mp === 'undefined' || !mp.trigger || !this.selectedMemberForSuspend) return;
                mp.trigger('laptop_fib_setSuspend', this.selectedMemberForSuspend.id, "", 4, String(this.suspendReason || "").trim());
                this.closeSuspendModal();
                mp.trigger('laptop_driving_manageActive');
            },
            setSuspendData: function(characterId, suspendStr) {
                if (this.showSuspendModal && this.selectedMemberForSuspend && this.selectedMemberForSuspend.id === characterId) {
                    this.suspendCurrentValue = suspendStr || "";
                }
            }
        },
        mounted: function () {
            this.drivingServices = []
            this.drivingManage = []
            this.drivingOverview = []
            // Event-Listener für Fraction-ID, Rank und fmedic (RageMP)
            if (typeof mp !== 'undefined' && mp.events) {
                mp.events.add('laptop_setUserFractionID', (fractionID, fracRank = 0, fmedic = false, suspendMinRank = 10) => {
                    const fid = fractionID === -1 ? null : fractionID;
                    this.setUserFractionID(fid, fracRank, fmedic, suspendMinRank);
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