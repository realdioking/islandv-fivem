<template>
    <div class="container">
        <div class="broker_bg">
                    <div class="d-flex core_btn_close_bg">
                        <button @click="close()" class="core_btn_close"><i @click="close()" class="fas fa-times core_btn_icon_close"></i></button>
                    </div>
            <div class="col-md-12 d-flex broker_top">
                <div class="col-md-12 d-flex">

                    <div class="col-md-12 d-flex broker_title">
                        <span class="broker_title_line">Maklervertrag</span></div>

                </div>
            </div>

            <div class="broker_content">

                <div class="col-md-12 d-flex text-center">
                    <div class="col-md-6 d-flex broker_info_l">Eigentümer: {{ brokerData.owner }}</div>
                    <div class="col-md-6 d-flex broker_info_r">{{ brokerData.isHouse ? "Hausnummer: " + brokerData.id : brokerData.isStorage ? "Lagerhalle: " + brokerData.id : "Fahrzeug Seriennummer: " + brokerData.id }}</div>
                </div>                

                <div class="col-md-12 d-flex text-center">
                    <div class="col-md-12 d-flex broker_info_l">Neuer Eigentümer:</div>
                </div>

                <div class="col-md-12 d-flex flex-column text-center">
                    <div class="broker_pre_input">
                        <input v-model="brokerData.name" v-if="brokerData.sendRequest" disabled class="broker_input" id="normal" type="text">
                        <input v-model="name" v-if="!brokerData.sendRequest" class="broker_input" id="normal" type="text">
                    <span class="broker_label_amount"></span></div>
                </div>

                <div class="col-md-12 d-flex text-center">
                    <div class="col-md-12 d-flex broker_info_l">Preis:</div>
                </div>

                <div class="col-md-12 d-flex flex-column text-center">
                    <div class="broker_pre_input">
                        <input v-model="brokerData.price" v-if="brokerData.sendRequest" disabled class="broker_input" id="normal" type="text">
                        <input v-model="price" v-if="!brokerData.sendRequest" class="broker_input" id="normal" type="text">
                    <span class="broker_label_amount"></span></div>
                </div>

                <div class="col-md-12 d-flex broker_info_c">
                    <button class="broker_btn" v-if="!brokerData.sendRequest" v-on:click="sendRequest()"><i class="fas fa-check"></i> Bestätigen</button>
                    <button class="broker_btn" v-if="brokerData.sendRequest" v-on:click="acceptRequest()"><i class="fas fa-check"></i> Bestätigen</button>
                </div>

                <div v-if="!brokerData.sendRequest && !brokerData.isStorage" class="col-md-12 d-flex text-center broker_or">ODER</div>

                <div v-if="!brokerData.sendRequest && brokerData.isHouse" class="col-md-12 d-flex broker_info_c">
                    <button class="broker_btn_sell" v-on:click="sellState()"><i class="fas fa-exclamation-circle"></i> An den Staat verkaufen (50% Gebühr)</button>
                </div>                             

            </div>

            <div class="broker_footer">
            </div>

        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "Broker",
        props: {
            data: String
        },
        data() {
            return {
                clicked: false,
                brokerData: JSON.parse(this.data),
                name: "",
                price: 0,
            }
        },
        methods: {
            close: function(){
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            acceptRequest: function() {
                if(!this.clicked){
                    this.clicked = true
                    if(this.brokerData.name == "Staat"){
                        if(!this.brokerData.isStorage){
                            mp.trigger("broker_acceptHouseState", this.brokerData.id);
                        }
                    } else if(this.brokerData.ownRequest){
                        if(!this.brokerData.isStorage){
                            mp.trigger("broker_accept", this.brokerData.isStorage, this.brokerData.isHouse, this.brokerData.id, this.brokerData.name, this.brokerData.price, this.brokerData.requestFrom)
                        }
                    } else {
                        if(this.brokerData.firstRequest){
                            mp.trigger("broker_accept_first", this.brokerData.isStorage, this.brokerData.isHouse, this.brokerData.id, this.brokerData.owner, this.brokerData.name, this.brokerData.price, this.brokerData.requestFrom)
                        } else {
                            mp.trigger("broker_accept_second", this.brokerData.isStorage, this.brokerData.isHouse, this.brokerData.id, this.brokerData.owner, this.brokerData.name, this.brokerData.price, this.brokerData.requestFrom)
                        }
                    }
                    this.close();
                }
            },
            sellState: function(){
                mp.trigger("broker_sellState", this.brokerData.id)
                this.close();
            },
            sendRequest: function(){
                if(this.name.length >= 3){
                    if(this.price > 0){
                        mp.trigger("broker_request", this.brokerData.isStorage, this.brokerData.isHouse, this.brokerData.id, this.brokerData.owner, this.name, this.price)
                        this.close();
                    }
                }
            },
        },
    });
</script>

<style scoped src="../../style/broker.css"></style>