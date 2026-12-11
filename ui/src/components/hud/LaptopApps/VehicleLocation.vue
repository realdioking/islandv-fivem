<template>
    <div class="vehicleLocation">
        <div class="vehicleLocation_top" v-on:mouseup="stopMove()" v-on:mousedown="makeMove()">
            <div class="vehicleLocation_top_left" v-on:mouseup="stopMove()" v-on:mousedown="makeMove()">
                Velo
            </div>    
            <div class="vehicleLocation_top_right">
                <div class="vehicleLocation_top_right_close" v-on:mousedown="close()" v-on:click="close()">
                    <i class="fas fa-times" v-on:mousedown="close()" v-on:click="close()"></i>
                </div>
                <div class="vehicleLocation_top_right_minimize" v-on:mousedown="minimize()" v-on:click="minimize()">
                    <i class="fas fa-minus" v-on:mousedown="minimize()" v-on:click="minimize()"></i>
                </div>
            </div>
        </div>
        <div class="vehicleLocation_screen">
            x
        </div>
    </div>
</template>

<script>
    import Components from "../../components"

    export default Components.register({
        name: "Lifeinvader",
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
                    if(components.Laptop.openApps[i].name == "VehicleLocation"){
                        components.Laptop.openApps[i].visible = false
                    }
                }
            },
            close: function() {
                for(var i=0;i<components.Laptop.openApps.length;i++){
                    if(components.Laptop.openApps[i].name == "VehicleLocation"){
                        components.Laptop.openApps.splice(i, 1)
                    }
                }
            },
            makeMove: function(){
                var maxZ = 0;
                var isOntop = false;
                for(var i=0;i<components.Laptop.openApps.length;i++){
                    if(components.Laptop.openApps[i].z > maxZ){
                        if(components.Laptop.openApps[i].name == "VehicleLocation"){
                            isOntop = true;
                        } else {
                            maxZ  = components.Laptop.openApps[i].z
                            isOntop = false;
                        }
                    }
                }
                if(!isOntop){
                    for(var i=0;i<components.Laptop.openApps.length;i++){
                        if(components.Laptop.openApps[i].name == "VehicleLocation"){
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
                    if(components.Laptop.openApps[i].name == "VehicleLocation"){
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
                        if(components.Laptop.openApps[i].name == "VehicleLocation"){
                            this.oldX = components.Laptop.openApps[i].x
                            this.oldY = components.Laptop.openApps[i].y
                        }
                    }
                }
                var newX = event.pageX-this.x;
                var newY = event.pageY-this.y;
                if(newX > -100 && newX < 1330){
                    for(var i=0;i<components.Laptop.openApps.length;i++){
                        if(components.Laptop.openApps[i].name == "VehicleLocation"){
                            components.Laptop.openApps[i].x = newX+this.oldX
                            components.Laptop.openApps[i].y = newY+this.oldY
                        }
                    }
                } else {
                    if(newY > -50 && newX < 400){
                        for(var i=0;i<components.Laptop.openApps.length;i++){
                            if(components.Laptop.openApps[i].name == "VehicleLocation"){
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
        },
    })
</script>

<style scoped src="../../../style/LaptopApps/vehicleLocation.css"></style>