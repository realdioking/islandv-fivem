<template>
    <div class="browser">
        <div class="browser_top" v-on:mouseup="stopMove()" v-on:mousedown="makeMove()">
            <div class="browser_top_left" v-on:mouseup="stopMove()" v-on:mousedown="makeMove()">
                V-Browse
            </div>    
            <div class="browser_top_right">
                <div class="browser_top_right_close" v-on:mousedown="close()" v-on:click="close()">
                    <i class="fas fa-times" v-on:mousedown="close()" v-on:click="close()"></i>
                </div>
                <div class="browser_top_right_minimize" v-on:mousedown="minimize()" v-on:click="minimize()">
                    <i class="fas fa-minus" v-on:mousedown="minimize()" v-on:click="minimize()"></i>
                </div>
            </div>
        </div>
        <div class="browser_browseBar">
            <div class="browser_left_menu">
                <i class="browser_left_buttons fas fa-arrow-left"></i>
                <i class="browser_left_buttons fas fa-sync"></i>
                <i class="browser_left_buttons fas fa-arrow-right"></i>
            </div>
            <div class="browser_middle">
                <input class="browser_middle_search" type="text"/>
            </div>
            <div class="browser_right">
                <i class="fas fa-ellipsis-v"></i>
            </div>
        </div>
        <div class="browser_screen">
            
        </div>
    </div>
</template>

<script>
    import Components from "../../components"

    export default Components.register({
        name: "Browser",
        data() {
            return {
                x: 0,
                y: 0,
                oldX: 0,
                oldY: 0,
                startMove: false,
                moving: false,
            }
        },
        methods: {
            minimize: function(){
                for(var i=0;i<components.Laptop.openApps.length;i++){
                    if(components.Laptop.openApps[i].name == "Browser"){
                        components.Laptop.openApps[i].visible = false
                    }
                }
            },
            close: function() {
                for(var i=0;i<components.Laptop.openApps.length;i++){
                    if(components.Laptop.openApps[i].name == "Browser"){
                        components.Laptop.openApps.splice(i, 1)
                    }
                }
            },
            makeMove: function(){
                var maxZ = 0;
                var isOntop = false;
                for(var i=0;i<components.Laptop.openApps.length;i++){
                    if(components.Laptop.openApps[i].z > maxZ){
                        if(components.Laptop.openApps[i].name == "Browser"){
                            isOntop = true;
                        } else {
                            maxZ  = components.Laptop.openApps[i].z
                            isOntop = false;
                        }
                    }
                }
                if(!isOntop){
                    for(var i=0;i<components.Laptop.openApps.length;i++){
                        if(components.Laptop.openApps[i].name == "Browser"){
                            components.Laptop.openApps[i].z = maxZ+1
                        }
                    }
                }

                this.startMove = true;
                this.moving = true;
                window.addEventListener("mousemove", this.mouseMove)
            },
            stopMove: function(){
                this.moving = false;
                window.removeEventListener("mousemove", this.mouseMove)
                for(var i=0;i<components.Laptop.openApps.length;i++){
                    if(components.Laptop.openApps[i].name == "Browser"){
                        this.x = components.Laptop.openApps[i].x
                        this.y = components.Laptop.openApps[i].y
                    }
                }
            },
            mouseMove(event) {
                if(this.startMove)
                {
                    this.startMove = false
                    this.x = event.pageX
                    this.y = event.pageY
                    for(var i=0;i<components.Laptop.openApps.length;i++){
                        if(components.Laptop.openApps[i].name == "Browser"){
                            this.oldX = components.Laptop.openApps[i].x
                            this.oldY = components.Laptop.openApps[i].y
                        }
                    }
                }
                var newX = event.pageX-this.x;
                var newY = event.pageY-this.y;
                if(newX > -100 && newX < 1330){
                    for(var i=0;i<components.Laptop.openApps.length;i++){
                        if(components.Laptop.openApps[i].name == "Browser"){
                            components.Laptop.openApps[i].x = newX+this.oldX
                            components.Laptop.openApps[i].y = newY+this.oldY
                        }
                    }
                } else {
                    if(newY > -50 && newX < 400){
                        for(var i=0;i<components.Laptop.openApps.length;i++){
                            if(components.Laptop.openApps[i].name == "Browser"){
                                components.Laptop.openApps[i].x = newX+this.oldX
                                components.Laptop.openApps[i].y = newY+this.oldY
                            }
                        }
                    }
                }
            },
            mouseup: function(){
                if(this.moving){
                    this.moving = false
                    this.stopMove()
                }
            },
        },
        mounted: function () {
            window.addEventListener("mouseup", this.mouseup)

            const request = require('request');

            const options = {
            method: 'GET',
            url: 'https://alpha-apis-finance1.p.rapidapi.com/companies/AAPL/historical_data/marketcap',
            qs: {start_date: '2018-01-01', frequency: 'daily', page_size: '100'},
            headers: {
                'x-rapidapi-key': '7dfc355d1amsh898fe8cbb21de25p1d2ddajsnbea6486e91ed',
                'x-rapidapi-host': 'alpha-apis-finance1.p.rapidapi.com',
                useQueryString: true
            }
            };

            request(options, function (error, response, body) {
                if (error) throw new Error(error);

                console.log(body);
            });
        },
    })
</script>

<style scoped src="../../../style/LaptopApps/browser.css"></style>