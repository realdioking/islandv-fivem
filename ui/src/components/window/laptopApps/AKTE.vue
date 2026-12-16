<template>
    <div class="fluid-container">
        <!----------------------------------------- Personensuche --------------------------------------->
        <div id="info" class="akte_search_view" v-show="isActiveTab('searchActive')">
            <div class="akte_comp_db_tile_titlebar">Akten</div>
            <div class="akte_search">
                <input class="akte_search_input" type="chat" name="lspdsearch"
                    v-on:keyup.enter="checkSearchString()" v-model="searchString">
            </div>
            <div class="akte_comp_content_max_search">
                <a v-for="player in resultSearchPlayer" v-bind:key="player.id"
                    @click="selectPlayer(player)">
                    <button class="lap_laptop_btn_null_sub akte_search_result">{{ player.name }}</button>
                </a>
            </div>
        </div>

        <!----------------------------------------- Personendetail --------------------------------------->
        <div id="info2" v-show="isActiveTab('detailActive')">
            <div class="d-flex akte_comp_db_tile_titlebar">
                <div class="akte_comp_db_tile_titlebar_c flex-fill">Akte von
                    {{ detailPlayer.firstname + " " + detailPlayer.lastname}}</div>
                <div class="d-flex justify-content-end">
                    <div class="akte_comp_db_tile_titlebar_r">
                        <button @click="openCreateCase()" class="akte_crime_add_btn"
                            type="submit">Fall anlegen</button>
                        <button class="akte_comp_db_tile_titlebar_rb" @click="saveDetail()"
                            type="submit">Speichern</button></div>
                </div>
            </div>
            <div class="akte_comp_content_max_detail">

                <!-- Haftbefehle (13.12.2026, server/laptop/warrants.ts): Hinweis nur, Daten im Reiter „Haftbefehle“ -->
                <div v-if="activeWarrants.length" class="akte_warrant_banner">
                    <i class="fas fa-gavel"></i> Haftbefehl aktiv:
                    <span v-for="w in activeWarrants" :key="w.id">#{{ w.id }} (gültig bis {{ w.expiresAt }}<span v-if="w.bounty > 0">, Kopfgeld {{ warrantMoney(w.bounty) }}</span>) </span>
                </div>

                <div class="d-flex flex-row akte_details_sub_first">
                    <div class="akte_detail_left flex-fill">Vorname</div>
                    <div class="akte_detail_right">{{ detailPlayer.firstname }}</div>
                </div>

                <div class="d-flex flex-row akte_details_sub">
                    <div class="akte_detail_left flex-fill">Nachname</div>
                    <div class="akte_detail_right">{{ detailPlayer.lastname }}</div>
                </div>

                <div class="d-flex flex-row akte_details_sub">
                    <div class="akte_detail_left flex-fill">Wohnort</div>
                    <div class="akte_detail_right"><input class="akte_detail_input_small" type="chat"
                            name="lspdsearch" v-model="detailPlayer.house"></div>
                </div>

                <div class="d-flex flex-row akte_details_sub">
                    <div class="akte_detail_left flex-fill">Zugehörigkeit</div>
                    <div class="akte_detail_right"><input class="akte_detail_input_small" type="chat"
                            name="lspdsearch" v-model="detailPlayer.belong"></div>
                </div>

                <div class="d-flex flex-row akte_details_sub">
                    <div class="akte_detail_left flex-fill">Bemerkung</div>
                    <div class="akte_detail_right"><textarea class="akte_detail_textarea" type="chat"
                            name="lspdsearch" v-model="detailPlayer.note"></textarea>
                    </div>
                </div>

                <div class="d-flex flex-row akte_details_sub" v-if="detailPlayer.fingerprint">
                    <div class="akte_detail_left flex-fill">Fingerabdruck</div>
                    <div class="akte_detail_right">{{ detailPlayer.fingerprint }}</div>
                </div>

                <div class="d-flex flex-row akte_details_sub" v-for="license in detailPlayer.license"
                    v-bind:key="license.id">
                    <div class="akte_detail_left flex-fill">{{ license.name }}</div>
                    <div class="akte_detail_right akte_license_cell">
                        <!-- Gesperrt: Status, Verlängern (wie Entziehen, Rang 3+), Aufheben nur Rang 10+ (Server prüft erneut) -->
                        <template v-if="license.licenseSperre">
                            <span class="akte_license_banned">Gesperrt bis {{ license.licenseSperre }}</span>
                            <button v-if="canBanLicense" class="akte_crime_add_btn akte_license_btn" v-on:click="extendLicenseBan(license)">Verlängern</button>
                            <button v-if="canLiftLicenseBan" class="akte_emergency_btn_green akte_license_btn" v-on:click="liftLicenseBan(license)">Sperre aufheben</button>
                        </template>
                        <template v-else-if="license.hasLicense">
                            <!-- 14.12.2026: Anwaltszulassung (ID 10) mit Gültigkeit; nur DOJ erteilt/entzieht (keine Knöpfe, isManageableLicense) -->
                            <span class="akte_detail_yes">Vorhanden<template v-if="license.validUntil"> ({{ license.validUntil }})</template></span>
                            <button v-if="canBanLicense && isManageableLicense(license)" class="akte_crime_add_btn akte_license_btn" v-on:click="removeLicense(license)">Entziehen</button>
                        </template>
                        <template v-else>
                            <span class="akte_detail_no">Nicht vorhanden</span>
                            <button v-if="license.issuable" class="akte_emergency_btn_green akte_license_btn" v-on:click="issueLicense(license)">Ausstellen</button>
                            <button v-if="canBanLicense && isManageableLicense(license)" class="akte_crime_add_btn akte_license_btn" v-on:click="banLicense(license)">Sperre verhängen</button>
                        </template>
                    </div>
                </div>

                <!-- AKTEFALL 15.12.2026 (server/laptop/akte.ts): Akten als Fälle – aufklappbare Gruppen mit Titel, Ersteller,
                     Datum, Summen und Status; Einträge ohne Fall (z. B. Blitzer, System) in der Gruppe „Ohne Fall“ -->
                <div class="akte_detail_crimes">Fälle und offene Verbrechen</div>
                <div class="akte_detail_crime_clear" v-if="caseGroups.length === 0">Derzeit keine offenen Verbrechen</div>

                <div class="akte_case_group" v-for="g in caseGroups" v-bind:key="g.key" :class="{ akte_case_group_review: g.review }">
                    <div class="akte_case_group_head" v-on:click="toggleCase(g.key)">
                        <i :class="isCaseOpen(g.key) ? 'fas fa-chevron-down' : 'fas fa-chevron-right'"></i>
                        <div class="akte_case_group_title">
                            <span class="akte_case_title_text">{{ g.title }}</span>
                            <span class="akte_case_badge" :class="'akte_case_badge_' + g.status">{{ statusText(g) }}</span>
                            <span v-if="g.legacy" class="akte_case_badge akte_case_badge_legacy">Altbestand</span>
                        </div>
                        <div class="akte_case_group_sum">{{ g.openCount }} {{ g.openCount === 1 ? 'Eintrag' : 'Einträge' }} · {{ g.time }} HE · $ {{ $money(g.pay) }}</div>
                    </div>
                    <div class="akte_case_group_meta">{{ caseMeta(g) }}</div>

                    <template v-if="isCaseOpen(g.key)">
                        <!-- AKTEKLAERUNG 15.12.2026: „Akte in Klärung“ (vorher Fallüberprüfung), befristet – Ablaufzeit vom Server -->
                        <div v-if="g.review" class="akte_case_review_info">
                            <i class="fas fa-search"></i> In Klärung bis {{ g.reviewUntil }} – gesetzt von {{ g.reviewBy }} am {{ g.reviewAt }}: „{{ g.reviewReason }}“.
                            Die Einträge zählen bei einer Inhaftierung nicht (Haftzeit und Einsatzkosten), ihre Bußgelder sind nicht zahlbar.
                            Danach ist der Fall automatisch wieder offen.
                        </div>
                        <div v-else-if="g.reviewExpired" class="akte_case_group_meta">Klärung abgelaufen am {{ g.reviewUntil }} (gesetzt von {{ g.reviewBy }}: „{{ g.reviewReason }}“) – der Fall zählt wieder normal.</div>
                        <div v-else-if="g.reviewClearedBy" class="akte_case_group_meta">Klärung aufgehoben von {{ g.reviewClearedBy }} am {{ g.reviewClearedAt }}</div>
                        <div v-if="g.updatedBy" class="akte_case_group_meta">Zuletzt geändert von {{ g.updatedBy }} am {{ g.updatedAt }}</div>

                        <!-- Fallaktionen: Knöpfe je Betrachter vom Server (canManage/canClarify/canDelete) – jede Aktion prüft der Server erneut -->
                        <div v-if="g.isCase" class="akte_case_actions">
                            <button class="akte_emergency_btn_green akte_license_btn" v-on:click="openAddToCase(g)">Delikte hinzufügen</button>
                            <button v-if="g.canManage" class="akte_crime_add_btn akte_license_btn akte_case_btn_neutral" v-on:click="startRename(g)">Umbenennen</button>
                            <!-- AKTEKLAERUNG 15.12.2026: jeder Beamte im Dienst; nicht verlängerbar, je Fall begrenzt (Server) -->
                            <template v-if="g.canClarify">
                                <button v-if="!g.review" class="akte_crime_add_btn akte_license_btn akte_case_btn_warn" v-on:click="startReview(g)">In Klärung setzen</button>
                                <button v-else class="akte_emergency_btn_green akte_license_btn" v-on:click="clearReview(g)">Klärung aufheben</button>
                            </template>
                            <template v-if="g.canDelete">
                                <button v-if="confirmDeleteKey !== g.key" class="akte_crime_add_btn akte_license_btn" v-on:click="confirmDeleteKey = g.key">Fall löschen</button>
                                <template v-else>
                                    <span class="akte_case_confirm_text">Alle Einträge ins Archiv verschieben?</span>
                                    <button class="akte_crime_add_btn akte_license_btn" v-on:click="deleteCase(g)">Ja, löschen</button>
                                    <button class="akte_emergency_btn_green akte_license_btn" v-on:click="confirmDeleteKey = null">Abbrechen</button>
                                </template>
                            </template>
                        </div>
                        <div v-if="editCaseKey === g.key" class="akte_case_inline">
                            <input class="akte_case_input" type="text" maxlength="80" v-model="editTitle" placeholder="Neuer Titel (Begründung)" v-on:keyup.enter="saveRename(g)">
                            <span class="akte_case_counter">{{ editTitle.trim().length }}/80</span>
                            <button class="akte_emergency_btn_green akte_license_btn" :disabled="!titleValid(editTitle)" v-on:click="saveRename(g)">Speichern</button>
                            <button class="akte_crime_add_btn akte_license_btn" v-on:click="editCaseKey = null">Abbrechen</button>
                        </div>
                        <div v-if="reviewCaseKey === g.key" class="akte_case_inline">
                            <input class="akte_case_input" type="text" maxlength="120" v-model="reviewReason" placeholder="Begründung der Klärung (Pflicht)" v-on:keyup.enter="saveReview(g)">
                            <span class="akte_case_counter">{{ reviewReason.trim().length }}/120</span>
                            <button class="akte_crime_add_btn akte_license_btn akte_case_btn_warn" :disabled="reviewReason.trim().length < 3" v-on:click="saveReview(g)">In Klärung setzen</button>
                            <button class="akte_emergency_btn_green akte_license_btn" v-on:click="reviewCaseKey = null">Abbrechen</button>
                        </div>
                        <div v-if="reviewCaseKey === g.key" class="akte_case_title_hint">{{ clarifyHint }}</div>

                        <div class="akte_detail_crime_clear" v-if="g.crimes.length === 0">Keine offenen Einträge – erledigte stehen im Archiv</div>
                        <div class="d-flex flex-row akte_details_sub_last akte_case_crime" :class="{ akte_case_crime_review: crime.review }"
                            v-for="crime in g.crimes" v-bind:key="'cr' + (crime.crimeId || crime.id)">
                            <div class="akte_detail_crime_4">
                                §{{ crime.reason_id + "." + crime.paragraph_id + " " + crime.reason }}</div>
                            <div class="akte_detail_crime_3">
                                Vergeben von {{ crime.givenBy }} am {{ crime.date }}</div>
                            <div class="akte_detail_crime_4 flex-fill">{{ crime.name }}</div>
                            <div class="akte_detail_crime_4">${{ crime.price}} - {{ crime.he }}HE</div>
                            <div class="akte_detail_crime_4"><i @click="removeCrime(crime)"
                                    class="fas fa-minus-square akte_detail_crime_del"></i></div>
                        </div>
                    </template>
                </div>

                <div class="akte_detail_overall d-flex">
                    <div class="akte_detail_overall_stats flex-fill">Insgesamt (zählt bei Inhaftierung)</div>
                    <div class="akte_detail_overall_money">{{ detailPlayer.crimeTime }} Hafteinheiten</div>
                    <div class="akte_detail_overall_he">$ {{ detailPlayer.crimePay }}</div>
                </div>
                <div v-if="detailPlayer.reviewTime > 0 || detailPlayer.reviewPay > 0" class="akte_detail_overall akte_detail_overall_review d-flex">
                    <div class="akte_detail_overall_stats flex-fill">In Klärung (zählt nicht, Bußgeld nicht zahlbar)</div>
                    <div class="akte_detail_overall_money">{{ detailPlayer.reviewTime }} Hafteinheiten</div>
                    <div class="akte_detail_overall_he">$ {{ detailPlayer.reviewPay }}</div>
                </div>

                <!-- Aktenarchiv (12.12.2026): erledigte Straftaten des letzten Monats mit Grund und Ausführendem -->
                <div class="akte_detail_crimes akte_archive_head" v-on:click="showArchive = !showArchive">
                    <i :class="showArchive ? 'fas fa-chevron-down' : 'fas fa-chevron-right'"></i>
                    Archiv (letzte 30 Tage) – {{ archiveList.length }} {{ archiveList.length === 1 ? 'Eintrag' : 'Einträge' }}
                </div>
                <template v-if="showArchive">
                    <div class="akte_detail_crime_clear" v-if="archiveList.length === 0">Keine archivierten Akten im letzten Monat</div>
                    <div class="d-flex flex-row akte_details_sub_last akte_archive_row" v-for="(a, i) in archiveList" v-bind:key="'ar' + i">
                        <div class="akte_detail_crime_4">§{{ a.category + "." + a.paragraph + " " + a.reasonText }}</div>
                        <div class="akte_detail_crime_3">Vergeben von {{ a.givenBy }} am {{ a.date }}</div>
                        <div class="akte_detail_crime_4 flex-fill">{{ a.name }}</div>
                        <div class="akte_detail_crime_3 akte_archive_reason">{{ a.reason }} – {{ a.archivedBy }}, {{ a.archivedAt }}<template v-if="a.caseTitle"> · Fall „{{ a.caseTitle }}“</template></div>
                    </div>
                </template>

            </div>
        </div>

        <!----------------------------------------- Akte anlegen --------------------------------------->
        <!-- 13.12.2026: feste Höhe bis Oberkante Taskleiste; Kategorien- und Auswahlliste scrollen je für sich,
             die Fußleiste mit „Vergeben“ bleibt immer sichtbar (Betreibermeldung: Liste nicht scrollbar, Knopf verdeckt) -->
        <div id="info" class="akte_case_view" v-show="isActiveTab('createcaseActive')">
            <!-- AKTEFALL 15.12.2026: neuer Fall mit Pflicht-Begründung oder Delikte zu einem bestehenden Fall -->
            <div class="akte_comp_db_tile_titlebar"><template v-if="addCaseTarget">Delikte zu „{{ addCaseTarget.title }}“ hinzufügen</template><template v-else>Fall anlegen</template><span v-if="detailPlayer.firstname">&nbsp;– {{ detailPlayer.firstname + " " + detailPlayer.lastname }}</span></div>

            <div class="akte_comp_content_max_case">

                <div class="akte_case_main row">
                    <div class="akte_case_left col-4">

                        <div v-if="!crimeSubmenu" class="akte_case_cat">Kategorien</div>
                        <div v-if="crimeSubmenu" @click="exitSubmenu()" class="akte_case_cat akte_case_cat_back">Zurück</div>
                        
                        <div v-if="category.category != null">
                            <!-- Vue-3-Migration Schritt 0: Bedingung hängt nicht am Eintrag – v-if außen, gleiche Anzeige wie mit Vue-2-Vorrang -->
                            <template v-if="!crimeSubmenu">
                                <div v-for="visibleMenuPoint in category.category" v-bind:key="visibleMenuPoint.category">
                                    <div class="akte_case_sub" @click="submenu(visibleMenuPoint.category)">{{ visibleMenuPoint.text }}</div>
                                </div>
                            </template>
                        </div>
                        <div v-if="category.paragraph != null">
                            <template v-if="crimeSubmenu">
                                <div v-for="visibleMenuPoint in category.paragraph" v-bind:key="'p' + visibleMenuPoint.paragraph">
                                    <div class="akte_case_sub" @click="selectCrime(visibleMenuPoint)">{{ visibleMenuPoint.text }}</div>
                                </div>
                            </template>
                        </div>
                    </div>
                    <div class="akte_case_right col-8" v-if="playerCrimes != null">

                        <template v-if="!addCaseTarget">
                            <div class="akte_case_cat">Begründung / Fall-Titel (Pflicht)</div>
                            <div class="akte_case_inline akte_case_title_row">
                                <input class="akte_case_input" type="text" maxlength="80" v-model="caseTitle" placeholder="z. B. Raubüberfall Juwelier">
                                <span class="akte_case_counter">{{ caseTitle.trim().length }}/80</span>
                            </div>
                            <div class="akte_case_title_hint">Angelegt von dir (Name, Dienstnummer, Fraktion und Zeit werden gespeichert).</div>
                        </template>
                        <div class="akte_case_cat">Ausgewählte Tatbestände ({{ playerCrimes.length }})</div>
                        <div v-if="playerCrimes.length === 0" class="akte_case_empty">
                            Links eine Kategorie und dann einen Tatbestand anklicken. Die gewählten Tatbestände erscheinen hier
                            und werden unten mit „{{ addCaseTarget ? 'Hinzufügen' : 'Fall anlegen' }}“ in die Akte eingetragen.
                        </div>
                        <!-- Index als Schlüssel: derselbe Tatbestand darf mehrfach gewählt werden (wie im Bestand) -->
                        <div class="akte_case_list" v-for="(crime, idx) in playerCrimes" v-bind:key="'pc' + idx">
                            <div class="akte_case_list_l col-11">§{{ crime.category}} Abs. {{crime.paragraph}} {{ categoryText(crime.category) }} - {{crime.text}}</div>
                            <div class="akte_case_list_r col-1"><button type="submit" @click="deleteCrime(crime)"
                                    class="akte_emergency_btn_red akte_case_btn_spacer">-</button></div>
                        </div>
                    </div>

                </div>
            </div>
            <div class="akte_case_footer">
                <div class="col-4">Insgesamt</div>
                <div class="col-2">{{ crimePlayerHe }} Hafteinheiten</div>
                <div class="col-2">$ {{ $money(crimePlayerPay) }} </div>
                <div class="col-2 akte_case_footer_btn"><button type="submit" @click="givePlayerCrimes()" :disabled="!canSubmitCase"
                        :title="submitHint"
                        class="akte_emergency_btn_green akte_case_btn_spacer">{{ addCaseTarget ? 'Hinzufügen' : 'Fall anlegen' }}</button></div>
                <div class="col-2 akte_case_footer_btn"><button type="submit" @click="deleteAllCrime()" :disabled="playerCrimes.length === 0"
                        class="akte_emergency_btn_red akte_case_btn_spacer">Alle löschen</button></div>
            </div>
        </div>
    </div>
