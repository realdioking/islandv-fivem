<template>
    <div class="container" id="slotmachine" min="10" max="100" inital="10" interval="10">
        <button class="sButton" id="sButton" v-on:click="startRoll()"></button>
        <button class="maxButton" id="maxButton" v-on:click="maxBet()"></button>
        <button class="raiseButton" id="raiseButton" v-on:click="raiseBet()"></button>
        <div class="gewinn">
            <p class="" id="aGewinn">{{ winAmount }}</p>
        </div>
        <div class="status">
            <p class="" id="aStatus">{{ betAmount }}</p>
        </div>
        <div id="rollen" class="rollen">
            <img id="rolleA" :src="path(imageA)" />
            <img id="rolleB" :src="path(imageB)" />
            <img id="rolleC" :src="path(imageC)" />
        </div>
        <div id="close" v-on:click="close()">&times;</div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "Slots",
        props: {
            data: String
        },
        data() {
            return {
                winAmount: 0,
                betAmount: 5000,
                roll: false,
                lastBet: 5000,
                intervalA: null,
                intervalB: null,
                intervalC: null,
                first: 0,
                second: 0,
                third: 0,
                imageA: "diamant.png",
                imageB: "diamant.png",
                imageC: "diamant.png",
                images: [
                    "diamant.png", //   0
                    "jackpot.png", //   1
                    "sieben.png", //    2
                    "glocke.png", //    3
                    "melone.png",//     4
                    "pflaume.png",//    5
                    "kirsche.png",//    6
                    "leer.png",//       7
                    "orange.png",//     8
                    "pfirsich.png",//   9
                ],
                coinAmount: parseInt(this.data),
            }
        },
        methods: {
            close: function () {
                if(!this.roll){
                    mp.trigger("mouse_set", false)
                    this.dismiss()
                }
            },
            maxBet: function () {
                if(!this.roll){
                    this.betAmount = 15000
                }
            },
            path: function (img) {
                return 'icons/slots/' + img
            },
            raiseBet: function () {
                if(!this.roll){
                    if((parseInt(this.betAmount) + 1000) >= 15001){
                        this.betAmount = 5000
                    } else {
                        this.betAmount = (parseInt(this.betAmount) + 1000)
                    }
                }
            },
            startRoll(){
                if((this.coinAmount-this.betAmount) >= 0){
                    if(!this.roll){
                        this.roll = true;

                        let startButton = document.getElementById("sButton");
                        let anzeigeGewinn = document.getElementById("aGewinn");
                        let anzeigeStatus = document.getElementById("aStatus");
                        
                        mp.trigger("slots_start", this.betAmount)
                        this.lastBet = this.betAmount

                        this.betAmount = "GOOD";
                        this.winAmount = "LUCK";
                        anzeigeGewinn.classList.add("blinking");
                        anzeigeStatus.classList.add("blinking");

                        let rolleA = document.getElementById("rolleA");
                        let rolleB = document.getElementById("rolleB");
                        let rolleC = document.getElementById("rolleC");

                        let countA = 0;
                        let countB = 3;
                        let countC = 6;

                        this.intervalA = setInterval(() => {
                            rolleA.classList.add("rolling");
                            components.Slots.setImage(1, countA);
                            if (countA >= 9) {
                                countA = 0;
                                return;
                            }
                            countA++;
                        }, 100);

                        this.intervalB = setInterval(() => {
                            rolleB.classList.add("rolling");
                            components.Slots.setImage(2, countB);
                            if (countB >= 9) {
                                countB = 0;
                                return;
                            }
                            countB++;
                        }, 100);

                        this.intervalC = setInterval(() => {
                            rolleC.classList.add("rolling");
                            components.Slots.setImage(3, countC);
                            if (countC >= 9) {
                                countC = 0;
                                return;
                            }
                            countC++;
                        }, 100);
                    }
                }
            },
            setImage: function (field, image) {
                if(field == 1){
                    this.imageA = this.images[image]
                }
                if(field == 2){
                    this.imageB = this.images[image]
                }
                if(field == 3){
                    this.imageC = this.images[image]
                }
            },
            /** Server hat abgelehnt (slots_rejected): Walzen anhalten, Einsatz wiederherstellen, Oberfläche entsperren */
            cancel: function() {
                clearInterval(this.intervalA)
                clearInterval(this.intervalB)
                clearInterval(this.intervalC)
                for (const id of ["rolleA", "rolleB", "rolleC"]) {
                    const el = document.getElementById(id)
                    if (el) el.classList.remove("rolling")
                }
                for (const id of ["aGewinn", "aStatus"]) {
                    const el = document.getElementById(id)
                    if (el) el.classList.remove("blinking")
                }
                this.betAmount = this.lastBet
                this.winAmount = 0
                this.roll = false
            },
            result: function(first, second, third, win) {
                let rolleA = document.getElementById("rolleA");
                let rolleB = document.getElementById("rolleB");
                let rolleC = document.getElementById("rolleC");

                this.first = first;
                this.second = second;
                this.third = third;
                
                let anzeigeGewinn = document.getElementById("aGewinn");
                let anzeigeStatus = document.getElementById("aStatus");

                setTimeout(() => {
                    clearInterval(components.Slots.intervalA);
                    rolleA.classList.remove("rolling");
                    components.Slots.setImage(1, components.Slots.first);
                }, 3000);

                setTimeout(() => {
                    clearInterval(components.Slots.intervalB);
                    rolleB.classList.remove("rolling");
                    components.Slots.setImage(2, components.Slots.second);
                }, 4000);

                setTimeout(() => {
                    clearInterval(components.Slots.intervalC);
                    rolleC.classList.remove("rolling");
                    components.Slots.setImage(3, components.Slots.third);
                }, 5000);

                setTimeout(() => {
                    if (!components.Slots) return
                    components.Slots.betAmount = 5000
                    components.Slots.winAmount = win
                    components.Slots.roll = false;
                }, 5500);

                anzeigeGewinn.classList.remove("blinking");
                anzeigeStatus.classList.remove("blinking");
            },
            onKeyPress: function (event) {
                switch (event.keyCode) {
                    case 27:
                        this.close()
                        break
                }
            },
        },
        mounted: function () {
            mp.trigger("mouse_set", true)
            window.addEventListener("keyup", this.onKeyPress)
        },
        destroyed: function () {
            clearInterval(this.intervalA)
            clearInterval(this.intervalB)
            clearInterval(this.intervalC)
            window.removeEventListener("keyup", this.onKeyPress)
        }
    });
</script>

<style scoped src="../../style/slots.css"></style>