<template>
    <!-- PHONE3 18.12.2026 (Betreiberwunsch, Aufbau wie iOS): Reiterleiste unten in Telefon, Kontakte und Nachrichten
         (vorher APPMERGE 15.12.2026: Reiter in der Kopfzeile). Liegt über der Home-Leiste, schließt bündig mit dem Bildschirm ab. -->
    <nav class="d-flex sp_tabbar">
        <button v-for="t in tabs" :key="t.id" class="sp_tab" :class="{ sp_tab_active: t.id === active }" @click="$emit('select', t.id)">
            <i v-if="t.icon" class="sp_tab_icon" :class="t.icon"></i>
            <span class="sp_tab_label">{{ t.label }}</span>
        </button>
    </nav>
</template>

<script>
    export default {
        name: 'PhoneTabs',
        props: {
            /** [{ id, label, icon }] – icon: Font-Awesome-Klassen */
            tabs: { type: Array, required: true },
            active: { type: String, default: '' },
        },
    }
</script>

<style scoped>
    /* Design „Alt“ (Standard): Bestandsfarben der Handy-Apps */
    .sp_tabbar {
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        height: 7.4vh;
        padding: 0.5vh 1.2vh 3.9vh;
        justify-content: space-around;
        align-items: flex-start;
        background: rgba(0, 0, 0, 0.55);
        border-top: 0.1vh solid rgba(0, 0, 0, 0.25);
        border-radius: 0 0 3vh 3vh;
        z-index: 12;
    }
    .sp_tab {
        flex: 1 1 0;
        min-width: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.3vh;
        border: none;
        background: transparent;
        color: rgba(175, 194, 208, 0.55);
        outline: none;
        cursor: pointer;
        padding: 0.2vh 0;
    }
    .sp_tab:hover { color: #afc2d0; }
    .sp_tab_icon { font-size: 1.55vh; }
    .sp_tab_label { font-size: 0.85vh; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
    .sp_tab_active, .sp_tab_active:hover { color: #8cc3e3; }
</style>
<style scoped src="../../../style/theme/gen/components/window/smartphoneApps/PhoneTabs.css"></style>
<!-- Design „Neu“: eigener Block (der Theme-Generator überspringt Blöcke mit body.theme-new-phone) -->
<style scoped>
    body.theme-new-phone .sp_tabbar {
        background: rgba(10, 13, 22, 0.88);
        backdrop-filter: blur(1vh);
        border-top: 1px solid rgba(255, 255, 255, 0.07);
        border-radius: 0 0 3.6vh 3.6vh;
    }
    body.theme-new-phone .sp_tab { color: rgba(255, 255, 255, 0.45); }
    body.theme-new-phone .sp_tab:hover { color: rgba(255, 255, 255, 0.75); }
    body.theme-new-phone .sp_tab_active,
    body.theme-new-phone .sp_tab_active:hover { color: var(--iv-accent-light); }
</style>
