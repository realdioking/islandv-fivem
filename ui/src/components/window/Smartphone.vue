<template>
    <div class="container">

        <div class="sp_pos sp_phone_grab">
            <div @click="mainPage()" class="sp_home_button">
                <img class="sp_home_i" :src="path('home_button.png')">
            </div>

            <div class="sp_phone"></div>

            <!-- Status Bar -->
            <div class="sp_phone_bar glass d-flex">
                <div class="sp_phone_time d-flex">IV {{ time }}</div>

                <div class="sp_phone_status d-flex ml-auto">
                    <!-- Flugmodus -->
                    <template v-if="flightMode">
                        <i class="fas fa-plane sp_phone_status_i2"></i>
                    </template>

                    <!-- Normal -->
                    <template v-else>
                        <i class="fas fa-wifi sp_phone_status_i1"></i>
                        <i class="fas fa-signal sp_phone_status_i2"></i>
                    </template>

                    <i class="fas fa-battery-full sp_phone_status_i3"></i>
                </div>
            </div>

            <div class="sp_phone_bg" v-if="window == 'homescreen'">
                <div class="sp_phone_content">
                    <div class="d-flex flex-row flex-wrap">
                        <div class="d-flex flex-column" v-for="app in mobileApp" :key="app.id">
                            <button class="sp_phone_btn_null_apps" @click="show(app.window)">
                                <img class="sp_phone_icon" :src="path(app.image)">
                            </button>
                            <div class="sp_phone_icon_text">{{ app.name }}</div>
                        </div>
                    </div>
                </div>
            </div>

            <div class="sp_phone_bg" v-if="window != 'homescreen'">
                <component :is="window"></component>
            </div>
        </div>
    </div>
</template>

<script>
import Windows from "../windows.js"

// Apps
import phoneCall from "./smartphoneApps/phoneCall"
import messages from "./smartphoneApps/messages"
import contact from "./smartphoneApps/contact"
import settings from "./smartphoneApps/settings"
import navigation from "./smartphoneApps/navigation"
import service from "./smartphoneApps/service"
import vehNavigation from "./smartphoneApps/vehNavigation"
import lifeinvader from "./smartphoneApps/lifeinvader"
import taxi from "./smartphoneApps/taxi"
import history from "./smartphoneApps/history"
import banking from "./smartphoneApps/banking"
import quiz from "./smartphoneApps/quizDuell"
import snake from "./smartphoneApps/snake"
import profil from "./smartphoneApps/profil"

export default Windows.register({
    name: "Smartphone",
    props: { data: String },
    data() {
        return {
            window: "homescreen",
            flightMode: false, // ← Flugmodus State
            mobileApp: [
                /*{ window: "phoneCall", iconClass: "fas fa-phone", id: 0, name: "Phone", bgColor: "#1abc9c" },
                { window: "messages", iconClass: "fas fa-comment", id: 1, name: "Message", bgColor: "#3498db" },
                { window: "contact", iconClass: "fas fa-address-book", id: 2, name: "Contact", bgColor: "#9b59b6" },
                { window: "history", iconClass: "fas fa-list", id: 9, name: "History", bgColor: "#9b59b6" },
                { window: "banking", iconClass: "fas fa-money-bill", id: 10, name: "Banking", bgColor: "#3498db" },
                { window: "service", iconClass: "fas fa-hospital", id: 5, name: "Service", bgColor: "#f1c40f" },
                { window: "navigation", iconClass: "fas fa-location-arrow", id: 4, name: "Navigation", bgColor: "#e74c3c" },
                { window: "vehNavigation", iconClass: "fas fa-location-arrow", id: 6, name: "Veh-Navi", bgColor: "#2ecc71" },
                { window: "taxi", iconClass: "fas fa-taxi", id: 8, name: "Taxi", bgColor: "#1abc9c" },
                { window: "lifeinvader", iconClass: "fas fa-newspaper", id: 7, name: "Lifeinvader", bgColor: "#34495e" },
                { window: "snake", iconClass: "fas fa-gamepad", id: 12, name: "Snake", bgColor: "#e74c3c" },
                { window: "profil", iconClass: "fas fa-gamepad", id: 13, name: "Profil", bgColor: "#e74c3c" },
                { window: "settings", iconClass: "fas fa-wrench", id: 3, name: "Settings", bgColor: "#e67e22" },*/
            ],
            time: "",
        }
    },
    methods: {
        show(window, data = null) { this.window = window; this.data = data },
        mainPage() { this.window = "homescreen"; this.getTime() },
        setApps(apps) { this.mobileApp = JSON.parse(JSON.stringify(apps)) },
        path(img) { return 'icons/smartphone/' + img },
        getTime() {
            const t = new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
            this.time = t
        },

        // ← Wird vom Client Event aufgerufen, um Flugmodus zu syncen
        setFlightMode(state) {
            this.flightMode = state
        }
    },
    components: {
        phoneCall, messages, contact, settings, navigation, service,
        vehNavigation, lifeinvader, taxi, history, banking, quiz, snake, profil
    },
    mounted() {
        mp.trigger('smartphone_requestApps')
        mp.trigger('smartphone_requestSettings')
        this.getTime()
        setInterval(this.getTime, 1000)
    }
})
</script>

<style scoped src="../../style/smartphone.css"></style>
