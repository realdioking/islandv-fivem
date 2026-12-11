<template>
    <div id="nativeUI">
        <div class="container">
            <div class="native_bg">
                <div class="col-md-12 d-flex flex-column">
                    <div class="row text-center">
                        <div class="native_top">
                            <div class="native_title text-center"><span
                                    class="native_title_line">{{ native.windowTitle }}</span></div>
                        </div>
                    </div>
                </div>
                <div class="native_content">
                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <!-- Anfang -->
                            <div class="d-flex p-0" v-for="option in native.options" :key="option.id">
                                <div class="col-md-12 p-0" @click="clickCommand(option.function)">
                                    <span class="native_label">
                                        <div class="native_icon_pos"></div>
                                        <a class="native_row text-decoration-none native_selected"
                                            v-if="selectedID == option.id">{{ option.title }}</a>
                                        <a class="native_row text-decoration-none" v-else>{{ option.title }}</a>
                                    </span>
                                </div>
                            </div>
                            <!-- Ende -->
                        </div>
                    </div>
                </div>
                <div class="native_footer">
                    <div class="col-md-12 text-center">
                        {{ native.options[selected].description }}
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "NativeUI",
        props: {
            data: String
        },
        data() {
            return {
                native: JSON.parse(this.data),
                /*native: {
                    windowTitle: "Test",
                    options:[
                    //{title: "test", description: "test", id: 1, function: "test"}
                    ] 
			    }, */
                selected: 0,
                selectedID: 0,
            }
        },
        methods: {
            setData: function (data) {
                this.native = JSON.parse(data)
                this.selected = 0
                this.selectedID = 0
            },
            updateData: function (data) {
                this.selected = 0
                this.selectedID = 0
                this.native = []
                this.native = JSON.parse(JSON.stringify(data))
            },
            up: function () {
                if (this.selected == 0){
                    this.selected = this.native.options.length - 1
                    this.selectedID = this.native.options[this.selected].id
                }
                else{
                    this.selected--
                    this.selectedID = this.native.options[this.selected].id
                }
            },
            down: function () {
                if (this.selected == this.native.options.length - 1){
                    this.selected = 0
                    this.selectedID = this.native.options[this.selected].id
                }
                else{
                    this.selected++
                    this.selectedID = this.native.options[this.selected].id
                }
            },
            clickCommand: function (name) {
                if (typeof mp !== 'undefined' && mp.trigger) mp.trigger('nativeUI_debug_click', 'click', name || '');
                if (name != "nativeUI_close") {
                    mp.trigger('nativeUI_command', name)
                } else {
                    this.close()
                }
            },
            sendCommand: function () {
                var fn = this.native.options[this.selected].function;
                if (typeof mp !== 'undefined' && mp.trigger) mp.trigger('nativeUI_debug_click', 'enter', fn || '');
                if (fn != "nativeUI_close") {
                    if(this.native.windowTitle == "Verwahrstelle" || this.native.windowTitle == "Business"){
                        mp.trigger('nativeUI_command_extra', fn,  this.native.options[this.selected].id)
                    }  else {
                        mp.trigger('nativeUI_command', fn)
                    }
                } else {
                    this.close()
                }
            },
            close: function () {
                mp.trigger("player_freeze", false);
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            onKeyPress: function (event) {
                switch (event.keyCode) {
                    case 13: // Enter
                        this.sendCommand()
                        break
                    case 27:
                        this.close()
                        break
                    case 8:
                        this.close()
                        break
                    case 38:
                        this.up()
                        break
                    case 40:
                        this.down()
                        break
                }
            }
        },
        mounted: function () {
            window.addEventListener("keyup", this.onKeyPress)
        },
        destroyed: function () {
            window.removeEventListener("keyup", this.onKeyPress)
        }
    })
</script>

<style scoped src="../../style/nativeUI.css"></style>