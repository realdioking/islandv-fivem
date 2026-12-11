<template>
    <div class="calculator">
        <div class="calculator_top" v-on:mouseup="stopMove()" v-on:mousedown="makeMove()">
            <div class="calculator_top_left" v-on:mouseup="stopMove()" v-on:mousedown="makeMove()">
                Taschenrechner
            </div>    
            <div class="calculator_top_right">
                <div class="calculator_top_right_close" v-on:mousedown="close()" v-on:click="close()">
                    <i class="fas fa-times" v-on:mousedown="close()" v-on:click="close()"></i>
                </div>
                <div class="calculator_top_right_minimize" v-on:mousedown="minimize()" v-on:click="minimize()">
                    <i class="fas fa-minus" v-on:mousedown="minimize()" v-on:click="minimize()"></i>
                </div>
            </div>
        </div>
        <div class="calculator_screen">
            <div class="calculator_screen_formula">
                {{ text }}
            </div>
            <div class="calculator_screen_result">
                {{ output }}
            </div>
        </div>
        <div class="calculator_field">
            <div class="calculator_field_line">
                <button class="calculator_field_line_field" v-on:click="add(' ( ')">(</button>
                <button class="calculator_field_line_field" v-on:click="add(' ) ')">)</button>
                <button class="calculator_field_line_field" v-on:click="cleanAll()">CE</button>
                <button class="calculator_field_line_field" v-on:click="remove()">&#8592;</button>
            </div>
            <div class="calculator_field_line">
                <button class="calculator_field_line_field_white" v-on:click="add('7')">7</button>
                <button class="calculator_field_line_field_white" v-on:click="add('8')">8</button>
                <button class="calculator_field_line_field_white" v-on:click="add('9')">9</button>
                <button class="calculator_field_line_field" v-on:click="add(' * ')">x</button>
            </div>
            <div class="calculator_field_line">
                <button class="calculator_field_line_field_white" v-on:click="add('4')">4</button>
                <button class="calculator_field_line_field_white" v-on:click="add('5')">5</button>
                <button class="calculator_field_line_field_white" v-on:click="add('6')">6</button>
                <button class="calculator_field_line_field" v-on:click="add(' - ')">-</button>
            </div>
            <div class="calculator_field_line">
                <button class="calculator_field_line_field_white" v-on:click="add('1')">1</button>
                <button class="calculator_field_line_field_white" v-on:click="add('2')">2</button>
                <button class="calculator_field_line_field_white" v-on:click="add('3')">3</button>
                <button class="calculator_field_line_field" v-on:click="add(' + ')">+</button>
            </div>
            <div class="calculator_field_line">
                <button class="calculator_field_line_field" v-on:click="add('.')">,</button>
                <button class="calculator_field_line_field_white" v-on:click="add('0')">0</button>
                <button class="calculator_field_line_doublefield" v-on:click="add(' =')">=</button>
            </div>
        </div>
    </div>
</template>

<script>
    import Components from "../../components"

    export default Components.register({
        name: "Calculator",
        data() {
            return {
                output: "",
                text: "",
                x: 0,
                y: 0,
                oldX: 0,
                oldY: 0,
                startMove: false,
                moving: false,
            }
        },
        methods: {
            add: function(addText) {
                if(this.text.includes("=")){
                    if(addText == " ="){
                        try{
                            this.output = eval(this.text.substring(0, this.text.length - 1))
                        } catch (e){
                            this.output = "Error"
                        }
                    } else {
                        this.text = "";
                        this.text += addText
                    }
                } else {
                    if(addText == " ="){
                        this.text += addText
                        try{
                            this.output = eval(this.text.substring(0, this.text.length - 1))
                        } catch (e){
                            this.output = "Error"
                        }
                    } else {
                        this.text += addText
                    }
                }
            },
            remove: function() {
                if(this.text.substring(this.text.length - 1, this.text.length) == "="){

                } else if(this.text.substring(this.text.length - 1, this.text.length) == " ") {
                    this.text = this.text.substring(0, this.text.length - 3)
                } else {
                    this.text = this.text.substring(0, this.text.length - 1)
                }
            },
            clean: function() {
                this.text = ""
            },
            cleanAll: function() {
                this.text = ""
                this.output = ""
            },
            minimize: function(){
                for(var i=0;i<components.Laptop.openApps.length;i++){
                    if(components.Laptop.openApps[i].name == "Calculator"){
                        components.Laptop.openApps[i].visible = false
                    }
                }
            },
            close: function() {
                for(var i=0;i<components.Laptop.openApps.length;i++){
                    if(components.Laptop.openApps[i].name == "Calculator"){
                        components.Laptop.openApps.splice(i, 1)
                    }
                }
            },
            makeMove: function(){
                var maxZ = 0;
                var isOntop = false;
                for(var i=0;i<components.Laptop.openApps.length;i++){
                    if(components.Laptop.openApps[i].z > maxZ){
                        if(components.Laptop.openApps[i].name == "Calculator"){
                            isOntop = true;
                        } else {
                            maxZ  = components.Laptop.openApps[i].z
                            isOntop = false;
                        }
                    }
                }
                if(!isOntop){
                    for(var i=0;i<components.Laptop.openApps.length;i++){
                        if(components.Laptop.openApps[i].name == "Calculator"){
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
                    if(components.Laptop.openApps[i].name == "Calculator"){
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
                        if(components.Laptop.openApps[i].name == "Calculator"){
                            this.oldX = components.Laptop.openApps[i].x
                            this.oldY = components.Laptop.openApps[i].y
                        }
                    }
                }
                var newX = event.pageX-this.x;
                var newY = event.pageY-this.y;
                if(newX > -100 && newX < 1330){
                    for(var i=0;i<components.Laptop.openApps.length;i++){
                        if(components.Laptop.openApps[i].name == "Calculator"){
                            components.Laptop.openApps[i].x = newX+this.oldX
                            components.Laptop.openApps[i].y = newY+this.oldY
                        }
                    }
                } else {
                    if(newY > -50 && newX < 400){
                        for(var i=0;i<components.Laptop.openApps.length;i++){
                            if(components.Laptop.openApps[i].name == "Calculator"){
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

<style scoped src="../../../style/LaptopApps/calculator.css"></style>