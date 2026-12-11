<template>
    <div class="container">

        <div class="anim_bg anim_pos">
            <div class="d-flex core_btn_close_bg">
                <button @click="close()" class="core_btn_close"><i @click="close()"
                        class="fas fa-times core_btn_icon_close"></i></button>
            </div>
            <div class="col-md-12 d-flex flex-column">

                <div class="row text-center">
                    <div class="anim_top">
                        <div class="anim_title text-center"><span class="anim_title_line">Animation</span></div>
                    </div>
                </div>
            </div>

            <div class="anim_content">
                <div class="d-flex anim_nav">
                    <button class="d-flex anim_nav_item" @click="showWindow('anim')">Animationen</button>
                    <button class="d-flex anim_nav_item" @click="showWindow('fastkey')">Slot Belegung</button>
                    <button class="d-flex anim_nav_item" @click="showWindow('walkstyle')">Gehstile</button>
                </div>
                <div class="anim_content_sub_fk" v-if="window == 'fastkey'">

                    <div class="col-md-12 d-flex flex-column">
                        <!-- NUMPAD Anfang -->
                        <div class="d-flex anim_sub_line" v-for="anim in keybinds" :key="anim.id">
                            <div class="d-flex col-md-3">
                                <div class="d-flex anim_sub_line_left">Slot {{ anim.keybind }}</div>
                            </div>

                            <div class="d-flex col-md-6 anim_sub_line_center">
                                {{ anim.displayName }}
                            </div>

                            <div class="d-flex col-md-3" v-if="setKey == true">
                                <div class="anim_sub_line_right"><button @click="bindKey(anim.keybind)"
                                        class="anim_btn_green"><i class="fas fa-share anim_btn_icon"></i></button>
                                </div>
                            </div>
                        </div>

                        <!-- NUMPAD Ende -->

                    </div>
                </div>
                <div class="anim_content_sub" v-if="window == 'anim'">
                    <div class="row">
                        <div class="col-md-12 d-flex flex-column text-center">

                            <input type="text" placeholder="Filter" v-model="searchString" v-on:keyup.enter="search()"
                                class="anim_input">

                            <table class="table table-bordered table-hover table-condensed table-striped vue-table">
                                <thead>
                                    <tr>
                                        <th class="icon arrow">
                                            Animation
                                        </th>
                                        <th class="icon arrow active asc">
                                            Kategorie
                                        </th>
                                        <th class="icon arrow">
                                            Abspielen
                                        </th>
                                        <th class="icon arrow">
                                            Zuweisen
                                        </th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <tr v-for="anim in animationList" :key="anim.id">
                                        <td>{{ anim.displayName }}</td>
                                        <td>{{ anim.typeName }}</td>
                                        <td><button @click="playAnim(anim)" class="anim_btn_green"><i
                                                    @click="playAnim(anim)"
                                                    class="fas fa-play anim_btn_icon"></i></button></td>
                                        <td><button @click="showKey(anim)" class="anim_btn_green"><i
                                                    @click="showKey(anim)"
                                                    class="fas fa-share anim_btn_icon"></i></button></td>
                                    </tr>
                                </tbody>
                            </table>
                            <div class="anim_pagination">
                                <button v-if="page == 0" @click="showAnimPage(0)"
                                    class="anim_pagination_btn active">1</button>
                                <button v-if="page != 0" @click="showAnimPage(0)" class="anim_pagination_btn">1</button>
                                <button v-if="page == 1" @click="showAnimPage(1)"
                                    class="anim_pagination_btn active">2</button>
                                <button v-if="page != 1" @click="showAnimPage(1)" class="anim_pagination_btn">2</button>
                                <button v-if="page == 2" @click="showAnimPage(2)"
                                    class="anim_pagination_btn active">3</button>
                                <button v-if="page != 2" @click="showAnimPage(2)" class="anim_pagination_btn">3</button>
                                <button v-if="page == 3" @click="showAnimPage(3)"
                                    class="anim_pagination_btn active">4</button>
                                <button v-if="page != 3" @click="showAnimPage(3)" class="anim_pagination_btn">4</button>
                                <button v-if="page == 4" @click="showAnimPage(4)"
                                    class="anim_pagination_btn active">5</button>
                                <button v-if="page != 4" @click="showAnimPage(4)" class="anim_pagination_btn">5</button>
                                <button v-if="page == 5" @click="showAnimPage(5)"
                                    class="anim_pagination_btn active">6</button>
                                <button v-if="page != 5" @click="showAnimPage(5)" class="anim_pagination_btn">6</button>
                                <button v-if="page == 6" @click="showAnimPage(6)"
                                    class="anim_pagination_btn active">7</button>
                                <button v-if="page != 6" @click="showAnimPage(6)" class="anim_pagination_btn">7</button>
                                <button v-if="page == 7" @click="showAnimPage(7)"
                                    class="anim_pagination_btn active">8</button>
                                <button v-if="page != 7" @click="showAnimPage(7)" class="anim_pagination_btn">8</button>
                                <button v-if="page == 8" @click="showAnimPage(8)"
                                    class="anim_pagination_btn active">9</button>
                                <button v-if="page != 8" @click="showAnimPage(8)" class="anim_pagination_btn">9</button>
                                <button v-if="page == 9" @click="showAnimPage(9)" class="anim_pagination_btn active">10</button>
                                <button v-if="page != 9" @click="showAnimPage(9)" class="anim_pagination_btn">10</button>
                                <button v-if="page == 10" @click="showAnimPage(10)" class="anim_pagination_btn active">11</button>
                                <button v-if="page != 10" @click="showAnimPage(10)" class="anim_pagination_btn">11</button>
                                <button v-if="page == 11" @click="showAnimPage(11)" class="anim_pagination_btn active">12</button>
                                <button v-if="page != 11" @click="showAnimPage(11)" class="anim_pagination_btn">12</button>
                                <button v-if="page == 12" @click="showAnimPage(12)" class="anim_pagination_btn active">13</button>
                                <button v-if="page != 12" @click="showAnimPage(12)" class="anim_pagination_btn">13</button>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="anim_content_sub" v-if="window == 'walkstyle'">
                    <div class="row">
                        <div class="col-md-12 d-flex flex-column text-center">

                            <table class="table table-bordered table-hover table-condensed table-striped vue-table">
                                <thead>
                                    <tr>
                                        <th class="icon arrow">
                                            Animation
                                        </th>
                                        <th class="icon arrow active asc">
                                            Kategorie
                                        </th>
                                        <th class="icon arrow">
                                            Abspielen
                                        </th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <tr v-for="anim in walkingList" :key="anim.id">
                                        <td>{{ anim.displayName }}</td>
                                        <td>Gehstil</td>
                                        <td><button @click="playAnimclipset(anim)" class="anim_btn_green"><i
                                                    @click="playAnimclipset(anim)"
                                                    class="fas fa-walking anim_btn_icon"></i></button></td>
                                    </tr>
                                </tbody>
                            </table>
                            <div class="anim_pagination">
                                <button v-if="page == 0" @click="showWalkingPage(0)"
                                    class="anim_pagination_btn active">1</button>
                                <button v-if="page != 0" @click="showWalkingPage(0)"
                                    class="anim_pagination_btn">1</button>
                                <button v-if="page == 1" @click="showWalkingPage(1)"
                                    class="anim_pagination_btn active">2</button>
                                <button v-if="page != 1" @click="showWalkingPage(1)"
                                    class="anim_pagination_btn">2</button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "Animation",
        props: {
            data: String
        },
        data() {
            return {
                animations: [{
                    displayName: "Luftgitarre",
                    typeName: "Geste"
                }, ],
                animationList: [{
                    displayName: "Luftgitarre",
                    typeName: "Geste"
                }, ],
                animationSearch: [],
                walking: [{
                    displayName: "Luftgitarre",
                    typeName: "Geste"
                }, ],
                walkingList: [{
                    displayName: "Luftgitarre",
                    typeName: "Geste"
                }, ],
                keybinds: [{
                    keybind: "1",
                    displayName: "Luftgitarre"
                }],
                window: "anim",
                page: 0,
                setKey: true,
                bindKeyData: null,
                searchString: "",
            }
        },
        methods: {
            close: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            setAnimationList: function (data, data2, data3) {
                this.animations = JSON.parse(JSON.stringify(data))
                this.keybinds = JSON.parse(JSON.stringify(data2))
                this.walking = JSON.parse(JSON.stringify(data3))

                this.showAnimPage(0)
                this.showWalkingPage(0)
            },
            showAnimPage: function (pageValue) {
                this.page = pageValue
                this.animationList = []
                if (this.searchString.length != 0) {
                    for (var i = this.page * 20; i < (this.page + 1) * 20 - 1; i++) {
                        if (i < this.animationSearch.length)
                            this.animationList.push(this.animationSearch[i])
                    }
                } else {
                    for (var ii = this.page * 20; ii < (this.page + 1) * 20; ii++) {
                        if (ii <= this.animations.length - 1)
                            this.animationList.push(this.animations[ii])
                    }
                }
            },
            showWalkingPage: function (pageValue) {
                this.page = pageValue
                this.walkingList = []

                for (var ii = this.page * 20; ii < (this.page + 1) * 20; ii++) {
                    if (ii <= this.walking.length - 1)
                        this.walkingList.push(this.walking[ii])
                }
            },
            search: function () {
                this.animationSearch = []
                if (this.searchString.length >= 1) {
                    var search = this.searchString.toLowerCase()
                    for (var i = 0; i < this.animations.length; i++) {
                        if (this.animations[i].displayName.toLowerCase().slice(0, search.length) ==
                            search) {
                            this.animationSearch.push(this.animations[i]);
                        }
                    }
                }
                this.showAnimPage(0)
            },
            playAnim: function (data) {
                mp.trigger('animation_playAnim', data.animDict, data.animName, data.animFlag)
            },
            showKey: function (data) {
                this.bindKeyData = data
                this.window = "fastkey"
                this.setKey = true
            },
            bindKey: function (numKey) {
                mp.trigger("animation_bindkey", numKey, this.bindKeyData.id)
                this.bindKeyData = null
                this.setKey = false
                this.close()
            },
            showWindow: function (window) {
                if (window == "fastkey" && this.window != window) {
                    this.setKey = false
                }
                this.window = window
            },
            playAnimclipset: function (val) {
                if (val.movementClipset == "remove") {
                    mp.trigger("player_animclip_set", "none")
                    mp.trigger("player_animclip_remove")
                } else {
                    mp.trigger("player_animclip_set", val.movementClipset)
                }
            }
        },
        mounted: function () {
            this.animationList = []
            this.animations = []
            this.keybinds = []
            mp.trigger('animation_request')
        },
    })
</script>

<style scoped src="../../style/animations.css"></style>