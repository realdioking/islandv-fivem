<template>
    <div class="container">
        <div class="createcompany_bg">
                    <div class="d-flex core_btn_close_bg">
                        <button @click="close()" class="core_btn_close"><i @click="close()" class="fas fa-times core_btn_icon_close"></i></button>
                    </div>
            <div class="col-md-12 d-flex createcompany_top">
                <div class="col-md-12 d-flex">

                    <div class="col-md-6 d-flex createcompany_info_l">
                        <img class="createcompany_logo" :src="require('@/assets/window/Company/doj_logo.png')">
                    </div>

                    <div class="col-md-6 d-flex createcompany_title">
                        <span class="createcompany_title_line">Unternehmen registrieren</span></div>

                </div>
            </div>

            <div class="createcompany_content">

                <div class="col-md-12 d-flex text-center">
                    <div class="col-md-6 d-flex createcompany_info_l">Trage den Namen des Unternehmens ein</div>
                    <div class="col-md-6 d-flex createcompany_info_r">Kosten: $100.000,00</div>
                </div>

                <div class="col-md-12 d-flex flex-column text-center">
                    <div class="createcompany_pre_input"><input v-model="text" class="createcompany_input" id="normal" type="text"
                            name="password123"> <span class="createcompany_label_amount"></span></div>
                </div>

                <div class="col-md-12 d-flex createcompany_info_c">
                    <button class="createcompany_btn" @click="createBusiness()"><i class="fas fa-check"></i> Bestätigen</button>
                </div>

            </div>

            <div class="createcompany_footer">
            </div>

        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "CreateCompany",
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
            createBusiness: function() {
                if(this.text != ""){
                    if(this.text.length >= 3){
                        mp.trigger("CreateCompanyEvent_create", this.text)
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

<style scoped src="../../style/createcompany.css"></style>
<style scoped src="../../style/theme/gen/createcompany.css"></style>
<style scoped src="../../style/theme/windows/createcompany.css"></style>