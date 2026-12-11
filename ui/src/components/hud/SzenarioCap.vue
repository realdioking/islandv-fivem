<template>
    <div class="container" v-if="visible">
        <div class="sc_bg sc_pos">
            <div class="d-flex sc_content">
                <div class="sc_side sc_staat">
                    <div class="sc_label">Staat</div>
                    <div class="sc_value">{{ stateCap }}</div>
                </div>
                <div class="sc_vs">vs</div>
                <div class="sc_side sc_bad">
                    <div class="sc_label">Angreifer</div>
                    <div class="sc_value">{{ badCap }}</div>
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
            badCap: 0
        }
    },
    methods: {
        setData(payload) {
            try {
                const data = typeof payload === 'string' ? JSON.parse(payload) : (payload || {});
                this.stateCap = data.stateCap != null ? data.stateCap : 0;
                this.badCap = data.badCap != null ? data.badCap : 0;
                this.visible = true;
            } catch (e) {
                this.visible = false;
            }
        },
        setInvisible() {
            this.visible = false;
            this.stateCap = 0;
            this.badCap = 0;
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
.sc_vs {
    font-size: 1.2vh;
    color: rgba(255, 255, 255, 0.6);
    font-weight: bold;
}
</style>
