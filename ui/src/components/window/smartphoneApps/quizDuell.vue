<template>
    <div class="d-flex sp_phone_bg_sub">
        <div class="sp_phone_content_head_quiz">
            <div class="sp_phone_sub_cat_li flex-fill">Quiz Fight<span class="sp_phone_header_quiz_stats"><button v-if="window == 'mainScreen' || window == 'topListScreen'" v-on:click="changeWindow()" class="sp_phone_header_quiz_stats_button"><i class="fas fa-chart-pie"></i></button></span></div>
        </div>
        <div v-dragscroll="true" class="sp_phone_content_quiz" v-if="window == 'mainScreen'">
            <div class="sp_phone_header_quiz_character">Eingeloggt als: <br><span class="sp_phone_header_quiz_character_name">Zachary Clark</span></br></div>
            <button class="sp_phone_header_quiz_startGame_button">Neues Spiel starten</button>
            <button class="sp_phone_header_quiz_games_button" v-for="openGame in mainScreenData.openGames" v-bind:key="openGame.id" v-on:click="showQuestionWindow(openGame.id)">
                Du bist an der Reihe gegen
                <br><b class="sp_phone_header_quiz_games_button_name">{{ openGame.enemy }}</b></br>
                Du {{ openGame.ownScore }} - {{ openGame.enemyScore }} {{openGame.enemy }}
            </button>
            Warten auf
            <button class="sp_phone_header_quiz_games_button" v-for="waitingGame in mainScreenData.waitingGames" v-bind:key="waitingGame.id">
                Runde {{ waitingGame.round }}
                <br><b class="sp_phone_header_quiz_games_button_name">{{ waitingGame.enemy }}</b></br>
                Du {{ waitingGame.ownScore }} - {{ waitingGame.enemyScore }} {{waitingGame.enemy }}
            </button>
            <button class="sp_phone_header_quiz_createQuestions_button" v-on:click="showQuestionAdd()">Neue Fragen erstellen</button>
        </div>
        <div v-dragscroll="true" class="sp_phone_content_quiz" v-if="window == 'topListScreen'">
            Top Spieler:
            <div>
                <div v-for="top in toplist.top">{{ top.place }}. {{ top.name }} Gewonnen: {{ top.win }} Verloren: {{ top.lose }}</div>
            </div>

            

            Eigene Stats:
            
            <div>Gewonnen: {{ toplist.wins }}</div>
            <div>Verloren: {{ toplist.lose }}</div>
        </div>
        <div v-dragscroll="true" class="sp_phone_content_quiz" v-if="window == 'addQuestionScreen'">
            Frage:
            <input v-model="createQuestion.question">
            Antwort:
                <input v-model="createQuestion.correct">
            Falsch:
                <input v-model="createQuestion.wrong1">
            Falsch:
                <input v-model="createQuestion.wrong2">
            Falsch:
                <input v-model="createQuestion.wrong3">

            <button v-on:click="createNewQuestion()">Erstellen</button>
            <button v-on:click="showMainscreen()">Abbrechen</button>
        </div>
        <div v-dragscroll="true" class="sp_phone_content_quiz" v-if="window == 'showQuestionScreen'">
            <div>{{ question.question }}</div>
            <div>
                {{ question.question }}
            </div>
            <div>
                {{ question.question }}
            </div>
                {{ question.question }}
            </div>
                <div>{{ question.question }}</div>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../../windows.js"
    import { dragscroll } from 'vue-dragscroll'

    export default Windows.register({
        name: 'quiz',
        directives: {
            'dragscroll': dragscroll
        },
        props: {
            data: String
        },
        data() {
            return {
                window: "mainScreen",
                mainScreenData: {
                    name: "Zachary Clark",
                    openGames: [ {  id: 3, enemy: "Toni Marino", ownScore: 3, enemyScore: 3, expire: 10},
                                 {  id: 7, enemy: "Sam Black", ownScore: 1, enemyScore: 1, expire: 23},
                                 {  id: 9, enemy: "Kuni Hazama", ownScore: 2, enemyScore: 2, expire: 53}, ], 
                    waitingGames: [ {  id: 3, enemy: "Toni Marino", ownScore: 3, enemyScore: 3, round: 10},
                                 {  id: 7, enemy: "Sam Black", ownScore: 1, enemyScore: 1, round: 23},
                                 {  id: 9, enemy: "Kuni Hazama", ownScore: 2, enemyScore: 2, round: 53}, ], 
                },
                toplist: {
                    wins: 3,
                    lose: 3,
                    top: [ {  place: 1, name: "Toni Marino 1", wins: 3, lose: 3 },
                           {  place: 2, name: "Toni Marino 2", wins: 3, lose: 3 },
                           {  place: 3, name: "Toni Marino 3", wins: 3, lose: 3 },
                           {  place: 4, name: "Toni Marino 4", wins: 3, lose: 3 },
                           {  place: 5, name: "Toni Marino 5", wins: 3, lose: 3 }, ], 
                },
                createQuestion: {
                    question: "",
                    correct: "",
                    wrong1: "",
                    wrong2: "",
                    wrong3: "",
                },
                question: {
                    question: "Test",
                    correct: "1",
                    wrong1: "2",
                    wrong2: "3",
                    wrong3: "4",
                    posCorrect: 3,
                    posWrong1: 2,
                    posWrong2: 4,
                    posWrong3: 1,
                },
            }
        },
        methods: {
            setDataMainscreen: function(data){
                this.banking = JSON.parse(data)
            },
            changeWindow: function(){
                if(this.window == 'topListScreen'){
                    this.window = 'mainScreen';
                    mp.trigger("quizfight_requestMainscreen");
                }
                else if(this.window == 'mainScreen') {
                    this.window = 'topListScreen';
                    mp.trigger("quizfight_requestToplist");
                }
            },
            showQuestionAdd: function(){
                this.window = 'addQuestionScreen';
            },
            showMainscreen: function(){
                this.window = 'mainScreen';
                mp.trigger("quizfight_requestMainscreen");
            },
            showQuestionWindow: function(quizID){
                this.window = 'showQuestionScreen';
                mp.trigger("quizfight_requestMainscreen");
            },
        },
        mounted: function () {
        }
    })
</script>

<style scoped src="../../../style/smartphone.css"></style>