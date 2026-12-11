<template>
    <div class="container-fluid">
        <div class="row">
            <div class="col-lg-12 d-flex">
                <div class="col-lg-2 d-flex flex-column ch_pos" id="sidebarRight" role="navigation">
                    <div class="d-flex core_btn_close_bg">
                        <button @click="close()" class="core_btn_close"><i @click="close()"
                                class="fas fa-times core_btn_icon_close"></i></button>
                    </div>
                    <div class="ch_sidebar sidebar-nav">
                        <div class="ch_title">Farbige Scheinwerfer</div>
                        <div class="ch_content">

                            <div class="ch_content_title">Farbe auswählen:</div>

                            <div class="ch_btn_pre">
                                <button v-on:click="setColor(0)" class="d-flex ch_btn_color ch_c0"></button>
                                <button v-on:click="setColor(1)" class="d-flex ch_btn_color ch_c1"></button>
                                <button v-on:click="setColor(2)" class="d-flex ch_btn_color ch_c2"></button>
                                <button v-on:click="setColor(3)" class="d-flex ch_btn_color ch_c3"></button>
                                <button v-on:click="setColor(4)" class="d-flex ch_btn_color ch_c4"></button>
                                <button v-on:click="setColor(5)" class="d-flex ch_btn_color ch_c5"></button>
                                <button v-on:click="setColor(6)" class="d-flex ch_btn_color ch_c6"></button>
                                <button v-on:click="setColor(7)" class="d-flex ch_btn_color ch_c7"></button>
                                <button v-on:click="setColor(8)" class="d-flex ch_btn_color ch_c8"></button>
                                <button v-on:click="setColor(9)" class="d-flex ch_btn_color ch_c9"></button>
                                <button v-on:click="setColor(10)" class="d-flex ch_btn_color ch_c10"></button>
                                <button v-on:click="setColor(11)" class="d-flex ch_btn_color ch_c11"></button>
                                <button v-on:click="setColor(12)" class="d-flex ch_btn_color ch_c12"></button>
                            </div>
                        </div>
                    </div>
                    <div class="d-flex flex-column">
                        <div class="d-flex ch_price">
                            <div class="d-flex flex-row ch_price_l flex-fill">Farbe:</div>
                            <div class="d-flex ch_price_r">{{ colorName }}</div>
                        </div>
                        <div class="d-flex ch_price">
                            <div class="d-flex flex-row ch_price_l flex-fill">Rechnung an:</div>
                            <div class="d-flex ch_price_r"><input placeholder="Vor- und Nachname" class="ch_input"
                                    v-model="name" id="normal" type="text"></div>
                        </div>
                        <div class="d-flex"><button v-on:click="apply()" type="button" class="btn ch_btn">Rechnung ausstellen</button>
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
        name: "ColoredHeadlights",
        props: {
            data: String
        },
        data() {
            return {
				colorID: 0,
                colorName: "Weiß",
				name: "",
        	}
        },
		methods: {
            close: function(){
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            apply: function(){
                mp.trigger("coloredHeadlights_set", this.colorID, this.name)
                this.dismiss()
            },
			setColor: function (color) {
				this.colorID = color;

                if(this.color == 0) this.colorName = "Weiß"
                if(this.color == 1) this.colorName = "Blau"
                if(this.color == 2) this.colorName = "Hellblau"
                if(this.color == 3) this.colorName = "Grün"
                if(this.color == 4) this.colorName = "Hellgrün"
                if(this.color == 5) this.colorName = "Hellgelb"
                if(this.color == 6) this.colorName = "Gelb"
                if(this.color == 7) this.colorName = "Orange"
                if(this.color == 8) this.colorName = "Rot"
                if(this.color == 9) this.colorName = "Hellpink"
                if(this.color == 10) this.colorName = "Pink"
                if(this.color == 11) this.colorName = "Lila"
                if(this.color == 12) this.colorName = "Helllila"

                mp.trigger("coloredHeadlights_show", this.colorID)
			},
			
		},
    });
</script>

<style scoped src="../../style/coloredheadlights.css"></style>