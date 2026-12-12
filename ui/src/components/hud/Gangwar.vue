<template>
      <div class="container" v-if="visible">
            <div class="gw_bg gw_pos">
                <div class="d-flex gw_content" v-if="gangwarData != []">
                    <div class="d-flex gw_points_team1">{{ gangwarData.attackerpoint }}</div>
                    <div class="d-flex gw_name_team1">Angreifer</div>
                    <div class="d-flex gw_time">
                        <span style='color: red;' v-if="parseInt(this.gangwarData.restTime / 60) > 12">{{ time }}</span>
                        <span style='color: yellow;' v-else-if="parseInt(this.gangwarData.restTime / 60) <= 12  && (parseInt(this.gangwarData.restTime / 60) >= 10)">{{ time }}</span>
                        <span style='color: rgb(255, 255, 255);' v-else>{{ time }}</span>
                    </div>
                    <div class="d-flex gw_name_team2">Verteidiger</div>
                    <div class="d-flex gw_points_team2">{{ gangwarData.defenderpoint }}</div>
                </div>
            </div>
        </div>
</template>

<script>
    import Components from "../components"

    export default Components.register({
        name: "Gangwar",
        data() {
            return {
                visible: false,
                gangwarData: [],
                /*gangwar: {
                    attackerpoint: 33,
                    defenderpoint: 50,
                    restTime: 61,
                },*/
                time: ""
            }  
        },
        methods: {
            setData: function (data) {
                this.gangwarData = JSON.parse(data)
                this.setTime()
                this.visible = true
            },
            setTime: function () {
                this.time = ""
                this.time += this.gangwarData.restTime / 60 > 0 ? parseInt(this.gangwarData.restTime / 60) : "0"
                this.time += ":"
                this.time += this.gangwarData.restTime % 60 >= 10 ? parseInt(this.gangwarData.restTime % 60) : "0" + parseInt(this.gangwarData.restTime % 60)
            },
            setInvisible(){
                this.visible = false
            },
        },
    });
</script>

<style scoped src="../../style/gangwar.css"></style>
<style scoped src="../../style/theme/gen/gangwar.css"></style>