<template>
    <div class="fluid-container">
        <div class="streifen_comp_bg">
            <div class="streifen_comp_content_home">
                <!-- Split View -->
                <div class="streifen_split_container">
                    <!-- Linke Seite: Streifenliste -->
                    <div class="streifen_list_container">
                        <div class="streifen_list_header">
                            <span>Aktive Streifen</span>
                            <span v-if="streifen.length > 0" class="streifen_count_badge">{{ streifen.length }}</span>
                            <!-- ARMYPAT-Ergänzung 15.12.2026: Legende der Fraktionsfarben, sobald Partnerstreifen angezeigt werden -->
                            <span v-if="hasPartnerStreifen" class="streifen_partner_legend" title="Army-Streifendienst-Freigabe: Streifen der anderen Fraktion nur zur Ansicht">
                                <span v-for="f in legendFractions" :key="f" :class="['streifen_fraction_badge', 'streifen_fraction_' + f]">{{ fractionTag(f) }}</span>
                            </span>
                            <button v-if="!foreignApp" class="streifen_add_btn" @click="openCreateModal" title="Neue Streife erstellen">
                                <i class="fas fa-plus"></i>
                            </button>
                        </div>

                        <div class="streifen_list_scroll">
                            <div v-if="streifen.length === 0" class="streifen_empty_state">
                                <i class="fas fa-car-side streifen_empty_icon"></i>
                                <p>Keine Streifen vorhanden</p>
                            </div>

                            <div v-else class="streifen_list_items">
                                <div v-for="s in streifen"
                                     :key="s.id"
                                     :class="['streifen_list_item', { active: displaySelectedStreifen && displaySelectedStreifen.id === s.id }, hasPartnerStreifen ? 'streifen_fraction_edge_' + s.fractionID : '']"
                                     @click="selectStreifen(s)">
                                    <div class="streifen_list_item_content">
                                        <div class="streifen_list_header_row">
                                            <div class="streifen_list_name_row">
                                                <span v-if="hasPartnerStreifen" :class="['streifen_fraction_badge', 'streifen_fraction_' + s.fractionID]">{{ fractionTag(s.fractionID) }}</span>
                                                <div class="streifen_list_name">{{ s.name }}</div>
                                            </div>
                                            <div :class="['streifen_status_indicator', getStatusClass(s.status)]" :title="getStatusText(s.status)">
                                                <i :class="getStatusIcon(s.status)"></i>
                                            </div>
                                        </div>
                                        <div class="streifen_list_vehicle">
                                            <i class="fas fa-car"></i>
                                            <span v-if="s.rideAlong">{{ s.vehicleName }}</span>
                                            <span v-else-if="s.vehicleName">
                                                {{ s.vehicleName }} (ID: {{ s.vehicleId }})
                                            </span>
                                            <span v-else>Fzg-ID: {{ s.vehicleId }}</span>
                                        </div>
                                        <div class="streifen_list_members">
                                            <i class="fas fa-users"></i>
                                            {{ s.members ? s.members.length : 0 }} Mitglieder
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Rechte Seite: Details -->
                    <div class="streifen_detail_container">
                        <div v-if="!displaySelectedStreifen" class="streifen_detail_empty">
                            <i class="fas fa-hand-pointer streifen_empty_icon"></i>
                            <p>Streife auswählen</p>
                        </div>

                        <div v-else class="streifen_detail_content">
                            <div class="streifen_detail_header">
                                <div class="streifen_detail_title_row">
                                    <h2 class="streifen_detail_title">
                                        <span v-if="hasPartnerStreifen" :class="['streifen_fraction_badge', 'streifen_fraction_' + displaySelectedStreifen.fractionID]">{{ fractionTag(displaySelectedStreifen.fractionID) }}</span>
                                        {{ displaySelectedStreifen.name }}
                                    </h2>
                                    <!-- ARMYPAT-Ergänzung 15.12.2026: Partnerstreifen nur ansehen – keine Aktionen -->
                                    <div v-if="!selectedPartner" class="streifen_detail_actions">
                                        <button v-if="!displaySelectedStreifen.rideAlong" class="streifen_btn_icon" @click="ortenStreifen" title="Streife orten">
                                            <i class="fas fa-map-marker-alt"></i>
                                        </button>
                                        <button class="streifen_btn_icon" @click="anforderungSenden" title="Anfordern">
                                            <i class="fas fa-bell"></i>
                                        </button>
                                        <button v-if="!foreignApp" class="streifen_edit_btn" @click="openEditModal" title="Streife bearbeiten">
                                            <i class="fas fa-edit"></i>
                                        </button>
                                        <button v-if="!foreignApp" class="streifen_btn_icon streifen_btn_icon_danger" @click="deleteStreifen" title="Streife löschen">
                                            <i class="fas fa-trash"></i>
                                        </button>
                                    </div>
                                </div>
                                <div class="streifen_detail_id">ID: {{ displaySelectedStreifen.id }}</div>
                                <div v-if="selectedPartner" class="streifen_partner_note">
                                    <i class="fas fa-eye"></i>Streife {{ fractionTag(displaySelectedStreifen.fractionID) }} – nur Ansicht (Army-Streifendienst-Freigabe)
                                </div>
                            </div>

                            <div class="streifen_detail_info">
                                <div class="streifen_info_item">
                                    <i class="fas fa-car"></i>
                                    <span class="streifen_info_label">Fahrzeug:</span>
                                    <span class="streifen_info_value">
                                        <span v-if="displaySelectedStreifen.rideAlong">{{ displaySelectedStreifen.vehicleName }}</span>
                                        <span v-else-if="displaySelectedStreifen.vehicleName">
                                            {{ displaySelectedStreifen.vehicleName }} (ID: {{ displaySelectedStreifen.vehicleId }})
                                        </span>
                                        <span v-else>ID: {{ displaySelectedStreifen.vehicleId }}</span>
                                    </span>
                                </div>
                                <div class="streifen_info_item">
                                    <i class="fas fa-users"></i>
                                    <span class="streifen_info_label">Mitglieder:</span>
                                    <span class="streifen_info_value">{{ displaySelectedStreifen.members ? displaySelectedStreifen.members.length : 0 }}</span>
                                </div>
                                <div class="streifen_info_item">
                                    <i :class="getStatusIcon(displaySelectedStreifen.status)"></i>
                                    <span class="streifen_info_label">Status:</span>
                                    <span :class="['streifen_info_value', 'streifen_status_text', getStatusClass(displaySelectedStreifen.status)]">
                                        {{ getStatusText(displaySelectedStreifen.status) }}
                                    </span>
                                </div>
                            </div>

                            <!-- Status Control -->
                            <div v-if="!selectedPartner" class="streifen_status_section">
                                <div class="streifen_status_header">
                                    <i class="fas fa-traffic-light"></i>
                                    <span>Status ändern</span>
                                </div>
                                <div class="streifen_status_buttons">
                                    <button 
                                        :class="['streifen_status_btn', 'streifen_status_btn_green', { active: displaySelectedStreifen.status === 'available' }]"
                                        @click="setStatus('available')"
                                        title="Verfügbar">
                                        <i class="fas fa-circle"></i>
                                        <span>Verfügbar</span>
                                    </button>
                                    <button 
                                        :class="['streifen_status_btn', 'streifen_status_btn_yellow', { active: displaySelectedStreifen.status === 'busy' }]"
                                        @click="setStatus('busy')"
                                        title="Einsatz">
                                        <i class="fas fa-circle"></i>
                                        <span>Einsatz</span>
                                    </button>
                                    <button 
                                        :class="['streifen_status_btn', 'streifen_status_btn_red', { active: displaySelectedStreifen.status === 'unavailable' }]"
                                        @click="setStatus('unavailable')"
                                        title="Nicht verfügbar">
                                        <i class="fas fa-circle"></i>
                                        <span>Nicht verfügbar</span>
                                    </button>
                                </div>
                            </div>

                            <!-- Mitglieder Section -->
                            <div class="streifen_member_section">
                                <div class="streifen_member_header">
                                    <span>
                                        <i class="fas fa-users"></i>
                                        Mitglieder
                                    </span>
                                    <button v-if="!foreignApp && !selectedPartner" class="streifen_btn_icon" @click="internalShowMemberModal = true" title="Mitglied hinzufügen">
                                        <i class="fas fa-plus"></i>
                                    </button>
                                </div>

                                <div class="streifen_members_list">
                                    <div v-if="!displaySelectedStreifen.members || displaySelectedStreifen.members.length === 0" class="streifen_members_empty">
                                        Keine Mitglieder vorhanden
                                    </div>
                                    <div v-else>
                                        <div v-for="(m, i) in displaySelectedStreifen.members"
                                             :key="m"
                                             class="streifen_member_item">
                                            <div class="streifen_member_name">
                                                <i class="fas fa-user"></i>
                                                <span v-if="memberRank(i)" class="streifen_member_rank">{{ memberRank(i) }}</span>
                                                {{ m }}
                                            </div>
                                            <button v-if="!foreignApp && !selectedPartner" class="streifen_btn_icon streifen_btn_icon_danger" @click="removeMember(m)" title="Mitglied entfernen">
                                                <i class="fas fa-minus"></i>
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Create Streife Modal -->
                <div v-if="displayShowCreateModal" class="streifen_modal" @click.self="closeCreateModal">
                    <div class="streifen_modal_content">
                        <div class="streifen_modal_header">
                            <h3>Neue Streife erstellen</h3>
                            <button class="streifen_modal_close" @click="closeCreateModal">
                                <i class="fas fa-times"></i>
                            </button>
                        </div>

                        <div class="streifen_modal_body">
                            <div class="streifen_modal_input_group">
                                <label>
                                    <i class="fas fa-tag"></i>
                                    Streifenname
                                </label>
                                <input 
                                    v-model="internalNewStreifenName" 
                                    placeholder="z.B. Streife 1" 
                                    @keyup.enter="createStreifen"
                                    maxlength="50"
                                />
                            </div>

                            <div class="streifen_modal_input_group">
                                <label>
                                    <i class="fas fa-car"></i>
                                    Fahrzeug
                                </label>
                                <select v-model="internalNewVehicleId" class="streifen_vehicle_select">
                                    <option value="">Fahrzeug wählen …</option>
                                    <option v-for="v in vehicleOptions.vehicles" :key="v.id" :value="v.id" :disabled="v.inStreife && v.id !== currentVehicleId(false)">
                                        {{ v.name || 'Fahrzeug' }} – {{ v.numberPlate || 'ohne Kennzeichen' }} (ID {{ v.id }}){{ v.inStreife && v.id !== currentVehicleId(false) ? ' · in Streife' : '' }}
                                    </option>
                                    <optgroup v-if="vehicleOptions.rideAlong.length" label="Ohne eigenes Fahrzeug (nicht ortbar)">
                                        <option v-for="r in vehicleOptions.rideAlong" :key="r.id" :value="r.id">{{ r.name }}</option>
                                    </optgroup>
                                </select>
                                <div v-if="!vehicleOptions.vehicles.length" class="streifen_select_hint">Keine ausgeparkten Fraktionsfahrzeuge – Fahrzeug ausparken oder Mitfahrt wählen.</div>
                            </div>
                        </div>

                        <div class="streifen_modal_actions">
                            <button class="streifen_btn streifen_btn_primary" @click="createStreifen">
                                <i class="fas fa-check"></i>
                                Erstellen
                            </button>
                            <button class="streifen_btn streifen_btn_secondary" @click="closeCreateModal">
                                <i class="fas fa-times"></i>
                                Abbrechen
                            </button>
                        </div>
                    </div>
                </div>

                <!-- Edit Streife Modal -->
                <div v-if="displayShowEditModal" class="streifen_modal" @click.self="internalShowEditModal = false; $emit('close-edit-modal')">
                    <div class="streifen_modal_content">
                        <div class="streifen_modal_header">
                            <h3>Streife bearbeiten</h3>
                            <button class="streifen_modal_close" @click="internalShowEditModal = false; $emit('close-edit-modal')">
                                <i class="fas fa-times"></i>
                            </button>
                        </div>

                        <div class="streifen_modal_body">
                            <div class="streifen_modal_input_group">
                                <label>
                                    <i class="fas fa-tag"></i>
                                    Streifenname
                                </label>
                                <input 
                                    v-model="internalEditStreifenName" 
                                    placeholder="z.B. Streife 1" 
                                    @keyup.enter="updateStreifen"
                                    maxlength="50"
                                />
                            </div>

                            <div class="streifen_modal_input_group">
                                <label>
                                    <i class="fas fa-car"></i>
                                    Fahrzeug
                                </label>
                                <select v-model="internalEditVehicleId" class="streifen_vehicle_select">
                                    <option value="">Fahrzeug wählen …</option>
                                    <option v-for="v in vehicleOptions.vehicles" :key="v.id" :value="v.id" :disabled="v.inStreife && v.id !== currentVehicleId(true)">
                                        {{ v.name || 'Fahrzeug' }} – {{ v.numberPlate || 'ohne Kennzeichen' }} (ID {{ v.id }}){{ v.inStreife && v.id !== currentVehicleId(true) ? ' · in Streife' : '' }}
                                    </option>
                                    <optgroup v-if="vehicleOptions.rideAlong.length" label="Ohne eigenes Fahrzeug (nicht ortbar)">
                                        <option v-for="r in vehicleOptions.rideAlong" :key="r.id" :value="r.id">{{ r.name }}</option>
                                    </optgroup>
                                </select>
                                <div v-if="!vehicleOptions.vehicles.length" class="streifen_select_hint">Keine ausgeparkten Fraktionsfahrzeuge – Fahrzeug ausparken oder Mitfahrt wählen.</div>
                            </div>
                        </div>

                        <div class="streifen_modal_actions">
                            <button class="streifen_btn streifen_btn_primary" @click="updateStreifen">
                                <i class="fas fa-check"></i>
                                Speichern
                            </button>
                            <button class="streifen_btn streifen_btn_secondary" @click="internalShowEditModal = false; $emit('close-edit-modal')">
                                <i class="fas fa-times"></i>
                                Abbrechen
                            </button>
                        </div>
                    </div>
                </div>

                <!-- Add Member Modal -->
                <div v-if="displayShowMemberModal" class="streifen_modal" @click.self="internalShowMemberModal = false; $emit('close-member-modal')">
                    <div class="streifen_modal_content">
                        <div class="streifen_modal_header">
                            <h3>Mitglied hinzufügen</h3>
                            <button class="streifen_modal_close" @click="internalShowMemberModal = false; $emit('close-member-modal')">
                                <i class="fas fa-times"></i>
                            </button>
                        </div>

                        <div class="streifen_modal_body">
                            <div class="streifen_modal_input_group">
                                <label>
                                    <i class="fas fa-user"></i>
                                    Spielername
                                </label>
                                <input 
                                    v-model="internalMemberName" 
                                    placeholder="Vor- und Nachname eingeben"
                                    @keyup.enter="addMember"
                                    maxlength="50"
                                />
                            </div>
                        </div>

                        <div class="streifen_modal_actions">
                            <button class="streifen_btn streifen_btn_primary" @click="addMember">
                                <i class="fas fa-check"></i>
                                Hinzufügen
                            </button>
                            <button class="streifen_btn streifen_btn_secondary" @click="internalShowMemberModal = false; $emit('close-member-modal')">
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
import { patrolFractionTag } from "./streifen-partner.js" // ARMYPAT-Ergänzung 15.12.2026

