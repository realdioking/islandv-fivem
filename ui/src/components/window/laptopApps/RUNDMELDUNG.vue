<template>
    <div id="rundmeldung">
        <div id="info" v-show="activeTab === 'notification'">
            <!-- Ankündigung schreiben -->
            <div class="rundmeldung_comp_db_tile_titlebar">Ankündigung schreiben</div>
            <div class="rundmeldung_input_container">
                <input 
                    class="rundmeldung_input" 
                    type="text" 
                    name="rundmeldunginput"
                    placeholder="Ankündigungs Text..."
                    v-on:keyup.enter="sendNotification()" 
                    v-model="notificationString"
                >
                <button 
                    class="rundmeldung_send_btn" 
                    @click="sendNotification()"
                    :disabled="!notificationString || notificationString.trim().length === 0"
                >
                    <i class="fas fa-paper-plane"></i> Bekanntgeben
                </button>
            </div>

            <!-- Sperrzone erstellen (nur für LSPD, FIB, GOV, Army) -->
            <div v-if="canManageZones" class="rundmeldung_comp_db_tile_titlebar">Sperrzone erstellen</div>
            <div v-if="canManageZones" class="rundmeldung_zone_container">
                <input 
                    class="rundmeldung_zone_input" 
                    type="text" 
                    placeholder="Ort..." 
                    v-model="zoneLocation"
                >
                <input 
                    class="rundmeldung_zone_input" 
                    type="number" 
                    placeholder="Radius (10–500 m)" 
                    v-model="zoneRadius"
                    min="10"
                    max="500"
                >
                <div v-if="zoneError" class="rundmeldung_zone_error">{{ zoneError }}</div>
                <button @click="announceZone()" type="submit" class="rundmeldung_zone_btn_create">
                    Bekanntgeben
                </button>
            </div>

            <!-- Aktive Sperrzonen (nur für LSPD, FIB, GOV, Army) -->
            <div v-if="canManageZones" class="rundmeldung_comp_db_tile_titlebar">Aktive Sperrzonen</div>
            <div v-if="canManageZones" class="rundmeldung_zones_list">
                <div v-if="activeZones.length === 0" class="rundmeldung_zones_empty">
                    Keine aktiven Sperrzonen
                </div>
                <div v-else>
                    <div v-for="zone in activeZones" :key="zone.id" class="rundmeldung_zone_item">
                        <div class="rundmeldung_zone_item_name">{{ zone.name }}</div>
                        <div class="rundmeldung_zone_item_radius">Radius: {{ zone.radius }}m</div>
                        <div class="rundmeldung_zone_item_creator">Erstellt von: {{ zone.creatorName }}</div>
                        <button @click="cancelZone(zone.id)" type="submit" class="rundmeldung_zone_btn_cancel">
                            Aufheben
                        </button>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
    export default {
        name: 'RUNDMELDUNG',
        // Vue-3-Migration Schritt 0: ausgelöste Ereignisse deklariert (Vue 2.6 ignoriert die Option; Vue 3 hängt
        // deklarierte Ereignisse nicht zusätzlich als DOM-Listener an das Wurzelelement – Verhalten wie in Vue 2)
        emits: ['send-notification', 'announce-zone', 'cancel-zone', 'get-zones'],
        props: {
            fractionId: {
                type: Number,
                required: true
            },
            eventPrefix: {
                type: String,
                required: true
            },
            activeTab: {
                type: String,
                required: true
            }
        },
        data() {
            return {
                notificationString: "",
                zoneLocation: "",
                zoneRadius: 0,
                zoneError: "",
                activeZones: []
            }
        },
        computed: {
            canManageZones() {
                // Nur LSPD (2), FIB (3), GOV (6), Army (7) können Sperrzonen verwalten
                return this.fractionId === 2 || this.fractionId === 3 || 
                       this.fractionId === 6 || this.fractionId === 7;
            }
        },
        methods: {
            sendNotification: function() {
                if (this.notificationString && this.notificationString.trim().length > 0) {
                    this.$emit('send-notification', this.notificationString.trim());
                    this.notificationString = "";
                }
            },
            announceZone: function() {
                const location = this.zoneLocation.trim();
                const radius = Number(this.zoneRadius);

                if (!location) {
                    return;
                }

                // gleiche Grenzen wie der Server (10–500 m)
                if (!radius || radius < 10 || radius > 500) {
                    this.zoneError = "Radius muss zwischen 10 und 500 m liegen.";
                    return;
                }
                this.zoneError = "";

                this.$emit('announce-zone', location, radius);
                // Felder zurücksetzen
                this.zoneLocation = "";
                this.zoneRadius = 0;
            },
            cancelZone: function(zoneId) {
                if (zoneId) {
                    this.$emit('cancel-zone', zoneId);
                }
            },
            setZones: function(data) {
                this.activeZones = JSON.parse(data);
            }
        },
        mounted() {
            // Sperrzonen beim Öffnen laden (nur wenn berechtigt)
            if (this.canManageZones && this.activeTab === 'notification') {
                this.$emit('get-zones');
            }
        },
        watch: {
            activeTab(newVal) {
                // Sperrzonen laden, wenn Tab geöffnet wird
                if (this.canManageZones && newVal === 'notification') {
                    this.$emit('get-zones');
                }
            }
        }
    }
</script>

<style>
    /* Vue-3-Migration Schritt 1 (14.12.2026): ohne `scoped` – vue-loader 15 hat @import-Dateien nie mit dem Scope versehen
       (global, z. B. bootstrap/Font Awesome für alle Fenster); Vite würde sie im scoped-Block mit-scopen. Der Block enthält
       nur @import, die Komponente hatte also nie eigene scoped-Regeln. */
    @import '../../../style/laptop_rundmeldung.css';
    @import '../../../style/theme/gen/laptop_rundmeldung.css';
</style>
