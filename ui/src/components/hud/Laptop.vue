<template>
<!-- Ladescreen beim Start vom Notebook: https://fontawesome.com/how-to-use/on-the-web/styling/animating-icons -->
    <div class="container" v-if="visible">
        <div class="laptop_position">
			<div class="laptop">
                <div v-if="loadingSystem" class="laptop_loading">
                    <i class="laptop_loading_circle fas fa-spinner fa-spin"></i>
                </div>
                <div v-else v-bind:class="{ 'laptop_background_1': (laptopData.background == 1), 'laptop_background_2': (laptopData.background == 2), 'laptop_background_3': (laptopData.background == 3), 'laptop_background_4': (laptopData.background == 4)}"class="laptop_screen">
                    <div v-for="app in openApps" :key="app.name">
                        <component v-if="app.visible" v-bind:style="{ top: app.y + 'px', left: app.x + 'px', 'z-index': (app.z+100) }" :is="app.name" :data="app.data"></component>
                    </div>
                    <div v-for="(app, index) in laptopData.apps" :key="app.name">
                        <div v-if="index < 7">
                            <div class="laptop_screen_apps" v-on:click="openApp(app.appName)">
                                <div class="laptop_screen_apps_icon" v-on:click="openApp(app.appName)">
                                    <img width="20" height="20" v-on:click="openApp(app.name)" :src="path(app.img)">
                                </div>
                                <div class="laptop_screen_apps_title" v-on:click="openApp(app.appName)">
                                    {{ app.name }}
                                </div>
                            </div>
                        </div>
                    </div>
                    <div class="laptop_screen_app_list">
                        <div v-for="(app, index) in laptopData.apps" :key="app.name">
                            <div v-if="index >= 7 && index <= 13">
                                <div class="laptop_screen_apps" v-on:click="openApp(app.appName)">
                                    <div class="laptop_screen_apps_icon" v-on:click="openApp(app.appName)">
                                        <i class="fab fa-windows" v-on:click="openApp(app.appName)"></i>
                                    </div>
                                    <div class="laptop_screen_apps_title" v-on:click="openApp(app.appName)">
                                        {{ app.name }}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div class="laptop_screen_app_list_second">
                        <div v-for="(app, index) in laptopData.apps" :key="app.name">
                            <div v-if="index >= 14 && index <= 20">
                                <div class="laptop_screen_apps" v-on:click="openApp(app.appName)">
                                    <div class="laptop_screen_apps_icon" v-on:click="openApp(app.appName)">
                                        <i class="fab fa-windows" v-on:click="openApp(app.appName)"></i>
                                    </div>
                                    <div class="laptop_screen_apps_title" v-on:click="openApp(app.appName)">
                                        {{ app.name }}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div v-if="windowsMenu" class="laptop_bottom_menu">
                        <div class="laptop_bottom_menu_title">Anwendungen</div>
                        <button v-for="app in laptopData.hiddenapps" :key="app.name" class="laptop_bottom_menu_list" type="button" v-on:click="openApp(app.appName)"><img width="32" height="32" :src="path(app.img)">{{app.name}}</button>
                    </div>
                    <div class="laptop_bottom_bar">
                        <div class="laptop_bottom_bar_right">
                            <div class="laptop_bottom_bar_minimize">
                                <button class="laptop_bottom_bar_minimize_button" v-on:click="minimizeAll()" type="button"></button>
                            </div>
                            <div class="laptop_bottom_bar_clock">
                                <div class="laptop_bottom_bar_time">
                                    {{ time.replace(",","") }}
                                </div>
                                <div class="laptop_bottom_bar_date">
                                    {{ date.replace("/",".").substring(0, date.length - 1) }}
                                </div>
                            </div>
                        </div>
                        <div class="laptop_bottom_bar_left">
                            <div class="laptop_bottom_bar_windows">
                                <button v-on:click="windowsMenu = !windowsMenu" type="button" class="laptop_bottom_bar_windows_button"><i class="fab fa-windows"></i></button>
                            </div>
                            <div class="laptop_bottom_bar_windows_apps">
                                <button v-for="app in openApps" :key="app.name" type="button" class="laptop_bottom_bar_windows_apps_button" v-on:click="openApp(app.name)"><img v-on:click="openApp(app.name)" width="32" height="32" :src="path(app.img)"></button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
    