</template>

<script>
export default {
    name: 'AKTE',
    // Vue-3-Migration Schritt 0: ausgelöste Ereignisse deklariert (Vue 2.6 ignoriert die Option; Vue 3 hängt
    // deklarierte Ereignisse nicht zusätzlich als DOM-Listener an das Wurzelelement – Verhalten wie in Vue 2)
    emits: ['search-player', 'make-active-extra-char', 'save-detail', 'remove-crime', 'remove-license', 'issue-license', 'extend-license-ban', 'request-paragraph'],
    props: {
        fractionId: Number,
        eventPrefix: String,
        activeTab: String
    },
    data() {
        return {
            showArchive: false,
            activeWarrants: [],
            searchString: "",
            searchPlayer: [],
            resultSearchPlayer: [],
            detailPlayer: {},
            category: {},
            playerCrimes: [],
            crimePlayerHe: 0,
            crimePlayerPay: 0,
            crimeSubmenu: false,
            crimeSubmenuID: -1,
            // AKTEFALL 15.12.2026: Fälle (Titel des neuen Falls, Ziel-Fall beim Hinzufügen, aufgeklappte Gruppen, Inline-Eingaben)
            caseTitle: "",
            addCaseTarget: null,
            openCaseKeys: [],
            editCaseKey: null,
            editTitle: "",
            reviewCaseKey: null,
            reviewReason: "",
            confirmDeleteKey: null,
            pendingCase: false,
            openNewestCase: false,
            // Test-Character nur im Browser (FIB, GOV, ARMY nutzen AKTE) – erscheint in Suche, Klick zeigt Akte
            TEST_CHARACTER_ID: 999,
            TEST_CHARACTER_SEARCH: { id: 999, name: "Max Mustermann" },
            TEST_CHARACTER_DETAIL: {
                id: 999,
                firstname: "Max",
                lastname: "Mustermann",
                house: "Teststraße 1",
                belong: "Test-Fraktion",
                note: "Test-Akte (nur Browser) – alle Lizenzen & Paragraphen zum Testen",
                license: [
                    { id: 0, name: "PKW Führerschein", hasLicense: true, licenseSperre: null },
                    { id: 1, name: "LKW Führerschein", hasLicense: true, licenseSperre: null },
                    { id: 2, name: "Motorrad Führerschein", hasLicense: true, licenseSperre: null },
                    { id: 3, name: "Boots Führerschein", hasLicense: false, licenseSperre: null },
                    { id: 4, name: "Flugschein A", hasLicense: false, licenseSperre: null },
                    { id: 5, name: "Flugschein B", hasLicense: false, licenseSperre: null },
                    { id: 6, name: "Waffenschein", hasLicense: true, licenseSperre: "15.03.2026 12:00" },
                    { id: 7, name: "Personenbeförderung", hasLicense: false, licenseSperre: null },
                    { id: 8, name: "Erste-Hilfe-Kurs", hasLicense: true, licenseSperre: null },
                    { id: 9, name: "Jagdschein", hasLicense: false, licenseSperre: null },
                    { id: 10, name: "Anwaltszulassung", hasLicense: true, licenseSperre: null, validUntil: "bis 14.01.2027 18:00" }
                ],
                crime: [
                    { id: 1, crimeId: 101, caseId: 3, caseTitle: "Verkehrskontrolle Vinewood", review: false, reason_id: 1, paragraph_id: 1, reason: "STVO", givenBy: "Beamter Schmidt", date: "01.01.2025", name: "Geschwindigkeitsüberschreitung", price: 200, he: 5 },
                    { id: 2, crimeId: 102, caseId: 3, caseTitle: "Verkehrskontrolle Vinewood", review: false, reason_id: 1, paragraph_id: 2, reason: "STVO", givenBy: "Beamter Schmidt", date: "05.01.2025", name: "Rotlichtverstoß", price: 350, he: 10 },
                    { id: 3, crimeId: 103, caseId: 2, caseTitle: "Raubüberfall Juwelier", review: true, reason_id: 2, paragraph_id: 1, reason: "Drogen", givenBy: "SAPD", date: "10.01.2025", name: "Drogenbesitz", price: 500, he: 15 },
                    { id: 4, crimeId: 104, caseId: 2, caseTitle: "Raubüberfall Juwelier", review: true, reason_id: 3, paragraph_id: 1, reason: "StGB", givenBy: "Beamter Weber", date: "15.01.2025", name: "Körperverletzung", price: 800, he: 25 },
                    { id: 5, crimeId: 105, caseId: 1, caseTitle: "Altbestand (vor Einführung der Fälle)", review: false, reason_id: 3, paragraph_id: 2, reason: "StGB", givenBy: "FIB", date: "20.01.2025", name: "Diebstahl", price: 600, he: 20 },
                    { id: 6, crimeId: 106, caseId: 1, caseTitle: "Altbestand (vor Einführung der Fälle)", review: false, reason_id: 1, paragraph_id: 3, reason: "STVO", givenBy: "Beamter Müller", date: "25.01.2025", name: "Fahren ohne Führerschein", price: 1000, he: 30 },
                    { id: 7, crimeId: 107, caseId: null, caseTitle: "", review: false, reason_id: 4, paragraph_id: 1, reason: "Sonstiges", givenBy: "Staat", date: "28.01.2025", name: "Beleidigung", price: 150, he: 3 }
                ],
                // AKTEFALL 15.12.2026: Beispiel-Fälle für die Browser-Vorschau (offen, in Klärung, Altbestand)
                cases: [
                    { id: 3, title: "Verkehrskontrolle Vinewood", legacy: false, createdBy: "Sergeant Max Muster", createdByServiceNumber: "PD-104", fractionId: 2, createdAt: "05.01.2025 14:10:00", updatedAt: "", updatedBy: "", status: "open", review: false, reviewUntil: "", reviewExpired: false, reviewCount: 0, reviewBy: "", reviewAt: "", reviewReason: "", reviewClearedBy: "", reviewClearedAt: "", openCount: 2, time: 15, pay: 550, canManage: true, canClarify: true, canDelete: true, own: true },
                    { id: 2, title: "Raubüberfall Juwelier", legacy: false, createdBy: "Agent Fiona Test", createdByServiceNumber: "", fractionId: 3, createdAt: "15.01.2025 21:00:00", updatedAt: "", updatedBy: "", status: "review", review: true, reviewUntil: "19.01.2025 09:30:00", reviewExpired: false, reviewCount: 1, reviewBy: "Captain Erik Weber", reviewAt: "16.01.2025 09:30:00", reviewReason: "Zeugenaussagen widersprüchlich", reviewClearedBy: "", reviewClearedAt: "", openCount: 2, time: 40, pay: 1300, canManage: true, canClarify: true, canDelete: true, own: false },
                    { id: 1, title: "Altbestand (vor Einführung der Fälle)", legacy: true, createdBy: "System (Übernahme)", createdByServiceNumber: "", fractionId: 0, createdAt: "15.12.2026 04:00:00", updatedAt: "", updatedBy: "", status: "open", review: false, reviewUntil: "", reviewExpired: false, reviewCount: 0, reviewBy: "", reviewAt: "", reviewReason: "", reviewClearedBy: "", reviewClearedAt: "", openCount: 2, time: 50, pay: 1600, canManage: false, canClarify: true, canDelete: false, own: false }
                ],
                crimeTime: 68,
                crimePay: 2300,
                reviewTime: 40,
                reviewPay: 1300
            }
        }
    },
    computed: {
        archiveList() {
            return this.detailPlayer && Array.isArray(this.detailPlayer.archive) ? this.detailPlayer.archive : [];
        },
        // Knopf-Sichtbarkeit aus der Detailansicht des Servers (je Betrachter); jede Aktion prüft der Server erneut
        canBanLicense() {
            return this.detailPlayer.canBanLicense === true || this.isBrowserMode();
        },
        canLiftLicenseBan() {
            return this.detailPlayer.canLiftLicenseBan === true || this.isBrowserMode();
        },
        // AKTEFALL 15.12.2026: Fälle des Servers (neueste zuerst) mit ihren offenen Einträgen; Einträge ohne (bekannten) Fall
        // kommen in die Gruppe „Ohne Fall“. Ohne cases (alter Serverstand) landet alles dort – nichts wird ausgeblendet.
        caseGroups() {
            const d = this.detailPlayer || {};
            const crimes = Array.isArray(d.crime) ? d.crime : [];
            const cases = Array.isArray(d.cases) ? d.cases : [];
            const known = cases.map(k => k.id);
            const groups = cases.map(k => Object.assign({}, k, { key: 'c' + k.id, isCase: true, crimes: crimes.filter(c => c.caseId === k.id) }));
            const loose = crimes.filter(c => c.caseId === null || c.caseId === undefined || known.indexOf(c.caseId) === -1);
            if (loose.length > 0) {
                groups.push({
                    key: 'none', isCase: false, id: null, title: 'Ohne Fall', legacy: false, status: 'open', review: false,
                    createdBy: '', createdAt: '', updatedBy: '', reviewClearedBy: '', reviewExpired: false, canManage: false, canClarify: false, canDelete: false, crimes: loose,
                    openCount: loose.length,
                    time: loose.reduce((s, c) => s + (c.he || 0), 0),
                    pay: loose.reduce((s, c) => s + (c.price || 0), 0)
                });
            }
            return groups;
        },
        // AKTEKLAERUNG 15.12.2026: Hinweis beim Setzen „in Klärung“ (Dauer/Grenze aus den Server-Einstellungen)
        clarifyHint() {
            const d = this.detailPlayer || {};
            const hours = Number(d.clarifyHours) > 0 ? Number(d.clarifyHours) : 72;
            const max = Number(d.clarifyMaxTimes) > 0 ? Number(d.clarifyMaxTimes) : 1;
            return 'Gilt ' + hours + ' Std., danach ist der Fall automatisch wieder offen. Nicht verlängerbar, ' +
                (max === 1 ? 'je Fall nur einmal.' : 'je Fall höchstens ' + max + '×.') + ' Die Person bleibt in der Gesucht-Liste.';
        },
        canSubmitCase() {
            if (this.playerCrimes.length === 0) return false;
            return this.addCaseTarget ? true : this.titleValid(this.caseTitle);
        },
        submitHint() {
            if (this.playerCrimes.length === 0) return 'Zuerst links einen Tatbestand auswählen';
            if (!this.addCaseTarget && !this.titleValid(this.caseTitle)) return 'Bitte eine Begründung/einen Fall-Titel eingeben (3–80 Zeichen)';
            return this.addCaseTarget ? 'Gewählte Tatbestände in den Fall eintragen' : 'Fall mit den gewählten Tatbeständen anlegen';
        }
    },
    watch: {
        activeTab: {
            handler(tab) {
                if (this.isBrowserMode() && tab === "searchActive") {
                    this.resultSearchPlayer = [this.TEST_CHARACTER_SEARCH];
                }
            },
            immediate: true
        }
    },
    methods: {
        isBrowserMode() {
            return typeof mp === "undefined" || (typeof window !== "undefined" && !window.mp);
        },
        isActiveTab(tab) {
            return this.activeTab === tab;
        },
        checkSearchString() {
            if (this.searchString.length >= 3) {
                this.$emit('search-player', this.searchString);
            } else if (this.searchString.length === 0) {
                this.$emit('search-player', '');
            }
        },
        selectPlayer(player) {
            if (this.isBrowserMode() && player && player.id === this.TEST_CHARACTER_ID) {
                this.setDetailActive(this.TEST_CHARACTER_DETAIL);
                this.$emit('make-active-extra-char', 'detailActive', player.id);
                return;
            }
            this.$emit('make-active-extra-char', 'detailActive', player.id);
        },
        openCreateCase() {
            this.addCaseTarget = null;
            this.caseTitle = "";
            this.$emit('make-active-extra-char', 'createcaseActive', this.detailPlayer.id);
        },
        /* ---------- AKTEFALL 15.12.2026: Fälle ---------- */
        // Server-Ereignis der Akte (laptop_<prefix>_<Aktion>, server/laptop/akte.ts registerLaptopAkte); Antwort = neue Detailansicht
        caseTrigger(action, ...args) {
            if (this.isBrowserMode()) return false;
            mp.trigger('laptop_' + this.eventPrefix + '_' + action, ...args);
            return true;
        },
        titleValid(t) {
            const n = String(t || '').trim().length;
            return n >= 3 && n <= 80;
        },
        isCaseOpen(key) {
            return this.openCaseKeys.indexOf(key) !== -1;
        },
        toggleCase(key) {
            const i = this.openCaseKeys.indexOf(key);
            if (i === -1) this.openCaseKeys.push(key);
            else this.openCaseKeys.splice(i, 1);
        },
        statusText(g) {
            // AKTEKLAERUNG 15.12.2026: Ablaufzeit im Kopf (auch zugeklappt sichtbar)
            if (g.status === 'review') return 'In Klärung' + (g.reviewUntil ? ' bis ' + String(g.reviewUntil).slice(0, 16) : '');
            if (g.status === 'closed') return 'Erledigt';
            return 'Offen';
        },
        fractionShort(id) {
            return ({ 2: 'SAPD', 3: 'FIB', 6: 'GOV', 7: 'Army' })[id] || '';
        },
        caseMeta(g) {
            if (!g.isCase) return 'Einträge ohne Fall (z. B. Blitzer, Zwangsvollstreckung, ältere Vergabe)';
            if (g.legacy) return 'Übernommen aus der bisherigen Akte am ' + g.createdAt;
            const parts = ['Angelegt von ' + g.createdBy + (g.createdByServiceNumber ? ' (DN ' + g.createdByServiceNumber + ')' : '')];
            const f = this.fractionShort(g.fractionId);
            if (f) parts.push(f);
            if (g.createdAt) parts.push(g.createdAt);
            return parts.join(' · ');
        },
        closeInlineEdits() {
            this.editCaseKey = null;
            this.reviewCaseKey = null;
            this.confirmDeleteKey = null;
        },
        openAddToCase(g) {
            this.addCaseTarget = { id: g.id, title: g.title };
            this.caseTitle = "";
            this.$emit('make-active-extra-char', 'createcaseActive', this.detailPlayer.id);
        },
        startRename(g) {
            this.closeInlineEdits();
            this.editCaseKey = g.key;
            this.editTitle = g.title;
        },
        saveRename(g) {
            if (!this.titleValid(this.editTitle)) return;
            const title = this.editTitle.trim();
            this.editCaseKey = null;
            if (!this.caseTrigger('akteCaseRename', this.detailPlayer.id, g.id, title)) this.previewCase(g.id, { title: title });
        },
        startReview(g) {
            this.closeInlineEdits();
            this.reviewCaseKey = g.key;
            this.reviewReason = "";
        },
        saveReview(g) {
            const reason = this.reviewReason.trim();
            if (reason.length < 3) return;
            this.reviewCaseKey = null;
            if (!this.caseTrigger('akteCaseReview', this.detailPlayer.id, g.id, true, reason)) {
                this.previewCase(g.id, { review: true, status: 'review', reviewBy: 'Vorschau', reviewAt: 'jetzt', reviewUntil: 'in 72 Std.', reviewReason: reason, reviewCount: (g.reviewCount || 0) + 1 });
            }
        },
        clearReview(g) {
            this.closeInlineEdits();
            if (!this.caseTrigger('akteCaseReview', this.detailPlayer.id, g.id, false, '')) {
                this.previewCase(g.id, { review: false, status: 'open', reviewClearedBy: 'Vorschau', reviewClearedAt: 'jetzt' });
            }
        },
        deleteCase(g) {
            this.confirmDeleteKey = null;
            if (!this.caseTrigger('akteCaseDelete', this.detailPlayer.id, g.id)) {
                this.detailPlayer.cases = (this.detailPlayer.cases || []).filter(k => k.id !== g.id);
                this.detailPlayer.crime = (this.detailPlayer.crime || []).filter(c => c.caseId !== g.id);
                this.setCrimeData();
            }
        },
        // Nur Browser-Vorschau (kein Server): Fall lokal ändern; Einträge folgen dem Status „in Klärung“
        previewCase(id, changes) {
            const k = (this.detailPlayer.cases || []).find(x => x.id === id);
            if (!k) return;
            Object.assign(k, changes);
            if ('review' in changes) {
                for (const c of this.detailPlayer.crime || []) if (c.caseId === id) c.review = changes.review;
                this.setCrimeData();
            }
        },
        saveDetail() {
            this.$emit('save-detail', this.detailPlayer.id, this.detailPlayer.house, this.detailPlayer.belong, this.detailPlayer.note);
        },
        removeCrime(crime) {
            // AKTEFALL 15.12.2026: gezielt per Eintrags-ID (der Server antwortet mit der neuen Detailansicht); ohne ID (alter
            // Serverstand) wie bisher über Kategorie/Paragraph an die Fraktions-App
            if (crime.crimeId && this.caseTrigger('akteRemoveEntry', this.detailPlayer.id, crime.crimeId)) return;
            this.$emit('remove-crime', this.detailPlayer.id, crime.paragraph_id, crime.reason_id);
            // UI sofort aktualisieren: Verbrechen aus Liste entfernen
            if (this.detailPlayer.crime && this.detailPlayer.crime.length) {
                const idx = this.detailPlayer.crime.findIndex(
                    c => (crime.crimeId ? c.crimeId === crime.crimeId : c.paragraph_id === crime.paragraph_id && c.reason_id === crime.reason_id)
                );
                if (idx !== -1) {
                    this.detailPlayer.crime.splice(idx, 1);
                    this.setCrimeData();
                }
            }
        },
        // Lizenz-IDs 0–7 (Führerscheine, Waffenschein, Beförderung) und 9 (Jagdschein, 13.12.2026) sind entzieh-/sperrbar;
        // 8 = Erste-Hilfe-Kurs nicht
        isManageableLicense(license) {
            return Number.isInteger(license.id) && ((license.id >= 0 && license.id <= 7) || license.id === 9);
        },
        // Nur Browser-Vorschau (kein Server): Lizenzzeile lokal ändern
        previewLicense(license, changes) {
            const entry = this.detailPlayer.license && this.detailPlayer.license.find(l => l.id === license.id);
            if (entry) Object.assign(entry, changes);
        },
        // Entziehen: Anzeige kommt nach Serverbestätigung (neue Detailansicht) → „Nicht vorhanden“ + „Sperre verhängen“
        removeLicense(license) {
            if (this.isBrowserMode()) return this.previewLicense(license, { hasLicense: false });
            this.$emit('remove-license', this.detailPlayer.id, license.id);
        },
        issueLicense(license) {
            this.$emit('issue-license', this.detailPlayer.id, license.id);
        },
        extendLicenseBan(license) {
            this.$emit('extend-license-ban', this.detailPlayer.id, license.id);
        },
        // Sperre verhängen / aufheben: direkt an laptop_<prefix>_… (Server antwortet mit neuer Detailansicht)
        banLicense(license) {
            if (this.isBrowserMode()) {
                const until = new Date(Date.now() + 4 * 60 * 60 * 1000);
                return this.previewLicense(license, { licenseSperre: until.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '') });
            }
            mp.trigger('laptop_' + this.eventPrefix + '_banLicense', this.detailPlayer.id, license.id);
        },
        liftLicenseBan(license) {
            if (this.isBrowserMode()) return this.previewLicense(license, { licenseSperre: null });
            mp.trigger('laptop_' + this.eventPrefix + '_liftLicenseBan', this.detailPlayer.id, license.id);
        },
        submenu(id) {
            this.crimeSubmenuID = id;
            this.crimeSubmenu = true;
            this.$emit('request-paragraph', id);
        },
        exitSubmenu() {
            this.crimeSubmenu = false;
        },
        selectCrime(crime) {
            this.playerCrimes.push(crime);
            this.crimePlayerHe += crime.he || 0;
            this.crimePlayerPay += crime.price || 0;
        },
        deleteCrime(crime) {
            const index = this.playerCrimes.indexOf(crime);
            if (index > -1) {
                this.crimePlayerHe -= crime.he || 0;
                this.crimePlayerPay -= crime.price || 0;
                this.playerCrimes.splice(index, 1);
            }
        },
        deleteAllCrime() {
            this.playerCrimes = [];
            this.crimePlayerHe = 0;
            this.crimePlayerPay = 0;
        },
        // Kategorietext per ID statt Listenindex (robust, falls Kategorie-IDs Lücken haben oder anders sortiert sind)
        categoryText(id) {
            const list = this.category && Array.isArray(this.category.category) ? this.category.category : [];
            const entry = list.find(c => Number(c.category) === Number(id));
            return entry ? entry.text : '';
        },
        // AKTEFALL 15.12.2026: statt „Vergeben“ (give-crimes, Einträge ohne Fall) wird ein Fall mit Pflicht-Begründung angelegt bzw.
        // ein bestehender Fall ergänzt. Die Auswahl bleibt stehen, bis der Server mit der neuen Detailansicht bestätigt
        // (Fehler wie fehlende Begründung meldet der Server per Benachrichtigung).
        givePlayerCrimes() {
            if (!this.canSubmitCase) return;
            const data = JSON.stringify(this.playerCrimes.map(c => ({ category: c.category, paragraph: c.paragraph })));
            if (this.isBrowserMode()) return this.previewSubmitCase();
            this.pendingCase = true;
            this.openNewestCase = !this.addCaseTarget;
            if (this.addCaseTarget) {
                if (!this.isCaseOpen('c' + this.addCaseTarget.id)) this.openCaseKeys.push('c' + this.addCaseTarget.id);
                mp.trigger('laptop_' + this.eventPrefix + '_akteCaseAdd', this.detailPlayer.id, this.addCaseTarget.id, data);
            } else {
                mp.trigger('laptop_' + this.eventPrefix + '_akteCaseCreate', this.detailPlayer.id, this.caseTitle.trim(), data);
            }
        },
        // Nur Browser-Vorschau: Fall bzw. Einträge lokal anlegen und zur Personenansicht wechseln
        previewSubmitCase() {
            const cases = this.detailPlayer.cases;
            let k = this.addCaseTarget ? cases.find(x => x.id === this.addCaseTarget.id) : null;
            if (!k) {
                k = { id: Date.now(), title: this.caseTitle.trim(), legacy: false, createdBy: 'Vorschau', createdByServiceNumber: '', fractionId: this.fractionId, createdAt: 'jetzt', updatedAt: '', updatedBy: '', status: 'open', review: false, reviewUntil: '', reviewExpired: false, reviewCount: 0, reviewBy: '', reviewAt: '', reviewReason: '', reviewClearedBy: '', reviewClearedAt: '', openCount: 0, time: 0, pay: 0, canManage: true, canClarify: true, canDelete: true, own: true };
                cases.unshift(k);
            }
            const crimes = this.detailPlayer.crime || (this.detailPlayer.crime = []);
            for (const c of this.playerCrimes) {
                crimes.push({ id: crimes.length + 1, crimeId: Date.now() + crimes.length, caseId: k.id, caseTitle: k.title, review: k.review, reason_id: c.category, paragraph_id: c.paragraph, reason: this.categoryText(c.category), givenBy: 'Vorschau', date: 'jetzt', name: c.text, price: c.price || 0, he: c.he || 0 });
                k.openCount++;
                k.time += c.he || 0;
                k.pay += c.price || 0;
            }
            if (!this.isCaseOpen('c' + k.id)) this.openCaseKeys.push('c' + k.id);
            this.resetCaseForm();
            this.setCrimeData();
            this.$emit('make-active-extra-char', 'detailActive', this.detailPlayer.id);
        },
        resetCaseForm() {
            this.playerCrimes = [];
            this.crimePlayerHe = 0;
            this.crimePlayerPay = 0;
            this.caseTitle = '';
            this.addCaseTarget = null;
            this.pendingCase = false;
        },
        setSearchActive(data) {
            // Data can arrive as already-parsed object/array OR as JSON string (depends on caller)
            const parsed = (typeof data === "string") ? JSON.parse(data) : data;
            this.searchPlayer = JSON.parse(JSON.stringify(parsed));
            this.resultSearchPlayer = JSON.parse(JSON.stringify(parsed));
        },
        setDetailActive(data) {
            // Data can arrive as already-parsed object OR as JSON string (depends on caller)
            const parsed = (typeof data === "string") ? JSON.parse(data) : data;
            const detail = JSON.parse(JSON.stringify(parsed));
            // AKTEFALL 15.12.2026: Felder vor der Zuweisung anlegen (Vue 2 macht nachträglich ergänzte Felder nicht reaktiv)
            if (!Array.isArray(detail.cases)) detail.cases = [];
            if (typeof detail.reviewTime !== 'number') detail.reviewTime = 0;
            if (typeof detail.reviewPay !== 'number') detail.reviewPay = 0;
            this.detailPlayer = detail;
            this.setCrimeData();
            this.closeInlineEdits();
            // AKTEFALL 15.12.2026: neue Detailansicht während „Fall anlegen“ = Bestätigung des Servers → Formular leeren,
            // neuen Fall aufklappen und zur Personenansicht wechseln (die Fraktions-App lädt sie dabei neu)
            if (this.pendingCase && this.activeTab === 'createcaseActive') {
                const cases = Array.isArray(this.detailPlayer.cases) ? this.detailPlayer.cases : [];
                if (this.openNewestCase && cases.length > 0 && !this.isCaseOpen('c' + cases[0].id)) this.openCaseKeys.push('c' + cases[0].id);
                this.openNewestCase = false;
                this.resetCaseForm();
                this.$emit('make-active-extra-char', 'detailActive', this.detailPlayer.id);
            }
            // Haftbefehl-Hinweis nachladen (Server antwortet nur SAPD/FIB/DOJ im Dienst)
            this.activeWarrants = [];
            if (!this.isBrowserMode() && this.detailPlayer.id) mp.trigger("laptop_warrants_status", this.detailPlayer.id);
        },
        setWarrantStatus(json) {
            const d = typeof json === "string" ? JSON.parse(json) : json;
            if (!d || d.characterId !== this.detailPlayer.id) return;
            this.activeWarrants = d.warrants || [];
        },
        warrantMoney(n) {
            return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " $";
        },
        setCategory(data) {
            const parsed = (typeof data === "string") ? JSON.parse(data) : data;
            this.category = JSON.parse(JSON.stringify(parsed));
            this.playerCrimes = [];
            this.crimePlayerHe = 0;
            this.crimePlayerPay = 0;
            this.crimeSubmenu = false;
            this.crimeSubmenuID = -1;
        },
        setSubMenu(data) {
            this.category.paragraph = [];
            const parsed = (typeof data === "string") ? JSON.parse(data) : data;
            this.category.paragraph = JSON.parse(JSON.stringify(parsed));
        },
        setCrimeData() {
            this.crimePlayerPay = 0.0;
            this.crimePlayerHe = 0;
            // AKTEFALL 15.12.2026: Einträge einer Akte in Klärung zählen nicht zur Summe (wie beim Inhaftieren), eigene Summe
            let reviewHe = 0;
            let reviewPay = 0;
            if (this.detailPlayer.crime != null && this.detailPlayer.crime.length > 0) {
                for (var i = 0; i < this.detailPlayer.crime.length; i++) {
                    const c = this.detailPlayer.crime[i];
                    if (c.review) {
                        reviewHe += c.he || 0;
                        reviewPay += c.price || 0;
                        continue;
                    }
                    this.crimePlayerHe += c.he || 0;
                    this.crimePlayerPay += c.price || 0;
                }
            }
            // Insgesamt-Anzeige im Detail (crimeTime/crimePay) mitziehen; Vue 3: Felder sind ab setDetailActive vorhanden
            this.detailPlayer.crimeTime = this.crimePlayerHe;
            this.detailPlayer.crimePay = this.crimePlayerPay;
            this.detailPlayer.reviewTime = reviewHe;
            this.detailPlayer.reviewPay = reviewPay;
            // Fall-Summen der Vorschau/Optimistik nachziehen
            for (const k of this.detailPlayer.cases || []) {
                const own = (this.detailPlayer.crime || []).filter(c => c.caseId === k.id);
                k.openCount = own.length;
                k.time = own.reduce((s, c) => s + (c.he || 0), 0);
                k.pay = own.reduce((s, c) => s + (c.price || 0), 0);
            }
        }
    }
}
</script>

