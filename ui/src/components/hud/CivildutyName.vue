<template>
    <div class="fluid-container">
        <div class="civilduty_pos">
            <div class="civilduty_bg">
                <div class="civilduty_top">Zivildienst – Deckname</div>
                <div class="civilduty_content">
                    <div class="civilduty_label">Gib Vorname und Nachnamen für den Einsatz ein.</div>
                    <div class="civilduty_text">&nbsp;</div>
                    <div class="civilduty_label">Vorname</div>
                    <input ref="firstname" v-model="firstname" class="civilduty_input" type="text" maxlength="32" placeholder="Vorname" autofocus />
                    <div class="civilduty_label">Nachname</div>
                    <input v-model="lastname" class="civilduty_input" type="text" maxlength="32" placeholder="Nachname" />
                    <div class="civilduty_buttons">
                        <button class="civilduty_btn civilduty_btn_yes" @click="submit"><i class="fas fa-check"></i> Bestätigen</button>
                    </div>
                    <a class="civilduty_link" @click="close">Abbrechen</a>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
import Components from "../components"

export default Components.register({
    name: "CivildutyName",
    props: {
        data: String
    },
    data() {
        return {
            firstname: "",
            lastname: ""
        }
    },
    methods: {
        close() {
            mp.trigger("mouse_set", false)
            mp.trigger("hud_close", "CivildutyName")
        },
        submit() {
            const fn = (this.firstname || "").trim()
            const ln = (this.lastname || "").trim()
            if (!fn || !ln) return
            mp.trigger("civilduty_submit", fn, ln)
            this.close()
        }
    },
    mounted() {
        mp.trigger("mouse_set", true)
        // Tastatur soll nur in die Eingabefelder gehen: ersten Input fokussieren
        this.$nextTick(() => {
            const el = this.$refs.firstname
            if (el && typeof el.focus === 'function') el.focus()
        })
    }
})
</script>

<style scoped src="../../style/civilduty.css"></style>
<style scoped src="../../style/theme/gen/civilduty.css"></style>
