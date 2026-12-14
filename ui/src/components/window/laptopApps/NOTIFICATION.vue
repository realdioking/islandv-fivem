<template>
    <div id="notification">
        <div id="info" v-show="activeTab === 'notification'">
            <div class="notification_comp_db_tile_titlebar">Ankündigung schreiben</div>
            <div class="notification_input_container">
                <input 
                    class="notification_input" 
                    type="text" 
                    name="notificationinput"
                    placeholder="Ankündigungs Text..."
                    v-on:keyup.enter="sendNotification()" 
                    v-model="notificationString"
                >
                <button 
                    class="notification_send_btn" 
                    @click="sendNotification()"
                    :disabled="!notificationString || notificationString.trim().length === 0"
                >
                    <i class="fas fa-paper-plane"></i> Bekanntgeben
                </button>
            </div>
        </div>
    </div>
</template>

<script>
    export default {
        name: 'NOTIFICATION',
        // Vue-3-Migration Schritt 0: ausgelöste Ereignisse deklariert (Vue 2.6 ignoriert die Option; Vue 3 hängt
        // deklarierte Ereignisse nicht zusätzlich als DOM-Listener an das Wurzelelement – Verhalten wie in Vue 2)
        emits: ['send-notification'],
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
                notificationString: ""
            }
        },
        methods: {
            sendNotification: function() {
                if (this.notificationString && this.notificationString.trim().length > 0) {
                    this.$emit('send-notification', this.notificationString.trim());
                    this.notificationString = "";
                }
            }
        }
    }
</script>

<style>
    /* Vue-3-Migration Schritt 1 (14.12.2026): ohne `scoped` – vue-loader 15 hat @import-Dateien nie mit dem Scope versehen
       (global, z. B. bootstrap/Font Awesome für alle Fenster); Vite würde sie im scoped-Block mit-scopen. Der Block enthält
       nur @import, die Komponente hatte also nie eigene scoped-Regeln. */
    @import '../../../style/laptop_notification.css';
    @import '../../../style/theme/gen/laptop_notification.css';
</style>
