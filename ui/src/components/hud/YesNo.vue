<template>
        <div class="container">

            <div class="yn_bg">
                <div class="col-md-12 d-flex flex-column">
    
    
                    <div class="row text-center">
                        <div class="yn_top">
                            <div class="yn_title text-center"><span class="yn_title_line">{{ information.title }}</span></div>
                        </div>
                    </div>
                </div>
    
                <div class="yn_content">
                    <div class="row">
                        <div class="col-md-12 d-flex flex-column text-center">
                            <div class="yn_label_c">{{ information.text }}</div>
    
                        </div>
    
                    </div>
                    <div class="row">
                        <div class="col-md-12 d-flex">
                            <div class="col-md-3 d-flex">
                                <button class="yn_btn_yes" @click="select(1)"><i class="fas fa-check"></i> Ja</button>
                            </div>
                            <div class="col-md-9 d-flex">
                                <button class="yn_btn_no" @click="select(0)"><i class="fas fa-times"></i> Nein</button>
                            </div>
                        </div>
    
                    </div>
                </div>
    
                <div class="yn_footer">
                    <div class="col-md-12 text-center">
                        <a @click="close()">Schließen</a>
                    </div>
                </div>
    
            </div>
        </div>
</template>

<script>
    import Components from "../components"

    export default Components.register({
        name: "YesNo",
        props: {
            data: String
        },
        data() {
            return {
             information: JSON.parse(this.data)
                /* text: "Soll der Schlüssel für - Haus 2121 - wirklich weggeworfen werden?",
                title: "Bestätigung",
                function: "",
                id: -1,    */           
            }
        },
        methods: {
            close: function () {
                mp.trigger("mouse_set", false)
                mp.trigger('hud_close', "YesNo")
            },
            select: function (state) {
                mp.trigger("yesno_function", this.information.function, this.information.id, state)
                this.close()
            },
        },
        mounted: function () {
            mp.trigger("mouse_set", true)
        }
    });
</script>

<style scoped src="../../style/yesno.css"></style>
<style scoped src="../../style/theme/gen/yesno.css"></style>
<style scoped src="../../style/theme/windows/yesno.css"></style>