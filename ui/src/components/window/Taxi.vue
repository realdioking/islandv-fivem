<template>
    <div class="container">
        <div class="taxi_bg">
            <div class="d-flex core_btn_close_bg">
                <button @click="close()" class="core_btn_close"><i @click="close()"
                        class="fas fa-times core_btn_icon_close"></i></button>
            </div>
            <div class="col-md-12 d-flex taxi_top">
                <div class="col-md-12 d-flex">

                    <div class="col-md-6 d-flex taxi_info_l">
                        <img :src="require('@/assets/window/Taxi/taxi_logo.png')">
                    </div>

                    <div class="col-md-6 d-flex taxi_title">
                        <span class="taxi_title_line">Bedingungen festlegen</span></div>

                </div>
            </div>

            <div class="taxi_content">

                <div class="col-md-12 d-flex flex-row text-center">
                    <div class="col-md-3 d-flex taxi_info_l">Anfahrtskosten</div>
                    <div class="col-md-9 d-flex taxi_info_input">
                        <div class="taxi_pre_input"><input v-model="driveTo" class="taxi_input" id="taxi1" type="text">
                            <span class="taxi_label_amount"></span></div>
                    </div>
                </div>

                <div class="col-md-12 d-flex flex-row text-center">
                    <div class="col-md-3 d-flex taxi_info_l">Preis pro KM</div>
                    <div class="col-md-9 d-flex taxi_info_input">
                        <div class="taxi_pre_input"><input v-model="driveKM" class="taxi_input" id="taxi2" type="text">
                            <span class="taxi_label_amount"></span></div>
                    </div>
                </div>

                <div class="col-md-12 d-flex flex-row taxi_info_c">
                    <div class="col-md-6 d-flex"><button class="taxi_btn" @click="enterJob()"><i @click="enterJob()"
                                class="fas fa-check"></i> Dienst betreten</button></div>
                    <div class="col-md-6 d-flex"><button class="taxi_btn" @click="exitJob()"><i @click="exitJob()"
                                class="fas fa-times"></i> Dienst verlassen</button></div>
                </div>

            </div>

            <div class="taxi_footer">
            </div>

        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "Taxi",
        props: {
            data: String
        },
        data() {
            return {
                text: "",
                clicked: false,
                driveKM: null,
                driveTo: null,
            }
        },
        methods: {
            close: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            enterJob: function () {
                if (this.driveTo <= 300) {
                    if (this.driveKM <= 200) {
                        mp.trigger("taxi_joinJob", this.driveTo, this.driveKM)
                        this.close();
                    } else {
                        this.close();
                    }
                } else {
                    this.close();
                }
            },
            exitJob: function () {
                mp.trigger("taxi_exitJob")
            }
        },
    });
</script>

<style scoped src="../../style/taxi.css"></style>
<style scoped src="../../style/theme/gen/taxi.css"></style>
<style scoped src="../../style/theme/windows/taxi.css"></style>