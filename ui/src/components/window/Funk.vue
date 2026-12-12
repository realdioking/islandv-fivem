<template>
    <div class="container">
        <div class="radio_pos radio_grab">
            <div class="radio_bg">
                <div class="d-flex flex-column radio_content">
                    <div class="d-flex radio_title">Kanal: {{ canal != -1 ? canal : "Keine Verbindung" }}</div>
                    <div class="radio_pre_input"><input class="radio_input" id="normal" type="number"
                            v-model="canalInput" name="password123" min="1" max="99999">
                        <div class="d-flex radio_bottom">
                            <button @click="setOffline()" class="radio_btn_off">Off</button>
                            <button @click="changePushToTalk()" v-if="pushToTalk" class="radio_btn_p2t">P2T</button>
                            <button @click="changePushToTalk()" v-if="!pushToTalk" class="radio_btn_p2t">D</button>
                            <button @click="setCanal()" class="radio_btn_on">On</button>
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
        name: "Funk",
        props: {
            data: String
        },
        data() {
            return {
                canal: -1,
                canalInput: 0,
                pushToTalk: true,
            }
        },
        methods: {
            setData: function (data, ptt) {
                this.canal = data
                if (this.canal != -1) {
                    this.canalInput = data
                }
                this.pushToTalk = ptt
            },
            setCanal: function () {
                this.canalInput = parseInt(this.canalInput)
                if (this.canalInput > 99999)
                    this.canalInput = 99999
                if (this.canalInput < 0)
                    this.canalInput = 0
                if (this.canalInput > 0)
                    mp.trigger("funk_setFunkKanal", parseInt(this.canalInput), this.pushToTalk);
            },
            setOffline: function () {
                mp.trigger("funk_setFunkOffline");
            },
            changePushToTalk: function () {
                mp.trigger('funk_changePushToTalk')
                this.pushToTalk = !this.pushToTalk;
            },
        },
        mounted: function () {
            mp.trigger('funk_requestData')
        },
    });
</script>

<style scoped src="../../style/radio.css"></style>
<style scoped src="../../style/theme/gen/radio.css"></style>
<style scoped src="../../style/theme/windows/radio.css"></style>