<template>
    <div class="container">

        <div class="d-flex shop_overall_top flex-column">
            <div class="d-flex core_btn_close_bg">
                <button class="shop_btn" @click="close()"><i @click="close()"
                        class="fas fa-times core_btn_icon_close"></i></button>
            </div>

            <div class="d-flex shop_overall">
                <!-- Shopmenu Anfang -->
                <div class="d-flex flex-column shop_bg">

                    <div class="d-flex flex-column shop_top">

                        <div class="row">
                            <div class="col-md-12 d-flex flex-column">
                                <div class="d-flex">
                                    <div class="col-md-12 text-center">
                                        <div class="shop_title"><span class="shop_title_line">{{ shopData.shopName }}</span></div>
                                    </div>

                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="shop_content">

                        <!-- Core Anfang -->

                        <div class="d-flex flex-column shop_inner_shop">

                            <!-- Item Anfang -->

                            <div class="d-flex shop_item" v-for="item in shopData.shopItems">

                                <div class="col-md-2 d-flex">
                                    <div class="shop_img">
                                        <img class="shop_img_scale" :src="path(item.image)">
                                    </div>
                                </div>

                                <div class="col-md-7 d-flex flex-column">

                                    <div class="d-flex shop_item_name">{{ item.name }}</div>
                                    <div class="d-flex shop_item_info">
                                        <span class="shop_item_weight"><i class="shop_icon fas fa-dollar-sign"></i>
                                            {{ item.price.toFixed(2) }}</span>
                                        <span class="shop_item_spacer">|</span>
                                        <span class="shop_item_weight"><i
                                                class="shop_icon_weight fas fa-weight-hanging"></i>
                                            {{ item.weight.toFixed(2) }}kg</span>
                                    </div>

                                </div>

                                <div class="col-md-1 d-flex p-0">
                                    <button class="shop_btn_shop_plus" @click="addAmount(item)">+</button>
                                </div>

                                <div class="col-md-1 d-flex p-0">
                                    <input class="shop_shop_input" type="text" id="text" v-on:change="setAmount(item)"
                                        v-model="item.amount">
                                </div>

                                <div class="col-md-1 d-flex p-0">
                                    <button class="shop_btn_shop_minus" @click="takeAmount(item)">-</button>
                                </div>

                            </div>

                            <!-- Item Ende -->

                        </div>
                        <!-- Core Ende -->

                    </div>

                </div>

                <!-- Shopmenu Ende -->

                <!-- Warenkorb Anfang -->

                <div class="d-flex flex-column shop_bg_basket">
                    <div class="shop_top">

                        <div class="row">
                            <div class="col-md-12 d-flex flex-column">
                                <div class="d-flex">
                                    <div class="col-md-12 text-center">
                                        <div class="shop_title"><span class="shop_title_line">Warenkorb</span></div>
                                    </div>

                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="shop_content">

                        <!-- Core Anfang -->

                        <div class="d-flex flex-column shop_inner">

                            <!-- Item Anfang -->

                            <div class="d-flex shop_item" v-for="item in shoppingCart">

                                <div class="col-md-2 d-flex">
                                    <div class="shop_img">
                                        <img class="shop_img_scale" :src="path(item.image)">
                                    </div>
                                </div>

                                <div class="col-md-9 d-flex flex-column">

                                    <div class="d-flex shop_item_name">{{ item.name }}</div>
                                    <div class="d-flex shop_item_info">
                                        <span class="shop_item_weight"><i
                                                class="shop_icon_weight fas fa-weight-hanging"></i>
                                            {{ (item.weight*item.amount).toFixed(2) }}kg</span>
                                        <span class="shop_item_spacer">|</span>
                                        <span class="shop_item_amount"><i class="shop_icon_weight fas fa-archive"></i>
                                            x{{ item.amount }}</span>
                                    </div>

                                </div>

                                <div class="col-md-1 d-flex p-0">
                                    <button class="shop_btn_throwaway" @click="removeItem(item)">-</button>
                                </div>

                            </div>

                            <!-- Item Ende -->
                        </div>
                        <!-- Core Ende -->
                        <!-- Kasse Anfang -->

                        <div class="shop_shop_checkout d-flex">

                            <div class="col-md-8 d-flex flex-column">

                                <div class="d-flex shop_shop_name">Insgesamt</div>
                                <div class="d-flex shop_item_info">
                                    <span class="shop_item_weight"><i class="shop_icon fas fa-dollar-sign"></i>
                                        {{ shoppingCartPrice.toFixed(2) }}</span>
                                    <span class="shop_item_spacer">|</span>
                                    <span class="shop_item_weight"><i
                                            class="shop_icon_weight fas fa-weight-hanging"></i>
                                        {{ shoppingCartWeight.toFixed(2) }}kg</span>
                                </div>

                            </div>

                            <div class="col-md-4 d-flex p-0">
                                <button class="shop_btn_checkout" @click="buy()">Kaufen</button>
                            </div>

                        </div>
                        <!-- Kasse Ende -->
                    </div>
                </div>
                <!-- Warenkorb Ende -->
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "Shop",
        props: {
            data: String
        },
        data() {
            return {
                shopData: JSON.parse(this.data),
                /*shopData: {
                shopItems: [{
                        id: 0,
                        name: "Baseballschläger",
                        weight: 3.5,
                        price: 33.25,
                        image: "bat.png",
                        amount: 0
                    },
                    {
                        id: 1,
                        name: "Assault Rifle",
                        weight: 10.0,
                        price: 512.99,
                        image: "assaultRifle.png",
                        amount: 0
                    },
                    {
                        id: 2,
                        name: "Assault Rifle Bullet",
                        weight: 0.25,
                        price: 35.99,
                        image: "assaultRifleBullet.png",
                        amount: 0
                    },
                    {
                        id: 3,
                        name: "Zigarette",
                        weight: 0.5,
                        price: 6.20,
                        image: "cigarret.png",
                        amount: 0
                    }
                ],
                shopName: "24/7 Lucky Shop",
                shopID: 3,
            },*/
                shoppingCart: [],
                shoppingCartPrice: 0.0,
                shoppingCartWeight: 0.0,
            }
        },
        methods: {
            path: function (img) {
                return '/icons/items/' + img
            },
            addAmount: function (data) {
                if (data.amount == 0) {
                    data.amount++;
                    this.shoppingCart.push(data)
                } else {
                    data.amount++;
                }
                this.shoppingCartInfo();
            },
            removeItem: function (item) {
                for (var i = 0; i < this.shoppingCart.length; i++) {
                    if (this.shoppingCart[i].id == item.id) {
                        this.shoppingCart.splice(i, 1)
                    }
                }
                for (var i = 0; i < this.shopData.shopItems.length; i++) {
                    if (this.shopData.shopItems[i].id == item.id) {
                        this.shopData.shopItems[i].amount = 0
                    }
                }
                this.shoppingCartInfo();
            },
            takeAmount: function (data) {
                if (data.amount <= 0) {
                    data.amount = 0
                } else if (data.amount == 1) {
                    data.amount--;
                    for (var i = 0; i < this.shoppingCart.length; i++) {
                        if (this.shoppingCart[i].id == data.id) {
                            this.shoppingCart.splice(i, 1)
                        }
                    }
                } else {
                    data.amount--;
                }
                this.shoppingCartInfo();
            },
            setAmount: function (data) {
                if (data.amount <= 0) {
                    for (var i = 0; i < this.shoppingCart.length; i++) {
                        if (this.shoppingCart[i].id == data.id) {
                            this.shoppingCart.splice(i, 1)
                        }
                    }
                    data.amound = 0;
                } else if (data.amount >= 1) {
                    var found = false;
                    for (var i = 0; i < this.shoppingCart.length; i++) {
                        if (this.shoppingCart[i].id == data.id) {
                            found = true;
                        }
                    }
                    if (!found) {
                        this.shoppingCart.push(data)
                    }
                }
                this.shoppingCartInfo();
            },
            shoppingCartInfo: function () {
                var price = 0.00;
                var weight = 0.00;
                for (var i = 0; i < this.shoppingCart.length; i++) {
                    price += (this.shoppingCart[i].price * this.shoppingCart[i].amount)
                    weight += (this.shoppingCart[i].weight * this.shoppingCart[i].amount)
                }
                if (weight != this.shoppingCartWeight)
                    this.shoppingCartWeight = weight
                if (price != this.shoppingCartPrice)
                    this.shoppingCartPrice = price
            },
            buy: function () {
                mp.trigger("shop_buy", JSON.stringify(this.shoppingCart), this.shopData.shopID)
                this.close()
            },
            close: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            }
        },
        mounted: function () {
            this.shoppingCartWeight = 0.0
            this.shoppingCartPrice = 0.0
            this.shoppingCart = []
        }
    })
</script>

<style scoped src="../../style/shop.css"></style>
<style scoped src="../../style/scrollbar_inv.css"></style>