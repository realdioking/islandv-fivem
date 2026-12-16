<template>
  <div class="fluid-container" v-if="visible">
    <!-- Design „Neu“ (Betreibervorlage 12.12.2026): Geld oben, darunter Funk / Sprachreichweite / Datum+Uhrzeit,
         rechts senkrecht Essen, Trinken, Training – Füllstand als Balken unter dem Symbol. Design „Alt“ unverändert. -->
    <div class="hud hud_n" v-if="$theme.areas.hud === 'new'">
      <div class="hn_money">
        <div class="hn_money_icon"><i class="fas fa-dollar-sign"></i></div>
        <div class="hn_money_amount">{{ formattedMoney }}</div>
      </div>
      <div class="hn_row">
        <div class="hn_tile" :class="{ hn_on: playerData.funk > 0 }" title="Funk">
          <!-- Gesamtprüfung 13.12.2026: lokale SVG statt FA6 vom CDN (RadioIcon.vue) -->
          <i><radio-icon /></i>
          <div class="hn_bar" :style="{ width: playerData.funk > 0 ? '100%' : '0%', background: getFunkColor(playerData.funk) }"></div>
        </div>
        <!-- VOICE 14.12.2026: stumm (/mute, Taste) → durchgestrichenes Mikrofon + „Stumm“ statt Reichweite -->
        <!-- Team-Mute 14.12.2026 (/vmute): „Vom Team stummgeschaltet (noch X min)“ -->
        <div v-if="playerData.muted" class="hn_tile iv_hud_muted_n" :title="teamMuteText || 'Mikrofon stumm'">
          <i class="fas fa-microphone-slash"></i>
          <span class="iv_hud_muted_txt">{{ teamMuteText || 'Stumm' }}</span>
        </div>
        <div v-else class="hn_tile" title="Sprachreichweite">
          <i class="fas fa-volume-up"></i>
          <div class="hn_bar hn_bar_blue" :style="{ width: playerData.voice * 25 + '%' }"></div>
        </div>
        <div class="hn_time">
          <i class="fas fa-clock"></i>
          <div>
            <div class="hn_date">{{ currentDate }}</div>
            <div class="hn_clock">{{ currentTime }}</div>
          </div>
        </div>
      </div>
      <div class="hn_col">
        <div class="hn_tile hn_tile_l" title="Essen">
          <i class="fas fa-hamburger"></i>
          <div class="hn_bar" :style="{ width: playerData.foodLevel + '%', background: newLevelColor(playerData.foodLevel, 'green') }"></div>
        </div>
        <div class="hn_tile hn_tile_l" title="Trinken">
          <i class="fas fa-wine-glass"></i>
          <div class="hn_bar" :style="{ width: playerData.drinkLevel + '%', background: newLevelColor(playerData.drinkLevel, 'blue') }"></div>
        </div>
        <div class="hn_tile hn_tile_l" title="Training">
          <i class="fas fa-dumbbell"></i>
          <div class="hn_bar hn_bar_blue" :style="{ width: getTrainingHeight(playerData.training) + '%' }"></div>
        </div>
      </div>
    </div>
    <div class="hud" v-else>

      <!-- MONEY BOX -->
      <div class="hud_bg hud_money_bg">
        <div class="hud_money_inner">

          <div class="hud_money_icon_box">
            <i class="fas fa-dollar-sign"></i>
          </div>

          <div class="hud_money_text">
            <div class="hud_money_amount">{{ formattedMoney }}</div>
          </div>

          <!-- DATE / TIME -->
          <div class="hud_money_time_bg">
            <div class="hud_status_time_box">
              <div class="hud_status_time_icon">
                <i class="fas fa-clock"></i>
              </div>
              <div>
                <div class="hud_status_date">{{ currentDate }}</div>
                <div class="hud_status_clock">{{ currentTime }}</div>
              </div>
            </div>
          </div>

        </div>
      </div>

      <!-- STATUS ROW (EXAKT MONEY BREITE) -->
      <div class="hud_row hud_status_row_full">

        <!-- FUNK -->
        <div class="hud_bg hud_status_bar">
          <div
            class="hud_bar_radio"
            :style="{
              height: playerData.funk > 0 ? '100%' : '0%',
              backgroundColor: getFunkColor(playerData.funk)
            }"
          ></div>
          <div class="hud_icon_radio">
            <i class="hud_icon"><radio-icon /></i>
          </div>
        </div>
        <!-- VOICE (14.12.2026: stumm → durchgestrichenes Mikrofon + „Stumm“ statt Reichweite) -->
        <div v-if="playerData.muted" class="hud_bg hud_status_bar iv_hud_muted_o" :title="teamMuteText || 'Mikrofon stumm'">
          <div class="hud_icon_volume">
            <i class="fas fa-microphone-slash hud_icon"></i>
          </div>
          <span class="iv_hud_muted_txt">{{ teamMuteText ? 'Team' : 'Stumm' }}</span>
          <!-- Team-Mute 14.12.2026: voller Text als Schild unter dem Feld (das Feld selbst ist zu schmal) -->
          <span v-if="teamMuteText" class="iv_hud_teammute_o">{{ teamMuteText }}</span>
        </div>
        <div v-else class="hud_bg hud_status_bar">
          <div
            class="hud_bar_volume"
            :style="{ height: playerData.voice * 25 + '%' }"
          ></div>
          <div class="hud_icon_volume">
            <i class="fas fa-microphone hud_icon"></i>
          </div>
        </div>

        <!-- ESSEN -->
        <div class="hud_bg hud_status_bar">
          <div
            class="hud_bar_food"
            :style="{
              height: playerData.foodLevel + '%',
              backgroundColor: getFoodColor(playerData.foodLevel)
            }"
          ></div>
          <div class="hud_icon_food">
            <i class="fas fa-hamburger hud_icon"></i>
          </div>
        </div>

        <!-- TRINKEN -->
        <div class="hud_bg hud_status_bar">
          <div
            class="hud_bar_drink"
            :style="{
              height: playerData.drinkLevel + '%',
              backgroundColor: getDrinkColor(playerData.drinkLevel)
            }"
          ></div>
          <div class="hud_icon_drink">
            <i class="fas fa-wine-glass hud_icon"></i>
          </div>
        </div>

        <!-- TRAINING (BREITER) -->
        <div class="hud_bg hud_status_bar hud_training_wide">
          <div
            class="hud_bar_training"
            :style="{ height: getTrainingHeight(playerData.training) + '%' }"
          ></div>
          <div class="hud_icon_training">
            <i class="fas fa-dumbbell hud_icon"></i>
          </div>
        </div>

      </div>

    </div>
  </div>
