<template>
    <div class="container">
        <div class="characterClothMenu_bg">
            <div class="d-flex core_btn_close_bg">
                <button @click="close()" class="core_btn_close"><i @click="close()"
                        class="fas fa-times core_btn_icon_close"></i></button>
            </div>
            <div class="characterClothMenu_title">
                <span class="characterClothMenu_title_line">Kleidung an- / ausziehen</span>
            </div>
            <div class="d-flex flex-column characterClothMenu_content">

                <div v-if="cloth.hat" v-on:click="changeCloth(0)"
                    class="d-flex col-md-12 characterClothMenu_sub characterClothMenu_clothing selected">
                    <div class="d-flex col-md-4 characterClothMenu_left"><img class="characterClothMenu_icon"
                            v-on:click="changeCloth(0)" :src="require('@/assets/window/CharacterClothMenu/hat.png')">
                    </div>
                    <div class="d-flex col-md-8 characterClothMenu_right">Hut abnehmen</div>
                </div>

                <div v-if="!cloth.hat" v-on:click="changeCloth(0)"
                    class="d-flex col-md-12 characterClothMenu_sub characterClothMenu_clothing unselected">
                    <div class="d-flex col-md-4 characterClothMenu_left"><img class="characterClothMenu_icon"
                            v-on:click="changeCloth(0)" :src="require('@/assets/window/CharacterClothMenu/hat.png')">
                    </div>
                    <div class="d-flex col-md-8 characterClothMenu_right">Hut aufsetzen</div>
                </div>

                <div v-if="cloth.glasses" v-on:click="changeCloth(1)"
                    class="d-flex col-md-12 characterClothMenu_sub characterClothMenu_clothing selected">
                    <div class="d-flex col-md-4 characterClothMenu_left"><img class="characterClothMenu_icon"
                            v-on:click="changeCloth(1)"
                            :src="require('@/assets/window/CharacterClothMenu/glasses.png')"></div>
                    <div class="d-flex col-md-8 characterClothMenu_right">Brille abnehmen</div>
                </div>

                <div v-if="!cloth.glasses" v-on:click="changeCloth(1)"
                    class="d-flex col-md-12 characterClothMenu_sub characterClothMenu_clothing unselected">
                    <div class="d-flex col-md-4 characterClothMenu_left"><img class="characterClothMenu_icon"
                            v-on:click="changeCloth(1)"
                            :src="require('@/assets/window/CharacterClothMenu/glasses.png')"></div>
                    <div class="d-flex col-md-8 characterClothMenu_right">Brille aufsetzen</div>
                </div>

                <div v-if="cloth.top" v-on:click="changeCloth(2)"
                    class="d-flex col-md-12 characterClothMenu_sub characterClothMenu_clothing selected">
                    <div class="d-flex col-md-4 characterClothMenu_left"><img class="characterClothMenu_icon"
                            v-on:click="changeCloth(2)" :src="require('@/assets/window/CharacterClothMenu/top.png')">
                    </div>
                    <div class="d-flex col-md-8 characterClothMenu_right">Oberteil ausziehen</div>
                </div>

                <div v-if="!cloth.top" v-on:click="changeCloth(2)"
                    class="d-flex col-md-12 characterClothMenu_sub characterClothMenu_clothing unselected">
                    <div class="d-flex col-md-4 characterClothMenu_left"><img class="characterClothMenu_icon"
                            v-on:click="changeCloth(2)" :src="require('@/assets/window/CharacterClothMenu/top.png')">
                    </div>
                    <div class="d-flex col-md-8 characterClothMenu_right">Oberteil anziehen</div>
                </div>

                <div v-if="cloth.legs" v-on:click="changeCloth(3)"
                    class="d-flex col-md-12 characterClothMenu_sub characterClothMenu_clothing selected">
                    <div class="d-flex col-md-4 characterClothMenu_left"><img class="characterClothMenu_icon"
                            v-on:click="changeCloth(3)" :src="require('@/assets/window/CharacterClothMenu/legs.png')">
                    </div>
                    <div class="d-flex col-md-8 characterClothMenu_right">Hose ausziehen</div>
                </div>

                <div v-if="!cloth.legs" v-on:click="changeCloth(3)"
                    class="d-flex col-md-12 characterClothMenu_sub characterClothMenu_clothing unselected">
                    <div class="d-flex col-md-4 characterClothMenu_left"><img class="characterClothMenu_icon"
                            v-on:click="changeCloth(3)" :src="require('@/assets/window/CharacterClothMenu/legs.png')">
                    </div>
                    <div class="d-flex col-md-8 characterClothMenu_right">Hose anziehen</div>
                </div>

                <div v-if="cloth.boots" v-on:click="changeCloth(4)"
                    class="d-flex col-md-12 characterClothMenu_sub characterClothMenu_clothing selected">
                    <div class="d-flex col-md-4 characterClothMenu_left"><img class="characterClothMenu_icon"
                            v-on:click="changeCloth(4)" :src="require('@/assets/window/CharacterClothMenu/boots.png')">
                    </div>
                    <div class="d-flex col-md-8 characterClothMenu_right">Schuhe ausziehen</div>
                </div>

                <div v-if="!cloth.boots" v-on:click="changeCloth(4)"
                    class="d-flex col-md-12 characterClothMenu_sub characterClothMenu_clothing unselected">
                    <div class="d-flex col-md-4 characterClothMenu_left"><img class="characterClothMenu_icon"
                            v-on:click="changeCloth(4)" :src="require('@/assets/window/CharacterClothMenu/boots.png')">
                    </div>
                    <div class="d-flex col-md-8 characterClothMenu_right">Schuhe anziehen</div>
                </div>

                <div v-if="cloth.boots" v-on:click="changeCloth(5)"
                    class="d-flex col-md-12 characterClothMenu_sub characterClothMenu_clothing selected">
                    <div class="d-flex col-md-4 characterClothMenu_left"><img class="characterClothMenu_icon"
                            v-on:click="changeCloth(5)" :src="require('@/assets/window/CharacterClothMenu/vest.png')">
                    </div>
                    <div class="d-flex col-md-8 characterClothMenu_right">Weste ausziehen</div>
                </div>

                <div v-if="!cloth.boots" v-on:click="changeCloth(5)"
                    class="d-flex col-md-12 characterClothMenu_sub characterClothMenu_clothing unselected">
                    <div class="d-flex col-md-4 characterClothMenu_left"><img class="characterClothMenu_icon"
                            v-on:click="changeCloth(5)" :src="require('@/assets/window/CharacterClothMenu/vest.png')">
                    </div>
                    <div class="d-flex col-md-8 characterClothMenu_right">Weste anziehen</div>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "CharacterClothMenu",
        props: {
            data: String
        },
        data() {
            return {
                cloth: JSON.parse(this.data)
                /*cloth: {
                    hat: false,
                    glasses: true,
                    top: false,
                    legs: true,
                    shoes: true,
                    gloves: false,
                }*/
            }
        },
        methods: {
            close: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            sendText: function () {
                if (this.text != "") {
                    mp.trigger("chat_sendText", this.text)
                    this.close();
                } else {
                    this.close();
                }
            },
            onKeyPress: function (event) {
                switch (event.keyCode) {
                    case 27:
                        this.close()
                        break
                }
            },
            changeCloth: function (partID) {
                mp.trigger("CharacterClothMenuEvent_Change", partID)
            },
            setChange: function (partID, state) {
                if (partID == 0) {
                    this.cloth.hat = state
                }
                if (partID == 1) {
                    this.cloth.glasses = state
                }
                if (partID == 2) {
                    this.cloth.top = state
                }
                if (partID == 3) {
                    this.cloth.legs = state
                }
                if (partID == 4) {
                    this.cloth.boots = state
                }
                if (partID == 5) {
                    this.cloth.gloves = state
                }
            }
        },
        mounted: function () {
            window.addEventListener("keyup", this.onKeyPress)
        },
        destroyed: function () {
            window.removeEventListener("keyup", this.onKeyPress)
        }
    });
</script>

<style scoped src="../../style/characterClothMenu.css"></style>