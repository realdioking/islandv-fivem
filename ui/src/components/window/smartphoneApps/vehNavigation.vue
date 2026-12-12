<template>
    <div class="sp_phone_bg_sub">
        <div class="sp_phone_content_head">
            <div class="sp_phone_sub_cat2 flex-fill">Navigation</div>
        </div>

        <div v-dragscroll="true" class="sp_phone_content_sub">
            <div v-for="navi in navigations" :key="navi.name">
                <div class="sp_phone_sub_cat_alphabetic">{{ navi.name }}</div>
                <div v-for="nav in navi.input" :key="nav.name" @click="setWaypoint(nav)" class="d-flex flex-row sp_phone_sub_line_b">
                    <div @click="setWaypoint(nav)" class="sp_phone_sub_line flex-fill">{{nav.name}}</div>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../../windows.js"

    import {
        dragscroll
    } from 'vue-dragscroll'

    export default Windows.register({
        name: 'vehNavigation',
        directives: {
            'dragscroll': dragscroll
        },
        props: {
            data: String
        },
        data() {
            return {
                navigations: [],
            }
        },
        methods: {
            setWaypoint(waypoint) {
                mp.trigger('smartphone_locate', waypoint.x, waypoint.y)
            },
            setNavigationData(data) {
                this.navigations = JSON.parse(JSON.stringify(data))
            },
        },
        mounted: function () {
            mp.trigger('smartphone_requestVehicleNavigation')
            this.navigations = []
        },
    })
</script>

<!-- Add "scoped" attribute to limit CSS to this component only -->

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>