export default Windows.register({
    name: "STREIFEN",
    // Vue-3-Migration Schritt 0: ausgelöste Ereignisse deklariert (Vue 2.6 ignoriert die Option; Vue 3 hängt
    // deklarierte Ereignisse nicht zusätzlich als DOM-Listener an das Wurzelelement – Verhalten wie in Vue 2)
    emits: ['close-edit-modal', 'close-member-modal', 'close-create-modal', 'select-streifen', 'open-create-modal', 'open-edit-modal'],
    props: {
        fractionId: Number,
        /** Fraktion des Spielers – in der App einer anderen Fraktion nur ansehen, orten, anfordern */
        userFractionId: { type: Number, default: null },
        eventPrefix: String,
        activeTab: String,
        streifen: {
            type: Array,
            default: () => []
        },
        selectedStreifen: {
            type: Object,
            default: null
        },
        showCreateModal: {
            type: Boolean,
            default: false
        },
        showMemberModal: {
            type: Boolean,
            default: false
        },
        showEditModal: {
            type: Boolean,
            default: false
        },
        newStreifenName: {
            type: String,
            default: ""
        },
        newVehicleId: {
            type: [Number, String],
            default: ""
        },
        memberName: {
            type: String,
            default: ""
        },
        editStreifenName: {
            type: String,
            default: ""
        },
        editVehicleId: {
            type: [Number, String],
            default: ""
        }
    },
    data() {
        return {
            internalStreifen: [],
            internalSelectedStreifen: null,
            internalShowCreateModal: false,
            internalShowMemberModal: false,
            internalShowEditModal: false,
            internalNewStreifenName: "",
            internalNewVehicleId: "",
            internalMemberName: "",
            internalEditStreifenName: "",
            internalEditVehicleId: "",
            /** Auswahlliste (laptop_streifen_setData 'vehicles'): ausgeparkte Fraktionsfahrzeuge + Mitfahrt (12.12.2026) */
            vehicleOptions: { vehicles: [], rideAlong: [] },
        }
    },
    computed: {
        foreignApp() {
            return this.userFractionId !== null && this.userFractionId !== undefined && this.fractionId > 0 && this.userFractionId !== this.fractionId;
        },
        displayStreifen() {
            const allStreifen = this.streifen && this.streifen.length > 0 ? this.streifen : this.internalStreifen;
            
            // Filter by fractionId prop
            // fractionId: 0 = SPECIAL (show only LSPD, FIB, GOV, ARMY), otherwise filter by faction ID
            if (this.fractionId === 0) {
                // SPECIAL: Show only patrols from LSPD(2), FIB(3), GOV(6), ARMY(7)
                if (allStreifen && Array.isArray(allStreifen)) {
                    return allStreifen.filter(s => 
                        s.fractionID === 2 || s.fractionID === 3 || s.fractionID === 6 || s.fractionID === 7
                    );
                }
                return [];
            }
            
            // Filter to only show patrols from the specified faction
            if (allStreifen && Array.isArray(allStreifen)) {
                return allStreifen.filter(s => s.fractionID === this.fractionId);
            }
            
            return [];
        },
        displaySelectedStreifen() {
            return this.selectedStreifen || this.internalSelectedStreifen;
        },
        /** ARMYPAT-Ergänzung 15.12.2026: Liste enthält Streifen der Partnerfraktion (SAPD ↔ Army bei Freigabe) */
        hasPartnerStreifen() {
            return Array.isArray(this.streifen) && this.streifen.some(s => this.isPartner(s));
        },
        /** Legende: eigene App-Fraktion zuerst, dann die angezeigten Partnerfraktionen */
        legendFractions() {
            const out = this.fractionId > 0 ? [this.fractionId] : [];
            for (const s of this.streifen || []) {
                if (this.isPartner(s) && !out.includes(s.fractionID)) out.push(s.fractionID);
            }
            return out;
        },
        selectedPartner() {
            return this.isPartner(this.displaySelectedStreifen);
        },
        displayShowCreateModal() {
            return this.showCreateModal || this.internalShowCreateModal;
        },
        displayShowMemberModal() {
            return this.showMemberModal || this.internalShowMemberModal;
        },
        displayShowEditModal() {
            return this.showEditModal || this.internalShowEditModal;
        }
    },
    methods: {
        /** ARMYPAT-Ergänzung 15.12.2026: Streife der Partnerfraktion (vom Server markiert) – nur Ansicht */
        isPartner(s) {
            return !!s && s.partner === true && this.fractionId > 0 && s.fractionID !== this.fractionId;
        },
        fractionTag(fractionId) {
            return patrolFractionTag(fractionId);
        },
        setVehicles(val) {
            try {
                const d = JSON.parse(val);
                // ältere Form: nur ein Array {id, numberPlate}
                this.vehicleOptions = Array.isArray(d) ? { vehicles: d, rideAlong: [] } : { vehicles: d.vehicles || [], rideAlong: d.rideAlong || [] };
            } catch (e) {
                this.vehicleOptions = { vehicles: [], rideAlong: [] };
            }
        },
        currentVehicleId(edit) {
            return edit && this.displaySelectedStreifen ? this.displaySelectedStreifen.vehicleId : null;
        },
        memberRank(i) {
            const s = this.displaySelectedStreifen;
            return s && Array.isArray(s.memberRanks) ? s.memberRanks[i] || '' : '';
        },
        setData(window, val) {
            if (window === "streifen") {
                const parsedStreifen = JSON.parse(val);
                
                // Stelle sicher, dass alle Streifen einen Status haben
                parsedStreifen.forEach(s => {
                    if (!s.status) {
                        s.status = "available";
                    }
                });
                
                const oldLength = this.internalStreifen.length;
                const oldIds = new Set(this.internalStreifen.map(s => s.id));
                this.internalStreifen = parsedStreifen;
                
                // Modal schließen, wenn Streife erfolgreich erstellt wurde (neue Streife hinzugefügt)
                const newIds = new Set(parsedStreifen.map(s => s.id));
                const hasNewStreifen = parsedStreifen.length > oldLength || 
                    parsedStreifen.some(s => !oldIds.has(s.id));
                
                if (this.displayShowCreateModal && hasNewStreifen) {
                    this.internalShowCreateModal = false;
                    this.displayNewStreifenName = "";
                    this.displayNewVehicleId = "";
                    this.$emit('close-create-modal');
                }
                
                if (this.displaySelectedStreifen) {
                    const updated = this.internalStreifen.find(s => s.id === this.displaySelectedStreifen.id);
                    if (updated) {
                        this.internalSelectedStreifen = updated;
                    } else {
                        this.internalSelectedStreifen = null;
                    }
                }
            }
        },
        /** TABLETAPPS 15.12.2026: App „Streifen“ wechselt die Ansicht (Fraktion) – Auswahl und offene Dialoge verwerfen */
        resetSelection() {
            this.internalSelectedStreifen = null;
            this.internalShowCreateModal = false;
            this.internalShowMemberModal = false;
            this.internalShowEditModal = false;
        },
        selectStreifen(s) {
            this.internalSelectedStreifen = s;
            this.$emit('select-streifen', s);
        },
        openCreateModal() {
            this.internalShowCreateModal = true;
            this.$emit('open-create-modal');
            // Auswahlliste aktualisieren (gerade ausgeparkte Fahrzeuge)
            if (typeof mp !== 'undefined' && mp.trigger) mp.trigger("laptop_streifen_homeActive");
            // Felder zurücksetzen
            this.internalNewStreifenName = "";
            this.internalNewVehicleId = "";
        },
        closeCreateModal() {
            this.internalShowCreateModal = false;
            this.$emit('close-create-modal');
        },
        openEditModal() {
            if (!this.displaySelectedStreifen || this.selectedPartner) return; // ARMYPAT-Ergänzung 15.12.2026: Partnerstreife nur Ansicht
            this.internalEditStreifenName = this.displaySelectedStreifen.name;
            this.internalEditVehicleId = this.displaySelectedStreifen.vehicleId;
            this.internalShowEditModal = true;
            this.$emit('open-edit-modal');
        },
        updateStreifen() {
            if (!this.displaySelectedStreifen || this.selectedPartner) return; // ARMYPAT-Ergänzung 15.12.2026: Partnerstreife nur Ansicht

            const editName = this.editStreifenName || this.internalEditStreifenName;
            const editId = this.editVehicleId || this.internalEditVehicleId;
            const name = editName ? editName.trim() : "";
            const id = editId ? Number(editId) : null;

            // Validierung
            if (!name || name.length < 2) {
                return; // Name zu kurz
            }

            if (!id || isNaN(id)) {
                return; // keine Auswahl (negativ = Mitfahrt bei einer anderen Fraktion)
            }

            mp.trigger(
                "laptop_streifen_update",
                this.displaySelectedStreifen.id,
                name,
                id
            );

            this.internalShowEditModal = false;
            this.$emit('close-edit-modal');
        },
        createStreifen() {
            const newName = this.newStreifenName || this.internalNewStreifenName;
            const newId = this.newVehicleId || this.internalNewVehicleId;
            const name = newName ? newName.trim() : "";
            const id = newId ? Number(newId) : null;

            // Validierung
            if (!name || name.length < 2) {
                return;
            }

            if (!id || isNaN(id)) {
                return; // keine Auswahl (negativ = Mitfahrt)
            }

            // Event triggern – SPECIAL-Verwaltung 15.12.2026: in der Ansicht „Special Units“ der Streifen-App wie im Bestand
            // CreateStreifenSpecial (nur im Special Duty, Ersteller wird Mitglied; server/laptop/streifen.ts createStreifenSpecial)
            if (this.eventPrefix === "special") mp.trigger("laptop_special_streifen_create", name, id);
            else mp.trigger("laptop_streifen_create", name, id);

            // Felder zurücksetzen
            this.internalNewStreifenName = "";
            this.internalNewVehicleId = "";
            
            // Modal wird geschlossen wenn Backend die Streifen aktualisiert (siehe SPECIAL.vue setStreifen)
        },
        addMember() {
            if (!this.displaySelectedStreifen || this.selectedPartner) return; // ARMYPAT-Ergänzung 15.12.2026: Partnerstreife nur Ansicht

            const memberName = this.memberName || this.internalMemberName;
            const name = memberName ? memberName.trim().replace(/\s+/g, " ") : "";
            
            // Validierung
            if (!name || name.length < 3) {
                return; // Name zu kurz
            }

            // Prüfen ob Mitglied bereits vorhanden
            if (this.displaySelectedStreifen.members && this.displaySelectedStreifen.members.includes(name)) {
                return; // Mitglied bereits vorhanden
            }

            mp.trigger("laptop_streifen_addMember", this.displaySelectedStreifen.id, name);
            this.internalShowMemberModal = false;
            this.internalMemberName = "";
            this.$emit('close-member-modal');
        },
        removeMember(name) {
            if (!this.displaySelectedStreifen || this.selectedPartner) return; // ARMYPAT-Ergänzung 15.12.2026: Partnerstreife nur Ansicht
            
            mp.trigger("laptop_streifen_removeMember", this.displaySelectedStreifen.id, name);
        },
        ortenStreifen() {
            if (!this.displaySelectedStreifen || this.selectedPartner) return; // ARMYPAT-Ergänzung 15.12.2026: Partnerstreife nur Ansicht
            
            mp.trigger("laptop_streifen_orten", this.displaySelectedStreifen.id);
        },
        anforderungSenden() {
            if (!this.displaySelectedStreifen || this.selectedPartner) return; // ARMYPAT-Ergänzung 15.12.2026: Partnerstreife nur Ansicht
            
            mp.trigger("laptop_streifen_anforderung", this.displaySelectedStreifen.id);
        },
        deleteStreifen() {
            if (!this.displaySelectedStreifen || this.selectedPartner) return; // ARMYPAT-Ergänzung 15.12.2026: Partnerstreife nur Ansicht
            
            mp.trigger("laptop_streifen_delete", this.displaySelectedStreifen.id);
            this.internalSelectedStreifen = null;
        },
        setStatus(status) {
            if (!this.displaySelectedStreifen || this.selectedPartner) return; // ARMYPAT-Ergänzung 15.12.2026: Partnerstreife nur Ansicht
            
            mp.trigger("laptop_streifen_setStatus", this.displaySelectedStreifen.id, status);
        },
        getStatusClass(status) {
            if (!status) return 'streifen_status_available';
            switch(status) {
                case 'available': return 'streifen_status_available';
                case 'busy': return 'streifen_status_busy';
                case 'unavailable': return 'streifen_status_unavailable';
                default: return 'streifen_status_available';
            }
        },
        getStatusText(status) {
            if (!status) return 'Verfügbar';
            switch(status) {
                case 'available': return 'Verfügbar';
                case 'busy': return 'Einsatz';
                case 'unavailable': return 'Nicht verfügbar';
                default: return 'Verfügbar';
            }
        },
        getStatusIcon(status) {
            if (!status) return 'fas fa-circle';
            switch(status) {
                case 'available': return 'fas fa-circle';
                case 'busy': return 'fas fa-circle';
                case 'unavailable': return 'fas fa-circle';
                default: return 'fas fa-circle';
            }
        },
    },
    mounted() {
        if (typeof mp !== 'undefined' && mp.trigger) {
            mp.trigger("laptop_streifen_homeActive");
        }
        
        // Event Listener für Modal-Schließen vom Backend
        if (typeof mp !== 'undefined' && mp.events) {
            mp.events.add('laptop_streifen_closeCreateModal', () => {
                this.closeCreateModal();
            });
        }
    }
})
</script>

<style scoped src="../../../style/laptop_streifen.css"></style>
<style scoped src="../../../style/theme/gen/laptop_streifen.css"></style>
