<template>
    <!-- Funkgerät (eigene Zeichnung): Antenne, Gehäuse mit Sprechtaste, Anzeige und Lautsprecherschlitzen -->
    <svg class="iv_radio_icon" viewBox="0 0 384 512" aria-hidden="true" focusable="false"><path fill-rule="evenodd" d="M116 0a20 20 0 0 1 20 20v72a20 20 0 0 1 -20 20a20 20 0 0 1 -20 -20v-72a20 20 0 0 1 20 -20zM88 112h216a48 48 0 0 1 48 48v304a48 48 0 0 1 -48 48h-216a48 48 0 0 1 -48 -48v-304a48 48 0 0 1 48 -48zM20 200h8a12 12 0 0 1 12 12v80a12 12 0 0 1 -12 12h-8a12 12 0 0 1 -12 -12v-80a12 12 0 0 1 12 -12zM120 176h144a16 16 0 0 1 16 16v64a16 16 0 0 1 -16 16h-144a16 16 0 0 1 -16 -16v-64a16 16 0 0 1 16 -16zM116 320h152a12 12 0 0 1 0 24h-152a12 12 0 0 1 0 -24zM116 368h152a12 12 0 0 1 0 24h-152a12 12 0 0 1 0 -24zM116 416h152a12 12 0 0 1 0 24h-152a12 12 0 0 1 0 -24z"/></svg>
</template>

<script>
    /**
     * Gesamtprüfung 13.12.2026 (Performance-Fund 4): Funk-Symbol im HUD als lokale SVG statt des
     * Font-Awesome-6-Symbols „walkie-talkie“ (Stil „solid“).
     * Das Symbol gab es nur in Font Awesome 6, das dafür als zweites Font Awesome vom CDN (cdnjs) geladen wurde; die NUI
     * hing damit an einem externen Server. Maße wie das Schriftsymbol: 0,75em × 1em (FA-Raster 384 × 512), Farbe über
     * currentColor – Größe und Farbe kommen weiter vom umgebenden <i> (Design Alt: .hud_status_bar i, Neu: .hn_tile).
     */
    export default {
        name: 'RadioIcon'
    }
</script>

<style scoped>
.iv_radio_icon { display: block; width: 0.75em; height: 1em; fill: currentColor; }
</style>
