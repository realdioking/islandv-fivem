<template>
    <div class="layer login_bg">

        <div class="container" v-if="window == 'login'">
            <div class="d-flex flex-column">
                <div class="login_logo"><img class="login_imglogo" :src="require('@/assets/window/Login/logo_beta.webp')"></div>
                <div class="d-flex login_top login_top_text">Herzlich Willkommen</div>
                <div class="login_reg">

                    <!-- 13.12.2026 (First-Connect + Discord): kein Account erkannt → neu anlegen oder alten Account verknüpfen -->
                    <template v-if="mode == 'choose'">
                        <h2 class="login_reg_title">Neu bei IslandV?</h2>
                        <div class="login_reg_kicked">
                            Dein Account wird mit deiner Rockstar-Lizenz und deinem Discord-Konto verknüpft.
                            Danach meldest du dich automatisch an – ohne Passwort.
                        </div>
                        <div class="login_reg_login">
                            <button class="button btn-login" type="button" :disabled="creating" @click="createAccount()">
                                {{ creating ? 'Account wird erstellt …' : 'Neuen Account erstellen' }}
                            </button>
                        </div>
                        <h2 class="login_reg_title mt-3">Bereits einen IslandV-Account?</h2>
                        <div class="login_reg_kicked">Einmalig mit Benutzername und bisherigem Passwort verknüpfen:</div>
                    </template>
                    <template v-else>
                        <h2 class="login_reg_title">Account verknüpfen</h2>
                        <div class="login_reg_kicked">Einmalig mit deinem bisherigen Passwort bestätigen – danach meldest du dich automatisch an.</div>
                    </template>

                    <h2 class="login_reg_title">Benutzername</h2>
                    <!-- FiveM: per Discord/Lizenz erkannter Account ist fest (Server prüft das), sonst Eingabe -->
                    <input class="login_reg_input login_reg_name" id="username" v-on:keyup.enter="login()" v-model="name" type="text"
                        :readonly="locked" :tabindex="locked ? -1 : 0" maxlength="32" autocomplete="off" spellcheck="false">
                    <h2 class="login_reg_title">Passwort</h2>
                    <input class="login_reg_input" id="normal" v-on:keyup.enter="login()" v-model="pwd" type="password"
                        name="password123">
                    <div v-if="loginFailed" class="login_reg_label">Benutzername oder Passwort ist falsch!
                        {{ loginTry }} / 3</div>
                    <!-- Gesamtprüfung 13.12.2026: keine Antwort vom Server → Knöpfe wieder freigeben statt dauerhaft gesperrt -->
                    <div v-if="noAnswer" class="login_reg_label">Keine Antwort vom Server – bitte erneut versuchen.</div>

                    <div class="login_reg_login">
                        <p class="p-0 mb-1"><span class="login_countdown">Verbleibene Zeit für Login:
                                0{{ minutes }}:<span v-if="seconds < 10">0</span>{{ seconds }}</span></span></p>
                        <button class="button btn-login" type="submit" @click="login()">Anmelden</button>
                    </div>
                </div>
            </div>
        </div>

        <div class="container" v-if="window == 'time'">

            <div class="d-flex flex-column">
                <div class="login_logo"><img class="login_imglogo" :src="require('@/assets/window/Login/logo_beta.webp')"></div>
                <div class="d-flex login_top login_top_text">Herzlich Willkommen</div>
                <div class="login_reg">

                    <h2 class="login_reg_title">Du wurdest gekickt!</h2>
                    <div class="login_reg_kicked">
                        Du hast dich nicht in der vorgegebenen Zeit eingeloggt und wurdest daher automatisch
                        gekickt!
                    </div>
                </div>
            </div>
        </div>

        <div class="container" v-if="window == 'password'">
            <div class="d-flex flex-column">
                <div class="login_logo"><img class="login_imglogo" :src="require('@/assets/window/Login/logo_beta.webp')"></div>
                <div class="d-flex login_top login_top_text">Herzlich Willkommen</div>
                <div class="login_reg">

                    <h2 class="login_reg_title">Du wurdest gekickt!</h2>
                    <div class="login_reg_kicked">
                        Du hast mehrmals dein Passwort falsch eingegeben!
                        <p class="mt-3">Solltest du weiterhin Probleme haben, dann kontaktiere unseren Support.</p>
                    </div>

                </div>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    /**
     * Fensterdaten seit 13.12.2026: JSON {mode: 'link' | 'choose', name}. 'link' = erkannter RageMP-Account (Name fest,
     * einmalig Passwort), 'choose' = neu anlegen oder verknüpfen. Älteres Format (nur Name als Text) bleibt lesbar.
     */
    function parseEntry(raw) {
        if (raw) {
            try {
                const o = JSON.parse(raw)
                if (o && typeof o === 'object') return { mode: o.mode == 'link' ? 'link' : 'choose', name: typeof o.name == 'string' ? o.name : '' }
            } catch (e) { /* kein JSON: alter Vorbelegungstext */ }
            return { mode: 'link', name: String(raw) }
        }
        return { mode: 'choose', name: '' }
    }

    /** Gesamtprüfung 13.12.2026: Wartezeit auf eine Serverantwort (Neuanlage prüft Discord – großzügig bemessen) */
    const PENDING_MS = 30000

    export default Windows.register({
                name: "Login",
                props: {
                    data: String
                },
                data() {
                    const entry = parseEntry(this.data)
                    return {
                        pwd: null,
                        name: entry.name,
                        locked: entry.mode == 'link' && !!entry.name,
                        mode: entry.mode,
                        creating: false,
                        loginTry: 0,
                        loginFailed: false,
                        window: "login",
                        timer: null,
                        seconds: 59,
                        minutes: 4,
                        clickLogin: false,
                        // Gesamtprüfung 13.12.2026: Wächter für ausbleibende Serverantwort (verworfene/fehlgeschlagene Anfrage)
                        pending: null,
                        noAnswer: false
                    }
                },
                methods: {
                        createAccount: function () {
                            if (this.creating || this.clickLogin) return;
                            this.creating = true
                            this.noAnswer = false
                            this.armPending()
                            mp.trigger('login_createAccount')
                        },
                        login: function () {
                            if (!this.clickLogin && !this.creating) {
                                if (!this.name || !this.pwd) return;
                                mp.trigger('login_sendInformation', this.pwd, this.name.trim());
                                this.clickLogin = true
                                this.noAnswer = false
                                this.armPending()
                            }
                        },
                        // Gesamtprüfung 13.12.2026: Antwortet der Server nicht binnen PENDING_MS (Anfrage verworfen, Serverfehler),
                        // werden die Knöpfe wieder freigegeben. Der Server lässt parallele Anmeldungen ohnehin nicht zu.
                        armPending() {
                            this.clearPending()
                            this.pending = setTimeout(() => {
                                this.pending = null
                                if (!this.creating && !this.clickLogin) return
                                this.creating = false
                                this.clickLogin = false
                                this.noAnswer = true
                            }, PENDING_MS)
                        },
                        clearPending() {
                            if (this.pending != null) clearTimeout(this.pending)
                            this.pending = null
                        },
                        loginFail() {
                            this.clearPending()
                            this.loginFailed = true
                            this.loginTry++;
                            this.pwd = null
                            if (this.loginTry == 3) {
                                this.window = "password"
                            }
                            this.clickLogin = false
                        },
                        time: function () {
                            if (this.timer != null) {
                                this.seconds--
                                if (this.seconds < 0) {
                                    this.minutes--
                                    if (this.minutes < 0) {
                                        this.stopTimer()
                                    } else {
                                        this.seconds = 59
                                    }
                                }
                            }
                        },
                        stopTimer: function () {
                            this.window = "time"
                            // Audit 12.12.2026: erst Intervall stoppen, dann null; login_kick hatte keinen Empfänger (Server kickt selbst)
                            clearInterval(this.timer)
                            this.timer = null
                        }
                    },
                mounted: function () {
                    mp.trigger("mouse_set", true);
                    this.timer = setInterval(this.time, 1000)
                    this.clickLogin = false
                },
                beforeDestroy: function () {
                    clearInterval(this.timer) // Audit 12.12.2026
                    this.timer = null
                    this.clearPending() // Gesamtprüfung 13.12.2026
                }
            })
</script>

<style scoped src="../../style/login.css"></style>
<style scoped src="../../style/theme/gen/login.css"></style>
