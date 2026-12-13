<template>
    <div class="container">
        <div class="lifeinvader_bg">
                    <div class="d-flex core_btn_close_bg">
                        <button @click="close()" class="core_btn_close"><i class="fas fa-times core_btn_icon_close"></i></button>
                    </div>
            <div class="col-md-12 d-flex lifeinvader_top">
                <div class="col-md-12 d-flex">

                    <div class="col-md-6 d-flex lifeinvader_info_l">
                        <img :src="require('@/assets/window/Lifeinvader/lifeinvader_logo.png')">
                    </div>

                    <div class="col-md-6 d-flex lifeinvader_title">
                        <span class="lifeinvader_title_line">Werbung schalten</span></div>

                </div>
            </div>

            <div class="lifeinvader_content">

                <div class="col-md-12 d-flex text-center">
                    <div class="col-md-6 d-flex lifeinvader_info_l">Maximale Zeichen: {{ text.length }}/100</div>
                    <div class="col-md-6 d-flex lifeinvader_info_r">Kosten: {{ price }}$</div>
                </div>

                <!-- 13.12.2026: Kategorie und Laufzeit (Server prüft die Kategorie) -->
                <div class="col-md-12 d-flex lifeinvader_pre_input lifeinvader_cat_row">
                    <span class="lifeinvader_info_l lifeinvader_cat_label">Kategorie</span>
                    <select v-model="category" class="lifeinvader_input lifeinvader_select">
                        <option v-for="c in categories" :key="c.key" :value="c.key">{{ c.label }}</option>
                    </select>
                </div>
                <div v-if="expiryHours" class="col-md-12 d-flex lifeinvader_info_l lifeinvader_expiry">Die Anzeige ist {{ expiryText }} sichtbar.</div>

                <div class="col-md-12 d-flex flex-column text-center">
                    <div class="lifeinvader_pre_input"><input v-model="text" class="lifeinvader_input" id="normal" type="text"
                            name="password123"> <span class="lifeinvader_label_amount"></span></div>
                </div>

                <div class="col-md-12 d-flex lifeinvader_info_c">
                    <button class="lifeinvader_btn" @click="sendText()"><i class="fas fa-check"></i> Bestätigen</button>
                </div>

            </div>

            <div class="lifeinvader_footer">
            </div>

        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "Lifeinvader",
        props: {
            data: String
        },
        data() {
            return {
                text: "",
                clicked: false,
                category: "other",
                // Fallback ohne Serverdaten (Bestand: feste 250 $)
                categories: [{ key: "other", label: "Sonstiges" }],
                price: 250,
                expiryHours: 0,
            }
        },
        computed: {
            expiryText: function () {
                const h = this.expiryHours;
                if (h < 1) return Math.round(h * 60) + " Minuten";
                return h === 1 ? "1 Stunde" : h + " Stunden";
            },
        },
        mounted: function () {
            if (!this.data) return;
            try {
                const d = JSON.parse(this.data);
                if (Array.isArray(d.categories) && d.categories.length) this.categories = d.categories;
                if (typeof d.price === "number") this.price = d.price;
                if (typeof d.expiryHours === "number") this.expiryHours = d.expiryHours;
            } catch (e) {
                // alte Aufrufe ohne Daten: Standardwerte
            }
        },
        methods: {
            close: function(){
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            sendText: function() {
                if(!this.clicked){
                    if(this.text != ""){
                        if(this.text.length >= 100){

                        } else {
                            mp.trigger("lifeinvader_sendText", this.text, this.category)
                            this.clicked = true
                            this.close();
                        }
                    }
                }
            }
        },
    });
</script>

<style scoped src="../../style/lifeinvader.css"></style>
<style scoped src="../../style/theme/gen/lifeinvader.css"></style>
<style scoped src="../../style/theme/windows/lifeinvader.css"></style>
<style scoped>
    .lifeinvader_cat_row { align-items: center; gap: 1vh; }
    .lifeinvader_cat_label { flex: 0 0 auto; }
    .lifeinvader_select { height: auto; padding: 0.3vh 1vh; flex: 1; }
    .lifeinvader_expiry { padding-top: 0.6vh; font-weight: normal; font-size: 1.1vh; }
</style>