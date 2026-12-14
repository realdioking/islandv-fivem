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
                            type="submit">Akte anlegen</button>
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

                <div class="akte_detail_crimes">Offene Verbrechen</div>
                <div class="akte_detail_crime_clear" v-if="!detailPlayer.crime || detailPlayer.crime.length === 0">Derzeit keine offenen
                    Verbrechen</div>

                <div class="d-flex flex-row akte_details_sub_last" v-for="crime in detailPlayer.crime"
                    v-bind:key="crime.id">
                    <div class="akte_detail_crime_4">
                        §{{ crime.reason_id + "." + crime.paragraph_id + " " + crime.reason }}</div>
                    <div class="akte_detail_crime_3">
                        Vergeben von {{ crime.givenBy }} am {{ crime.date }}</div>
                    <div class="akte_detail_crime_4 flex-fill">{{ crime.name }}</div>
                    <div class="akte_detail_crime_4">${{ crime.price}} - {{ crime.he }}HE</div>
                    <div class="akte_detail_crime_4"><i @click="removeCrime(crime)"
                            class="fas fa-minus-square akte_detail_crime_del"></i></div>
                </div>

                <div class="akte_detail_overall d-flex">
                    <div class="akte_detail_overall_stats flex-fill">Insgesamt</div>
                    <div class="akte_detail_overall_money">{{ detailPlayer.crimeTime }} Hafteinheiten</div>
                    <div class="akte_detail_overall_he">$ {{ detailPlayer.crimePay }}</div>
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
                        <div class="akte_detail_crime_3 akte_archive_reason">{{ a.reason }} – {{ a.archivedBy }}, {{ a.archivedAt }}</div>
                    </div>
                </template>

            </div>
        </div>

        <!----------------------------------------- Akte anlegen --------------------------------------->
        <!-- 13.12.2026: feste Höhe bis Oberkante Taskleiste; Kategorien- und Auswahlliste scrollen je für sich,
             die Fußleiste mit „Vergeben“ bleibt immer sichtbar (Betreibermeldung: Liste nicht scrollbar, Knopf verdeckt) -->
        <div id="info" class="akte_case_view" v-show="isActiveTab('createcaseActive')">
            <div class="akte_comp_db_tile_titlebar">Akte anlegen<span v-if="detailPlayer.firstname">&nbsp;– {{ detailPlayer.firstname + " " + detailPlayer.lastname }}</span></div>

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

                        <div class="akte_case_cat">Ausgewählte Tatbestände ({{ playerCrimes.length }})</div>
                        <div v-if="playerCrimes.length === 0" class="akte_case_empty">
                            Links eine Kategorie und dann einen Tatbestand anklicken. Die gewählten Tatbestände erscheinen hier
                            und werden unten mit „Vergeben“ in die Akte eingetragen.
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
                <div class="col-2 akte_case_footer_btn"><button type="submit" @click="givePlayerCrimes()" :disabled="playerCrimes.length === 0"
                        :title="playerCrimes.length === 0 ? 'Zuerst links einen Tatbestand auswählen' : 'Gewählte Tatbestände in die Akte eintragen'"
                        class="akte_emergency_btn_green akte_case_btn_spacer">Vergeben</button></div>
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
    emits: ['search-player', 'make-active-extra-char', 'save-detail', 'remove-crime', 'remove-license', 'issue-license', 'extend-license-ban', 'request-paragraph', 'give-crimes'],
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
        archiveList() {
            return this.detailPlayer && Array.isArray(this.detailPlayer.archive) ? this.detailPlayer.archive : [];
        },
        // Knopf-Sichtbarkeit aus der Detailansicht des Servers (je Betrachter); jede Aktion prüft der Server erneut
        canBanLicense() {
            return this.detailPlayer.canBanLicense === true || this.isBrowserMode();
        },
        canLiftLicenseBan() {
            return this.detailPlayer.canLiftLicenseBan === true || this.isBrowserMode();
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
            this.$emit('make-active-extra-char', 'createcaseActive', this.detailPlayer.id);
        },
        saveDetail() {
            this.$emit('save-detail', this.detailPlayer.id, this.detailPlayer.house, this.detailPlayer.belong, this.detailPlayer.note);
        },
        removeCrime(crime) {
            this.$emit('remove-crime', this.detailPlayer.id, crime.paragraph_id, crime.reason_id);
            // UI sofort aktualisieren: Verbrechen aus Liste entfernen
            if (this.detailPlayer.crime && this.detailPlayer.crime.length) {
                const idx = this.detailPlayer.crime.findIndex(
                    c => c.paragraph_id === crime.paragraph_id && c.reason_id === crime.reason_id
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
        givePlayerCrimes() {
            if (!this.playerCrimes.length) return;
            this.$emit('give-crimes', this.detailPlayer.id, JSON.stringify(this.playerCrimes));
            this.playerCrimes = [];
            this.crimePlayerHe = 0;
            this.crimePlayerPay = 0;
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
            this.detailPlayer = JSON.parse(JSON.stringify(parsed));
            this.setCrimeData();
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
            if (this.detailPlayer.crime != null && this.detailPlayer.crime.length > 0) {
                for (var i = 0; i < this.detailPlayer.crime.length; i++) {
                    this.crimePlayerHe += this.detailPlayer.crime[i].he || 0;
                    this.crimePlayerPay += this.detailPlayer.crime[i].price || 0;
                }
            }
            // Insgesamt-Anzeige im Detail (crimeTime/crimePay) mitziehen
            this.detailPlayer.crimeTime = this.crimePlayerHe;
            this.detailPlayer.crimePay = this.crimePlayerPay;
        }
    }
}
</script>

<style scoped src="../../../style/laptop_akte.css"></style>
<style scoped src="../../../style/theme/gen/laptop_akte.css"></style>
<style scoped src="../../../style/scrollbar_laptop.css"></style>
<style scoped>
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
body.theme-new .akte_license_banned {
    color: var(--iv-danger-light);
}
/* Suche, Detail und „Akte anlegen“ im neuen Design: Kopfleiste 5vh, Reiter 3,8vh und Abschnittsleiste 3,6vh
   (theme/laptop-apps.css) statt 4 + 3 + 3,5vh – sonst rutscht das untere Ende unter die Taskleiste */
body.theme-new #laptop .akte_case_view,
body.theme-new #laptop .akte_search_view {
    height: calc(66vh - 5vh - 3.8vh - 4vh);
}
body.theme-new #laptop .akte_comp_content_max_detail {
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
body.theme-new .akte_warrant_banner {
    border-left-color: var(--iv-danger-light);
}
</style>
