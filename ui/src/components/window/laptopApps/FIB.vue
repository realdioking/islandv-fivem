<template>
    <div class="fluid-container">

        <!----------------------------------- FIB Navigation Anfang ------------------------------------>
        <div class="fib_comp_bg">
            <div id="app">
                <div class="fib_comp_content_home">
                    <div class="fib_comp_top_bar">
                        <div class="fib_comp_title"><img class="fib_comp_logo" v-bind:src="path('fib.png')">
                            Federal Investigation Bureau</div>
                    </div>
                    <div class="fib_comp_sub_bar">
                        <button @click="makeActive('fibhomeActive')" class="lap_laptop_btn_null_nav fib_comp_nav_item flex-fill">
                            <i class="fas fa-home fib_comp_nav_item_i"></i> Übersicht
                        </button>
                        <button v-if="hasTabPermission('searchActive')" @click="makeActive('searchActive')" class="lap_laptop_btn_null_nav fib_comp_nav_item flex-fill">
                            <i class="fas fa-users fib_comp_nav_item_i"></i> Akte
                        </button>
                        <button v-if="hasTabPermission('vehicleActive')" @click="makeActive('vehicleActive')" class="lap_laptop_btn_null_nav fib_comp_nav_item flex-fill">
                            <i class="fas fa-car fib_comp_nav_item_i"></i> Kennzeichen
                        </button>
                        <button v-if="hasTabPermission('servicesActive')" @click="makeActive('servicesActive')" class="lap_laptop_btn_null_nav fib_comp_nav_item flex-fill">
                            <i class="fas fa-users fib_comp_nav_item_i"></i> Notrufe
                        </button>
                        <button v-if="hasTabPermission('notification')" @click="makeActive('notification')" class="lap_laptop_btn_null_nav fib_comp_nav_item flex-fill">
                            <i class="fas fa-cog fib_comp_nav_item_i"></i> Rundmeldungen
                        </button>
                        <button v-if="hasTabPermission('prisonActive')" @click="makeActive('prisonActive')"
                            class="lap_laptop_btn_null_nav fib_comp_nav_item flex-fill">
                            <i class="fas fa-stopwatch fib_comp_nav_item_i"></i> Häftlinge
                        </button>
                        <button v-if="hasTabPermission('streifenActive')" @click="makeActive('streifenActive')" class="lap_laptop_btn_null_nav fib_comp_nav_item flex-fill">
                            <i class="fas fa-car-side fib_comp_nav_item_i"></i> Streifen
                        </button>
                        <button v-if="hasTabPermission('einsatzActive')" @click="makeActive('einsatzActive')" class="lap_laptop_btn_null_nav fib_comp_nav_item flex-fill">
                            <i class="fas fa-clipboard-list fib_comp_nav_item_i"></i> Einsatz
                        </button>
                        <button v-if="hasTabPermission('fibMostWanted')" @click="makeActive('fibMostWanted')" class="lap_laptop_btn_null_nav fib_comp_nav_item flex-fill">
                            <i class="fas fa-map-marker-alt fib_comp_nav_item_i"></i> Gesucht
                        </button>
                        <!-- Reiter „Ortung“ entfernt (Betreiberwunsch 13.12.2026): Orten jetzt im Reiter „Gesucht“ -->
                        <button v-if="hasTabPermission('warrantsActive')" @click="makeActive('warrantsActive')" class="lap_laptop_btn_null_nav fib_comp_nav_item flex-fill">
                            <i class="fas fa-gavel fib_comp_nav_item_i"></i> Haftbefehle
                        </button>
                        <!-- LAPSTAFF 14.12.2026: Reiter „Dienstzeiten“ entfernt – jetzt Knopf „Dienstzeiten“ je Mitglied im Reiter „Verwaltung“ -->
                        <button v-if="hasTabPermission('fibmanageActive')" @click="makeActive('fibmanageActive')" class="lap_laptop_btn_null_nav fib_comp_nav_item flex-fill">
                            <i class="fas fa-cog fib_comp_nav_item_i"></i> Verwaltung
                        </button>
                    </div>

                    <!----------------------------------- FIB Navigation Ende ------------------------------------>

                    <!----------------------------------- FIB Dashboard Anfang ----------------------------------->
                    <div id="home" v-show="isActiveTab('fibhomeActive')">

                        <div class="d-flex flex-column">

                            <div class="d-flex flex-row">

                                <div class="fib_comp_db_sideinfo fib_comp_db_sideinfo_fib">Status</div>

                                <!-- Bereich Anfang -->
                                <div class="fib_comp_db_tile">
                                    <div class="fib_comp_db_value_a">{{ fibOverview.duty+fibOverview.offduty }}</div>
                                    <div class="fib_comp_db_info">Beamte Insgesamt</div>
                                </div>
                                <!-- Bereich Ende -->

                                <!-- Bereich Anfang -->
                                <div class="fib_comp_db_tile">
                                    <div class="fib_comp_db_value_c">{{ fibOverview.duty }}</div>
                                    <div class="fib_comp_db_info">Beamte im Dienst</div>
                                </div>
                                <!-- Bereich Ende -->

                                <!-- Bereich Anfang -->
                                <div class="fib_comp_db_tile">
                                    <div class="fib_comp_db_value_o">{{ fibOverview.offduty }}</div>
                                    <div class="fib_comp_db_info">Beamte außer Dienst</div>
                                </div>
                                <!-- Bereich Ende -->

								<!-- Bereich Anfang -->
								<div class="fib_comp_db_tile">
									<div class="fib_comp_db_info">Leitstelle:</div>
									<div class="fib_comp_db_value_l">
										{{ fibOverview.leitstelle ? fibOverview.leitstelle : 'Leitstelle nicht besetzt' }}
									</div>
								</div>
								<!-- Bereich Anfang DEFCON (DEFCON per Laptop 14.12.2026: Berechtigte – SAPD/FIB/Regierung/Army ab defcon.laptopMinRank – sehen die
								     Auswahl 1–5 mit Bestätigungsdialog; Prüfung serverseitig in fraction/defcon.ts; Kachelgröße wie bisher, Muster lspd_patrol_tile) -->
								<div class="fib_comp_db_tile" :class="{ lspd_patrol_tile: fibOverview.canSetDefcon }">
									<div class="fib_comp_db_info">DEFCON:</div>
									<div v-if="fibOverview.canSetDefcon" class="lspd_defcon_row">
										<button v-for="lvl in defconLevels" :key="lvl" type="button" class="lspd_defcon_btn"
											:class="{ lspd_defcon_btn_active: lvl === defconCurrent(fibOverview) }" :disabled="lvl === defconCurrent(fibOverview)"
											:title="lvl === defconCurrent(fibOverview) ? 'Aktuelle Stufe' : 'DEFCON ' + lvl + ' ausrufen'" @click="askDefcon(lvl)">{{ lvl }}</button>
									</div>
									<div v-else class="fib_comp_db_value_l">
										{{ fibOverview.defconLevel != null ? fibOverview.defconLevel : 3 }}
									</div>
								</div>
								<!-- Modal DEFCON-Bestätigung (DEFCON per Laptop 14.12.2026): erst „Ausrufen“ sendet laptop_defcon_set -->
								<div v-if="defconConfirm" class="fib_modal_overlay" @click.self="cancelDefcon">
									<div class="fib_modal_suspend">
										<div class="fib_modal_title">DEFCON ausrufen</div>
										<div class="lspd_defcon_confirm_text">{{ defconConfirmText(defconConfirm) }}</div>
										<div class="fib_modal_buttons">
											<button type="button" class="lspd_defcon_confirm_btn" @click="confirmDefcon">DEFCON {{ defconConfirm }} ausrufen</button>
											<button type="button" class="fib_modal_btn_cancel" @click="cancelDefcon">Abbrechen</button>
										</div>
									</div>
								</div>
								<!-- Bereich Ende -->
								
								<!-- Bereich Anfang Army-Streifendienst (ARMYPAT 14.12.2026; LAPSTAFF 14.12.2026: Kachel wie LEITSTELLE/DEFCON – Inhalt bleibt innerhalb, voller Text als Tooltip) -->
								<div class="fib_comp_db_tile lspd_patrol_tile" v-if="fibOverview.patrolClearance" :title="patrolTitle(fibOverview.patrolClearance)">
									<div class="fib_comp_db_info">Army-Streifendienst:</div>
									<div class="lspd_patrol_row">
										<span class="lspd_patrol_status" :class="fibOverview.patrolClearance.active ? 'lspd_patrol_on' : 'lspd_patrol_off'">{{ patrolStatus(fibOverview.patrolClearance) }}</span>
										<!-- Erteilen/Entziehen ab Rang 8 im Dienst – Prüfung serverseitig (fraction/army-patrol.ts) -->
										<template v-if="fibOverview.patrolClearance.canManage">
											<button v-if="!fibOverview.patrolClearance.active" @click="setPatrolClearance(true)" type="button" class="lspd_patrol_btn lspd_patrol_btn_on">Erteilen</button>
											<button v-else-if="!fibOverview.patrolClearance.locked" @click="setPatrolClearance(false)" type="button" class="lspd_patrol_btn lspd_patrol_btn_off">Entziehen</button>
											<i v-else class="fas fa-lock lspd_patrol_lock" title="Entzug erst ab DEFCON 4"></i>
										</template>
									</div>
									<div class="lspd_patrol_sub">{{ patrolShort(fibOverview.patrolClearance) }}</div>
								</div>
								<!-- Bereich Ende -->

                            </div>

                            <div class="fib_comp_db_tile_titlebar">Alle Beamte</div>

                            <div class="fib_comp_content_max">

                                <div class="d-flex flex-row fib_comp_db_tile_wrap">

                                    <!-- Bereich Anfang -->
                                    <div class="fib_comp_db_tile_member" v-for="officer in fibOverview.officers">
                                        <div class="fib_comp_db_value_mem_name">{{ officer.name }}</div>
                                        <div class="fib_comp_db_value_mem_rank">Rang {{ officer.rank }}</div>
                                        <div class="fib_comp_db_value_mem_rankname">{{ officer.rankname }}</div>
                                        <div class="d-flex flex-row">
                                            <div class="fib_comp_db_value_mem_number text-left flex-fill">
                                                DN: {{ officer.id }}</div>
                                            <div class="fib_comp_db_value_mem_phonenumber text-center flex-fill">
                                                Tel. <phone-link :number="officer.phone" /></div>
                                            <div
                                                class="fib_comp_db_value_mem_duty text-right flex-fill"
                                                :style="{ color: officer.duty == 1 ? '#006617' : '#66000a' }"
                                                >
                                                {{ officer.duty == 1 ? "Im Dienst" : "Nicht im Dienst" }}
                                            </div>
                                        </div>
									    <div class="fib_comp_db_value_mem_funkcanal">Funk: {{ officer.funkChannel }}</div>
                                    </div>
                                    <!-- Bereich Ende -->

                                </div>
                            </div>
                        </div>
                    </div>

                    <!------------------------------------ FIB Dashboard Ende ------------------------------------>

                    <!------------------------------------ FIB Notrufe Anfang ------------------------------------>

					<div id="info" v-show="isActiveTab('servicesActive')">
						<div class="lspd_comp_db_tile_titlebar">Notrufe</div>
						<div class="lspd_comp_content_max_services">
							<div class="lspd_emergency_sub" v-for="call in fibEmergency" v-bind:key="call.id">
								<div class="lspd_emergency_sub_1 col-2">{{ call.name }} <span v-if="call.fractionTag && call.fractionTag !== '(SAPD)'" style="color: #888; font-size: 0.9em;">{{ call.fractionTag }}</span></div>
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

                    <!------------------------------------ FIB Notrufe Ende -------------------------------------->

                    <!------------------------------------ FIB Person Anfang ------------------------------------->
                    <div v-if="hasTabPermission('searchActive') || hasTabPermission('detailActive') || hasTabPermission('createcaseActive')">
                        <AKTE 
                            :fractionId="3" 
                            :eventPrefix="'fib'" 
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
                    <!----------------------------------------- FIB Person Ende --------------------------------------->

                    <!-- Haftbefehle des DOJ (13.12.2026, server/laptop/warrants.ts) -->
                    <div v-if="hasTabPermission('warrantsActive')" v-show="isActiveTab('warrantsActive')">
                        <WARRANTS :active="isActiveTab('warrantsActive')" ref="warrantsComponent" />
                    </div>

                    <!------------------------------------ FIB Kennzeichen Anfang ------------------------------------->
                    <div id="info" v-if="hasTabPermission('vehicleActive')" v-show="isActiveTab('vehicleActive')">
                        <KENNZEICHEN
                            :fractionId="3"
                            :eventPrefix="'fib'"
                            :activeTab="choice"
                            @search-vehicle="searchVehicle"
                            ref="kennzeichenComponent"
                        />
                    </div>
                    <!----------------------------------------- FIB Kennzeichen Ende --------------------------------------->

                    <!------------------------------------ FIB Rundmeldung Anfang ------------------------------------->
                    <div id="info" v-if="hasTabPermission('notification')" v-show="isActiveTab('notification')">
                        <RUNDMELDUNG
                            :fractionId="3"
                            :eventPrefix="'fib'"
                            :activeTab="choice"
                            @send-notification="sendNotification"
                            @announce-zone="announceZone"
                            @cancel-zone="cancelZone"
                            @get-zones="getZones"
                            ref="rundmeldungComponent"
                        />
                    </div>
                    <!----------------------------------------- FIB Rundmeldung Ende --------------------------------------->

                    <!------------------------------------ FIB Prison Anfang ------------------------------------>
                    <div id="info" v-if="hasTabPermission('prisonActive')" v-show="isActiveTab('prisonActive')">
                        <div class="fib_comp_db_tile_titlebar">Häftlinge</div>
                        <div class="fib_comp_content_max_services">
                            <div class="fib_emergency_sub" v-for="prison in fibPrison" v-bind:key="prison.id">
                                <div class="fib_emergency_sub_1 col-6 text-left">{{ prison.name }}</div>
                                <div class="fib_emergency_sub_2 col-6 text-right">{{ prison.time }} HE verbleibend</div>
                            </div>
                        </div>
                    </div>
                    <!------------------------------------ FIB Prison Ende -------------------------------------->

                    <!------------------------------------ FIB Streifen Anfang ------------------------------------->
                    <div id="info" v-if="hasTabPermission('streifenActive')" v-show="isActiveTab('streifenActive')">
                        <STREIFEN
                            :fractionId="3"
                            :userFractionId="userFractionID"
                            :eventPrefix="'fib'"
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
                    <!----------------------------------------- FIB Streifen Ende --------------------------------------->

                    <!------------------------------------ FIB Einsatz Anfang ------------------------------------->
                    <div id="info" v-if="hasTabPermission('einsatzActive')" v-show="isActiveTab('einsatzActive')">
                        <EINSATZ
                            :fractionId="3"
                            :eventPrefix="'fib'"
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
                    <!------------------------------------ FIB Einsatz Ende -------------------------------------->

                    <!------------------------------------ FIB Notrufe Anfang ------------------------------------>

                    <!-- Gesucht (13.12.2026, server/laptop/wanted.ts): nur Online-Spieler mit offenen HE, offenen Bußgeldern ab Grenze
                         oder aktivem Haftbefehl. Der frühere Reiter „Ortung“ ist hier aufgegangen: freie Namenseingabe oben (wie bisher),
                         Betreiberwunsch 13.12.2026: Knopf „Orten“ je Zeile und die Angabe „HE“/„Bußgeld“ daneben entfernt
                         (Orten weiter über das Namensfeld oben; „Haftbefehl“ bleibt als einziger Hinweis). Flex-Spalte mit fester Höhe bis Oberkante Taskleiste (wie AKTE.vue/laptop_akte.css);
                         Titel, Ortungsfeld und Meldung fest, nur die Liste scrollt. Klick auf eine Zeile öffnet die Akte. -->
                    <div id="info" class="fib_wanted_view" v-if="hasTabPermission('fibMostWanted')" v-show="isActiveTab('fibMostWanted')">
                        <!-- Ortung genau wie im früheren Reiter „Ortung“ (Stand vor 1acda53): Titelleiste, Eingabefeld, Meldungen -->
                        <div class="fib_comp_db_tile_titlebar">Person orten</div>
                        <div class="fib_search">
                            <input class="fib_search_input" type="chat" name="lspdsearch" v-on:keyup.enter="locatePlayer()"  v-model="locatePlayerName">
                        </div>
                        <div class="fib_wanted_locate_msgs" v-if="locateReason >= 1 && locateReason <= 5">
                            <div v-if="locateReason == 1" class="fib_search_success">Person erfolgreich geortet!</div>
                            <div v-if="locateReason == 2" class="fib_search_warning">Verbindung konnte nicht hergestellt werden!</div>
                            <div v-if="locateReason == 3" class="fib_search_warning">Ortung derzeit nicht möglich!</div>
                            <div v-if="locateReason == 4" class="fib_search_warning">Weitere Ortung noch nicht möglich!</div>
                            <div v-if="locateReason == 5" class="fib_search_warning">Person im Funkloch!</div>
                        </div>

                        <!-- darunter die Liste: höchste HE zuerst, bei gleicher HE höheres Bußgeld (Server sortiert) -->
                        <div class="fib_comp_db_tile_titlebar">Gesuchte Personen ({{ wanted.length }})</div>

                        <div class="fib_wanted_list">
                            <div class="fib_wanted_empty" v-if="wanted.length === 0">Derzeit wird niemand gesucht.</div>
                            <div class="fib_wanted_row" v-for="member in wanted" v-bind:key="member.id"
                                :class="{ fib_wanted_row_link: hasTabPermission('detailActive') }"
                                :title="hasTabPermission('detailActive') ? 'Akte öffnen' : ''"
                                @click="openWantedAkte(member)">
                                <div class="fib_wanted_name">{{ member.name }}</div>
                                <div class="fib_wanted_cell">Hafteinheiten {{ member.time }}</div>
                                <div class="fib_wanted_cell">Bußgelder {{ $money(member.money) }} $</div>
                                <div class="fib_wanted_reason">{{ wantedReason(member) }}</div>
                            </div>
                        </div>
                    </div>

                    <!---------------------------------------- FIB Manage Ende ---------------------------------------->


                    <!----------------------------------------- FIB Manage Anfang ------------------------------------->

                    <!-- LAPSTAFF 14.12.2026: Fenster „Dienstzeiten“/„Protokoll“ (StaffRecords.vue, enthält DUTYTIME.vue und SERVICELOG.vue) -->
                    <StaffRecords ref="staffRecords" />
                    <div id="info" v-if="hasTabPermission('fibmanageActive')" v-show="isActiveTab('fibmanageActive')">
                        <div class="fib_comp_db_tile_titlebar">Einladung</div>
                        <div class="fib_search">
                            <input class="fib_search_input" type="chat" name="lspdsearch" v-on:keyup.enter="addMemberToFraction()" v-model="invitePlayerName">
                        </div>

                        <div class="fib_comp_db_tile_titlebar">Befördern & Degradieren</div>

                        <div class="fib_comp_content_max_manage">

                            <div class="fib_emergency_sub" v-for="member in fibManage.members"
								v-bind:key="member.id">
								<div class="fib_emergency_sub_1 text-left col-5">{{ member.name }} <span v-if="member.suspend" class="fib_suspend_badge" :title="suspendTitle(member)">{{ suspendBadge(member) }}</span></div>
								<div class="fib_emergency_sub_2 text-left col-2">Rang {{ member.rank }}</div>
								<div class="fib_emergency_sub_3 text-left col-3"><phone-link :number="member.number" /></div>
								<!-- LAPSTAFF 14.12.2026: Dienstzeiten (eigene immer, andere ab Rang 10) und Protokoll (ab Rang 10) – Server prüft -->
								<div class="col-auto px-1"><MemberStaffButtons :settings="fibManage" :member="member" @open="$refs.staffRecords.open($event)" /></div>
								<div v-if="fibManage.rank >= 10" class="fib_emergency_sub_4 col-auto">
                                    <button @click="openManageModal(member)" type="submit" class="fib_emergency_btn_manage">Verwalten</button>
                                </div>
                            </div>
                        </div>

                        <!-- 13.12.2026: Suspendierung von Beamten aller Staatsfraktionen (FIB ab Rang fib.suspendMinRank) -->
                        <FibSuspensions ref="suspensions" :active="isActiveTab('fibmanageActive')" />
                    </div>

                    <!-- Modal Verwalten – alle Verwaltungsfunktionen pro Mitglied -->
                    <div v-if="showManageModal" class="fib_modal_overlay" @click.self="closeManageModal">
                        <div class="fib_modal_suspend">
                            <div class="fib_modal_title">Verwalten – {{ selectedMemberForManage ? selectedMemberForManage.name : '' }}</div>
                            <MemberRights v-if="selectedMemberForManage" ref="memberRights" :accountId="selectedMemberForManage.accountID" />
                            <MemberServiceNumber v-if="selectedMemberForManage" ref="serviceNumber" :accountId="selectedMemberForManage.accountID" />
                            <IslapicAccessButton v-if="selectedMemberForManage" ref="islapicAccess" kind="faction" :accountId="selectedMemberForManage.accountID" />
                            <div class="fib_modal_buttons">
                                <button v-if="fibManage.unitManage" @click="gtf(selectedMemberForManage)" type="button"
                                    :class="{ 'fib_emergency_btn_rangup' : selectedMemberForManage && selectedMemberForManage.gtf, 'fib_emergency_btn_rangdown' : selectedMemberForManage && !selectedMemberForManage.gtf }">HRT</button>
                                <button v-if="fibManage.rank >= 10" @click="civilduty(selectedMemberForManage)" type="button"
                                    :class="{ 'fib_emergency_btn_rangup' : selectedMemberForManage && selectedMemberForManage.civilduty, 'fib_emergency_btn_rangdown' : selectedMemberForManage && !selectedMemberForManage.civilduty }">Zivildienst</button>
                                <button v-if="fibManage.rank >= 11" @click="fmedic(selectedMemberForManage)" type="button"
                                    :class="{ 'fib_emergency_btn_rangup' : selectedMemberForManage && selectedMemberForManage.fmedic, 'fib_emergency_btn_rangdown' : selectedMemberForManage && !selectedMemberForManage.fmedic }">FMEDIC</button>
                                <button v-if="fibManage.rank >= userSuspendMinRank && selectedMemberForManage && selectedMemberForManage.id !== fibManage.currentCharacterId && selectedMemberForManage.rank < fibManage.rank" @click="openSuspendModal(selectedMemberForManage)" type="button" class="fib_emergency_btn_suspend">Suspendieren</button>
                                <button v-if="fibManage.rank >= 10" @click="uprank(selectedMemberForManage)" type="button" class="fib_emergency_btn_rangup">Rank +</button>
                                <button v-if="fibManage.rank >= 10" @click="downrank(selectedMemberForManage)" type="button" class="fib_emergency_btn_rangdown">Rank -</button>
                                <button v-if="fibManage.rank >= 10" @click="kick(selectedMemberForManage)" type="button" class="fib_emergency_btn_rangdown">Kick</button>
                                <button type="button" class="fib_modal_btn_cancel" @click="closeManageModal()">Schließen</button>
                            </div>
                        </div>
                    </div>

                    <!-- Modal Suspendierung (FIB ab fib.suspendMinRank) – Formular SuspendDialog.vue, Wünsche Runde 7 (13.12.2026) -->
                    <div v-if="showSuspendModal" class="fib_modal_overlay" @click.self="closeSuspendModal">
                        <div class="fib_modal_suspend">
                            <div class="fib_modal_title">Suspendierung – {{ selectedMemberForSuspend ? selectedMemberForSuspend.name : '' }}</div>
                            <SuspendDialog :member="selectedMemberForSuspend" :refresh-fraction-id="3" @close="closeSuspendModal" />
                        </div>
                    </div>

                    <!---------------------------------------- FIB Manage Ende ---------------------------------------->



                </div>


            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../../windows.js"
    import { DEFCON_LEVELS, defconConfirmText, defconCurrent, withDefconLevel } from "./defcon-format.js" // DEFCON per Laptop 14.12.2026
    import { patrolShort, patrolStatus, patrolTitle } from "./patrol-clearance-format.js" // LAPSTAFF 14.12.2026
    import MemberRights from "./MemberRights.vue"
    import MemberServiceNumber from "./MemberServiceNumber.vue"
    import IslapicAccessButton from "./IslapicAccessButton.vue"
    import FibSuspensions from "./FibSuspensions.vue"
    import { suspendBadge, suspendTitle } from "./suspension-format.js"
    import SuspendDialog from "./SuspendDialog.vue"
    import AKTE from "./AKTE.vue"
    import KENNZEICHEN from "./KENNZEICHEN.vue"
    import RUNDMELDUNG from "./RUNDMELDUNG.vue"
    import StaffRecords from "./StaffRecords.vue"
    import MemberStaffButtons from "./MemberStaffButtons.vue"
    import STREIFEN from "./STREIFEN.vue"
    import EINSATZ from "./EINSATZ.vue"
    import WARRANTS from "./WARRANTS.vue"
    import { hasTabPermission, LAPTOP_TYPES, TABS } from "../../../../../src/shared/laptop-permissions.js"

    export default Windows.register({
        name: 'FIB',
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
            FibSuspensions,
            AKTE,
            KENNZEICHEN,
            RUNDMELDUNG,
            STREIFEN,
            EINSATZ,
            WARRANTS
        },
        data() {
            return {
                defconLevels: DEFCON_LEVELS, // DEFCON per Laptop 14.12.2026: Knöpfe der DEFCON-Kachel
                defconConfirm: 0, // Stufe im Bestätigungsdialog (0 = geschlossen)
                choice: 'fibhomeActive', // Home is chosen by default
				allowSwitch: true,
                userFractionID: null, // Wird vom Backend gesetzt
                userFracRank: 0, // Wird vom Backend gesetzt
                userFmedic: false, // Wird vom Backend gesetzt
                userSuspendMinRank: 10, // fib.suspendMinRank vom Server (13.12.2026)
				fibOverview: {
                    duty: 0,
                    offduty: 0,
                    leitstelle: "",
                    officers: []
                },
                fibManage: {
                    /*rank: 12,
                    members: [
                        { rank: 1, name: "Thoams Maser"},
                        { rank: 2, name: "Sam Ben"},
                    ]*/
                },
                wanted: [],
                locatePlayerName: "",
                locateReason: 0,
                invitePlayerName: "",
                fibPrison: [],
                fibEmergency: [],
                // Testdaten nur im Browser (npm run serve)
                testCharacterId: 999,
                testCharacterSearch: { id: 999, name: "Max Mustermann" },
                testCharacterDetail: {
                    id: 999,
                    firstname: "Max",
                    lastname: "Mustermann",
                    house: "Teststraße 1",
                    belong: "FIB Test",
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
                },
                streifen: [],
                selectedStreifen: null,
                einsätze: [],
                showEinsatzCreateModal: false,
                showEinsatzEditModal: false,
                showCreateModal: false,
                showMemberModal: false,
                showEditModal: false,
                newStreifenName: "",
                newVehicleId: 0,
                memberName: "",
                editStreifenName: "",
                editVehicleId: 0,
                showSuspendModal: false,
                selectedMemberForSuspend: null,
                showManageModal: false,
                selectedMemberForManage: null
            }
        },
        computed: {
            // Übersicht ist immer sichtbar
            hasTabPermission() {
                return (tabName) => {
                    // Übersicht ist immer sichtbar
                    if (tabName === 'fibhomeActive' || tabName === 'homeActive') {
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
                    // Wenn es die eigene Fraction ist (FIB), erlauben wir alle Tabs
                    if (this.userFractionID === 3) {
                        return true;
                    }
                    return hasTabPermission(LAPTOP_TYPES.FIB, this.userFractionID, tabName, this.userFracRank, this.userFmedic, this.userSuspendMinRank);
                };
            }
        },
        methods: {
        	defconConfirmText, // DEFCON per Laptop 14.12.2026 (defcon-format.js)
        	defconCurrent,
        	// Knopf 1–5: Bestätigungsdialog öffnen (aktuelle Stufe ist gesperrt)
        	askDefcon: function (level) {
        	    if (level !== this.defconCurrent(this.fibOverview)) this.defconConfirm = level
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
        	    this.fibOverview = withDefconLevel(this.fibOverview, level)
        	},
        	patrolShort, // LAPSTAFF 14.12.2026: Kachel „Army-Streifendienst“ (patrol-clearance-format.js)
        	patrolStatus,
        	patrolTitle,
        	// Notruf mit mitgesendeter Nummer: Anrufer direkt über das eigene Handy anrufen (12.12.2026)
        	callable(call) { return /^\d+$/.test(String(call.phone || '')) },
        	callEmergency(call) { if (this.callable(call)) this.$callPhone(call.phone) },
            isBrowserMode: function() {
                return typeof mp === "undefined" || (typeof window !== "undefined" && !window.mp);
            },
            refreshStreifen: function() {
                if (this.isBrowserMode()) return;
                mp.trigger('laptop_fib_streifenActive');
            },
            makeActive: function(val) {
                if (!this.hasTabPermission(val)) return;
                this.choice = val;
                if (val === 'fibMostWanted') this.locateReason = 0; // alte Ortungsmeldung nicht stehen lassen
                if (this.isBrowserMode()) {
                    if (val === 'searchActive' && this.$refs.akteComponent) {
                        this.$refs.akteComponent.setSearchActive([this.testCharacterSearch]);
                    }
                    return;
                }
                if (val === 'servicesActive') {
                    mp.trigger("laptop_fib_servicesActive");
                } else {
                    mp.trigger("laptop_fib_" + val);
                }
                if (val === 'streifenActive') {
                    mp.trigger('laptop_fib_streifenActive');
                }
            },
            // Client ruft setUserFractionID(fid, rank, fmedic) – Rang wird für die Fremd-Einsicht gebraucht (laptop-permissions.js)
            setUserFractionID: function(fractionID, fracRank = 0, fmedic = false, suspendMinRank = 10) {
                this.userFractionID = fractionID;
                this.userFracRank = fracRank || 0;
                this.userFmedic = fmedic || false; this.userSuspendMinRank = Number(suspendMinRank) || 10;
            },  
            makeActiveExtra: function(val, extra) {
                this.choice = val;
                mp.trigger("laptop_fib_" + val, extra)
            },
            isActiveTab: function(val) {
                return this.choice === val;
            },
            setHomeActiveData: function(data){
                this.fibOverview = JSON.parse(JSON.stringify(data))
            },
            // ARMYPAT 14.12.2026: Army-Streifendienst erteilen (true) / entziehen (false); Server prüft Rang, Dienst und DEFCON
            setPatrolClearance: function (on) {
                mp.trigger('laptop_fib_patrolClearance', on)
            },
			setServiceActive: function (data) {
				// data kann ein JSON-String oder bereits ein Objekt sein
				try {
					if (typeof data === 'string') {
						this.fibEmergency = JSON.parse(data);
					} else {
						this.fibEmergency = JSON.parse(JSON.stringify(data));
					}
					console.log('FIB setServiceActive received:', this.fibEmergency.length, 'calls');
				} catch (e) {
					console.error('Error parsing setServiceActive data:', e, data);
					this.fibEmergency = [];
				}
			},
			setWayPoint: function (pos) {
				mp.trigger('laptop_lspd_navigate', pos.x, pos.y)
			},
			acceptRequest: function (pos) {
				if (typeof mp !== 'undefined' && mp.trigger) {
					mp.trigger('laptop_fib_acceptRequest', pos.id, pos.fractionTag || '')
					// Liste wird vom Server aktualisiert
				} else {
					console.error('mp.trigger is not available');
				}
			},
			removeRequest: function (pos) {
				for (var i = 0; i < this.fibEmergency.length; i++) {
					if (this.fibEmergency[i].id == pos.id) {
						this.fibEmergency.splice(i, 1)
						break
					}
				}
				mp.trigger('laptop_fib_removeRequest', pos.id, pos.name, pos.fractionTag || '')
			},
            setWantedData: function(data){
                const list = typeof data === 'string' ? JSON.parse(data) : JSON.parse(JSON.stringify(data))
                this.wanted = Array.isArray(list) ? list : []
            },
            // Hinweis in der Gesucht-Liste. Betreiberwunsch 13.12.2026: „HE“/„Bußgeld“ entfernt (stehen schon als Hafteinheiten/
            // Bußgelder in der Zeile) – nur ein aktiver Haftbefehl wird noch genannt (sonst nirgends in der Zeile sichtbar)
            wantedReason: function(member) {
                return member.warrant ? 'Haftbefehl' : ''
            },
            openWantedAkte: function(member) {
                if (!this.hasTabPermission('detailActive')) return
                this.makeActiveExtraChar('detailActive', member.id)
            },
            locatePlayer: function(){
                this.locateReason = 0
                mp.trigger("laptop_fib_locatePlayer", this.locatePlayerName)
            },
            setManageActive: function(data){
                this.fibManage = JSON.parse(JSON.stringify(data))
                // Gesamtprüfung 13.12.2026: offenen Verwalten-Dialog an die neue Liste binden (Rang/Status vom Server); ist das
                // Mitglied nicht mehr in der Liste (z. B. gekündigt), Dialog schließen
                if (this.selectedMemberForManage) {
                    const fresh = (this.fibManage.members || []).find((m) => m.accountID === this.selectedMemberForManage.accountID)
                    if (fresh) this.selectedMemberForManage = fresh
                    else this.closeManageModal()
                }
            },
			kick(member) {
				if (this.fibManage.rank >= 10) {
					if (this.fibManage.rank > member.rank) {
						mp.trigger('laptop_fib_kick', member.accountID)
					}
				}
			},
			uprank(member) {
				if (this.fibManage.rank >= 10) {
					if ((this.fibManage.rank - member.rank) >= 2) {
						// Gesamtprüfung 13.12.2026: Rang nicht mehr lokal ändern – der Server sendet die Liste nach der Rangänderung neu
						mp.trigger('laptop_fib_uprank', member.accountID)
					}
				}
			},
			downrank: function (member) {
				if (this.fibManage.rank >= 10) {
					if (this.fibManage.rank > member.rank) {
						if (member.rank > 1){ // 13.12.2026: Server senkt nicht unter Rang 1
							// Gesamtprüfung 13.12.2026: Rang nicht mehr lokal ändern – der Server sendet die Liste nach der Rangänderung neu
							mp.trigger('laptop_fib_downrank', member.accountID)
						}
					}
				}
			},
			gtf: function (member) {
                if (this.fibManage.unitManage) { // 13.12.2026: Leitung/Chief/Commander (Server entscheidet)
                    mp.trigger('laptop_fib_gtf', member.accountID)
                    member.gtf = !member.gtf
                }
            },
			civilduty: function (member) {
                if (this.fibManage.rank >= 10) {
                    mp.trigger('laptop_fib_civilduty', member.accountID)
                    member.civilduty = !member.civilduty
                }
            },
			fmedic: function (member) {
				if (this.fibManage.rank >= 11) {
					mp.trigger('laptop_fib_fmedic', member.accountID)
					member.fmedic = !member.fmedic
				}
			},
			addMemberToFraction: function () {
                mp.trigger('laptop_fib_addMember', this.invitePlayerName)
                this.invitePlayerName = ""
            },  
            path: function(img){
                return 'icons/laptop/'+img
            }, 
            setLocateReason: function(id) {
                this.locateReason = id
            },
            searchPlayer: function(searchString) {
                mp.trigger('laptop_fib_searchPlayer', searchString)
            },
            searchVehicle: function(searchString) {
                mp.trigger('laptop_fib_requestVehicleData', searchString)
            },
            setVehicleData: function (data) {
                // Update KENNZEICHEN component
                if (this.$refs.kennzeichenComponent) {
                    this.$refs.kennzeichenComponent.setVehicleData(data)
                }
            },
            sendNotification: function(text) {
                mp.trigger('laptop_fib_sendNotification', text);
            },
            announceZone: function(location, radius) {
                mp.trigger('laptop_fib_announceZone', location, radius);
            },
            cancelZone: function(zoneId) {
                mp.trigger('laptop_fib_cancelZone', zoneId || 0);
            },
            getZones: function() {
                mp.trigger('laptop_fib_getZones');
            },
            setZones: function(data) {
                if (this.$refs.rundmeldungComponent) {
                    this.$refs.rundmeldungComponent.setZones(data);
                }
            },
            setPrisonActive: function (data) {
                this.fibPrison = JSON.parse(JSON.stringify(data))
            },
            setSearchActive: function (data) {
                // Update AKTE component
                if (this.$refs.akteComponent) {
                    this.$refs.akteComponent.setSearchActive(data)
                }
            },
            setDetailActive: function (data) {
                // Update AKTE component
                if (this.$refs.akteComponent) {
                    this.$refs.akteComponent.setDetailActive(data)
                }
            },
            saveDetail: function(characterID, house, belong, note) {
                mp.trigger('laptop_fib_saveDetails', characterID, house, belong, note)
            },
            removeCrime: function(characterID, paragraph_id, reason_id) {
                mp.trigger('laptop_fib_removeCrime', characterID, paragraph_id, reason_id)
            },
            issueLicense: function (characterID, licenseID) {
            	mp.trigger('laptop_fib_issueLicense', characterID, licenseID)
            },
            removeLicense: function(characterID, licenseID) {
                mp.trigger('laptop_fib_removeLicense', characterID, licenseID)
            },
            extendLicenseBan: function(characterID, licenseID) {
                mp.trigger('laptop_fib_extendLicenseBan', characterID, licenseID)
            },
            requestParagraph: function(category) {
                mp.trigger('laptop_fib_requestParagraph', category)
            },
            setLSPDCategory: function(data) {
                // Update AKTE component
                if (this.$refs.akteComponent) {
                    this.$refs.akteComponent.setCategory(data)
                }
            },
            setSubMenu: function(data) {
                // Update AKTE component
                if (this.$refs.akteComponent) {
                    this.$refs.akteComponent.setSubMenu(data)
                }
            },
            givePlayerCrimes: function(characterID, crimeData) {
                mp.trigger('laptop_fib_giveCrime', characterID, crimeData)
            },
            makeActiveExtraChar: function(val, id) {
                this.choice = val;
                if (this.isBrowserMode()) {
                    if (val === 'detailActive' && id === this.testCharacterId && this.$refs.akteComponent) {
                        this.$refs.akteComponent.setDetailActive(this.testCharacterDetail);
                    }
                    return;
                }
                mp.trigger("laptop_fib_extra_" + val, id);
            },
            setStreifen: function(window, data) {
                if (window !== "streifen") return;
                const parsedStreifen = JSON.parse(data);
                
                // Filter: Only show FIB (fractionID: 3) patrols; exclude Special-tab-created ones
                const filteredStreifen = parsedStreifen.filter(s => s.fractionID === 3 && !s.createdInSpecial);
                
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
            setStreifenVehicles: function(data) {
                // Vehicles werden von STREIFEN component verwaltet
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
                mp.trigger('laptop_fib_streifen_create', name, vehicleId);
                this.refreshStreifen();
            },
            updateStreifen: function(streifenId, name, vehicleId) {
                mp.trigger('laptop_fib_streifen_update', streifenId, name, vehicleId);
                this.refreshStreifen();
            },
            addMember: function(streifenId, name) {
                mp.trigger('laptop_fib_streifen_addMember', streifenId, name);
                this.refreshStreifen();
            },
            removeMember: function(streifenId, name) {
                mp.trigger('laptop_fib_streifen_removeMember', streifenId, name);
                this.refreshStreifen();
            },
            ortenStreifen: function(streifenId) {
                mp.trigger('laptop_fib_streifen_orten', streifenId);
            },
            anforderungSenden: function(streifenId) {
                mp.trigger('laptop_fib_streifen_anforderung', streifenId);
            },
            deleteStreifen: function(streifenId) {
                mp.trigger('laptop_fib_streifen_delete', streifenId);
                this.refreshStreifen();
            },
            setStatus: function(streifenId, status) {
                mp.trigger('laptop_fib_streifen_setStatus', streifenId, status);
                this.refreshStreifen();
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
                var list = (this.fibManage && this.fibManage.members) || [];
                this.selectedMemberForSuspend = list.find(function(m) { return m.id === member.id; }) || member;
                this.showSuspendModal = true;
            },
            closeSuspendModal: function() {
                this.showSuspendModal = false;
                this.selectedMemberForSuspend = null;
            },
            suspendBadge: suspendBadge,
            suspendTitle: suspendTitle,
            // laptop_fib_suspension_setData (Rückfall, falls der Abschnitt nicht über $refs erreichbar ist)
            setSuspensionData: function(win, json) {
                if (this.$refs.suspensions) this.$refs.suspensions.setData(win, json);
            }
        },
        mounted: function () {
            this.locatePlayerName = "";
            this.invitePlayerName = "";
            // Browser: Testdaten für Übersicht, Notrufe, Häftlinge (alles zum Testen)
            if (typeof mp === "undefined" || (typeof window !== "undefined" && !window.mp)) {
                this.fibOverview = {
                    duty: 2,
                    offduty: 1,
                    leitstelle: "Test-Leitstelle (Browser)",
                    officers: [
                        { name: "Max Mustermann", rank: 5, rankname: "Agent", id: 1, phone: "123456", duty: 1, funkChannel: "FIB-1" },
                        { name: "Erika Musterfrau", rank: 3, rankname: "Detective", id: 2, phone: "654321", duty: 0, funkChannel: "FIB-2" }
                    ]
                };
                this.fibEmergency = [
                    { id: 1, name: "Test Anrufer", text: "Notruf zum Testen (Browser)", phone: "111", acceptedBy: null }
                ];
                this.fibPrison = [
                    { id: 1, name: "Test Häftling", time: "50" }
                ];
                this.fibManage = { rank: 10, members: [] };
                return;
            }
            this.fibOverview = { duty: 0, offduty: 0, leitstelle: "", officers: [] };
            this.fibManage = {};
            this.fibEmergency = [];
            // Event-Listener für Fraction-ID, Rank und fmedic (RageMP)
            if (typeof mp !== 'undefined' && mp.events) {
                mp.events.add('laptop_setUserFractionID', (fractionID, fracRank = 0, fmedic = false, suspendMinRank = 10) => {
                    const fid = fractionID === -1 ? null : fractionID;
                    this.userFractionID = fid;
                    this.userFracRank = fracRank || 0;
                    this.userFmedic = fmedic || false; this.userSuspendMinRank = Number(suspendMinRank) || 10;
                    if (!this.hasTabPermission(this.choice)) {
                        this.choice = 'fibhomeActive';
                    }
                });
                mp.events.add('laptop_fib_setServiceActive', (data) => {
                    this.setServiceActive(data);
                });
            } else {
                // Fallback: Event-Listener später registrieren, falls mp.events noch nicht verfügbar ist
                const self = this;
                setTimeout(() => {
                    if (typeof mp !== 'undefined' && mp.events) {
                        mp.events.add('laptop_fib_setServiceActive', (data) => {
                            self.setServiceActive(data);
                        });
                    }
                }, 100);
            }

            // Fraction-ID vom Backend holen (NACH Listener-Registration, sonst Race Condition)
            mp.trigger('laptop_getUserFractionID')
            mp.trigger('laptop_fib_fibhomeActive')
        }
    })
</script>

<style scoped src="../../../style/laptop_fib.css"></style>
<style scoped src="../../../style/theme/gen/laptop_fib.css"></style>
<style scoped src="../../../style/laptop_lspd.css"></style>
<style scoped src="../../../style/theme/gen/laptop_lspd.css"></style>
<style scoped src="../../../style/laptop_akte.css"></style>
<style scoped src="../../../style/theme/gen/laptop_akte.css"></style>
<style scoped src="../../../style/scrollbar_laptop.css"></style>