</template>

<script>
import Components from "../components"
import RadioIcon from "./RadioIcon"

export default Components.register({
  name: "Stats",
  components: { RadioIcon },

  data() {
    return {
      playerData: {
        funk: 0,
        voice: 1,
        muted: false,
        /** Ende eines Team-Mutes (Client-Uhr, ms; 0 = keiner) */
        teamMuteEnd: 0,
        foodLevel: 0,
        drinkLevel: 0,
        training: 0,
        money: 0
      },
      currentDate: "",
      currentTime: "",
      nowTick: Date.now(),
      visible: true,
      dateInterval: null
    }
  },

  computed: {
    formattedMoney() {
      return Number(this.playerData.money || 0).toLocaleString("de-DE")
    },
    /** Team-Mute (/vmute): Restzeit in Minuten (aufgerundet), läuft mit dem Sekundentakt der Uhr herunter */
    teamMuteText() {
      if (!this.playerData.muted || !this.playerData.teamMuteEnd) return ""
      const left = this.playerData.teamMuteEnd - this.nowTick
      if (left <= 0) return ""
      return "Vom Team stummgeschaltet (noch " + Math.max(1, Math.ceil(left / 60000)) + " min)"
    }
  },

  methods: {
    setRemainingTime(seconds) {
      this.playerData.remainingSeconds = Math.max(0, seconds)
      this.startTimer()
    },

    startTimer() {
      if (this.timerInterval) return
      this.timerInterval = setInterval(() => {
        if (this.playerData.remainingSeconds > 0) {
          this.playerData.remainingSeconds--
        } else {
          clearInterval(this.timerInterval)
          this.timerInterval = null
        }
      }, 1000)
    },
    setVoice(data) { this.playerData.voice = data },
    setMuted(on, teamSeconds) {
      this.playerData.muted = on === true
      // Team-Mute 14.12.2026: Restsekunden vom Server (0 = kein Team-Mute); das Ende meldet der Server erneut
      const secs = Number(teamSeconds) || 0
      this.playerData.teamMuteEnd = secs > 0 ? Date.now() + secs * 1000 : 0
      this.nowTick = Date.now()
    },
    setHealthLevel(food, drink) {
      this.playerData.foodLevel = food
      this.playerData.drinkLevel = drink
    },
    setTraining(level) { this.playerData.training = level },
    setMoney(amount) { this.playerData.money = amount },
    toggle() { this.visible = !this.visible },
    setVisible(state) { this.visible = state },

    getTrainingHeight(value) {
      const min = 80
      const max = 125
      if (value <= min) return 0
      if (value >= max) return 100
      return ((value - min) / (max - min)) * 100
    },

    updateDateTime() {
      const now = new Date()
      this.nowTick = now.getTime()
      this.currentDate = now.toLocaleDateString("de-DE")
      this.currentTime = now.toLocaleTimeString("de-DE", {
        hour: "2-digit",
        minute: "2-digit"
      })
    },
    setFunk(data) { this.playerData.funk = data === false ? 0 : data },
    getFunkColor(status) {
      if (status === 1 || status === 2) return "rgba(67,171,54,0.8)"
      if (status === 3) return "rgba(255,140,0,0.8)"
      return "transparent"
    },

    getFoodColor(level) {
      if (level <= 15) return "rgba(171,54,54,0.8)"
      if (level <= 30) return "rgba(171,171,54,0.8)"
      return "rgba(67,171,54,0.4)"
    },

    /** Design „Neu“: kräftige Balkenfarbe, bei wenig Vorrat gelb bzw. rot */
    newLevelColor(level, base) {
      if (level <= 15) return "#ef4444"
      if (level <= 30) return "#facc15"
      return base === "green" ? "#22c55e" : "#4f6c82"
    },

    getDrinkColor(level) {
      if (level <= 15) return "rgba(171,54,54,0.8)"
      if (level <= 30) return "rgba(171,171,54,0.8)"
      return "rgba(54,125,171,0.4)"
    }
  },

  mounted() {
    if (this.playerData.remainingSeconds > 0) this.startTimer()
    this.updateDateTime()
    this.dateInterval = setInterval(this.updateDateTime, 1000)
  },

  beforeUnmount() {
    clearInterval(this.timerInterval)
    clearInterval(this.dateInterval)
  }
})
</script>

