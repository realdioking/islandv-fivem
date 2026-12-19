import { callLocal, callRemote, onEvent } from './events';

/**
 * setFitness: 100 = GTA-Standard-Sprint, darüber +1 % je Punkt (125 → ×1.25). TRAIN2 19.12.2026: GTA nimmt beim
 * Sprint-Multiplikator nur 1.0–1.49 an, deshalb Obergrenze 1.49 und unter 100 immer 1.0 (Verlangsamung über fitnessMoveRate).
 */
export function fitnessMultiplier(level: number): number {
  if (level <= 100) return 1.0;
  return Math.min(1.49, 1 + (level - 100) / 100);
}

/** TRAIN2: unter 100 läuft und sprintet man langsamer – 90 → ×0.90 (nie unter ×0.5) */
export function fitnessMoveRate(level: number): number {
  if (level >= 100) return 1.0;
  return Math.max(0.5, level / 100);
}
import { delay } from './util';

/**
 * Port von IslandV-Client/module/player/player.js (Zustand des lokalen Spielers).
 * Die Menüdaten (getPlayerItems, getVehicleItemsIn/Out, getAnimItems) folgen mit dem X-Menü (PLY-05),
 * die Kontakte mit dem Smartphone (PLY-10).
 */
class LocalPlayer {
  firstName: string | undefined;
  lastName: string | undefined;
  accID: number | undefined;
  voiceID = '';
  money = 0;
  level = 0;
  fractionID = 0;
  fractionRank = 0;
  fmedic: boolean | number = 0;
  swatchief: boolean | number = 0;
  hrtchief: boolean | number = 0;
  sfchief: boolean | number = 0;
  secrservchief: boolean | number = 0;
  inBusiness = false;
  aduty = false;
  aShowName = false;
  adminRank = 0;
  cuffed = false;
  afreeze = false;
  freeze = false;
  /** VOICEREQ 15.12.2026: Voice-Chat oder Mikrofon in den FiveM-Einstellungen aus (modules/voice-required.ts) */
  voiceOff = false;
  smgKnockdown = false;
  jobfreeze = false;
  /**
   * DEALERSELL 15.12.2026: Sperre während einer laufenden Aktion (Dealer-Verkauf) – nur der Server setzt und löst sie.
   * Anders als `freeze` hebt das Schließen eines Fensters (windows.js dismiss → player_freeze false) sie nicht auf.
   */
  actionLock = false;
  shopfreeze = false;
  working = false;
  training = false;
  itemUse = false;
  weapon = false;
  paintball = false;
  keypress = true;
  weather = 'EXTRASUNNY';
  interactionID = -1;
  menuCommand = '';
  event = '';
  zombie = false;
  /** Trainingslevel (updatePlayerTraining) */
  fitness = 100;
  /** TRAIN2: Tick, der unter Trainingslevel 100 Laufen/Sprinten verlangsamt (nur solange nötig) */
  private slowTick: number | null = null;
  inVehicle = false;
  seat = -3;
  chat = false;
  /**
   * Funk: Push-to-Talk (gesetzt vom Funk-Modul, PLY-06 liest es für die Pfeil-runter-Taste).
   * FUNKWECHSEL 15.12.2026 (Betreiberwunsch „Beim funk ist immer D als standard änder das mal auf P2T“): Standard P2T.
   * Bestand: undefined (= Dauerfunk „D“ im Funk-Fenster), Port bis 6afc6b2: false.
   */
  hasPushToTalk = true;
  ownInv = true;
  giveItem = false;
  showIsland = false;
  drunk = false;
  afkTimer = 2400;
  sendParachute = true;
  dead = false;
  hudExtras: unknown = undefined;
  contacts: unknown = null;

  private secondTimer: ReturnType<typeof setInterval> | null = null;
  private idleCamTimer: ReturnType<typeof setInterval> | null = null;

