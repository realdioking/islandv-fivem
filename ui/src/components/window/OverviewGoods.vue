<template>
    <div class="container">
        <div class="overviewgoods_bg">
            <div class="d-flex core_btn_close_bg">
                <button @click="close()" class="core_btn_close"><i @click="close()"
                        class="fas fa-times core_btn_icon_close"></i></button>
            </div>
            <div class="col-md-12 d-flex overviewgoods_top">
                <div class="col-md-12 d-flex">

                    <div class="col-md-12 d-flex overviewgoods_title">
                        <span class="overviewgoods_title_line">{{ storeData.storeName }}</span></div>

                </div>
            </div>

            <div class="d-flex col-md-12 overviewgoods_content">
                <div class="d-flex col-md-4 overviewgoods_overlay">
                    <div class="d-flex flex-column overviewgoods_nav">

                        <div class="d-flex overviewgoods_info_c_t"> Informationen </div>

                        <button @click="show('overviewInformation')"
                            class="overviewgoods_nav_btn_null overviewgoods_nav_item flex-fill">
                            <div class="d-flex flex-column">
                                <div class="d-flex flex-column overviewgoods_nav_i_center">
                                    <div class="d-flex"><i class="fas fa-boxes overviewgoods_nav_item_i"></i>
                                    </div>
                                    <div class="d-flex">Warenbestand</div>
                                </div>
                            </div>
                        </button>

                        <div class="d-flex overviewgoods_info_c_t" v-if="storeData.manager">Verwaltung</div>

                        <button @click="show('overviewOrder')" v-if="storeData.manager"
                            class="overviewgoods_nav_btn_null overviewgoods_nav_item flex-fill">
                            <div class="d-flex flex-column">
                                <div class="d-flex flex-column overviewgoods_nav_i_center">
                                    <div class="d-flex"><i class="fas fa-box-open overviewgoods_nav_item_i"></i>
                                    </div>
                                    <div class="d-flex">Ware bestellen</div>
                                </div>
                            </div>
                        </button>

                        <button @click="show('overviewPrices')" v-if="storeData.manager"
                            class="overviewgoods_nav_btn_null overviewgoods_nav_item flex-fill">
                            <div class="d-flex flex-column">
                                <div class="d-flex flex-column overviewgoods_nav_i_center">
                                    <div class="d-flex"><i class="fas fa-hand-holding-usd overviewgoods_nav_item_i"></i>
                                    </div>
                                    <div class="d-flex">Preise verwalten</div>
                                </div>
                            </div>
                        </button>

                        <div class="d-flex overviewgoods_info_c_t">Lager</div>

                        <button @click="show('overviewStorage')"
                            class="overviewgoods_nav_btn_null overviewgoods_nav_item flex-fill">
                            <div @click="show('overviewStorage')" class="d-flex flex-column overviewgoods_nav_i_center">
                                <div @click="show('overviewStorage')" class="d-flex"><i @click="show('overviewStorage')"
                                        class="fas fa-people-carry overviewgoods_nav_item_i"></i></div>
                                <div class="d-flex">Kisten einlagern</div>
                            </div>
                        </button>
                    </div>
                </div>

                <!-- Anfang - Meine Immobilien Business CP -->

                <div class="d-flex col-md-8 overviewgoods_content_break" v-if="window == 'overviewInformation'">
                    <div class="d-flex col-md-12 flex-column overviewgoods_content_inner">

                        <!-- Item Anfang -->
                        <div class="row" v-for="stock in storeData.stocks" :key="stock.id">
                            <div class="d-flex overviewgoods_item">

                                <div class="col-md-1 d-flex">
                                    <div class="overviewgoods_img">
                                        <img class="overviewgoods_img_scale"
                                            :src="path(stock.image)">
                                    </div>
                                </div>

                                <div class="col-md-9 d-flex overviewgoods_item_single flex-column">

                                    <div class="d-flex overviewgoods_item_name">{{ stock.name }}</div>
                                    <div class="d-flex overviewgoods_item_info">
                                    </div>

                                </div>

                                <div class="col-md-2 d-flex p-0">
                                    <button class="overviewgoods_btn_overviewgoods_plus overviewgoods_crates"><i
                                            class="fas fa-box-open overviewgoods_icon_spacer"></i> {{ stock.storage }}</button>
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->


                    </div>
                </div>
                <!-- Ende - Meine Immobilien Business CP -->

                <!-- Anfang - Meine Immobilien Business CP -->

                <div class="d-flex col-md-8 overviewgoods_content_break" v-if="window == 'overviewOrder'">
                    <div class="d-flex col-md-12 flex-column overviewgoods_content_inner">

                        <!-- Item Anfang -->
                        <div class="row" v-for="order in storeData.orders" :key="order.id">
                            <div class="d-flex overviewgoods_item">

                                <div class="col-md-1 d-flex">
                                    <div class="overviewgoods_img">
                                        <img class="overviewgoods_img_scale"
                                            :src="path(order.image)">
                                    </div>
                                </div>

                                <div class="col-md-8 d-flex flex-column">

                                    <div class="d-flex overviewgoods_item_name">10x  {{ order.name }}</div>
                                    <div class="d-flex overviewgoods_item_info">
                                        <span class="overviewgoods_item_weight"><i
                                                class="overviewgoods_icon fas fa-dollar-sign"></i>
                                            {{ order.price.toFixed(2) }}</span>
                                    </div>

                                </div>

                                <div class="col-md-1 d-flex p-0">
                                    <button v-on:click="addAmount(order)" class="overviewgoods_btn_overviewgoods_plus">+</button>
                                </div>

                                <div class="col-md-1 d-flex p-0">
                                    <input class="overviewgoods_overviewgoods_input" type="text" id="text" v-model="order.amount" v-on:change="setAmount(order)">
                                </div>

                                <div class="col-md-1 d-flex p-0">
                                    <button v-on:click="takeAmount(order)" class="overviewgoods_btn_overviewgoods_minus">-</button>
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->
                    </div>
                    <button class="overviewgoods_footerbar overviewgoods_btn_overviewgoods_plus" v-on:click="orderWarety()">
                        <div class="d-flex col-md-12">
                            <div class="col-md-4 text-left">Insgesamt: <i
                                    class="businesscp_icon_dollar fas fa-dollar-sign"></i> {{ price.toFixed(2) }}</div>
                            <div class="col-md-8 text-left">Bestellung abschließen</div>
                        </div>
                    </button>
                </div>
                <!-- Ende - Meine Immobilien Business CP -->

                <!-- Anfang - Meine Immobilien Business CP -->

                <div class="d-flex col-md-8 overviewgoods_content_break" v-if="window == 'overviewPrices'">
                    <div class="d-flex col-md-12 flex-column overviewgoods_content_inner">

                        <!-- Item Anfang -->
                        <div class="row" v-for="price in storeData.prices" :key="price.id">
                            <div class="d-flex overviewgoods_item">

                                <div class="col-md-1 d-flex">
                                    <div class="overviewgoods_img">
                                        <img class="overviewgoods_img_scale"
                                            :src="path(price.image)">
                                    </div>
                                </div>

                                <div class="col-md-9 d-flex flex-column">

                                    <div class="d-flex overviewgoods_item_name">{{ price.name }}</div>
                                    <div class="d-flex overviewgoods_item_info">
                                        <span class="overviewgoods_item_weight"><i
                                                class="overviewgoods_icon fas fa-dollar-sign"></i>
                                            {{ price.price.toFixed(2) }}</span>
                                    </div>

                                </div>

                                <div class="col-md-1 d-flex p-0">
                                    <button class="overviewgoods_btn_overviewgoods_plus">$</button>
                                </div>

                                <div class="col-md-1 d-flex p-0">
                                    <input class="overviewgoods_overviewgoods_input" type="text" id="text" v-model="price.price">
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->
                    </div>
                    <button class="overviewgoods_footerbar overviewgoods_btn_overviewgoods_plus" v-on:click="setPrices()">Preise
                        festlegen</button>
                </div>
                <!-- Ende - Meine Immobilien Business CP -->

                <!-- Anfang - Meine Immobilien Business CP -->

                <div class="d-flex col-md-8 overviewgoods_content_break" v-if="window == 'overviewStorage'">
                    <div class="d-flex col-md-12 flex-column overviewgoods_content_inner">

                        <!-- Item Anfang -->
                        <div class="row" v-for="fill in storeData.fills" :key="fill.id">
                            <div class="d-flex overviewgoods_item">

                                <div class="col-md-1 d-flex">
                                    <div class="overviewgoods_img">
                                        <img class="overviewgoods_img_scale"
                                            :src="path(fill.image)">
                                    </div>
                                </div>

                                <div class="col-md-9 d-flex overviewgoods_item_single flex-column">

                                    <div class="d-flex overviewgoods_item_name">{{ fill.name }}</div>
                                    <div class="d-flex overviewgoods_item_info">
                                    </div>

                                </div>

                                <div class="col-md-1 d-flex p-0">
                                    <button class="overviewgoods_btn_overviewgoods_plus" v-on:click="addWaretyPackage(fill.id)"><i
                                            class="fas fa-box-open" v-on:click="addWaretyPackage(fill.id)"></i></button>
                                </div> 

                            </div>
                        </div>
                        <!-- Item Ende -->


                    </div>
                </div>
                <!-- Ende - Meine Immobilien Business CP -->

            </div>
            <div class="overviewgoods_footer">
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "OverviewGoods",
        props: {
            data: String
        },
        data() {
            return {
                text: "",
                window: "overviewInformation",
                storeData: JSON.parse(this.data),
                price: 0.0,
            }
        },
        methods: {
            show: function (window) {
                this.window = window
            },
            path: function (img) {
                return '/icons/items/' + img
            },
            close: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            addAmount: function(item){
                if(item.amount > 300){
                    item.amount = 300;
                } else {
                    item.amount++;
                }
                this.setPrice();
            },
            takeAmount: function(item){
                if(item.amount < 0){
                    item.amount = 0;
                } else {
                    item.amount--;
                }
                this.setPrice();
            },
            setAmount: function(item){
                if(item.amount < 0){
                    item.amount = 0;
                } else if(item.amount > 300){
                    item.amount = 300;
                }
                this.setPrice();
            },
            setPrice: function(){
                this.price = 0.0
                for(var i=0;i<this.storeData.orders.length;i++){
                    this.price += (this.storeData.orders[i].price * this.storeData.orders[i].amount)
                }
            },
            orderWarety: function(){
                mp.trigger("store_orderWarety", JSON.stringify(this.storeData.orders));
                this.close();
            },
            setPrices: function(){
                mp.trigger("store_setWaretyPrice", JSON.stringify(this.storeData.prices), this.storeData.storeID);
                this.close();
            },
            addWaretyPackage: function(itemID){
                mp.trigger("store_addWaretyPackage", itemID, this.storeData.storeID);
            }
        },
    })
</script>

<style scoped src="../../style/overviewgoods.css"></style>
<style scoped src="../../style/businesscp-scrollbar.css"></style>