<template>
    <div class="sp_phone_bg_sub">

        <!-- Kopfzeile -->
        <div class="sp_phone_content_head">
            <div class="sp_phone_sub_cat2 flex-fill">Einstellungen</div>
        </div>

        <!-- Content scrollbar -->
        <div v-dragscroll="true" class="sp_phone_content_sub">

            <!-- Flugmodus -->
            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Flugmodus</div>
                <div class="sp_phone_sub_line_ar">
                    <label class="sp_switch">
                        <input type="checkbox" v-on:change="changeSettings()" v-model="check">
                        <span class="sp_slider round"></span>
                    </label>
                </div>
            </div>  

            <!-- Hintergrundbild / Wallpaper -->
            <div class="d-flex flex-column sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill mb-1">Hintergrundbild</div>
                <div class="sp_phone_wallpapers">
                    <div 
                        v-for="(file, index) in wallpapers" 
                        :key="index" 
                        class="wallpaper-preview" 
                        :style="{ backgroundImage: 'url(../../assets/window/Smartphone/bg/' + file + ')' }"
                        @click="changeWallpaper(index)"
                        :class="{ selected: wallpaperId === index }"
                    ></div>
                </div>
            </div>

        </div>
    </div>
</template>

<script>
import Windows from "../../windows.js"
import { dragscroll } from 'vue-dragscroll'

export default Windows.register({
    name: 'settings',
    directives: { 'dragscroll': dragscroll },
    props: { data: String },
    data() {
        return {
            check: false,
            phonenumber: 0,
            wallpaperId: 0, // Standard = bg1
            wallpapers: ['bg1.jpg','bg2.jpg','bg3.jpg','bg4.jpg','bg5.jpg'], // Bilder im Ordner
        }
    },
    methods: {
        changeSettings() {
            mp.trigger('smartphone_changeFlightMode', this.check)
            mp.trigger('smartphone_requestApps')
        },
        changeWallpaper(id) {
            this.wallpaperId = id
            mp.trigger('smartphone_changeWallpaper', id) // int
        },
        setSettings(flightMode, wallpaperId) {
            this.check = flightMode
            this.wallpaperId = wallpaperId
        },
    },
    mounted() {
        mp.trigger('smartphone_requestSettings')
    },
})
</script>

<style scoped src="../../../style/smartphone.css"></style>

<style scoped>
.sp_phone_wallpapers {
    display: flex;
    gap: 5px;
    flex-wrap: wrap;
    padding-top: 5px;
}
.wallpaper-preview {
    width: 47px;
    height: 80px;
    background-size: cover;
    background-position: center;
    cursor: pointer;
    border: 2px solid transparent;
    border-radius: 5px;
}
.wallpaper-preview.selected {
    border-color: #00f; /* markiert das aktuell ausgewählte Wallpaper */
}
</style>
