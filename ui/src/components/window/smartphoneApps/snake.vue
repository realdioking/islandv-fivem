<template>
    <div class="sp_phone_content_snake"> 
        <div class="sp_phone_content_snake_mainscreen" v-if="windowName == 'mainscreen'">
            <div class="sp_phone_content_snake_mainscreen_title">Ringle</div>
            <div class="sp_phone_content_snake_mainscreen_subtitle">Leerzeichen zum starten</div>
        </div>
        <div class="sp_phone_content_snake_mainscreen_game" v-if="windowName == 'game'">
            <canvas id="gc" class="sp_phone_content_snake_mainscreen_game_window"></canvas>
            <div v-if="gameOver" class="sp_phone_content_snake_mainscreen_game_window_gameOver">
                <div class="sp_phone_content_snake_mainscreen_game_window_gameOver_title">Game Over</div>
                <div class="sp_phone_content_snake_mainscreen_game_window_gameOver_subtitle">Leerzeichen zum starten</div>
            </div>
            <div v-if="showText" class="sp_phone_content_snake_mainscreen_game_stats">
                <div class="sp_phone_content_snake_mainscreen_game_text">Maximale Länge: <span class="sp_phone_content_snake_mainscreen_game_value">{{ maxTail }}</span></div>
                <div class="sp_phone_content_snake_mainscreen_game_text">Aktuelle Länge: <span class="sp_phone_content_snake_mainscreen_game_value">{{ tail }}</span></div>
                <div class="sp_phone_content_snake_mainscreen_game_text">Geschwindigkeit: <span class="sp_phone_content_snake_mainscreen_game_value">{{ parseInt(1000-(1000/(9+((tail-5)/3)))) }}</span></div>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../../windows.js"
    import { dragscroll } from 'vue-dragscroll'

    export default Windows.register({
        name: 'snake',
        directives: {
            'dragscroll': dragscroll
        },
        props: {
            data: String
        },
        data() {
            return {
                windowName: 'mainscreen',
                px: 4,
                py: 4,
                gs: 15,
                tx: 19,
                ty: 30,
                ax: 4,
                ay: 4,
                xv: 0,
                yv: 0,
                trail: [],
                tail: 5,
                maxTail: 5,
                showText: false,
                lastInput: "",
                gameOver: false,
                gameTimer: null // Audit 12.12.2026: ID der setTimeout-Kette
            }
        },
        methods: {
            startGame: function(){  
                this.windowName = "game"
                // Audit 12.12.2026: Timer-ID merken (Abbruch beim Schließen), this statt components.snake
                clearTimeout(this.gameTimer)
                this.gameTimer = setTimeout(() => {
                    this.start();
                    this.showText = true;
                    this.gameOver = false;
                }, 1000);
            },
            start: function(){
                clearTimeout(this.gameTimer)
                this.gameTimer = setTimeout(() => { this.game(); }, 1000/(9+((this.tail-5)/3)));
            },
            game: function(){
                var canv = document.getElementById("gc")
                if (!canv) return // Audit 12.12.2026: Spiel bereits geschlossen
                var ctx = canv.getContext("2d")

                this.px+=this.xv;
                this.py+=this.yv;
                if(this.px<0) {
                    this.px= this.tx-1;
                }
                if(this.px>this.tx-1) {
                    this.px= 0;
                }
                if(this.py<0) {
                    this.py= this.ty-1;
                }
                if(this.py>this.ty-1) {
                    this.py= 0;
                }
                ctx.fillStyle="black";
                ctx.fillRect(0,0,canv.width,canv.height);
                ctx.fillStyle="lime";

                for(var i=0;i<this.trail.length;i++) {
                    ctx.fillRect(this.trail[i].x*this.gs,(this.trail[i].y*this.gs)/3,this.gs,this.gs/3);
                    if(this.trail[i].x==this.px && this.trail[i].y==this.py) {
                        this.tail = 5;
                    }
                }
                this.trail.push({x:this.px,y:this.py});
                while(this.trail.length>this.tail) {
                    this.trail.shift();
                }
                
                if(this.maxTail < this.tail) this.maxTail = this.tail

                if(this.ax==this.px && this.ay==this.py) {
                    this.tail++;
                    this.ax=Math.floor(Math.random()*this.tx);
                    this.ay=Math.floor(Math.random()*this.ty);
                }
                ctx.fillStyle="red";
                ctx.fillRect(this.ax*this.gs,(this.ay*this.gs)/3,this.gs,this.gs/3);

                this.start()
            },
            onKeyPress: function (event) {
                switch (event.keyCode) {
                    case 32:
                        if (this.windowName == "mainscreen"){
                            this.startGame()
                        }
                        if (this.gameOver){
                            this.startGame()
                        }
                        break
                        case 37:
                            if(this.lastInput != "ArrowRight"){
                                this.xv=-1;this.yv=0; this.lastInput = "ArrowLeft";
                            }
                            break;
                        case 38:
                            if(this.lastInput != "ArrowDown"){
                                this.xv=0;this.yv=-1; this.lastInput = "ArrowUp";
                            }
                            break;
                        case 39:
                            if(this.lastInput != "ArrowLeft"){
                                this.xv=1;this.yv=0; this.lastInput = "ArrowRight";
                            }
                            break;
                        case 40:
                            if(this.lastInput != "ArrowUp"){
                                this.xv=0;this.yv=1; this.lastInput = "ArrowDown";
                            }
                            break;
                }
            },
        },
        mounted: function () {
        },
        created: function () {
            window.addEventListener("keydown", this.onKeyPress)
        },
        beforeDestroy: function () {
            clearTimeout(this.gameTimer) // Audit 12.12.2026
            this.gameTimer = null
        },
        destroyed: function () {
            window.removeEventListener("keydown", this.onKeyPress)
        }
    })
</script>

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>