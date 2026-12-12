<template>
    <div class="container">

        <div class="sp_phone_grab" v-bind:class="{ sp_pos_active: fullscreen, sp_pos_inactive: !fullscreen }">
            <div @click="mainPage()" class="sp_home_button">
                <a @click="mainPage()"><img class="sp_home_i" :src="path('home_button.png')"></a>
            </div>

            <div class="sp_phone"></div>

            <div class="sp_phone_bar glass d-flex">

                <div class="sp_phone_time d-flex">IV</div>
                <div class="sp_phone_status d-flex ml-auto">
                    <i class="fas fa-signal sp_phone_status_i1"></i>
                    <i class="fas fa-battery-full sp_phone_status_i2"></i>
                </div>

            </div>
            <div class="sp_phone_bg" v-if="window == 'homescreen'">
                <div class="sp_phone_content">
                    <div class="d-flex sp_phone_largetime">
	                {{ time }}
	                </div>   
                    <div class="d-flex flex-row flex-wrap">
                        <div class="d-flex flex-column" v-for="app in mobileApp" v-bind:key="app.id">
                            <button class="sp_phone_btn_null_apps" @click="show(app.window)"><img @click="show(app.window)" class="sp_phone_icon"
                                    :src="path(app.image)"></button>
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
    import Components from "../components"

    export default Components.register({
        name: "Smartphone",
        props: {
        },
        data() {
            return {
                mobileApp: [
                    { window: "messages", image: "x", id: 0, name: "Message"},
                    { window: "contact", image: "x", id: 0, name: "contact"},
                    { window: "phoneCall", image: "x", id: 0, name: "phoneCall"},
                    { window: "service", image: "x", id: 0, name: "service"},
                    { window: "navigation", image: "x", id: 0, name: "navigation"},
                    { window: "settings", image: "x", id: 0, name: "settings"},
                    { window: "vehNavigation", image: "x", id: 0, name: "Fahrzeug Orten"}, 
                    { window: "taxi", image: "x", id: 0, name: "Taxi"},
                    { window: "profil", image: "x", id: 0, name: "Profil"},
                ], 
                fullscreen: true,
            }
        },
        methods: {
            close: function () {
                mp.trigger("mouse_set", false)
            },
            path: function(img){
                return 'icons/smartphone/' + img
            },
        },
    });
</script>

<style scoped src="../../style/smartphone.css"></style>
<style scoped src="../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../style/theme/windows/smartphone.css"></style>