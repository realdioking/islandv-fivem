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
                if (!this.hasOptions()) return
                if (this.selected == 0){
                    this.selected = this.native.options.length - 1
                    this.selectedID = this.native.options[this.selected].id
                }
                else{
                    this.selected--
                    this.selectedID = this.native.options[this.selected].id
                }
                this.scrollToSelected()
            },
            down: function () {
                if (!this.hasOptions()) return
                if (this.selected == this.native.options.length - 1){
                    this.selected = 0
                    this.selectedID = this.native.options[this.selected].id
                }
                else{
                    this.selected++
                    this.selectedID = this.native.options[this.selected].id
                }
                this.scrollToSelected()
            },
            hasOptions: function () {
                return !!(this.native && Array.isArray(this.native.options) && this.native.options.length > 0)
            },
            /** Port-Ergänzung 13.12.2026: lange Listen scrollen mit der Auswahl mit (Tastatur und Client-Steuerung) */
            scrollToSelected: function () {
                this.$nextTick(() => {
                    const el = this.$el && this.$el.querySelector && this.$el.querySelector(".native_selected")
                    if (el && el.scrollIntoView) el.scrollIntoView({ block: "nearest" })
                })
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
                if (!this.hasOptions()) return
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
                }
            },
            /**
             * Port-Ergänzung 13.12.2026: Pfeiltasten bei NUI-Fokus (Fenster mit Mauszeiger) auf keydown statt keyup, damit
             * Halten wiederholt. Ohne Mauszeiger kommt die Tastatur im Spiel an – dann steuert der Client (modules/nativeui.ts).
             */
            onKeyDown: function (event) {
                if (event.keyCode == 38) {
                    event.preventDefault()
                    this.up()
                } else if (event.keyCode == 40) {
                    event.preventDefault()
                    this.down()
                }
            }
        },
        mounted: function () {
            window.addEventListener("keyup", this.onKeyPress)
            window.addEventListener("keydown", this.onKeyDown)
        },
        destroyed: function () {
            window.removeEventListener("keyup", this.onKeyPress)
            window.removeEventListener("keydown", this.onKeyDown)
        }
    })
</script>

<style scoped src="../../style/nativeUI.css"></style>
<style scoped src="../../style/theme/gen/nativeUI.css"></style>
<style scoped>
    /* Port-Ergänzung 13.12.2026: lange Menüs (z. B. /buildlist, Türprotokoll) bleiben auf dem Bildschirm und scrollen */
    .native_content {
        max-height: 70vh;
        overflow-y: auto;
        overflow-x: hidden;
    }
</style>