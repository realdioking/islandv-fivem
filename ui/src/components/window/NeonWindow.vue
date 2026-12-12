<template>
       <div class="container">
            <div class="give_money_bg">
                    <div class="d-flex core_btn_close_bg">
                        <button @click="close()" class="core_btn_close"><i @click="close()" class="fas fa-times core_btn_icon_close"></i></button>
                    </div>                
                <div class="col-md-12 d-flex flex-column">
                    <div class="row text-center">
                        <div class="give_money_top">
                            <div class="give_money_title text-center"><span class="give_money_title_line">Farben fürs Neonkit</span></div>
                        </div>
                    </div>
                </div>
                <div class="give_money_content">
                    <div class="row">
                        <div class="col-md-12 d-flex flex-column text-center">
                            <!-- Anfang - Normal -->
                            <div class="d-flex p-0">
                                <div class="col-md-12 p-0">
                                    <div class="give_money_div">
                                        <input class="give_input" v-on:keyup.enter="show()" v-on:blur="check()" v-on:change="check()" v-model="r" type="number" min="0" max="255" placeholder="Rot" id="text">
                                        <input class="give_input" v-on:keyup.enter="show()" v-on:blur="check()" v-on:change="check()" v-model="g" type="number" min="0" max="255" placeholder="Grün" id="text">
                                        <input class="give_input" v-on:keyup.enter="show()" v-on:blur="check()" v-on:change="check()" v-model="b" type="number" min="0" max="255" placeholder="Blau" id="text">
                                    </div>
                                    <div class="give_money_div">
                                        <input class="give_input_name" v-model="paymentPerson" type="text" min="0" max="255" placeholder="Rechnung an" id="text">
                                    </div>
                            <div class="col-md-11 give_money_btn_pre">
                                <button class="give_money_btn_show" @click="show()">Vorschau</button>
                                <button class="give_money_btn_yes" @click="accept()">Bestätigen</button>
                            </div>                                    
                                </div>
                                <!-- Ende -->
                            </div>
                        </div>
                    </div>
                </div>
                <div class="col-md-12 give_money_footer"> 
                </div>
            </div>
        </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "NeonWindow",
        props: {
            data: String
        },
        data() {
            return {
                r: null,
                g: null,
                b: null,
                paymentPerson: "",
            }
        },
        methods: {
            close: function () {
                mp.trigger("neon_reset")
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            check: function () {
                if(this.r < 0) this.r = 0;
                if(this.r > 255) this.r = 255;
                
                if(this.g < 0) this.g = 0;
                if(this.g > 255) this.g = 255;
                
                if(this.b < 0) this.b = 0;
                if(this.b > 255) this.b = 255;
            },
            show: function () {
                mp.trigger("neon_show", parseInt(this.r), parseInt(this.g), parseInt(this.b))
            },
            accept: function () {
                mp.trigger("neon_set", parseInt(this.r), parseInt(this.g), parseInt(this.b), this.paymentPerson)
                this.close()
            }
        },
        mounted: function () {
            mp.trigger("mouse_set", true)
        },
    });
</script>

<style scoped src="../../style/neonWindow.css"></style>
<style scoped src="../../style/theme/gen/neonWindow.css"></style>
<style scoped src="../../style/theme/windows/neonWindow.css"></style>