<template>
    <div class="layer login_bg">

        <div class="container" v-if="window == 'login'">
            <div class="d-flex flex-column">
                <div class="login_logo"><img class="login_imglogo" :src="require('@/assets/window/Login/logo_beta.png')"></div>
                <div class="d-flex login_top login_top_text">Herzlich Willkommen</div>
                <div class="login_reg">

                    <h2 class="login_reg_title">Benutzername</h2>
                    <!-- FiveM: per Discord/Lizenz erkannter Account ist fest (Server prüft das), sonst Eingabe -->
                    <input class="login_reg_input login_reg_name" id="username" v-on:keyup.enter="login()" v-model="name" type="text"
                        :readonly="locked" :tabindex="locked ? -1 : 0" maxlength="32" autocomplete="off" spellcheck="false">
                    <h2 class="login_reg_title">Passwort</h2>
                    <input class="login_reg_input" id="normal" v-on:keyup.enter="login()" v-model="pwd" type="password"
                        name="password123">
                    <div v-if="loginFailed" class="login_reg_label">Benutzername oder Passwort ist falsch!
                        {{ loginTry }} / 3</div>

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
                <div class="login_logo"><img class="login_imglogo" :src="require('@/assets/window/Login/logo_beta.png')"></div>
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
                <div class="login_logo"><img class="login_imglogo" :src="require('@/assets/window/Login/logo_beta.png')"></div>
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

    export default Windows.register({
                name: "Login",
                props: {
                    data: String
                },
                data() {
                    return {
                        pwd: null,
                        name: this.data || "",
                        locked: !!this.data,
                        loginTry: 0,
                        loginFailed: false,
                        window: "login",
                        timer: null,
                        seconds: 59,
                        minutes: 4,
                        clickLogin: false
                    }
                },
                methods: {
                        login: function () {
                            if (!this.clickLogin) {
                                if (!this.name || !this.pwd) return;
                                mp.trigger('login_sendInformation', this.pwd, this.name.trim());
                                this.clickLogin = true
                            }
                        },
                        loginFail() {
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
                }
            })
</script>

<style scoped src="../../style/login.css"></style>
<style scoped src="../../style/theme/gen/login.css"></style>