  /**
   * TRAIN2 19.12.2026: Sprint-Bonus über 100 (Zombie-Event ×1.25 hat Vorrang); unter 100 drosselt ein Tick die
   * Bewegungsrate beim Laufen/Sprinten zu Fuß. Der Tick läuft nur, solange der Stand unter 100 liegt.
   */
  applyFitness(): void {
    SetRunSprintMultiplierForPlayer(PlayerId(), this.zombie ? 1.25 : fitnessMultiplier(this.fitness));
    const rate = this.zombie ? 1.0 : fitnessMoveRate(this.fitness);
    if (rate < 1.0 && this.slowTick === null) {
      this.slowTick = setTick(() => {
        const r = this.zombie ? 1.0 : fitnessMoveRate(this.fitness);
        const ped = PlayerPedId();
        if (r < 1.0 && !IsPedInAnyVehicle(ped, false) && (IsPedRunning(ped) || IsPedSprinting(ped))) SetPedMoveRateOverride(ped, r);
      });
    } else if (rate >= 1.0 && this.slowTick !== null) {
      clearTick(this.slowTick);
      this.slowTick = null;
    }
  }

  clearAFK(): void {
    this.afkTimer = 2400;
  }

  /** player.js: parachuteEvent – Bestand nutzte setInterval (Intervalle häuften sich), hier einmaliger Timer. */
  private parachuteEvent(): void {
    this.sendParachute = false;
    callRemote('player_removeParachute');
    setTimeout(() => (this.sendParachute = true), 30_000);
  }

