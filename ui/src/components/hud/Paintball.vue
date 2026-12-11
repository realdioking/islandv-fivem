<template>
    <div class="fluid-container">
        <div class="paintball_pos">
            <div class="paintball_bg">
                <div class="paintball_top">Paintball</div>

                <div class="paintball_content">
                    <div class="paintball_playerlist">
                        <div class="paintball_playerlist_top">
                            Topliste:
                        </div>
                        <div class="paintball_playerlist_content" v-if="sortedMemberlist != null">
                            <div v-for="(members, index) in sortedMemberlist" :key="members.kills">
                                <div class="paintball_content_left">{{index+1}}. {{members.name}}</div>
                                <div class="paintball_content_right">{{members.kills}} Treffer</div></br>
                            </div>
                        </div>
                    </div>
                    <div class="paintball_playerlist">
                        <div class="paintball_playerlist_top">
                            Statistik:
                        </div>
                        <div class="paintball_playerlist_content">
                            <div>
                                <div class="paintball_content_left">Treffer:</div>
                                <div class="paintball_content_right">{{paintballData.ownKills}} Treffer</div>
                            </div></br>
                            <div>
                                <div class="paintball_content_left">Restliche Zeit:</div>
                                <div class="paintball_content_right">{{parseInt(paintballData.time/60)}}{{(paintballData.time/60) == 1 ? " Minute" : " Minuten"}}</div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
    import Components from "../components"

    export default Components.register({
        name: "Paintball",
        props: {
            data: String
        },
        data() {
            return {
                paintballData: JSON.parse(this.data),
                /*paintballData: {
                    member: [
                        { name: "Toni Marino", kills: 3 }, 
                        { name: "Zachary Clark", kills: 5 }, 
                        { name: "Hikaru Hazama", kills: 4 }, 
                        { name: "Pac White", kills: 0 }, 
                        { name: "John Hunter", kills: 1 }, 
                    ],
                    ownKills: 2,
                    time: 182
                },*/
                sortedMemberlist: [],
            }
        },
        methods: {
            time: function () {
                if (this.timer != null) {
                    for (var i = 0; i < this.notes.length; i++) {
                        if ((this.notes[i].time - 250) <= 0) {
                            this.notes.splice(i, 1)
                        } else {
                            this.notes[i].time -= 250;
                        }
                    }
                }
            },
            setData: function (data) {
                this.paintballData = null
                this.paintballData = JSON.parse(data)
                this.sortedMemberlist = []
                this.checkTop()
            },
            checkTop: function () {
                var len = this.paintballData.member.length;
                for (var i = 0; i < len ; i++) {
                    for(var j = 0 ; j < len - i - 1; j++){ // this was missing
                        if (this.paintballData.member[j].kills < this.paintballData.member[j + 1].kills) {
                            // swap
                            var temp = this.paintballData.member[j];
                            this.paintballData.member[j] = this.paintballData.member[j+1];
                            this.paintballData.member[j + 1] = temp;
                        }
                    }
                }

                if(this.sortedMemberlist  != []){
                    var spacer = []
                    var max = 5;
                    if(this.paintballData.member.length < 5)
                    max = this.paintballData.member.length;
                    
                    for(var i = 0; i < max; i++){
                        spacer.push(this.paintballData.member[i])
                    }

                    this.sortedMemberlist = spacer;
                }
            }
        },
        mounted: function () {
            this.checkTop()
            //this.timer = setInterval(this.time, 250)
        }
    })
</script>

<style scoped src="../../style/paintball.css"></style>
<!-- 
components.Paintball.setData('{"member":[{"place":3,"name":"Toni Marino","kills":3},{"place":1,"name":"Zachary Clark","kills":5},{"place":2,"name":"Hikaru Hazama","kills":4},{"place":5,"name":"Pac White","kills":0},{"place":4,"name":"John Hunter","kills":1}],"ownKills":2,"time":10}');
-->