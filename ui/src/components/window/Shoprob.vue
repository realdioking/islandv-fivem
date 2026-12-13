<template>
    <div class="container">
        <div class="shoprob_bg">
                    <div class="d-flex core_btn_close_bg">
                        <button @click="close()" class="core_btn_close"><i class="fas fa-times core_btn_icon_close"></i></button>
                    </div>
            <div class="col-md-12 d-flex shoprob_top">
                <div class="col-md-12 d-flex">

                    <div class="col-md-6 d-flex shoprob_info_l">
                        <img class="shoprob_logo" :src="require('@/assets/window/Shoprob/shoprob_logo.png')">
                    </div>

                    <div class="col-md-6 d-flex shoprob_title">
                        <span class="shoprob_title_line">Ladenüberfall starten</span></div>

                </div>
            </div>

            <div class="shoprob_content">

                <div class="col-md-12 d-flex text-center">
                    <div class="col-md-12 d-flex shoprob_info_l">Das automatisierte Alarmsystem wird die Polizei alarmieren</div>
                </div>

                <div class="col-md-12 d-flex shoprob_info_c">
                    <button class="shoprob_btn" @click="sendText()"><i class="fas fa-check"></i> Ladenüberfall starten!</button>
                </div>

            </div>

            <div class="shoprob_footer">
            </div>

        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        // 13.12.2026: hieß fälschlich „Lifeinvader“ (Kopie) – überschrieb global.components.Lifeinvader und schloss per dismiss das falsche Fenster
        name: "Shoprob",
        props: {
            data: String
        },
        data() {
            return {
                text: "",
                clicked: false,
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
                            mp.trigger("shoprob_sendText", this.text)
                            this.clicked = true
                            this.close();
                        }
                    }
                }
            }
        },
    });
</script>

<style scoped src="../../style/shoprob.css"></style>
<style scoped src="../../style/theme/gen/shoprob.css"></style>