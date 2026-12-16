<template>
    <!-- APPMERGE 15.12.2026: Reiter in der Kopfzeile einer Handy-App (Anruf: Tastatur/Verlauf, Nachrichten: Chats/Gruppen) -->
    <div class="d-flex flex-fill sp_tabs">
        <button v-for="t in tabs" :key="t.id" class="sp_tab" :class="{ sp_tab_active: t.id === active }" @click="$emit('select', t.id)">
            {{ t.label }}
        </button>
    </div>
</template>

<script>
    export default {
        name: 'PhoneTabs',
        props: {
            /** [{ id, label }] */
            tabs: { type: Array, required: true },
            active: { type: String, default: '' },
        },
    }
</script>

<style scoped>
    /* Design „Neu“ */
    .sp_tabs { align-items: center; justify-content: center; gap: 0.4vh; padding: 0 0.6vh; height: 100%; }
    .sp_tab {
        flex: 1 1 0;
        min-width: 0;
        border: none;
        border-radius: 1vh;
        padding: 0.35vh 0.6vh;
        background: rgba(255, 255, 255, 0.08);
        color: rgba(255, 255, 255, 0.75);
        font-size: 1.05vh;
        font-weight: 600;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        outline: none;
        cursor: pointer;
    }
    .sp_tab:hover { background: rgba(255, 255, 255, 0.14); }
    .sp_tab_active { background: rgba(255, 255, 255, 0.92); color: #111; }
    .sp_tab_active:hover { background: #fff; }
    /* Design „Alt“: Bestandsfarben der alten Handy-Apps */
    body:not(.theme-new-phone) .sp_tab {
        border-radius: 0.3vh;
        background: rgba(0, 0, 0, 0.35);
        border: 0.1vh solid rgba(0, 0, 0, 0.2);
        color: #afc2d0;
        font-weight: bold;
    }
    body:not(.theme-new-phone) .sp_tab:hover { background: rgba(0, 0, 0, 0.5); }
    body:not(.theme-new-phone) .sp_tab_active,
    body:not(.theme-new-phone) .sp_tab_active:hover { background: #4f6c82; color: #fff; }
</style>
<style scoped src="../../../style/theme/gen/components/window/smartphoneApps/PhoneTabs.css"></style>