  init(): void {
    onEvent(
      'player_loadData',
      (firstName, lastName, accID, inBusiness, voiceID, money, level, fractionID, fractionRank, fmedic, swatchief, hrtchief, sfchief, secrservchief, aduty, adminRank, cuffed, keypress, contacts) => {
        Object.assign(this, { firstName, lastName, accID, inBusiness, voiceID, money, level, fractionID, fractionRank, fmedic, swatchief, hrtchief, sfchief, secrservchief, aduty, adminRank, keypress });
        this.cuffed = Boolean(cuffed);
        SetEntityInvincible(PlayerPedId(), Boolean(aduty));
        try {
          this.contacts = typeof contacts === 'string' ? JSON.parse(contacts) : (contacts ?? null);
        } catch {
          this.contacts = null;
        }
        // Bestand startete bei jedem player_loadData neue Intervalle; hier wird ein vorhandenes ersetzt.
        if (this.secondTimer) clearInterval(this.secondTimer);
        this.secondTimer = setInterval(() => {
          this.afkTimer--;
          if (this.afkTimer === 0) callRemote('afk_kick');
          if (GetPedParachuteState(PlayerPedId()) === 2 && this.sendParachute) this.parachuteEvent();
        }, 1000);
        if (this.idleCamTimer) clearInterval(this.idleCamTimer);
        this.idleCamTimer = setInterval(() => {
          InvalidateIdleCam();
          InvalidateVehicleIdleCam();
        }, 20_000);
        this.applyFitness();
        SetPlayerHealthRechargeMultiplier(PlayerId(), 0.0);
        callLocal('player_characterReady');
      },
    );

    onEvent('chat_value', (value: boolean) => {
      this.chat = Boolean(value);
      callRemote('player_chatOpen', this.chat);
      if (this.chat) callLocal('chat_opened');
    });
    onEvent('log_error', (message: unknown) => console.log(String(message)));
    onEvent('player_keypress', (value: boolean) => (this.keypress = Boolean(value)));
    // Audit 12.12.2026: Server sendet player_setCuffed (Fesseln/Lösen), der Empfänger fehlte – Sperren blieben falsch
    onEvent('player_setCuffed', (value: boolean) => (this.cuffed = Boolean(value)));

    onEvent('player_drunk', async () => {
      await requestAnimSet('move_m@drunk@verydrunk');
      SetPedMovementClipset(PlayerPedId(), 'move_m@drunk@verydrunk', 1.0);
      this.drunk = true;
    });
    onEvent('player_undrunk', () => {
      ResetPedMovementClipset(PlayerPedId(), 0.0);
      this.drunk = false;
    });
    onEvent('player_animclip_set', async (val: string) => {
      if (this.drunk) return;
      await requestAnimSet(String(val));
      SetPedMovementClipset(PlayerPedId(), String(val), 1.0);
      callRemote('player_animclip_set', val);
    });
    onEvent('player_animclip_remove', () => {
      if (!this.drunk) ResetPedMovementClipset(PlayerPedId(), 0.0);
    });
    onEvent('player_startEffect', (name: string) => AnimpostfxPlay(String(name), 1000, true));
    onEvent('player_stopEffect', (name: string) => AnimpostfxStop(String(name)));
    onEvent('player_aShow', (value: boolean) => (this.aShowName = Boolean(value)));
    onEvent('player_setZombie', (value: boolean) => {
      this.zombie = Boolean(value);
      // EVT-02 T-07: nach dem Zombie-Ende wieder den Fitness-Bonus statt 1.0
      this.applyFitness();
    });
    // module/player/index.js setFitness: Trainingslevel 100–125 → Sprint ×1.0–×1.25; TRAIN2: 90–99 langsamer
    onEvent('updatePlayerTraining', (level: number) => {
      this.fitness = Number(level) || 100;
      this.applyFitness();
    });
    onEvent('player_setEvent', (value: string) => (this.event = String(value)));
    onEvent('player_itemUse', (value: boolean) => (this.itemUse = Boolean(value)));
    // module/player/index.js: Arbeit (Farming/Herstellung), Training, Job-Sperre
    onEvent('player_working', (value: boolean) => (this.working = Boolean(value)));
    onEvent('player_training', (value: boolean) => (this.training = Boolean(value)));
    onEvent('player_jobfreeze', (value: boolean) => (this.jobfreeze = Boolean(value)));
    onEvent('player_actionLock', (value: boolean) => (this.actionLock = Boolean(value)));
    onEvent('player_setFraction', (id: number, rank: number) => {
      this.fractionID = Number(id);
      this.fractionRank = Number(rank);
    });

    // Aus player/index.js (Teile, die der Login-/Spawnablauf braucht)
    onEvent('player_freezePosition', () => FreezeEntityPosition(PlayerPedId(), true));
    onEvent('player_unfreezePosition', () => FreezeEntityPosition(PlayerPedId(), false));
    onEvent('player_afreeze', () => (this.afreeze = !this.afreeze));
    onEvent('player_paintball', (state: boolean) => (this.paintball = Boolean(state)));
    // player/index.js: Wetter wurde im Tick mit setWeatherTypeNow/OverTime gesetzt; hier direkt beim Empfang.
    onEvent('player_weather', (w: string) => {
      this.weather = String(w);
      ClearOverrideWeather();
      SetWeatherTypeNowPersist(this.weather);
      // Phase 3 Weihnachten: Spuren im Schnee nur bei XMAS
      const snow = this.weather === 'XMAS';
      SetForceVehicleTrails(snow);
      SetForcePedFootstepsTracks(snow);
    });
    onEvent('player_aduty', (toggle: boolean, rank: number) => {
      SetEntityInvincible(PlayerPedId(), Boolean(toggle));
      SetPedAsCop(PlayerPedId(), Boolean(toggle));
      this.aduty = Boolean(toggle);
      this.adminRank = Number(rank) || 0;
    });
    // switch_weapon (PlayerSwitchWeapon), _duty und _specialduty (Dienstwechsel) setzen denselben Zustand
    for (const name of ['switch_weapon', 'switch_weapon_duty', 'switch_weapon_specialduty']) onEvent(name, (state: boolean) => (this.weapon = Boolean(state)));
  }
}

async function requestAnimSet(name: string): Promise<void> {
  RequestAnimSet(name);
  for (let i = 0; i < 200 && !HasAnimSetLoaded(name); i++) await delay(10);
}

export const localPlayer = new LocalPlayer();
