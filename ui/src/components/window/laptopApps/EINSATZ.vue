<template>
    <div class="fluid-container">
        <div class="einsatz_comp_bg">
            <div class="einsatz_comp_content_home">
                <!-- Header mit Plus und Glocke -->
                <div class="einsatz_header">
                    <h2>Aktive Einsätze</h2>
                    <div class="einsatz_header_actions">
                        <!-- SPECIAL-Verwaltung/Einsatz 15.12.2026: Glocke = 1199 für alle Exekutivbehörden (Server) -->
                        <button class="einsatz_btn_icon einsatz_btn_bell" @click="bellEinsatz" :title="accessOptions.length ? '1199 Einsatz an alle Exekutivbehörden (' + accessOptions.map(o => o.label).join(', ') + ')' : '1199 Einsatz erstellen'">
                            <i class="fas fa-bell"></i>
                        </button>
                        <button class="einsatz_btn_icon einsatz_btn_add" @click="openCreateModal" title="Neuen Einsatz erstellen">
                            <i class="fas fa-plus"></i>
                        </button>
                    </div>
                </div>

                <!-- Einsätze Liste -->
                <div class="einsatz_list_scroll">
                    <div v-if="displayEinsätze.length === 0" class="einsatz_empty_state">
                        <i class="fas fa-clipboard-list einsatz_empty_icon"></i>
                        <p>Keine Einsätze vorhanden</p>
                    </div>

                    <div v-else class="einsatz_list_items">
                        <div v-for="e in displayEinsätze"
                             :key="e.id"
                             class="einsatz_list_item">
                            <div class="einsatz_item_header">
                                <div class="einsatz_item_title_row">
                                    <h3 class="einsatz_item_name">{{ e.name }}</h3>
                                    <div class="einsatz_item_actions">
                                        <button class="einsatz_btn_icon_small" @click="requestMarker(e.id)" title="Marker anfordern">
                                            <i class="fas fa-map-marker-alt"></i>
                                        </button>
                                        <!-- SPECIAL-Verwaltung/Einsatz 15.12.2026: Bearbeiten/Löschen nur die anlegende Fraktion (Server prüft) -->
                                        <button v-if="canEdit(e)" class="einsatz_btn_icon_small" @click="openEditModal(e)" title="Einsatz bearbeiten">
                                            <i class="fas fa-edit"></i>
                                        </button>
                                        <button v-if="canEdit(e)" class="einsatz_btn_icon_small einsatz_btn_danger" @click="deleteEinsatz(e.id)" title="Einsatz löschen">
                                            <i class="fas fa-trash"></i>
                                        </button>
                                    </div>
                                </div>
                                <div class="einsatz_item_info">
                                    <span class="einsatz_cap_info">
                                        <i class="fas fa-users"></i>
                                        {{ e.registeredCount || 0 }} / {{ e.cap }}
                                    </span>
                                    <span v-if="e.isFactionInternal" class="einsatz_internal_badge">
                                        <i class="fas fa-lock"></i>
                                        Fraktionsintern
                                    </span>
                                    <!-- SPECIAL-Verwaltung/Einsatz 15.12.2026: geteilter Zugriff (nicht alle Exekutivbehörden) -->
                                    <span v-else-if="accessText(e)" class="einsatz_internal_badge" :title="'Zugriff: ' + accessText(e)">
                                        <i class="fas fa-user-shield"></i>
                                        {{ accessText(e) }}
                                    </span>
                                    <span v-if="originText(e)" class="einsatz_created_by">
                                        <i class="fas fa-building"></i>
                                        {{ originText(e) }}
                                    </span>
                                    <span v-if="e.createdBy" class="einsatz_created_by">
                                        <i class="fas fa-user"></i>
                                        Erstellt von: {{ e.createdBy }}
                                    </span>
                                </div>
                            </div>

                            <!-- Registrierte Streifen -->
                            <div class="einsatz_registered_section">
                                <div v-if="!e.registeredStreifen || e.registeredStreifen.length === 0" class="einsatz_no_streifen">
                                    Keine Streifen registriert
                                </div>
                                <div v-else class="einsatz_streifen_list">
                                    <div v-for="streife in e.registeredStreifen"
                                         :key="streife.streifenId"
                                         class="einsatz_streife_item">
                                        <div class="einsatz_streife_info">
                                            <div class="einsatz_streife_name">{{ streife.streifenName }}</div>
                                            <div class="einsatz_streife_members">
                                                <span v-for="(member, idx) in streife.members" :key="idx" class="einsatz_member_tag">
                                                    {{ member }}
                                                </span>
                                            </div>
                                        </div>
                                        <button class="einsatz_btn_icon_small einsatz_btn_danger" 
                                                @click="unregisterStreifen(e.id, streife.streifenId)" 
                                                title="Streife austragen">
                                            <i class="fas fa-minus"></i>
                                        </button>
                                    </div>
                                </div>
                            </div>

                            <!-- Eintragen Button -->
                            <div class="einsatz_register_section">
                                <button 
                                    class="einsatz_btn_register"
                                    :class="{ 'einsatz_btn_disabled': (e.registeredCount || 0) >= e.cap }"
                                    @click="registerStreifen(e.id)"
                                    :disabled="(e.registeredCount || 0) >= e.cap"
                                    :title="(e.registeredCount || 0) >= e.cap ? 'Einsatz ist voll' : 'Streife eintragen'">
                                    <i class="fas fa-sign-in-alt"></i>
                                    Eintragen
                                </button>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Create Einsatz Modal -->
                <div v-if="displayShowCreateModal" class="einsatz_modal" @click.self="closeCreateModal">
                    <div class="einsatz_modal_content">
                        <div class="einsatz_modal_header">
                            <h3>Neuen Einsatz erstellen</h3>
                            <button class="einsatz_modal_close" @click="closeCreateModal">
                                <i class="fas fa-times"></i>
                            </button>
                        </div>

                        <div class="einsatz_modal_body">
                            <div class="einsatz_modal_input_group">
                                <label>
                                    <i class="fas fa-tag"></i>
                                    Einsatzname
                                </label>
                                <input 
                                    v-model="internalNewEinsatzName" 
                                    placeholder="z.B. Staatsbank" 
                                    @keyup.enter="createEinsatz"
                                    maxlength="50"
                                />
                            </div>

                            <div class="einsatz_modal_input_group">
                                <label>
                                    <i class="fas fa-users"></i>
                                    Cap (Max. Teilnehmer)
                                </label>
                                <input 
                                    v-model="internalNewEinsatzCap" 
                                    type="number"
                                    placeholder="z.B. 20"
                                    @keyup.enter="createEinsatz"
                                    min="1"
                                />
                            </div>

                            <!-- SPECIAL-Verwaltung/Einsatz 15.12.2026: Staatsfraktionen mit Zugriff (eigene immer; Server prüft) -->
                            <div v-if="accessOptions.length" class="einsatz_modal_input_group">
                                <label>
                                    <i class="fas fa-user-shield"></i>
                                    Zugriff (Staatsfraktionen)
                                </label>
                                <div class="einsatz_access_list">
                                    <label v-for="o in accessOptions" :key="o.id" class="einsatz_checkbox_label einsatz_access_item"
                                        :title="o.id === fractionId ? 'Eigene Fraktion – immer dabei' : 'Zugriff für ' + o.label">
                                        <input type="checkbox" :value="o.id" v-model="internalAccess" :disabled="o.id === fractionId" />
                                        <span>{{ o.label }}</span>
                                    </label>
                                </div>
                            </div>

                            <div v-else class="einsatz_modal_checkbox_group">
                                <label class="einsatz_checkbox_label">
                                    <input 
                                        type="checkbox"
                                        v-model="internalIsFactionInternal"
                                    />
                                    <span>
                                        <i class="fas fa-lock"></i>
                                        Fraktionsintern (nur eigene Fraktion sieht den Einsatz)
                                    </span>
                                </label>
                            </div>

                            <div class="einsatz_modal_checkbox_group">
                                <label class="einsatz_checkbox_label">
                                    <input 
                                        type="checkbox"
                                        v-model="internalNotifyForces"
                                    />
                                    <span>
                                        <i class="fas fa-bell"></i>
                                        Einsatzkräfte verständigen (nur verfügbare Streifen{{ accessOptions.length ? ' der gewählten Fraktionen' : '' }})
                                    </span>
                                </label>
                            </div>
                        </div>

                        <div class="einsatz_modal_actions">
                            <button class="einsatz_btn einsatz_btn_primary" @click="createEinsatz">
                                <i class="fas fa-check"></i>
                                Erstellen
                            </button>
                            <button class="einsatz_btn einsatz_btn_secondary" @click="closeCreateModal">
                                <i class="fas fa-times"></i>
                                Abbrechen
                            </button>
                        </div>
                    </div>
                </div>

                <!-- Edit Einsatz Modal -->
                <div v-if="displayShowEditModal && displayEditEinsatz" class="einsatz_modal" @click.self="closeEditModal">
                    <div class="einsatz_modal_content">
                        <div class="einsatz_modal_header">
                            <h3>Einsatz bearbeiten</h3>
                            <button class="einsatz_modal_close" @click="closeEditModal">
                                <i class="fas fa-times"></i>
                            </button>
                        </div>

                        <div class="einsatz_modal_body">
                            <div class="einsatz_modal_input_group">
                                <label>
                                    <i class="fas fa-tag"></i>
                                    Einsatzname
                                </label>
                                <input 
                                    v-model="internalEditEinsatzName" 
                                    placeholder="z.B. Staatsbank" 
                                    @keyup.enter="updateEinsatz"
                                    maxlength="50"
                                />
                            </div>

                            <div class="einsatz_modal_input_group">
                                <label>
                                    <i class="fas fa-users"></i>
                                    Cap (Max. Teilnehmer)
                                </label>
                                <input 
                                    v-model="internalEditEinsatzCap" 
                                    type="number"
                                    placeholder="z.B. 20"
                                    @keyup.enter="updateEinsatz"
                                    min="1"
                                />
                            </div>

                            <!-- SPECIAL-Verwaltung/Einsatz 15.12.2026 (Nachtrag „Doch änderbar machen“): Zugriff ändern; eigene Fraktion
                                 immer dabei. Fraktionen ohne Zugriff verlieren den Einsatz, ihre Anmeldungen entfernt der Server. -->
                            <div v-if="accessOptions.length" class="einsatz_modal_input_group">
                                <label>
                                    <i class="fas fa-user-shield"></i>
                                    Zugriff (Staatsfraktionen)
                                </label>
                                <div class="einsatz_access_list">
                                    <label v-for="o in accessOptions" :key="'edit' + o.id" class="einsatz_checkbox_label einsatz_access_item"
                                        :title="o.id === fractionId ? 'Eigene Fraktion – immer dabei' : 'Zugriff für ' + o.label">
                                        <input type="checkbox" :value="o.id" v-model="internalEditAccess" :disabled="o.id === fractionId" />
                                        <span>{{ o.label }}</span>
                                    </label>
                                </div>
                                <div v-if="editAccessLosesRegistrations" class="einsatz_access_hint">
                                    <i class="fas fa-exclamation-triangle"></i>
                                    Streifen von Fraktionen ohne Zugriff werden ausgetragen.
                                </div>
                            </div>
                        </div>

                        <div class="einsatz_modal_actions">
                            <button class="einsatz_btn einsatz_btn_primary" @click="updateEinsatz">
                                <i class="fas fa-check"></i>
                                Speichern
                            </button>
                            <button class="einsatz_btn einsatz_btn_secondary" @click="closeEditModal">
                                <i class="fas fa-times"></i>
                                Abbrechen
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
import Windows from "../../windows.js"

