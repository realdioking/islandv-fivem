<template>
    <div class="container">
        <div class="box-pos">
            <div class="box-outside">
                <div class="box">
                    {{informationData[part].texts[currentText]}}
                </div>
                <div class="arrow_down" v-on:click="next()">
                    &#9660;
                </div>
                <div class="arrow_up" v-on:click="previous()">
                    &#9660;
                </div>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "InformationText",
        props: {
            data: String
        },
        data() {
            return {
                informationData: JSON.parse(this.data),
                /*informationData: [
                    { 
                        texts: [
                            "Hallo Zachary Clark! Herzlich willkommen in unserer Stadt.",
                            "Damit du schneller zurecht findest, zeigen wir dir einige sehenswürdigkeiten in der Stadt.",
                            "Danach bringen wir dich zum Flughafen. Von dort aus kannst du dann dein neues Leben in der Stadt beginnen.",
                        ],
                        x: 5,
                        y: 5,
                        z: 5,
                        xx: 5,
                        yy: 5,
                        zz: 5,
                    },
                    { 
                        texts: [
                            "Hallo Toni Stinkbär! Herzlich willkommen in unserer Stadt.",
                            "Damit du schneller zurecht findest, zeigen wir dir einige sehenswürdigkeiten in der Stadt.",
                            "Danach bringen wir dich zum Flughafen. Von dort aus kannst du dann dein neues Leben in der Stadt beginnen.",
                        ], 
                        x: 5,
                        y: 5,
                        z: 5,
                        xx: 5,
                        yy: 5,
                        zz: 5,
                    },
                ],*/
                currentText: 0,
                part: 0,
            }
        },
        methods: {
            close: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            setData: function (data) {
                this.informationData = JSON.parse(data)
            },
            next: function () {
                if (this.informationData[this.part].texts.length - 1 > this.currentText) {
                    this.currentText++;
                } else {
                    if (this.informationData.length - 1 > this.part) {
                        this.part++;
                        this.currentText = 0;
                        mp.trigger("cam_setpos", this.informationData[this.part].x, this.informationData[
                            this.part].y, this.informationData[this.part].z, this.informationData[
                            this.part].xx, this.informationData[this.part].yy, this.informationData[
                            this.part].zz)
                    } else {
                        mp.trigger("complete_intro")
                        this.close()
                    }
                }
            },
            previous: function () {
                if (0 < this.currentText) {
                    this.currentText--;
                } else {
                    if (0 < this.part) {
                        this.part--;
                        this.currentText = this.informationData[this.part].texts.length - 1;
                        mp.trigger("cam_setpos", this.informationData[this.part].x, this.informationData[
                            this.part].y, this.informationData[this.part].z, this.informationData[
                            this.part].xx, this.informationData[this.part].yy, this.informationData[
                            this.part].zz)
                    }
                }
            }
        },
        mounted: function () {
            mp.trigger("mouse_set", true)
        }
    })
</script>

<style scoped src="../../style/informationtext.css"></style>
<!-- 
components.Hud.show('InformationText');
components.Paintball.setData('{"member":[{"place":3,"name":"Toni Marino","kills":3},{"place":1,"name":"Zachary Clark","kills":5},{"place":2,"name":"Hikaru Hazama","kills":4},{"place":5,"name":"Pac White","kills":0},{"place":4,"name":"John Hunter","kills":1}],"ownKills":2,"time":10}');
-->