<style scoped src="../../../style/laptop_akte.css"></style>
<style scoped src="../../../style/theme/gen/laptop_akte.css"></style>
<style scoped src="../../../style/scrollbar_laptop.css"></style>
<style scoped>
/* AKTEBLUE 16.12.2026 (Betreiber: Akten-App im IslandV-Blau statt SAPD-Blau): Akzentfarbe der Texte aus laptop_akte.css
   (var(--akte-accent), Rückfall #4f99c3 für die FIB-App, die die Datei mitnutzt) – Wert wie Support/Marktplatz/Justiz */
.fluid-container {
    --akte-accent: #a2c1d8;
}
/* Lizenzzeile: Status und Knöpfe nebeneinander (Alt und Neu; Farben aus akte_crime_add_btn = rot, akte_emergency_btn_green = grün) */
.akte_license_cell {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 0.6vh;
}
.akte_license_btn {
    display: inline-flex;
    align-items: center;
    padding: 0 1.5vh;
    min-height: 2.2vh;
    margin: 0;
}
.akte_license_banned {
    color: red;
}
body.theme-new-tablet .akte_license_banned {
    color: var(--iv-danger-light);
}
/* Suche, Detail und „Akte anlegen“ im neuen Design: Kopfleiste 5vh, Reiter 3,8vh und Abschnittsleiste 3,6vh
   (theme/laptop-apps.css) statt 4 + 3 + 3,5vh – sonst rutscht das untere Ende unter die Taskleiste */
