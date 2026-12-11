<template>
    <div class="container">
        <div class="wedding_bg">
                    <div class="d-flex core_btn_close_bg">
                        <button @click="close()" class="core_btn_close"><i @click="close()" class="fas fa-times core_btn_icon_close"></i></button>
                    </div>
            <div class="col-md-12 d-flex wedding_top">
                <div class="col-md-12 d-flex">

                    <div class="col-md-6 d-flex wedding_info_l">
                        <img class="wedding_logo" :src="require('../../assets/window/Wedding/wedding_logo.png')">
                    </div>

                    <div class="col-md-6 d-flex wedding_title">
                        <span class="wedding_title_line">Eheschließung</span></div>

                </div>
            </div>

            <div class="wedding_content">

                <div class="col-md-12 d-flex text-center">
                    <div class="col-md-12 d-flex wedding_info_l">Ehepartner/in 1 - Name:</div>
                </div>

                <div class="col-md-12 d-flex flex-column text-center">
                    <div class="wedding_pre_input"><input v-model="firstname" class="wedding_input" id="normal" type="text"
                            name="password123"> <span class="wedding_label_amount"></span></div>
                </div>

                <div class="col-md-12 d-flex text-center">
                    <div class="col-md-12 d-flex wedding_info_l">Ehepartner/in 2 - Name:</div>
                </div>

                <div class="col-md-12 d-flex flex-column text-center">
                    <div class="wedding_pre_input"><input v-model="secondname" class="wedding_input" id="normal" type="text"
                            name="password123"> <span class="wedding_label_amount"></span></div>
                </div>


                <div class="col-md-12 d-flex wedding_info_c">
                    <button class="wedding_btn" v-on:click="addWedding()"><i class="fas fa-check"></i> Bestätigen</button>
                </div>

            </div>

            <div class="wedding_footer">
            </div>

        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "Wedding",
        props: {
            data: String
        },
        data() {
            return {
                text: "",
                clicked: false,
                firstname: "",
                secondname: "",
            }
        },
        methods: {
            close: function(){
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            addWedding: function() {
                if(this.firstname != ""){
                    if(this.secondname != ""){
                        mp.trigger("wedding_send", this.firstname, this.secondname)
                        this.clicked = true
                        this.close();
                    } else {
                        this.close();
                    }
                }
            }
        },
    });
</script>

<style scoped src="../../style/wedding.css"></style>