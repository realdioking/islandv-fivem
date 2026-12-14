<template>
    <div v-if="pins.length" class="cp_box">
        <div class="cp_title"><i class="fas fa-thumbtack"></i> Testcheckliste</div>
        <div v-for="p in pins" :key="p.id" class="cp_item">
            <span class="cp_dot"></span>
            <span class="cp_text">{{ p.text }}</span>
        </div>
    </div>
</template>

<script>
import Components from "../components"

/**
 * CHECKAUTO 14.12.2026 – angepinnte Punkte der Ingame-Testcheckliste (nur Testserver; Server devtools/checklist.ts).
 * Kleine Liste am rechten Rand, nur sichtbar, solange Pins da sind. Der Server schickt die Liste (checklist_pins) nach
 * dem Spawn, nach jedem Anpinnen/Lösen und wenn ein Punkt abgehakt wird (dann ist er hier nicht mehr enthalten).
 * Kein Timer, keine eigenen Aktionen – lösen geht in der Checkliste (/checkliste).
 */
export default Components.register({
    name: "ChecklistPins",
    data() {
        return {
            pins: []
        }
    },
    methods: {
        /** payload: JSON [{ id, text, section }] */
        setData(payload) {
            let list
            try {
                list = typeof payload === "string" ? JSON.parse(payload) : payload
            } catch (e) {
                list = []
            }
            this.pins = Array.isArray(list) ? list.filter((p) => p && typeof p.id === "string").map((p) => ({ id: p.id, text: String(p.text || "") })) : []
        }
    }
})
</script>

<style scoped>
.cp_box {
    position: fixed;
    right: 1.2vh;
    top: 42vh;
    z-index: 80;
    width: 26vh;
    padding: 0.7vh 1vh;
    background: rgba(0, 0, 0, 0.55);
    border-radius: 6px;
    color: rgba(255, 255, 255, 0.9);
    font-size: 1.15vh;
    pointer-events: none;
}
.cp_title {
    font-size: 1vh;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: rgba(255, 255, 255, 0.6);
    margin-bottom: 0.4vh;
}
.cp_item {
    display: flex;
    align-items: flex-start;
    gap: 0.6vh;
    line-height: 1.35;
    margin-top: 0.3vh;
}
.cp_dot {
    flex: 0 0 0.6vh;
    height: 0.6vh;
    margin-top: 0.55vh;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.7);
}
.cp_text {
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
}
body.theme-new .cp_box {
    background: var(--iv-surface);
    border: 1px solid var(--iv-border);
    border-radius: var(--iv-radius-s);
    box-shadow: var(--iv-shadow);
    color: var(--iv-text);
    font-family: var(--iv-font);
}
body.theme-new .cp_title {
    color: var(--iv-muted);
}
body.theme-new .cp_title i {
    color: var(--iv-accent);
}
body.theme-new .cp_dot {
    background: var(--iv-accent);
}
</style>