body.theme-new-tablet #laptop .akte_case_view,
body.theme-new-tablet #laptop .akte_search_view {
    height: calc(66vh - 5vh - 3.8vh - 4vh);
}
body.theme-new-tablet #laptop .akte_comp_content_max_detail {
    height: calc(66vh - 5vh - 3.8vh - 3.6vh - 4vh);
}
/* Haftbefehl-Hinweis (13.12.2026) */
.akte_warrant_banner {
    margin: 0.6vh 0;
    padding: 0.8vh 1.2vh;
    border-radius: 0.5vh;
    background: rgba(178, 58, 58, 0.35);
    border-left: 0.4vh solid #b23a3a;
    font-weight: 600;
}
body.theme-new-tablet .akte_warrant_banner {
    border-left-color: var(--iv-danger-light);
}
/* AKTEFALL 15.12.2026: Fälle als aufklappbare Gruppen – Alt (Bestandsfarben der Akte) und Neu (Theme-Variablen) */
.akte_case_group {
    margin: 1vh;
    border-radius: 0.2vh;
    background: rgba(0, 0, 0, 0.2);
    border-left: 0.4vh solid #4f99c3;
}
.akte_case_group_review {
    border-left-color: #b99c2c;
}
.akte_case_group_head {
    display: flex;
    align-items: center;
    gap: 1vh;
    padding: 1vh 1vh 0.4vh 1.5vh;
    font-size: 1.3vh;
    font-weight: bold;
    color: #4f99c3;
    cursor: pointer;
    user-select: none;
}
.akte_case_group_head:hover {
    background: rgba(255, 255, 255, 0.04);
}
.akte_case_group_head i {
    font-size: 1.1vh;
}
.akte_case_group_title {
    flex: 1 1 auto;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.8vh;
    min-width: 0;
}
.akte_case_title_text {
    overflow: hidden;
    text-overflow: ellipsis;
}
.akte_case_group_sum {
    font-size: 1.2vh;
    white-space: nowrap;
}
.akte_case_group_meta {
    padding: 0 1vh 0.8vh 4.1vh;
    font-size: 1.1vh;
    color: rgba(255, 255, 255, 0.55);
}
.akte_case_badge {
    display: inline-flex;
    align-items: center;
    padding: 0.1vh 0.8vh;
    border-radius: 0.5vh;
    font-size: 1vh;
    text-transform: uppercase;
    letter-spacing: 0.05vh;
    border: 0.1vh solid transparent;
}
.akte_case_badge_open {
    color: #71bd7a;
    background: rgba(72, 146, 105, 0.25);
    border-color: rgba(72, 146, 105, 0.4);
}
.akte_case_badge_review {
    color: #fec627;
    background: rgba(185, 156, 44, 0.25);
    border-color: rgba(185, 156, 44, 0.5);
}
.akte_case_badge_closed {
    color: rgba(255, 255, 255, 0.6);
    background: rgba(255, 255, 255, 0.06);
    border-color: rgba(255, 255, 255, 0.15);
}
.akte_case_badge_legacy {
    color: #a2c1d8;
    background: rgba(79, 108, 130, 0.3);
    border-color: rgba(79, 108, 130, 0.5);
}
.akte_case_review_info {
    margin: 0 1vh 0.8vh 1.5vh;
    padding: 0.8vh 1.2vh;
    font-size: 1.15vh;
    color: #fec627;
    background: rgba(185, 156, 44, 0.15);
    border-radius: 0.3vh;
}
.akte_case_actions,
.akte_case_inline {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.6vh;
    padding: 0 1vh 0.8vh 1.5vh;
}
.akte_case_btn_warn {
    color: #fec627;
    background: rgba(185, 156, 44, 0.3);
    border-color: rgba(185, 156, 44, 0.4);
}
.akte_case_btn_neutral {
    color: #a2c1d8;
    background: rgba(79, 108, 130, 0.3);
    border-color: rgba(79, 108, 130, 0.4);
}
.akte_case_actions button:disabled,
.akte_case_inline button:disabled {
    opacity: 0.45;
    cursor: not-allowed;
}
.akte_case_confirm_text {
    font-size: 1.15vh;
    color: #bd7171;
}
.akte_case_input {
    flex: 1 1 20vh;
    min-width: 15vh;
    color: #4f99c3;
    background: rgba(0, 0, 0, 0.3);
    font-size: 1.2vh;
    border-radius: 0.2vh;
    border: 1px solid rgba(0, 0, 0, 0.1);
    outline: 0;
    height: 3vh;
    padding: 0 1vh;
}
.akte_case_counter {
    font-size: 1vh;
    color: rgba(255, 255, 255, 0.5);
}
.akte_case_title_row {
    padding: 1vh 1vh 0.4vh 2vh;
}
.akte_case_title_hint {
    padding: 0 1vh 0.6vh 2vh;
    font-size: 1vh;
    color: rgba(255, 255, 255, 0.5);
}
.akte_case_crime {
    margin: 0 1vh 0.6vh 1.5vh;
    border-radius: 0.2vh;
}
.akte_case_crime_review {
    opacity: 0.7;
    font-style: italic;
}
.akte_detail_overall_review {
    color: #fec627;
    height: 4vh;
    margin-top: 0;
}
body.theme-new-tablet .akte_case_group {
    background: rgba(var(--iv-surface-rgb), 0.55);
    border-left-color: rgb(var(--iv-accent-rgb));
    border-radius: var(--iv-radius-s);
}
body.theme-new-tablet .akte_case_group_review {
    border-left-color: rgb(var(--iv-warn-rgb));
}
body.theme-new-tablet .akte_case_group_head {
    color: rgb(var(--iv-accent-rgb));
}
body.theme-new-tablet .akte_case_group_meta,
body.theme-new-tablet .akte_case_counter,
body.theme-new-tablet .akte_case_title_hint {
    color: var(--iv-muted);
}
body.theme-new-tablet .akte_case_badge_open {
    color: var(--iv-success-light);
    background: rgba(var(--iv-success-rgb), 0.18);
    border-color: rgba(var(--iv-success-rgb), 0.5);
}
body.theme-new-tablet .akte_case_badge_review,
body.theme-new-tablet .akte_case_btn_warn {
    color: var(--iv-warn-light);
    background: rgba(var(--iv-warn-rgb), 0.18);
    border-color: rgba(var(--iv-warn-rgb), 0.5);
}
body.theme-new-tablet .akte_case_badge_closed {
    color: var(--iv-muted);
    background: rgba(var(--iv-text-rgb), 0.06);
    border-color: var(--iv-border);
}
body.theme-new-tablet .akte_case_badge_legacy,
body.theme-new-tablet .akte_case_btn_neutral {
    color: var(--iv-accent-light);
    background: rgba(var(--iv-accent-rgb), 0.18);
    border-color: rgba(var(--iv-accent-rgb), 0.5);
}
body.theme-new-tablet .akte_case_review_info,
body.theme-new-tablet .akte_detail_overall_review {
    color: var(--iv-warn-light);
}
body.theme-new-tablet .akte_case_review_info {
    background: rgba(var(--iv-warn-rgb), 0.12);
    border-radius: var(--iv-radius-s);
}
body.theme-new-tablet .akte_case_confirm_text {
    color: var(--iv-danger-light);
}
body.theme-new-tablet .akte_case_input {
    color: var(--iv-text);
    background: rgba(var(--iv-surface-rgb), 0.8);
    border: 1px solid var(--iv-border);
    border-radius: var(--iv-radius-s);
}
</style>
