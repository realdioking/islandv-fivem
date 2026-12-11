<template>
    <component :is="window" :data="data"></component>
</template>

<script>
    import Components from "../components"
    import Animation from "./Animation"
    import Atm from "./Atm"
    import Barber from "./Barber"
    import Boombox from "./Boombox"
    import Broker from "./Broker"
    import Carpainting from "./Carpainting"
    import Carplates from "./Carplates"
    import CharacterClothMenu from "./CharacterClothMenu"
    import ClothChange from "./ClothChange"
    import ClothShop from "./ClothShop"
    import CreateChar from "./CreateChar"
    import CreateCompany from "./CreateCompany"
    import Deathscreen from "./Deathscreen"
    import Eject from "./Eject"
    import Fractionbank from "./Fractionbank"
    import Fuelstation from "./Fuelstation"
    import Funk from "./Funk"
    import Garage from "./Garage"
    import House from "./House"
    import Inventory from "./Inventory"
    import Laptop from "./Laptop"
    import Lifeinvader from "./Lifeinvader"
    import KeySystem from "./KeySystem"
    import Login from "./Login"
    import NativeUI from "./NativeUI"
    import Roulette from "./Roulette"
    import Shop from "./Shop"
    import Shoprob from "./Shoprob"
    import Smartphone from "./Smartphone"
    import Storage from "./Storage"
    import Tattoostudio from "./Tattoostudio"
    import Taxi from "./Taxi"
    import Tuning from "./Tuning"
    import XMenu from "./XMenu"
    import Vehicleshop from "./Vehicleshop"
    import Wedding from "./Wedding"
    import Payment from "./Payment"
    import PaymentSelection from "./PaymentSelection"
    import BusinessControl from "./BusinessControl"
    import Oilpump from "./Oilpump"
    import InformationText from "./InformationText"
    import CharSelect from "./CharSelect"
    import Slots from "./Slots"
    import Amount from "./Amount"
    import OverviewGoods from "./OverviewGoods"
    import NeonWindow from "./NeonWindow"
    import ColoredHeadlights from "./ColoredHeadlights"
    import PaintballLobbyMenu from "./PaintballLobbyMenu"
    import AmmoMinigame from "./AmmoMinigame"

    export default Components.register({
        name: "Windows",
        data: function () {
            return {
                window: "",
                data: {}
            }
        },
        methods: {
            show: function (window, data = null) {
                this.data = data
                this.window = window
                mp.trigger("player_freeze", true)
            }
        },
        components: {
            Animation,
            Atm,
            Amount,
            Barber,
            Boombox,
            Broker,
            BusinessControl,
            Carpainting,
            Carplates,
            CharacterClothMenu,
            CharSelect,
            ClothChange,
            ClothShop,
            CreateChar,
            CreateCompany,
            Deathscreen,
            Eject,
            Fractionbank,
            Fuelstation,
            Funk,
            Garage,
            House,
            Inventory,
            KeySystem,
            Laptop,
            Lifeinvader,
            Login,
            NativeUI,
            Roulette,
            Shop,
            Shoprob,
            Smartphone,
            Storage,
            Tattoostudio,
            Taxi,
            Tuning,
            XMenu,
            Vehicleshop,
            Wedding,
            Payment,
            PaymentSelection,
            InformationText,
            Oilpump,
            Slots,
            OverviewGoods,
            NeonWindow,
            ColoredHeadlights,
            PaintballLobbyMenu,
            AmmoMinigame
        }
    })
</script>

<style scoped>
    @import "../../style/bootstrap.css";
    @import "../../style/bootstrap-grid.css";
    @import "../../style/font.css";
    @import "../../style/fontawesome.css";
    @import "../../style/core.css";
</style>