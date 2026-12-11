<template>
    <div class="container">
        <div id="VehicleSeat">
            <div class="car" v-if="vehType == 0">
                <div @click="eject(1)" id="seat1" class="seat seat0"></div>
                <div @click="eject(2)" id="seat1" class="seat seat1"></div>
                <div @click="eject(3)" id="seat1" class="seat seat2"></div>
                <div @click="close()" id="seatclose" class="back"><span @click="close()">Schließen</span></div>
            </div>
            <div class="ov" v-if="vehType == 1">
                <div @click="eject(1)" id="seat1" class="seat seat0"></div>
                <div @click="eject(2)" id="seat1" class="seat seat1"></div>
                <div @click="eject(3)" id="seat1" class="seat seat2"></div>
                <div @click="eject(4)" id="seat1" class="seat seat3"></div>
                <div @click="eject(5)" id="seat1" class="seat seat4"></div>
                <div @click="close()" id="seatclose" class="back"><span>Schließen</span></div>
            </div>
            <div class="bus" v-if="vehType == 2">
                <div @click="eject(1)" id="seat1" class="seat seat0"></div>
                <div @click="eject(2)" id="seat1" class="seat seat1"></div>
                <div @click="eject(3)" id="seat1" class="seat seat2"></div>
                <div @click="eject(4)" id="seat1" class="seat seat3"></div>
                <div @click="eject(5)" id="seat1" class="seat seat4"></div>
                <div @click="eject(6)" id="seat1" class="seat seat5"></div>
                <div @click="eject(7)" id="seat1" class="seat seat6"></div>
                <div @click="eject(8)" id="seat1" class="seat seat7"></div>
                <div @click="eject(9)" id="seat1" class="seat seat8"></div>
                <div @click="eject(10)" id="seat1" class="seat seat9"></div>
                <div @click="eject(11)" id="seat1" class="seat seat10"></div>
                <div @click="close()" id="seatclose" class="back"><span>Schließen</span></div>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "Eject",
        props: {
            data: String
        },
        data() {
            return {
                vehType: 0,
            }
    },
    methods: {
        close: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
        },
        eject: function (place) {
            mp.trigger("eject_player", place)
            this.close()
        },
        setType: function (type) {
            this.vehType = type
        },
    },
    mounted: function () {
        mp.trigger("eject_requestVehType")
    }
    })
</script>

<style scoped src="../../style/eject.css"></style>