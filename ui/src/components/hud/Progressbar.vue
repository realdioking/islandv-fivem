<template>
  <transition name="pb_fade">
   <div class="container" v-if="visible">
        <div class="progressbar">
            <div class="d-flex progressbar_bg">
            <div class="progressbar_bar progress-bar progress" v-bind:style="{ width: progressData + '%' }"></div>
            <div class="progressbar_label">{{ progressData.toFixed(2) }}%</div>
            </div>
		</div>
    </div>
  </transition>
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
				// Ein neuer Balken ersetzt den alten (vorher liefen beide Intervalle weiter)
				if (this.timer != null) clearInterval(this.timer)
				this.progressData = 0
				this.visible = true
				this.maxTime = state
				this.progressTime = 0
				this.timer = setInterval(this.time, 1000)
			},
			time: function () {
				if (this.timer != null) {
					if (!this.visible) {
						clearInterval(this.timer)
						this.timer = null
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
<style scoped>
/* Balken läuft gleichmäßig zwischen den Sekundenschritten; beim Ende/Abbruch weich ausblenden */
.progressbar_bar { transition: width 1s linear; }
.pb_fade-leave-active { transition: opacity 0.35s ease; animation: none; }
.pb_fade-leave-to { opacity: 0; }
</style>
