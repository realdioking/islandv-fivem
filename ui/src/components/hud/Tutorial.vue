<template>
    <div class="tut_pos" v-if="visible">
        <div class="tut_top">
            <span class="tut_step">Tutorial {{ step }}/{{ total }}</span>
            <span class="tut_title">{{ title }}</span>
            <a class="tut_toggle" @click="collapsed = !collapsed">{{ collapsed ? '+' : '–' }}</a>
        </div>
        <div class="tut_content" v-if="!collapsed">
            <p class="tut_text" v-for="(line, i) in text" :key="'t' + i">{{ line }}</p>
            <div class="tut_keys" v-if="keys.length">
                <div class="tut_key_row" v-for="(k, i) in keys" :key="'k' + i">
                    <span class="tut_key">{{ k[0] }}</span>
                    <span class="tut_key_label">{{ k[1] }}</span>
                </div>
            </div>
            <div class="tut_place" v-if="place"><i class="fas fa-map-marker-alt"></i> Ziel: {{ place }} (Wegpunkt gesetzt)</div>
            <div class="tut_reward" v-if="last && reward > 0"><i class="fas fa-gift"></i> Startbelohnung beim Abschluss: {{ reward }} $</div>
            <div class="tut_buttons">
                <button class="tut_btn_next" @click="next()">{{ last ? 'Abschließen' : 'Weiter' }}</button>
                <button class="tut_btn_skip" @click="skip()">{{ confirmSkip ? 'Wirklich überspringen?' : 'Überspringen' }}</button>
            </div>
            <div class="tut_hint">F6: Mauszeiger · /tutorial weiter · /tutorial skip</div>
        </div>
    </div>
</template>

<script>
import Components from "../components"

/**
 * Einsteiger-Tutorial (12.12.2026): kleines Hinweisfenster ohne Mausfang – man läuft weiter, Klicken nach F6.
 * Inhalte, Schritt und Ziel kommen vom Server (character/tutorial.ts) über tutorial_update.
 */
export default Components.register({
    name: "Tutorial",
    data() {
        return {
            visible: false,
            collapsed: false,
            confirmSkip: false,
            step: 0,
            total: 0,
            title: "",
            text: [],
            keys: [],
            place: "",
            last: false,
            reward: 0
        }
    },
    methods: {
        setData(payload) {
            let data
            try {
                data = typeof payload === "string" ? JSON.parse(payload) : (payload || {})
            } catch (e) {
                return
            }
            this.step = Number(data.step) || 0
            this.total = Number(data.total) || 0
            this.title = String(data.title || "")
            this.text = Array.isArray(data.text) ? data.text.map(String) : []
            this.keys = Array.isArray(data.keys) ? data.keys.filter(Array.isArray) : []
            this.place = String(data.place || "")
            this.last = data.last === true
            this.reward = Number(data.reward) || 0
            this.confirmSkip = false
            this.collapsed = false
            this.visible = this.step > 0
        },
        hide() {
            this.visible = false
            this.confirmSkip = false
        },
        next() {
            mp.trigger("tutorial_action", "next", this.step)
        },
        skip() {
            if (!this.confirmSkip) {
                this.confirmSkip = true
                return
            }
            this.confirmSkip = false
            mp.trigger("tutorial_action", "skip", this.step)
        }
    }
})
</script>

<style scoped src="../../style/tutorial.css"></style>
<style scoped src="../../style/theme/gen/tutorial.css"></style>
<style scoped src="../../style/theme/windows/tutorial.css"></style>
