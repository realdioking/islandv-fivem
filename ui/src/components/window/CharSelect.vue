<template>
    <div class="container">
        <div class="charselect_bg">
            <div class="charselect_head_div">
                <div class="charselect_head_title">Charaktere</div>
            </div>
            <div class="col-md-12 d-flex charselect_top">
                <div class="col-md-12 d-flex">
                    <div class="col-md-12 d-flex charselect_title"><span class="charselect_title_line">Ausgewählter
                            Charakter</span></div>
                </div>
            </div>
            <div class="charselect_content">
                <div v-for="character in characterData" :key="character.id">
                    <div class="charselect_sub" v-if="selected == character.id">
                        <div class="charselect_content_spacer">

                            <div class="d-flex col-md-12 charselect_info">
                                <div class="col-md-4 charselect_label_l">Name</div>
                                <div class="col-md-8 charselect_label_r">{{ character.name }}</div>
                            </div>
                            <div class="d-flex col-md-12 charselect_info">
                                <div class="col-md-4 charselect_label_l">Bargeld</div>
                                <div class="col-md-8 charselect_label_r">$
                                    {{ character.money.toLocaleString('de-DE') }}</div>
                            </div>
                            <div class="d-flex col-md-12 charselect_info">
                                <div class="col-md-4 charselect_label_l">Bank</div>
                                <div class="col-md-8 charselect_label_r">$
                                    {{ character.moneyBank.toLocaleString('de-DE') }}</div>
                            </div>
                            <div class="d-flex col-md-12 charselect_info">
                                <div class="col-md-4 charselect_label_l">Spielzeit</div>
                                <div class="col-md-8 charselect_label_r">
                                    {{ getTime(character.level, character.exp) }}
                                    Stunden</div>
                            </div>
                        </div>
                    </div>
                </div>
                <div class="charselect_footer"> </div>
            </div>

            <div class="col-md-12 d-flex charselect_top charselect_top_spacer">
                <div class="col-md-12 d-flex">
                    <div class="col-md-12 d-flex charselect_title"><span class="charselect_title_line">Weitere
                            Charaktere</span></div>
                </div>
            </div>
            <div class="charselect_content">
                <div v-for="character in characterData" :key="character.id">
                    <div class="charselect_sub" v-if="selected != character.id">
                        <div class="d-flex flex-column charselect_content_spacer">
                            <div class="d-flex col-md-12 charselect_info">
                                <div class="col-md-4 charselect_label_l">Name</div>
                                <div class="col-md-8 charselect_label_r">{{ character.name }}</div>
                            </div>
                            <div class="d-flex col-md-12 charselect_info">
                                <div class="col-md-4 charselect_label_l">Bargeld</div>
                                <div class="col-md-8 charselect_label_r">$
                                    {{ character.money.toLocaleString('de-DE') }}</div>
                            </div>
                            <div class="d-flex col-md-12 charselect_info">
                                <div class="col-md-4 charselect_label_l">Bank</div>
                                <div class="col-md-8 charselect_label_r">$
                                    {{ character.moneyBank.toLocaleString('de-DE') }}</div>
                            </div>
                            <div class="d-flex col-md-12 charselect_info">
                                <div class="col-md-4 charselect_label_l">Spielzeit</div>
                                <div class="col-md-8 charselect_label_r">
                                    {{ getTime(character.level, character.exp) }} Stunden</div>
                            </div>
                            <button v-on:click="select(character.id)" class="charselect_btn_blue">Auswählen</button>
                        </div>
                    </div>
                </div>
                <div class="charselect_footer"> </div>
            </div>
            <button class="charselect_btn_green" v-on:click="login()">Einreisen</button>

        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "CharSelect",
        props: {
            data: String
        },
        data() {
            return {
                characterData: JSON.parse(this.data),
                /*characterData: [
                    {id: 1, name: "Zachary Clark", money: 255.69, moneyBank: 1190268.98, level: 26, exp: 23},
                    {id: 1275, name: "John Hunter", money: 2149.90, moneyBank: 157143.93, level: 4, exp: 6 }
                ],*/
                selected: 0,
                selectedChar: 0,
                logedIn: false
            }
        },
        methods: {
            close: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            getTime: function (level, exp) {
                var time = 0;
                for (var i = 0; i < level; i++) {
                    time += i * 3;
                }
                time = time + exp;
                return time;
            },
            select: function (id) {
                this.selected = id;
                for (var i = 0; i < this.characterData.length; i++) {
                    if (this.characterData[i].id == id) {
                        this.selectedChar = i;
                    }
                }
                this.setCloth()
            },
            login: function () {
                if (this.selected == 0) {

                } else {
                    if (!this.logedIn) {
                        this.logedIn = true
                        mp.trigger("login_select", this.selected)
                        this.close();
                    }
                }
            },
            setCloth: function () {
                if (this.selected == 0) {

                } else if (this.characterData[this.selectedChar].preview !== false) {
                    // 12.12.2026: Server setzt das vollständige Aussehen (Tattoos, Gesichtszüge, Accessoires …)
                    mp.trigger("charselect_preview", this.selected)
                } else {
                    mp.trigger("charselect_gender", this.characterData[this.selectedChar].gender)
                    this.resetCloth();
                    for (var i = 1; i < this.characterData[this.selectedChar].cloth.length; i++) {
                        mp.trigger("charselect_setcloth", this.characterData[this.selectedChar].cloth[i]
                            .component, this.characterData[this.selectedChar].cloth[i].drawable, this
                            .characterData[this.selectedChar].cloth[i].texture)
                    }
                    mp.trigger("charselect_skin", this.characterData[this.selectedChar].skin.hairPrimary,
                        this.characterData[this.selectedChar].skin.hairSecondary, this.characterData[
                            this.selectedChar].skin.shape, this.characterData[this.selectedChar].skin
                        .skin, this.characterData[this.selectedChar].skin.mother, this.characterData[
                            this.selectedChar].skin.father, this.characterData[this.selectedChar].skin
                        .eyecolor);
                }
            },
            resetCloth: function () {
                for (var i = 1; i < 12; i++) {
                    mp.trigger("charselect_setcloth", i, 0, 0)
                }
            }
        },
        mounted: function () {
            this.selected = this.characterData[0].id;
            this.selectedChar = 0;
            this.setCloth();
            mp.trigger("mouse_set", true)
        }
    });
</script>

<style scoped src="../../style/charselect.css"></style>
<style scoped src="../../style/theme/gen/charselect.css"></style>