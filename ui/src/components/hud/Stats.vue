<template>
  <div class="fluid-container" v-if="visible">
    <!-- HUDKLASSIK 18.12.2026 (Betreiber: „das war das originale islandv hud und da möchte ich wieder haben, über der
         minimap“, Vorlage: zwei Screenshots des alten IslandV-HUD): senkrechte Kacheln links über der Minimap – von
         unten nach oben Bargeld, Funk, Sprachreichweite, Trinken, Essen; Füllstand von unten. Sprachreichweite füllt sich
         in 3 Stufen, Stufe 4 (Megafon) bleibt voll mit Megafon-Symbol. Beide Designs (Farben je Design).
         Abnahme 18.12.2026: Training oben über Essen; Lautsprecher-Wellen je Stufe (1–3); Datum/Uhrzeit entfällt.
         Ersetzt die bisherigen Layouts (Geldbox oben rechts mit Statusreihe bzw. Design „Neu“ mit Kacheln). -->
    <div class="hc" :class="{ hc_new: $theme.areas.hud === 'new' }">
      <div class="hc_tile" title="Training">
        <div class="hc_fill hc_fill_training" :style="{ height: getTrainingHeight(playerData.training) + '%' }"></div>
        <i class="fas fa-dumbbell"></i>
      </div>
      <div class="hc_tile" title="Essen">
        <div class="hc_fill" :style="{ height: playerData.foodLevel + '%', background: classicLevelColor(playerData.foodLevel) }"></div>
        <i class="fas fa-hamburger"></i>
      </div>
      <div class="hc_tile" title="Trinken">
        <div class="hc_fill" :style="{ height: playerData.drinkLevel + '%', background: classicLevelColor(playerData.drinkLevel) }"></div>
        <i class="fas fa-wine-glass"></i>
      </div>
      <div v-if="playerData.muted" class="hc_tile hc_muted" :title="teamMuteText || 'Mikrofon stumm'">
        <i class="fas fa-microphone-slash"></i>
        <span v-if="teamMuteText" class="hc_label">{{ teamMuteText }}</span>
      </div>
      <div v-else class="hc_tile" :title="'Sprachreichweite ' + voiceStage + '/4'">
        <div class="hc_fill hc_fill_voice" :style="{ height: voiceFill + '%' }"></div>
        <i v-if="voiceStage >= 4" class="fas fa-bullhorn"></i>
        <!-- Lautsprecher mit so vielen Wellen wie Stufen (1–3); FA5 hat höchstens 2, daher lokale SVG -->
        <svg v-else class="hc_speaker" viewBox="0 0 64 48" aria-hidden="true">
          <path d="M4 17h10l14-12v38L14 31H4z" />
          <path v-for="n in voiceStage" :key="n" class="hc_wave" :d="waveArc(n)" />
        </svg>
      </div>
      <div class="hc_tile" title="Funk">
        <div class="hc_fill" :style="{ height: playerData.funk > 0 ? '100%' : '0%', background: getFunkColor(playerData.funk) }"></div>
        <i class="fas fa-microphone"></i>
      </div>
      <div class="hc_money" title="Bargeld">
        <i class="fas fa-dollar-sign"></i><span>{{ formattedMoney }}</span>
      </div>
    </div>
  </div>
</template>

<script>
import Components from "../components"

export default Components.register({
  name: "Stats",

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
    /** HUDKLASSIK: Stufe 1–4 (stats_voiceRange) */
    voiceStage() {
      return Math.max(1, Math.min(4, Number(this.playerData.voice) || 1))
    },
    /** Stufen 1–3 füllen das Feld zu einem, zwei, drei Dritteln; Megafon (4) bleibt voll */
    voiceFill() {
      return this.voiceStage >= 3 ? 100 : Math.round((this.voiceStage / 3) * 100)
    },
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

    /** Sekundentakt für die Team-Mute-Restzeit */
    updateDateTime() {
      this.nowTick = Date.now()
    },
    /** HUDKLASSIK: n-te Schallwelle (Bogen) rechts vom Lautsprecher */
    waveArc(n) {
      const r = 6 + n * 8
      const dy = Math.round(r * 0.78)
      return "M" + (30 + r * 0.62).toFixed(1) + " " + (24 - dy) + " A" + r + " " + r + " 0 0 1 " + (30 + r * 0.62).toFixed(1) + " " + (24 + dy)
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

    /**
     * HUDKLASSIK (Betreiber 18.12.2026: „essen und trinken sollen bei 100% grün sein und bis 0% rot werden“):
     * stufenloser Verlauf grün (100 %) → gelb → rot (0 %), für Essen und Trinken gleich
     */
    classicLevelColor(level) {
      const l = Math.max(0, Math.min(100, Number(level) || 0))
      return "hsla(" + Math.round(l * 1.2) + ", 62%, 42%, 0.88)"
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


<style scoped>
/* HUDKLASSIK 18.12.2026: Kacheln links über der GTA-Minimap (Standard-Minimap unten links, ca. 18vh hoch) */
.hc { position: fixed; left: 0.9vh; bottom: 22.5vh; display: flex; flex-direction: column; gap: 1.1vh; pointer-events: none; z-index: 1; }
.hc_tile { position: relative; width: 3.4vh; height: 3.4vh; border-radius: 0.45vh; overflow: hidden; background: rgba(40, 44, 50, 0.72); box-shadow: 0 0.15vh 0.5vh rgba(0, 0, 0, 0.45); display: flex; align-items: center; justify-content: center; }
.hc_fill { position: absolute; left: 0; right: 0; bottom: 0; transition: height 0.4s ease, background 0.4s ease; }
.hc_fill_voice { background: rgba(170, 60, 60, 0.85); }
.hc_fill_training { background: rgba(79, 108, 130, 0.92); } /* IslandV-Farbe (tokens.css --iv-accent-rgb) */
.hc_speaker { position: relative; width: 2.3vh; height: 1.75vh; filter: drop-shadow(0 0.1vh 0.3vh rgba(0, 0, 0, 0.6)); }
.hc_speaker path { fill: #fff; }
.hc_speaker .hc_wave { fill: none; stroke: #fff; stroke-width: 5; stroke-linecap: round; }
.hc_tile i { position: relative; color: #fff; font-size: 1.7vh; text-shadow: 0 0.1vh 0.3vh rgba(0, 0, 0, 0.6); }
.hc_muted i { color: #ff6b6b; }
.hc_label { position: absolute; left: calc(100% + 0.6vh); top: 50%; transform: translateY(-50%); white-space: nowrap; padding: 0.3vh 0.8vh; border-radius: 0.5vh; background: rgba(20, 20, 24, 0.85); color: #ff6b6b; font-weight: 700; font-size: 1.1vh; }
.hc_tile:has(.hc_label) { overflow: visible; }
.hc_money { display: flex; align-items: center; gap: 0.6vh; height: 3vh; padding: 0 1vh; border-radius: 0.45vh; background: rgba(40, 44, 50, 0.72); box-shadow: 0 0.15vh 0.5vh rgba(0, 0, 0, 0.45); color: #fff; font-weight: 700; font-size: 1.45vh; white-space: nowrap; align-self: flex-start; }
.hc_money i { color: #5fbf5a; }
/* Design „Neu“: Farben der neuen Oberfläche */
.hc_new .hc_tile, .hc_new .hc_money { background: rgba(18, 24, 32, 0.78); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 0.8vh; }
.hc_new .hc_fill_voice { background: #4f6c82; }
.hc_new .hc_money i { color: #22c55e; }
</style>
<style scoped src="../../style/theme/gen/components/hud/Stats.css"></style>