<style scoped src="../../style/hud.css"></style>
<style scoped src="../../style/theme/windows/hud.css"></style>

<style scoped>
/* VOICE 14.12.2026: Anzeige „stumm“ (Alt- und Neu-Design) */
.iv_hud_muted_txt { font-weight: 700; color: #ff6b6b; line-height: 1; }
.iv_hud_muted_n { width: auto; padding: 0 0.9vh; gap: 0.6vh; color: #ff6b6b; }
.iv_hud_muted_n .iv_hud_muted_txt { font-size: 1.3vh; }
.iv_hud_muted_o .hud_icon { color: #ff6b6b; }
.iv_hud_muted_o .hud_icon_volume { top: 42%; }
.iv_hud_muted_o .iv_hud_muted_txt { position: absolute; left: 0; right: 0; bottom: 0.3vh; text-align: center; font-size: 0.95vh; }
/* Team-Mute 14.12.2026 (/vmute): Schild mit Restzeit unter dem Mikrofonfeld im Design „Alt“ (HUD oben rechts → nach links auslaufend) */
.iv_hud_muted_o { overflow: visible; }
.iv_hud_teammute_o { position: absolute; top: calc(100% + 0.4vh); right: 0; white-space: nowrap; padding: 0.3vh 0.8vh; border-radius: 0.5vh; background: rgba(20, 20, 24, 0.85); color: #ff6b6b; font-weight: 700; font-size: 1.1vh; pointer-events: none; }
</style>
