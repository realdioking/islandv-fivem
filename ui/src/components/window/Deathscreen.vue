<template>
        <div class="fluid-container deathscreen_bg">
            <div class="d-flex flex-column">
                <div class="d-flex deathscreen_title pulsate">{{ deathData.text }}</div>
                <div class="d-flex loading pulsate">
                    <svg version="1.2" height="300" width="600" viewport="0 0 60 60">
                        <path id="pulsar" stroke="#882525" fill="none" stroke-width="1" stroke-linejoin="round"
                            d="M0,90L250,90Q257,60 262,87T267,95 270,88 273,92t6,35 7,-60T290,127 297,107s2,-11 10,-10 1,1 8,-10T319,95c6,4 8,-6 10,-17s2,10 9,11h210" />
                    </svg>
                </div>
                <div class="d-flex deathscreen_sub">Verbleibene Zeit bis du ins Koma fällst: <span
                        class="deathscreen_danger">{{ deathData.minutes }} Minuten</span></div>
            </div>
        </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "Deathscreen",
        props: {
            data: String
        },
        data() {
            return {
                /*deathData: JSON.parse(this.data)*/
                deathData: {
                    minutes: 30,
                    text: "Du bist verletzt",
                }
            }
        },
        methods: {
			setTime: function (time) {
                this.deathData.minutes = time
                this.visible = true
			},
			setText: function (text) {
				this.deathData.text = text
            },
        },
        mounted: function () {
            mp.trigger("player_chat", true)
        },
    })
</script>

<style scoped src="../../style/deathscreen.css"></style>
<style scoped src="../../style/theme/gen/deathscreen.css"></style>