<template>
    <div class="container">
        <div class="lifeinvader_bg">
                    <div class="d-flex core_btn_close_bg">
                        <button @click="close()" class="core_btn_close"><i @click="close()" class="fas fa-times core_btn_icon_close"></i></button>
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
                    <div class="col-md-6 d-flex lifeinvader_info_r">Kosten: 250$</div>
                </div>

                <div class="col-md-12 d-flex flex-column text-center">
                    <div class="lifeinvader_pre_input"><input v-model="text" class="lifeinvader_input" id="normal" type="text"
                            name="password123"> <span class="lifeinvader_label_amount"></span></div>
                </div>

                <div class="col-md-12 d-flex lifeinvader_info_c">
                    <button class="lifeinvader_btn" @click="sendText()"><i @click="sendText()" class="fas fa-check"></i> Bestätigen</button>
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
                            mp.trigger("lifeinvader_sendText", this.text)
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