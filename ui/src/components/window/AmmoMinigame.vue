<template>
  <div class="ammo-minigame" v-if="visible">
    <div class="ammo-minigame__overlay">
      <div class="ammo-minigame__box">
        <div class="ammo-minigame__title">Munitionsauswertung</div>

        <!-- Typ 1: Klicke wenn der Balken in der grünen Zone ist -->
        <div v-if="gameType === 1" class="ammo-minigame__game">
          <p>Klicke, wenn der Balken in der grünen Zone ist!</p>
          <div class="ammo-minigame__bar-bg">
            <div class="ammo-minigame__zone" :style="zoneStyle"></div>
            <div class="ammo-minigame__runner" :style="runnerStyle"></div>
          </div>
          <button class="ammo-minigame__btn" @click="checkZone(1)">JETZT!</button>
        </div>

        <!-- Typ 2: Code eingeben (4 Ziffern) -->
        <div v-if="gameType === 2" class="ammo-minigame__game">
          <p>Gib den Code ein: {{ codeToType }}</p>
          <input ref="codeInput" v-model="codeInput" maxlength="4" class="ammo-minigame__input" placeholder="****" />
          <button class="ammo-minigame__btn" @click="checkCode">Prüfen</button>
        </div>

        <!-- Typ 3: Reihenfolge merken (3 Klicks) -->
        <div v-if="gameType === 3" class="ammo-minigame__game">
          <p>Merke dir die Reihenfolge und klicke nach!</p>
          <div class="ammo-minigame__seq">
            <button v-for="(n, i) in 3" :key="i" class="ammo-minigame__seq-btn" :class="{ lit: sequenceShow[i] }" @click="seqClick(i)">{{ i + 1 }}</button>
          </div>
          <p v-if="phase === 'watch'">Beobachten...</p>
          <p v-else>Dein Zug</p>
        </div>

        <!-- Typ 4: Slider ins Ziel -->
        <div v-if="gameType === 4" class="ammo-minigame__game">
          <p>Stoppe den Slider in der grünen Zone!</p>
          <div class="ammo-minigame__slider-bg">
            <div class="ammo-minigame__slider-zone" :style="sliderZoneStyle"></div>
            <div class="ammo-minigame__slider-knob" :style="sliderKnobStyle"></div>
          </div>
          <button class="ammo-minigame__btn" @click="checkSlider">Stopp!</button>
        </div>

        <!-- Typ 5: Multiple Choice -->
        <div v-if="gameType === 5" class="ammo-minigame__game">
          <p>Wähle die richtige Aussage:</p>
          <button v-for="(opt, i) in options" :key="i" class="ammo-minigame__opt" @click="checkOption(i)">{{ opt }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import Components from '../components'

export default Components.register({
  name: 'AmmoMinigame',
  props: ['data'],
  mounted() {
    if (this.data) this.show(this.data)
  },
  watch: {
    data(v) { if (v) this.show(v) }
  },
  data() {
    return {
      visible: false,
      gameType: 1,
      // Typ 1
      runnerPos: 0,
      zoneStart: 35,
      zoneEnd: 45,
      runnerDir: 1,
      runnerInterval: null,
      // Typ 2
      codeToType: '1234',
      codeInput: '',
      // Typ 3
      sequence: [],
      sequenceShow: [false, false, false],
      phase: 'watch',
      seqIndex: 0,
      // Typ 4
      sliderPos: 50,
      sliderTargetStart: 40,
      sliderTargetEnd: 60,
      sliderInterval: null,
      // Typ 5
      options: ['Falsch', 'Richtig', 'Falsch'],
      correctIndex: 1
    }
  },
  computed: {
    zoneStyle() {
      return { left: this.zoneStart + '%', width: (this.zoneEnd - this.zoneStart) + '%' }
    },
    runnerStyle() {
      return { left: this.runnerPos + '%' }
    },
    sliderZoneStyle() {
      return { left: this.sliderTargetStart + '%', width: (this.sliderTargetEnd - this.sliderTargetStart) + '%' }
    },
    sliderKnobStyle() {
      return { left: this.sliderPos + '%' }
    }
  },
  methods: {
    show(type) {
      this.visible = true
      this.gameType = Math.min(5, Math.max(1, parseInt(type, 10) || 1))
      this.$nextTick(() => this.startGame())
    },
    dismiss() {
      this.visible = false
      this.stopAll()
    },
    stopAll() {
      if (this.runnerInterval) clearInterval(this.runnerInterval)
      if (this.sliderInterval) clearInterval(this.sliderInterval)
      this.runnerInterval = null
      this.sliderInterval = null
    },
    startGame() {
      this.stopAll()
      if (this.gameType === 1) this.startRunner()
      if (this.gameType === 2) {
        this.codeToType = String(1000 + Math.floor(Math.random() * 9000))
        this.codeInput = ''
      }
      if (this.gameType === 3) this.startSequence()
      if (this.gameType === 4) this.startSlider()
      if (this.gameType === 5) {
        this.options = ['Die Probe war kontaminiert.', 'Die Kugel stammt aus einer Schusswaffe.', 'Das Labor ist geschlossen.']
        this.correctIndex = 1
        const correct = this.options[this.correctIndex]
        this.options = this.options.sort(() => Math.random() - 0.5)
        this.correctIndex = this.options.indexOf(correct)
      }
    },
    startRunner() {
      this.runnerPos = 0
      this.zoneStart = 25 + Math.random() * 40
      this.zoneEnd = this.zoneStart + 15
      this.runnerDir = 1
      this.runnerInterval = setInterval(() => {
        this.runnerPos += this.runnerDir * 2
        if (this.runnerPos >= 100) this.runnerDir = -1
        if (this.runnerPos <= 0) this.runnerDir = 1
      }, 50)
    },
    checkZone() {
      const ok = this.runnerPos >= this.zoneStart && this.runnerPos <= this.zoneEnd
      this.finish(ok)
    },
    checkCode() {
      this.finish(this.codeInput === this.codeToType)
    },
    startSequence() {
      this.sequence = []
      for (let i = 0; i < 3; i++) this.sequence.push(Math.floor(Math.random() * 3))
      this.sequenceShow = [false, false, false]
      this.phase = 'watch'
      this.seqIndex = 0
      let idx = 0
      const t = setInterval(() => {
        if (idx > 0) this.$set(this.sequenceShow, this.sequence[idx - 1], false)
        if (idx >= 3) {
          clearInterval(t)
          this.phase = 'input'
          return
        }
        this.$set(this.sequenceShow, this.sequence[idx], true)
        idx++
      }, 600)
    },
    seqClick(i) {
      if (this.phase !== 'input') return
      if (i !== this.sequence[this.seqIndex]) {
        this.finish(false)
        return
      }
      this.seqIndex++
      if (this.seqIndex >= 3) this.finish(true)
    },
    startSlider() {
      this.sliderPos = 50
      this.sliderTargetStart = 30 + Math.random() * 40
      this.sliderTargetEnd = this.sliderTargetStart + 20
      this.sliderInterval = setInterval(() => {
        this.sliderPos += (Math.random() - 0.5) * 8
        if (this.sliderPos < 0) this.sliderPos = 0
        if (this.sliderPos > 100) this.sliderPos = 100
      }, 80)
    },
    checkSlider() {
      const ok = this.sliderPos >= this.sliderTargetStart && this.sliderPos <= this.sliderTargetEnd
      this.finish(ok)
    },
    checkOption(i) {
      this.finish(i === this.correctIndex)
    },
    finish(success) {
      this.stopAll()
      this.visible = false
      if (typeof mp !== 'undefined' && mp.trigger) mp.trigger('ammo_minigame_result', success)
    }
  }
})
</script>

<style scoped>
.ammo-minigame { position: fixed; inset: 0; z-index: 9999; }
.ammo-minigame__overlay { position: absolute; inset: 0; background: rgba(0,0,0,0.7); display: flex; align-items: center; justify-content: center; }
.ammo-minigame__box { background: #2a2a2a; padding: 24px; border-radius: 8px; min-width: 320px; color: #eee; }
.ammo-minigame__title { font-size: 18px; margin-bottom: 16px; text-align: center; }
.ammo-minigame__game p { margin-bottom: 12px; }
.ammo-minigame__bar-bg { height: 24px; background: #111; border-radius: 4px; position: relative; margin: 12px 0; }
.ammo-minigame__zone { position: absolute; top: 0; bottom: 0; background: rgba(0,255,0,0.4); border-radius: 4px; }
.ammo-minigame__runner { position: absolute; top: 0; width: 4px; height: 100%; background: #fff; border-radius: 2px; transform: translateX(-50%); }
.ammo-minigame__input { width: 100px; padding: 8px; font-size: 18px; text-align: center; margin: 8px 0; }
.ammo-minigame__btn, .ammo-minigame__opt { display: block; width: 100%; padding: 10px; margin: 6px 0; background: #444; color: #fff; border: none; border-radius: 4px; cursor: pointer; }
.ammo-minigame__btn:hover, .ammo-minigame__opt:hover { background: #555; }
.ammo-minigame__seq { display: flex; gap: 12px; justify-content: center; margin: 12px 0; }
.ammo-minigame__seq-btn { width: 56px; height: 56px; border: 2px solid #555; border-radius: 8px; background: #333; color: #999; font-size: 20px; }
.ammo-minigame__seq-btn.lit { background: #6a6; color: #fff; }
.ammo-minigame__slider-bg { height: 28px; background: #111; border-radius: 4px; position: relative; margin: 12px 0; }
.ammo-minigame__slider-zone { position: absolute; top: 0; bottom: 0; background: rgba(0,255,0,0.4); border-radius: 4px; }
.ammo-minigame__slider-knob { position: absolute; top: 0; width: 8px; height: 100%; background: #fff; border-radius: 4px; transform: translateX(-50%); }
</style>
