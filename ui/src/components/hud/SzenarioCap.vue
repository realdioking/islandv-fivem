<template>
    <div class="container" v-if="visible">
        <div class="sc_bg sc_pos">
            <div class="d-flex sc_content">
                <div class="sc_side sc_staat">
                    <div class="sc_label">Staat</div>
                    <div class="sc_value" :class="{ sc_over: stateOver }">{{ stateCap }}<span v-if="stateMax != null" class="sc_max">/{{ stateMax }}</span></div>
                </div>
                <div class="sc_vs">vs</div>
                <div class="sc_side sc_bad">
                    <div class="sc_label">{{ badName || 'Angreifer' }}</div>
                    <div class="sc_value" :class="{ sc_over: badOver }">{{ badCap }}<span v-if="badMax != null" class="sc_max">/{{ badMax }}</span></div>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
import Components from "../components"

export default Components.register({
    name: "SzenarioCap",
    data() {
        return {
            visible: false,
            stateCap: 0,
            badCap: 0,
            /* Betreiberwunsch 13.12.2026 (dynamisches Szenario-Cap): Obergrenzen und Fraktionsname, optional im Payload */
            stateMax: null,
            badMax: null,
            badName: null
        }
    },
    computed: {
        stateOver() {
            return this.stateMax != null && this.stateCap > this.stateMax;
        },
        badOver() {
            return this.badMax != null && this.badCap > this.badMax;
        }
    },
    methods: {
        setData(payload) {
            try {
                const data = typeof payload === 'string' ? JSON.parse(payload) : (payload || {});
                this.stateCap = data.stateCap != null ? data.stateCap : 0;
                this.badCap = data.badCap != null ? data.badCap : 0;
                this.stateMax = typeof data.stateMax === 'number' ? data.stateMax : null;
                this.badMax = typeof data.badMax === 'number' ? data.badMax : null;
                this.badName = typeof data.badName === 'string' && data.badName ? data.badName.slice(0, 32) : null;
                this.visible = true;
            } catch (e) {
                this.visible = false;
            }
        },
        setInvisible() {
            this.visible = false;
            this.stateCap = 0;
            this.badCap = 0;
            this.stateMax = null;
            this.badMax = null;
            this.badName = null;
        }
    }
});
</script>

<style scoped>
.sc_bg {
    min-width: 22vh;
    margin: 0 auto;
}
.sc_pos {
    position: fixed;
    top: 2vh;
    left: 50%;
    transform: translateX(-50%);
    z-index: 90;
}
.sc_content {
    justify-content: center;
    align-items: center;
    gap: 1.5vh;
}
.sc_side {
    background: rgba(0, 0, 0, 0.8);
    border-radius: 8px;
    padding: 0.8vh 1.5vh;
    min-width: 8vh;
    text-align: center;
    border: 2px solid rgba(255, 255, 255, 0.15);
}
.sc_staat {
    border-color: #2196F3;
    background: rgba(33, 150, 243, 0.15);
}
.sc_bad {
    border-color: #f44336;
    background: rgba(244, 67, 54, 0.15);
}
.sc_label {
    font-size: 1.1vh;
    color: rgba(255, 255, 255, 0.85);
    text-transform: uppercase;
    letter-spacing: 0.5px;
    margin-bottom: 2px;
}
.sc_value {
    font-size: 1.8vh;
    font-weight: bold;
    color: #fff;
}
.sc_max {
    font-size: 1.3vh;
    font-weight: normal;
    color: rgba(255, 255, 255, 0.7);
}
/* über der Grenze: Zahl rot (Alt-Design) */
.sc_over {
    color: #ff5252;
}
.sc_over .sc_max {
    color: #ff8a80;
}
/* Neu-Design: Warnfarbe aus den Theme-Tokens */
body.theme-new .sc_over {
    color: var(--iv-danger);
}
body.theme-new .sc_over .sc_max {
    color: var(--iv-danger-light);
}
.sc_vs {
    font-size: 1.2vh;
    color: rgba(255, 255, 255, 0.6);
    font-weight: bold;
}
</style>
