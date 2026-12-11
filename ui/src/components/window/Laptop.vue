<template>
    <div class="container">
        <div class="lap_pos">
            <div class="lap_laptop"></div>
			<div id="laptop">
                <!--------------------------------------- Homescreen Anfang --------------------------------------->
                <div class="lap_laptop_bg" v-if="window == ''">
                    <div class="lap_laptop_content_home">
                        <div class="d-flex flex-row flex-wrap">
                            <!-- Apps getting loaded -->
                            <div class="lap_laptop_app_spacer d-flex flex-column" v-for="app in apps" v-bind:key="app.id" @click="showApp(app.page)">
                                <button class="lap_laptop_btn_null" @click="showApp(app.page)">
                                    <img class="lap_laptop_icon" @click="showApp(app.page)" :src="path(app.icon)">
                                </button>
                                <div @click="showApp(app.page)" class="lap_laptop_icon_text">{{ app.appName }}</div>
                            </div>
                            <!-- Apps end -->
                        </div>
                    </div>
                </div>
                <div class="lap_laptop_bg" v-if="page">
                    <component :is="window" :data="data" :gifts-data="window === 'GIFTS' ? giftsData : null"></component>
                    <!-- 
                        <component :is="window" :data="data"></component>
                        <iframe class="lap_frame_lspd" v-bind:src="'app/' + page + '/index.html'"></iframe> -->
                </div>
                <!--------------------------------------- Homescreen Ende --------------------------------------->
                <!------------------------------------ FOOTER Bar Anfang ------------------------------------>
                <div class="lap_laptop_bottom_bar">
                    <div class="lap_laptop_bottom_content d-flex">
                        <div class="lap_laptop_bottom_left"><button class="lap_laptop_btn_null" @click="mainPage()"><i @click="mainPage()"
                                    class="fas fa-bars lap_laptop_bottom_icon"></i></button>
                        </div>
                        <div class="lap_laptop_bottom_right d-flex flex-fill">
                            <div class="lap_laptop_bottom_time">{{ time.replace(",","") }}</div>
                        </div>
                    </div>
                </div>
                <!------------------------------------ FOOTER Bar Ende ------------------------------------>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"
    
    //Fenster
    import LSPD from "./laptopApps/LSPD"
    import FIB from "./laptopApps/FIB"
    import LSMC from "./laptopApps/LSMC"
    import LSC from "./laptopApps/LSC"
    import DARKNET from "./laptopApps/DARKNET"
    import DRIVING from "./laptopApps/DRIVING"
    import SUPPORT from "./laptopApps/SUPPORT"
    import COMPANY from "./laptopApps/COMPANY"
    import VEHICLES from "./laptopApps/VEHICLES"
    import GOVERMENT from "./laptopApps/GOVERMENT"
    import SPECIAL from "./laptopApps/SPECIAL"
    import EMAIL from "./laptopApps/EMAIL"
    import GIFTS from "./laptopApps/GIFTS"
    import STREIFEN from "./laptopApps/STREIFEN.vue"

    export default Windows.register({
        name: "Laptop",
        props: {
            data: String
        },
        data() {
            return {
                window: "",
                page: false,
                apps: JSON.parse(this.data),
                giftsData: null,
                /*[
                { id: 1, appName: "LSMC", icon: "lspd.png", page: "LSMC" },
                { id: 2, appName: "LSPD", icon: "lspd.png", page: "LSPD" },
                { id: 3, appName: "FIB", icon: "lspd.png", page: "FIB" },
                { id: 4, appName: "DRIVING", icon: "lspd.png", page: "DRIVING" },
                { id: 5, appName: "GOVERMENT", icon: "lspd.png", page: "GOVERMENT" },
                { id: 6, appName: "ARMY", icon: "lspd.png", page: "ARMY" },
                { id: 7, appName: "SPECIAL", icon: "lspd.png", page: "SPECIAL" },
                { id: 99, appName: "SUPPORT", icon: "lspd.png", page: "SUPPORT" },
                ],*/
                time: "",
            }
        },
        methods: {
            show: function (window, data = null) {
                this.window = window
                this.data = data
            },
            path: function (img) {
                return 'icons/laptop/' + img
            },
            mainPage: function () {
                this.window = ""
                this.page = false
                this.getTime()
            },
            showApp: function (page) {
				this.page = true
				this.window = page
            },
            getTime: function () {
                this.time = new Date().toLocaleString("de-DE")
            },
            setGiftsData: function (json) {
                try {
                    this.giftsData = json ? JSON.parse(json) : null
                } catch (e) {
                    this.giftsData = null
                }
            }
        },
        components: {
            LSPD,
            FIB,
            LSMC,
            LSC,
            DARKNET,
            DRIVING,
            SUPPORT,
            COMPANY,
            VEHICLES,
            GOVERMENT,
            SPECIAL,
            EMAIL,
            GIFTS,
            STREIFEN,
        },
        mounted: function () {
            this.time = new Date().toLocaleString("de-DE")
            this._onGiftsData = (e) => {
                if (e && e.detail) {
                    this.giftsData = e.detail
                }
            }
            window.addEventListener('laptop_gifts_setData', this._onGiftsData)
        },
        beforeDestroy: function () {
            if (this._onGiftsData) {
                window.removeEventListener('laptop_gifts_setData', this._onGiftsData)
            }
        },
        created: function () {
            setInterval(this.getTime, 1000);
        },
    })
</script>

<style scoped src="../../style/laptop.css"></style>
<style scoped src="../../style/scrollbar_laptop.css"></style>