<template>
   <div class="container" v-if="visible">
        <div class="progressbar">
            <div class="d-flex progressbar_bg">
            <div class="progressbar_bar progress-bar progress" v-bind:style="{ width: progressData + '%' }"></div>
            <div class="progressbar_label">{{ progressData.toFixed(2) }}%</div>
            </div>
		</div>
    </div>
</template>

<script>
    import Components from "../components"

    export default Components.register({
        name: "Progressbar",
        data() {
            return {
				progressData: 0.00,
				progressTime: 0,
				maxTime: 100,
				timer: null,     
				visible: false,
            }
        },
		methods: {
			setInvisible: function () {
				this.visible = false;
				this.progressTime = 0
				if(this.timer != null){
					clearInterval(this.timer)
					this.timer = null
				}
				this.progressData = 0
				mp.trigger("hud_allow_windows")
			},
			setProgress: function (state) {
				mp.trigger("hud_disallow_windows")
				this.visible = true
				this.maxTime = state
				this.progressTime = 0
				this.timer = setInterval(this.time, 1000)
			},
			time: function () {
				if (this.timer != null) {
					if (!this.visible) {
						this.timer = null
						clearInterval(this.timer)
					} else {
						this.progressTime++;
						this.progressData = (((this.progressTime / this.maxTime) * 100))
						
						if(this.progressTime == this.maxTime+1){
							this.progressTime = 0
							this.progressData = (((this.progressTime / this.maxTime) * 100))
						}
					}
				}
			},
		},
        mounted: function () {
            this.setInvisible()
        }
    })
</script>

<style scoped src="../../style/progressbar.css"></style>
<style scoped src="../../style/theme/gen/progressbar.css"></style>