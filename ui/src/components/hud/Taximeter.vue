<template>
    <div class="container" v-if="visible">
        <div class="tm_box">
            <div class="tm_title">Taxameter</div>
            <div class="tm_price">${{ price }}</div>
            <div class="tm_line">{{ kmText }} km · ${{ perKm }} pro km</div>
            <div class="tm_line tm_max" v-if="price >= maxFare && maxFare > 0">Höchstpreis erreicht</div>
        </div>
    </div>
</template>

<script>
import Components from "../components"

/** 13.12.2026 Taxameter (server/world/taxi-meter.ts): Strecke und laufender Preis für Fahrer und Fahrgast */
export default Components.register({
    name: "Taximeter",
    data() {
        return {
            visible: false,
            km: 0,
            price: 0,
            perKm: 0,
            maxFare: 0
        }
    },
    computed: {
        kmText() {
            return Number(this.km).toFixed(1).replace(".", ",")
        }
    },
    methods: {
        setData(payload) {
            try {
                const data = typeof payload === 'string' ? JSON.parse(payload) : (payload || {});
                this.km = Number(data.km) || 0;
                this.price = Number(data.price) || 0;
                this.perKm = Number(data.perKm) || 0;
                this.maxFare = Number(data.maxFare) || 0;
                this.visible = true;
            } catch (e) {
                this.visible = false;
            }
        },
        setInvisible() {
            this.visible = false;
            this.km = 0;
            this.price = 0;
        }
    }
});
</script>

<style scoped>
.tm_box {
    position: fixed;
    right: 2vh;
    top: 40vh;
    z-index: 90;
    min-width: 16vh;
    padding: 1vh 1.5vh;
    background: rgba(0, 0, 0, 0.8);
    border: 2px solid rgba(255, 204, 0, 0.6);
    border-radius: 8px;
    text-align: center;
    color: #fff;
}
.tm_title {
    font-size: 1.1vh;
    color: rgba(255, 255, 255, 0.85);
    text-transform: uppercase;
    letter-spacing: 0.5px;
}
.tm_price {
    font-size: 2.4vh;
    font-weight: bold;
    color: #ffcc00;
}
.tm_line {
    font-size: 1.1vh;
    color: rgba(255, 255, 255, 0.75);
}
.tm_max {
    color: #ff9800;
}
</style>