export default Windows.register({
    name: "EINSATZ",
    // Vue-3-Migration Schritt 0: ausgelöste Ereignisse deklariert (Vue 2.6 ignoriert die Option; Vue 3 hängt
    // deklarierte Ereignisse nicht zusätzlich als DOM-Listener an das Wurzelelement – Verhalten wie in Vue 2)
    emits: ['close-create-modal', 'open-create-modal', 'open-edit-modal', 'close-edit-modal'],
    props: {
        fractionId: Number,
        eventPrefix: String,
        activeTab: String,
        einsätze: {
            type: Array,
            default: () => []
        },
        showCreateModal: {
            type: Boolean,
            default: false
        },
        showEditModal: {
            type: Boolean,
            default: false
        },
        /** SPECIAL-Verwaltung 15.12.2026: nur die Liste aus der Eigenschaft einsätze anzeigen (kein Rückgriff auf setData) */
        listOnly: {
            type: Boolean,
            default: false
        },
        /** SPECIAL-Verwaltung/Einsatz 15.12.2026: Staatsfraktionen für die Zugriffsauswahl [{ id, label }] (vom Server); leer = altes Kästchen „intern“ */
        accessOptions: {
            type: Array,
            default: () => []
        }
    },
    data() {
        return {
            internalEinsätze: [],
            internalShowCreateModal: false,
            internalShowEditModal: false,
            internalNewEinsatzName: "",
            internalNewEinsatzCap: "",
            internalIsFactionInternal: false,
            internalNotifyForces: false,
            internalEditEinsatz: null,
            internalEditEinsatzName: "",
            internalEditEinsatzCap: "",
            /** SPECIAL-Verwaltung/Einsatz 15.12.2026: gewählte Fraktionen mit Zugriff (IDs) */
            internalAccess: [],
            /** Nachtrag 15.12.2026: Zugriff im Bearbeiten-Fenster */
            internalEditAccess: []
        }
    },
    computed: {
        /** Nachtrag 15.12.2026: Hinweis im Bearbeiten-Fenster – Fraktion entfernt und es gibt Anmeldungen (Server entscheidet je Streife) */
        editAccessLosesRegistrations() {
            const e = this.internalEditEinsatz;
            if (!e || !Array.isArray(e.access) || !Array.isArray(e.registeredStreifen) || !e.registeredStreifen.length) return false;
            return e.access.some(id => id !== this.fractionId && !this.internalEditAccess.includes(id));
        },
        displayEinsätze() {
            // SPECIAL-Verwaltung 15.12.2026: listOnly = nur die übergebene Liste (Einsatz-App mit Ansichten) – sonst zeigte eine
            // leere Special-Liste die zuletzt an EINSATZ gesendete Fraktionsliste
            const allEinsätze = this.listOnly || (this.einsätze && this.einsätze.length > 0) ? this.einsätze : this.internalEinsätze;
            
            if (allEinsätze && Array.isArray(allEinsätze)) {
                return allEinsätze.filter(e => {
                    // Fraktionsintern: nur eigene Fraktion sieht es
                    if (e.isFactionInternal && e.fractionID !== this.fractionId) {
                        return false;
                    }
                    return true;
                });
            }
            
            return [];
        },
        displayShowCreateModal() {
            return this.showCreateModal || this.internalShowCreateModal;
        },
        displayShowEditModal() {
            return this.showEditModal || this.internalShowEditModal;
        },
        displayEditEinsatz() {
            return this.internalEditEinsatz;
        }
    },
    methods: {
        /** SPECIAL-Verwaltung/Einsatz 15.12.2026: alle Fraktionen vorausgewählt (wie bisher „nicht intern“), eigene immer */
        resetAccess() {
            this.internalAccess = this.accessOptions.map(o => o.id);
        },
        labelOf(id) {
            const o = this.accessOptions.find(x => x.id === id);
            return o ? o.label : String(id);
        },
        /** Text nur bei geteiltem Zugriff (weder intern noch alle Exekutivbehörden) */
        accessText(e) {
            if (!Array.isArray(e.access) || !this.accessOptions.length || e.isFactionInternal) return "";
            if (this.accessOptions.every(o => e.access.includes(o.id))) return "";
            return e.access.map(id => this.labelOf(id)).join(", ");
        },
        /** Einsatz einer anderen Fraktion (behördenübergreifend) */
        originText(e) {
            if (!this.fractionId || !this.accessOptions.length || e.fractionID === this.fractionId) return "";
            return "von " + this.labelOf(e.fractionID);
        },
        canEdit(e) {
            return !this.fractionId || e.fractionID === this.fractionId;
        },
        setData(window, val) {
            if (window === "einsätze") {
                const parsedEinsätze = JSON.parse(val);
                
                const oldLength = this.internalEinsätze.length;
                const oldIds = new Set(this.internalEinsätze.map(e => e.id));
                this.internalEinsätze = parsedEinsätze;
                
                // Modal schließen, wenn Einsatz erfolgreich erstellt wurde
                const newIds = new Set(parsedEinsätze.map(e => e.id));
                const hasNewEinsatz = parsedEinsätze.length > oldLength || 
                    parsedEinsätze.some(e => !oldIds.has(e.id));
                
                if (this.displayShowCreateModal && hasNewEinsatz) {
                    this.internalShowCreateModal = false;
                    this.internalNewEinsatzName = "";
                    this.internalNewEinsatzCap = "";
                    this.internalIsFactionInternal = false;
                    this.internalNotifyForces = false;
                    this.$emit('close-create-modal');
                }
            }
        },
        setEinsätze(window, val) {
            this.setData(window, val);
        },
        openCreateModal() {
            this.internalShowCreateModal = true;
            this.$emit('open-create-modal');
            this.internalNewEinsatzName = "";
            this.internalNewEinsatzCap = "";
            this.internalIsFactionInternal = false;
            this.internalNotifyForces = false;
            this.resetAccess();
        },
        closeCreateModal() {
            this.internalShowCreateModal = false;
            this.$emit('close-create-modal');
        },
        openEditModal(einsatz) {
            this.internalEditEinsatz = einsatz;
            this.internalEditEinsatzName = einsatz.name;
            this.internalEditEinsatzCap = einsatz.cap;
            // Nachtrag 15.12.2026: aktuelle Zugriffsliste vorbelegen (ältere Daten ohne Liste: intern → eigene, sonst alle)
            this.internalEditAccess = Array.isArray(einsatz.access) ? einsatz.access.slice()
                : einsatz.isFactionInternal ? [this.fractionId] : this.accessOptions.map(o => o.id);
            this.internalShowEditModal = true;
            this.$emit('open-edit-modal');
        },
        closeEditModal() {
            this.internalShowEditModal = false;
            this.internalEditEinsatz = null;
            this.internalEditEinsatzName = "";
            this.internalEditEinsatzCap = "";
            this.$emit('close-edit-modal');
        },
        createEinsatz() {
            const name = this.internalNewEinsatzName ? this.internalNewEinsatzName.trim() : "";
            const cap = this.internalNewEinsatzCap ? Number(this.internalNewEinsatzCap) : 0;

            if (!name || name.length < 2) {
                return;
            }

            if (!cap || isNaN(cap) || cap <= 0) {
                return;
            }

            if (typeof mp === 'undefined' || !mp.trigger) {
                return;
            }

            const eventName = this.eventPrefix ? `laptop_${this.eventPrefix}_einsatz_create` : 'laptop_einsatz_create';
            
            // SPECIAL-Verwaltung/Einsatz 15.12.2026: mit Zugriffsauswahl die gewählten Staatsfraktionen als 5. Argument
            // (eigene immer dabei; „intern“ = nur die eigene) – ohne Auswahl wie bisher das Kästchen „intern“
            const access = this.accessOptions.map(o => o.id).filter(id => id === this.fractionId || this.internalAccess.includes(id));
            const args = this.accessOptions.length
                ? [name, cap, access.length === 1 && access[0] === this.fractionId, this.internalNotifyForces, access.join(",")]
                : [name, cap, this.internalIsFactionInternal, this.internalNotifyForces];

            // Event auslösen
            mp.trigger(eventName, ...args);
            
            // Modal schließen (wird vom Backend bestätigt, aber UI sofort aktualisieren)
            this.internalShowCreateModal = false;
            this.internalNewEinsatzName = "";
            this.internalNewEinsatzCap = "";
            this.internalIsFactionInternal = false;
            this.internalNotifyForces = false;
            this.$emit('close-create-modal');
        },
        bellEinsatz() {
            if (typeof mp === 'undefined' || !mp.trigger) {
                return;
            }

            const eventName = this.eventPrefix ? `laptop_${this.eventPrefix}_einsatz_bell` : 'laptop_einsatz_bell';
            mp.trigger(eventName);
        },
        updateEinsatz() {
            if (!this.internalEditEinsatz) return;

            const name = this.internalEditEinsatzName ? this.internalEditEinsatzName.trim() : "";
            const cap = this.internalEditEinsatzCap ? Number(this.internalEditEinsatzCap) : 0;

            if (!name || name.length < 2) {
                return;
            }

            if (!cap || isNaN(cap) || cap <= 0) {
                return;
            }

            const eventName = this.eventPrefix ? `laptop_${this.eventPrefix}_einsatz_update` : 'laptop_einsatz_update';
            // Nachtrag 15.12.2026: mit Zugriffsauswahl die neue Liste als 4. Argument (eigene immer dabei; Server prüft)
            const access = this.accessOptions.map(o => o.id).filter(id => id === this.fractionId || this.internalEditAccess.includes(id));
            const args = this.accessOptions.length
                ? [this.internalEditEinsatz.id, name, cap, access.join(",")]
                : [this.internalEditEinsatz.id, name, cap];
            mp.trigger(eventName, ...args);

            this.closeEditModal();
        },
        deleteEinsatz(einsatzId) {
            const eventName = this.eventPrefix ? `laptop_${this.eventPrefix}_einsatz_delete` : 'laptop_einsatz_delete';
            mp.trigger(eventName, einsatzId);
        },
        registerStreifen(einsatzId) {
            const eventName = this.eventPrefix ? `laptop_${this.eventPrefix}_einsatz_register` : 'laptop_einsatz_register';
            mp.trigger(eventName, einsatzId);
        },
        unregisterStreifen(einsatzId, streifenId) {
            const eventName = this.eventPrefix ? `laptop_${this.eventPrefix}_einsatz_unregister` : 'laptop_einsatz_unregister';
            mp.trigger(eventName, einsatzId, streifenId);
        },
        requestMarker(einsatzId) {
            const eventName = this.eventPrefix ? `laptop_${this.eventPrefix}_einsatz_requestMarker` : 'laptop_einsatz_requestMarker';
            mp.trigger(eventName, einsatzId);
        }
    },
    mounted() {
        if (typeof mp !== 'undefined' && mp.trigger && this.eventPrefix) {
            mp.trigger(`laptop_${this.eventPrefix}_einsatzActive`);
        }
    }
})
</script>

<style scoped src="../../../style/laptop_einsatz.css"></style>
<style scoped src="../../../style/theme/gen/laptop_einsatz.css"></style>
