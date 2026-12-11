<template>
    <div>
        <div class="player">
            <div class="head">
                <div class="back"></div>
                <div class="front">
                    <div class="avatar">
                        <img class="shoprob_logo" :src="path(imageName)">
                    </div>
                    <div class="infos">
                        <div class="titulo_song">{{ active? name : "Aus" }}</div>
                        <div class="duracao_song"></div>
                        <div v-if="active" class="tags"><span>{{ tag }}</span></div>
                    </div>
                </div>
            </div>
            <div class="timeline">
                <!--<div class="soundline"></div>-->
                <div class="controllers active">
                    <button class="back" v-on:click="before"><i class="fas fa-step-backward" v-on:click="before"></i></button>
                    <button class="play" v-if="active" v-on:click="pause"><i class="fas fa-pause" v-on:click="pause"></i></button>
                    <button class="play" v-if="!active" v-on:click="play"><i class="fas fa-play" v-on:click="play"></i></button>
                    <button class="forward" v-on:click="next"><i class="fas fa-step-forward" v-on:click="next"></i></button>
                </div>
            </div>
        </div>
        <div class="rotation"></div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "Boombox",
        props: {
            data: String
        },
        data() {
            return {
                active: false,
                name: "",
                tag: "",
                imageName: "none.png",
                clicked: false,
            }
        },
        methods: {
            close: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            path: function (img) {
                return '/icons/radio/' + img
            },
            before: function () {
                if(this.active && !this.clicked){
                    mp.trigger("boombox_leftSender")
                    this.clicked = true
                }
            },
            pause: function () {
                if(!this.clicked){
                    mp.trigger("boombox_pause")
                    this.clicked = true
                }
            },
            play: function () {
                if(!this.clicked){
                mp.trigger("boombox_play")
                    this.clicked = true
                }
            },
            next: function () {
                if(this.active && !this.clicked){
                    mp.trigger("boombox_rightSender")
                    this.clicked = true
                }
            },
            allowClick: function () {
                this.clicked = false
            },
            setData: function (name, tag, imageName, active) {
                this.name = name
                this.tag = tag
                this.imageName = imageName
                this.active = active
                this.clicked = false
            },
            onKeyPress: function (event) {
                switch (event.keyCode) {
                    case 27:
                        this.close()
                        break
                }
            },
        },
        mounted: function () {
            window.addEventListener("keyup", this.onKeyPress)
        },
        destroyed: function () {
            window.removeEventListener("keyup", this.onKeyPress)
        }
    });
</script>

<style scoped src="../../style/boombox.css"></style>