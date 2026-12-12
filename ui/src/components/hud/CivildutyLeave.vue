<template>
    <div class="fluid-container">
        <div class="civilduty_pos">
            <div class="civilduty_bg">
                <div class="civilduty_top">{{ information.title }}</div>
                <div class="civilduty_content">
                    <div class="civilduty_text">{{ information.text }}</div>
                    <div class="civilduty_buttons">
                        <button class="civilduty_btn civilduty_btn_yes" @click="select(1)"><i class="fas fa-check"></i> Ja</button>
                        <button class="civilduty_btn civilduty_btn_no" @click="select(0)"><i class="fas fa-times"></i> Nein</button>
                    </div>
                    <a class="civilduty_link" @click="close">Schließen</a>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
import Components from "../components"

export default Components.register({
    name: "CivildutyLeave",
    props: {
        data: String
    },
    data() {
        let information = { title: "Zivildienst", text: "Möchtest du den Zivildienst verlassen?", function: "yesNo_civildutyLeave", id: 0 }
        try {
            if (this.data && this.data.length > 0) information = JSON.parse(this.data)
        } catch (e) {}
        return { information }
    },
    methods: {
        close() {
            mp.trigger("mouse_set", false)
            mp.trigger("hud_close", "CivildutyLeave")
        },
        select(state) {
            mp.trigger("yesno_function", this.information.function, this.information.id, state)
            this.close()
        }
    },
    mounted() {
        mp.trigger("mouse_set", true)
    }
})
</script>

<style scoped src="../../style/civilduty.css"></style>
<style scoped src="../../style/theme/gen/civilduty.css"></style>
