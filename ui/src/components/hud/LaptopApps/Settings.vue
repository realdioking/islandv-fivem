<template>
    <div class="settings">
        <div class="settings_top" v-on:mouseup="stopMove()" v-on:mousedown="makeMove()">
            <div class="settings_top_left" v-on:mouseup="stopMove()" v-on:mousedown="makeMove()">
                Einstellungen
            </div>    
            <div class="settings_top_right">
                <div class="settings_top_right_close" v-on:mousedown="close()" v-on:click="close()">
                    <i class="fas fa-times" v-on:mousedown="close()" v-on:click="close()"></i>
                </div>
                <div class="settings_top_right_minimize" v-on:mousedown="minimize()" v-on:click="minimize()">
                    <i class="fas fa-minus" v-on:mousedown="minimize()" v-on:click="minimize()"></i>
                </div>
            </div>
        </div>
        <div class="calculator_screen">
            <div class="calculator_screen_navigation">
                <div class="calculator_screen_navigation_title">
                    System
                </div>
                <div class="calculator_screen_navigation_frame">
                    <div v-on:click="activeTab = 'anzeige'" v-bind:class="{ 'selected': (activeTab == 'anzeige')}" class="calculator_screen_navigation_frame_input"><i class="spacer fas fa-desktop"></i><span class="spacer">Anzeige</span></div>
                    <div v-on:click="activeTab = 'settings'" v-bind:class="{ 'selected': (activeTab == 'settings')}" class="calculator_screen_navigation_frame_input"><i class="spacer fas fa-volume-down"></i><span class="spacer">Audio</span></div>
                </div>
            </div>
            <div class="calculator_screen_frame">
                <div v-if="activeTab == 'anzeige'">
                    <div class="calculator_screen_frame_title">
                        Bildschirm
                    </div>
                    <div class="calculator_screen_frame_content">
                        <img class="calculator_screen_frame_img" v-on:click="selectBG(1)" :src="require('@/assets/hud/Laptop/background_1.jpg')">
                        <img class="calculator_screen_frame_img" v-on:click="selectBG(2)" :src="require('@/assets/hud/Laptop/background_2.jpg')">
                        <img class="calculator_screen_frame_img" v-on:click="selectBG(3)" :src="require('@/assets/hud/Laptop/background_3.jpg')">
                        <img class="calculator_screen_frame_img" v-on:click="selectBG(4)" :src="require('@/assets/hud/Laptop/background_4.jpg')">
                    </div>
                </div>
                <div v-if="activeTab == 'settings'">
                    <div class="calculator_screen_frame_title">
                        Ausgabe
                    </div>
                    <div class="calculator_screen_frame_content">
                        Lautstärke
                        <div class="calculator_screen_frame_content_right">
                            <input type="range" min="0" max="100" v-model="volume" class="calculator_screen_frame_slider">
                            <div>
                                Lautstärke: {{ volume }}
                            </div>
                        </div>
                    </div>
                    <div class="calculator_screen_frame_content">
                        Benachrichtungston
                        <div class="calculator_screen_frame_content_right">
                            <select size="2" class="calculator_screen_frame_select">
                                <option>Ton 1</option>
                                <option>Ton 2</option>
                                <option>Ton 3</option>
                                <option>Ton 4</option>
                                <option>Ton 5</option>
                            </select>
                        </div>
                    </div>
                    <div class="calculator_screen_frame_content_end">
                        &nbsp;
                        <div class="calculator_screen_frame_content_right">
                            <button class="calculator_screen_frame_content_button">Speichern</button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
    import Components from "../../components"
import BusinessControl from "../../window/BusinessControl.vue"

    export default Components.register({
  components: { BusinessControl },
        name: "Settings",
        data() {
            return {
                x: 0,
                y: 0,
                oldX: 0,
                oldY: 0,
                startMove: false,
                moving: false,
                activeTab: "anzeige",
                volume: 0,
            }
        },
        methods: {
            minimize: function(){
                for(var i=0;i<components.Laptop.openApps.length;i++){
                    if(components.Laptop.openApps[i].name == "Settings"){
                        components.Laptop.openApps[i].visible = false
                    }
                }
            },
            close: function() {
                for(var i=0;i<components.Laptop.openApps.length;i++){
                    if(components.Laptop.openApps[i].name == "Settings"){
                        components.Laptop.openApps.splice(i, 1)
                    }
                }
            },
            selectBG: function(bg){
                components.Laptop.laptopData.background = bg
            },
            makeMove: function(){
                var maxZ = 0;
                var isOntop = false;
                for(var i=0;i<components.Laptop.openApps.length;i++){
                    if(components.Laptop.openApps[i].z > maxZ){
                        if(components.Laptop.openApps[i].name == "Settings"){
                            isOntop = true;
                        } else {
                            maxZ  = components.Laptop.openApps[i].z
                            isOntop = false;
                        }
                    }
                }
                if(!isOntop){
                    for(var i=0;i<components.Laptop.openApps.length;i++){
                        if(components.Laptop.openApps[i].name == "Settings"){
                            components.Laptop.openApps[i].z = maxZ+1
                        }
                    }
                }

                this.startMove = true;
                this.moving = true;
                window.addEventListener("mousemove", this.mouseMove)
            },
            stopMove: function(){
                this.moving = false;
                window.removeEventListener("mousemove", this.mouseMove)
                for(var i=0;i<components.Laptop.openApps.length;i++){
                    if(components.Laptop.openApps[i].name == "Settings"){
                        this.x = components.Laptop.openApps[i].x
                        this.y = components.Laptop.openApps[i].y
                    }
                }
            },
            mouseMove(event) {
                if(this.startMove)
                {
                    this.startMove = false
                    this.x = event.pageX
                    this.y = event.pageY
                    for(var i=0;i<components.Laptop.openApps.length;i++){
                        if(components.Laptop.openApps[i].name == "Settings"){
                            this.oldX = components.Laptop.openApps[i].x
                            this.oldY = components.Laptop.openApps[i].y
                        }
                    }
                }
                var newX = event.pageX-this.x;
                var newY = event.pageY-this.y;
                if(newX > -100 && newX < 1330){
                    for(var i=0;i<components.Laptop.openApps.length;i++){
                        if(components.Laptop.openApps[i].name == "Settings"){
                            components.Laptop.openApps[i].x = newX+this.oldX
                            components.Laptop.openApps[i].y = newY+this.oldY
                        }
                    }
                } else {
                    if(newY > -50 && newX < 400){
                        for(var i=0;i<components.Laptop.openApps.length;i++){
                            if(components.Laptop.openApps[i].name == "Settings"){
                                components.Laptop.openApps[i].x = newX+this.oldX
                                components.Laptop.openApps[i].y = newY+this.oldY
                            }
                        }
                    }
                }
            },
            mouseup: function(){
                if(this.moving){
                    this.moving = false
                    this.stopMove()
                }
            },
        },
        mounted: function () {
            window.addEventListener("mouseup", this.mouseup)
        },
    })
</script>

<style scoped src="../../../style/LaptopApps/settings.css"></style>