</template>

<script>
    import Components from "../components"

    import Browser from "./LaptopApps/Browser"
    import Calculator from "./LaptopApps/Calculator"
    import Lifeinvader from "./LaptopApps/Lifeinvader"
    import Settings from "./LaptopApps/Settings"
    import VehicleLocation from "./LaptopApps/VehicleLocation"

    export default Components.register({
        name: "Laptop",
        components: {
            Browser,
            Calculator,
            Settings,
            VehicleLocation,
            Lifeinvader,
        },
        props: {
            data: String
        },
        data() {
            return {
                visible: true,
                openApps: [
                ],
                laptopData: {
                    apps: [ 
                        /* */
                        { name: "LSPD", img: "", appName: "", x: 0, y: 0 },
                        { name: "Velo", img: "velo.png", appName: "VehicleLocation", x: 0, y: 0 }, //Fahrzeug Ortung
                        { name: "Lifeinvader", img: "", appName: "Lifeinvader", x: 0, y: 0 },
                        { name: "Akto", img: "", appName: "Akto", x: 0, y: 0 }, //Aktien App
                    ],
                    hiddenapps: [ 
                        /* */
                        { name: "Browser", img: "browser.png", appName: "Browser", x: 0, y: 0 },
                        { name: "Einstellungen", img: "settings.png", appName: "Settings", x: 100, y: 100 },
                        { name: "Rechner", img: "calculator.png", appName: "Calculator", x: 100, y: 100 },
                    ],
                    background: 1,
                    volume: 100,
                },
                time: "",
                date: "",
                windowsMenu: false,
                minimizedAll: false,
                loadingSystem: true,
            }
        },
        methods: {
            close: function () {
            },
            path: function (img) {
                return '/icons/laptop/apps/' + img
            },
            openApp: function(appName){
                this.windowsMenu = false
                this.minimizedAll = false
                for (var i = this.openApps.length - 1; i >= 0; i--) {
                    if (this.openApps[i].name === appName) {
                        this.openApps[i].visible = true

                        var maxZ = 0;
                        var isOntop = false;
                        for(var i=0;i<this.openApps.length;i++){
                            if(this.openApps[i].z > maxZ){
                                if(this.openApps[i].name == appName){
                                    isOntop = true;
                                } else {
                                    maxZ  = this.openApps[i].z
                                    isOntop = false;
                                }
                            }
                        }
                        if(!isOntop){
                            for(var i=0;i<this.openApps.length;i++){
                                if(this.openApps[i].name == appName){
                                    this.openApps[i].z = maxZ+1
                                }
                            }
                        }
                        return
                    }
                }
                for (var i = this.laptopData.apps.length - 1; i >= 0; i--) {
                    if (this.laptopData.apps[i].appName == appName) {
                        this.openApps.push({ name: appName, appName: this.laptopData.apps[i].name, x: this.laptopData.apps[i].x, y: this.laptopData.apps[i].y, z: (this.openApps.length+1), img: this.laptopData.apps[i].img, visible: true});
                        return
                    }
                }
                for (var i = this.laptopData.hiddenapps.length - 1; i >= 0; i--) {
                    if (this.laptopData.hiddenapps[i].appName == appName) {
                        this.openApps.push({ name: appName, appName: this.laptopData.hiddenapps[i].name, x: this.laptopData.hiddenapps[i].x, y: this.laptopData.hiddenapps[i].y, z: (this.openApps.length+1), img: this.laptopData.hiddenapps[i].img, visible: true});
                        return
                    }
                }
            },
            minimizeAll: function(){
                this.windowsMenu = false
                for (var i = this.openApps.length - 1; i >= 0; i--) {
                    this.openApps[i].visible = this.minimizedAll
                }
                
                this.minimizedAll = !this.minimizedAll
            },
            getTime: function () {
                this.time = new Date().toLocaleString("de-DE").split(" ")[1]
                this.date = new Date().toLocaleString("de-DE").split(" ")[0]
            },
            showMainscreen: function () {
                this.loadingSystem = false
            }
        },
        mounted: function () {
            this.getTime()
        },
        created: function () {
            setInterval(this.getTime, 1000);
            setInterval(this.showMainscreen, 6500);
        },
    });
</script>

<style scoped src="../../style/hud/laptop.css"></style>