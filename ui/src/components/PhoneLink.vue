<template>
    <span v-if="callable" class="iv_phone_link" role="button" :title="'Anrufen: ' + number" @click.stop="$callPhone(number)"><i class="fas fa-phone-alt iv_phone_link_i"></i>{{ number }}</span>
    <span v-else>{{ number }}</span>
</template>

<script>
    /**
     * Klickbare Telefonnummer eines Spielers (13.12.2026, Betreiberwunsch): Ein Klick ruft die Nummer über das
     * Handy an (main.js $callPhone → Client phone_dial → dieselbe Kette wie die Telefon-App). Keine gültige Nummer
     * (leer, 0, Text) → nur Anzeige wie bisher. Global registriert (main.js), damit jede Übersicht dieselbe Stelle nutzt.
     */
    export default {
        name: 'PhoneLink',
        props: {
            number: [Number, String]
        },
        computed: {
            callable() {
                return this.$phoneCallable(this.number)
            }
        }
    }
</script>

<style scoped>
.iv_phone_link { cursor: pointer; text-decoration: underline dotted; text-underline-offset: 0.2vh; white-space: nowrap; }
.iv_phone_link:hover { color: #71bd7a; }
.iv_phone_link_i { font-size: 0.85em; margin-right: 0.4vh; opacity: 0.75; }
</style>
<style scoped src="../style/theme/gen/components/PhoneLink.css"></style>
