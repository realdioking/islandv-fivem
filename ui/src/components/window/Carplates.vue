<template>
    <div class="container">
        <div class="carplates_bg">
            <div class="d-flex core_btn_close_bg">
                <button @click="close()" class="core_btn_close"><i
                        class="fas fa-times core_btn_icon_close"></i></button>
            </div>
            <div class="col-md-12 d-flex carplates_top">
                <div class="col-md-12 d-flex">

                    <div class="col-md-12 d-flex carplates_title">
                        <span class="carplates_title_line">Kennzeichen Anmeldung</span></div>

                </div>
            </div>

            <div class="carplates_content">

                <div class="col-md-12 d-flex text-center">
                    <div class="col-md-12 d-flex carplates_info_c_t">Kennzeichen</div>
                </div>

                <div class="col-md-12 d-flex text-center carplates_pre_input">
                

                <div class="col-md-12 d-flex flex-row text-center carplates_pos">
                        <!--<input disabled class="carplates_input" id="normal" type="text" value="SA-">-->
                        <input v-if="!checked" class="carplates_input3" id="normal" maxlength="8" type="text" v-model="plate">
                        <input v-if="checked" disabled class="carplates_input3" id="normal" type="text" v-model="plate">
                        <span class="carplates_label_amount"></span>
                </div>

                </div>

                <div class="col-md-12 d-flex carplates_info_c">
                    <button class="carplates_btn" v-on:click="sendPlateRequest()"><i class="fas fa-check"></i> Kennzeichen
                        generieren</button>
                </div>

                <div class="col-md-12 d-flex carplates_info_c">
                    <button class="carplates_btn_sell" v-on:click="checkPlate()"><i class="fas fa-question"></i>
                        Überprüfen</button>
                    <button class="carplates_btn_finish" v-on:click="changePlate()"><i class="fas fa-check"></i>
                        Bestätigen</button>
                </div>

            </div>

            <div class="carplates_footer">
            </div>

        </div>
    </div>
</template>

<script>
import Windows from "../windows.js"

export default Windows.register({
    name: "Carplates",
    props: {
        data: String
    },
    data() {
        return {
            plate: "",       // ein einziges Feld für alles
            checked: false,
            requested: false,
        }
    },
    methods: {
        close() {
            mp.trigger("mouse_set", false)
            this.dismiss()
        },
        check() {
            // Nur Buchstaben und Zahlen erlauben, auf 8 Zeichen begrenzen
            this.plate = this.plate.replace(/[^a-zA-Z0-9]/g, '').substring(0, 8)
        },
        checkPlate() {
            this.check()
            if (this.plate.length >= 1 && this.plate.length <= 8) {
                mp.trigger("carplates_checkPlate", this.plate)
            } else {
                // Optional: Feedback an Spieler
                // Audit 12.12.2026: gleiches JSON-Format wie der Server (core/notify.ts)
                mp.trigger("notification_send", JSON.stringify({ color: "red", header: "Kennzeichen", text: "Das Kennzeichen muss zwischen 1 und 8 Zeichen lang sein.", time: 5000 }))
            }
        },
        setPlateChecked() {
            this.checked = true
        },
        sendPlateRequest() {
            this.check()
            if (!this.requested) {
                mp.trigger("carplates_sendPlateRequest")
                this.requested = true
            }
        },
        setPlate(plate) {
            this.plate = plate
            this.checked = true
        },
        changePlate() {
            this.check()
            if (this.checked && this.plate.length >= 1 && this.plate.length <= 8) {
                mp.trigger("carplates_changePlate", this.plate, this.requested)
                this.close()
            } else {
                // Audit 12.12.2026: gleiches JSON-Format wie der Server (core/notify.ts)
                mp.trigger("notification_send", JSON.stringify({ color: "red", header: "Kennzeichen", text: "Das Kennzeichen muss zwischen 1 und 8 Zeichen lang sein.", time: 5000 }))
            }
        },
    },
    mounted() {
        mp.trigger("mouse_set", true)
    }
});
</script>

<style scoped src="../../style/carplates.css"></style>
<style scoped src="../../style/theme/gen/carplates.css"></style>