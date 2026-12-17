<template>
    <div class="container">
        <div class="charselect_bg">
            <div class="charselect_head_div">
                <div class="charselect_head_title">Charaktere</div>
            </div>
            <!-- 13.12.2026: Charakteranlage im Spiel (Formular statt Auswahl, solange offen) -->
            <div v-if="creating">
                <div class="col-md-12 d-flex charselect_top">
                    <div class="col-md-12 d-flex">
                        <div class="col-md-12 d-flex charselect_title"><span class="charselect_title_line">Neuer
                                Charakter</span></div>
                    </div>
                </div>
                <div class="charselect_content">
                    <div class="charselect_content_spacer">
                        <div class="d-flex col-md-12 charselect_info">
                            <div class="col-md-4 charselect_label_l">Vorname</div>
                            <div class="col-md-8"><input v-model="form.firstname" class="charselect_input" maxlength="24"
                                    placeholder="z. B. Max" :disabled="sending"></div>
                        </div>
                        <div class="d-flex col-md-12 charselect_info">
                            <div class="col-md-4 charselect_label_l">Nachname</div>
                            <div class="col-md-8"><input v-model="form.lastname" class="charselect_input" maxlength="24"
                                    placeholder="z. B. Mustermann" :disabled="sending"></div>
                        </div>
                        <div class="d-flex col-md-12 charselect_info">
                            <div class="col-md-4 charselect_label_l">Geburtsdatum</div>
                            <div class="col-md-8"><input :value="form.birthDate" v-on:input="birthInput" class="charselect_input"
                                    maxlength="10" inputmode="numeric" placeholder="TT.MM.JJJJ" :disabled="sending"></div>
                        </div>
                        <div class="d-flex col-md-12 charselect_info">
                            <div class="col-md-4 charselect_label_l">Geschlecht</div>
                            <div class="col-md-8 d-flex">
                                <button class="charselect_btn_choice" :class="{ charselect_btn_choice_active: form.gender === 1 }"
                                    :disabled="sending" v-on:click="form.gender = 1">Männlich</button>
                                <button class="charselect_btn_choice" :class="{ charselect_btn_choice_active: form.gender === 0 }"
                                    :disabled="sending" v-on:click="form.gender = 0">Weiblich</button>
                            </div>
                        </div>
                        <!-- REFERRAL 18.12.2026: Werbe-Code eines Freundes, nur beim ersten Charakter -->
                        <div v-if="characterData.length === 0" class="d-flex col-md-12 charselect_info">
                            <div class="col-md-4 charselect_label_l">Werbe-Code</div>
                            <div class="col-md-8"><input v-model="form.referral" class="charselect_input" maxlength="12"
                                    placeholder="optional, von einem Freund" :disabled="sending"></div>
                        </div>
                        <div v-if="createError" class="charselect_error">{{ createError }}</div>
                        <div class="charselect_hint">Nur Buchstaben, ohne Leerzeichen. Der Name kann später nicht selbst
                            geändert werden. Danach gestaltest du das Aussehen.</div>
                    </div>
                    <div class="charselect_footer"> </div>
                </div>
                <button class="charselect_btn_green" :disabled="sending" v-on:click="submitCreate()">Charakter anlegen</button>
                <button v-if="characterData.length > 0" class="charselect_btn_blue charselect_btn_spaced" :disabled="sending"
                    v-on:click="cancelCreate()">Zurück</button>
            </div>
            <div v-else>
            <div v-if="characterData.length === 0" class="charselect_content charselect_empty">
                <div class="charselect_content_spacer charselect_label_r">Du hast noch keinen Charakter.</div>
            </div>
            <div v-if="characterData.length > 0" class="col-md-12 d-flex charselect_top">
                <div class="col-md-12 d-flex">
                    <div class="col-md-12 d-flex charselect_title"><span class="charselect_title_line">Ausgewählter
                            Charakter</span></div>
                </div>
            </div>
            <div v-if="characterData.length > 0" class="charselect_content">
                <div v-for="character in characterData" :key="character.id">
                    <div class="charselect_sub" v-if="selected == character.id">
                        <div class="charselect_content_spacer">

                            <div class="d-flex col-md-12 charselect_info">
                                <div class="col-md-4 charselect_label_l">Name</div>
                                <div class="col-md-8 charselect_label_r">{{ character.name }}</div>
                            </div>
                            <div class="d-flex col-md-12 charselect_info">
                                <div class="col-md-4 charselect_label_l">Bargeld</div>
                                <div class="col-md-8 charselect_label_r">$
                                    {{ character.money.toLocaleString('de-DE') }}</div>
                            </div>
                            <div class="d-flex col-md-12 charselect_info">
                                <div class="col-md-4 charselect_label_l">Bank</div>
                                <div class="col-md-8 charselect_label_r">$
                                    {{ character.moneyBank.toLocaleString('de-DE') }}</div>
                            </div>
                            <div class="d-flex col-md-12 charselect_info">
                                <div class="col-md-4 charselect_label_l">Spielzeit</div>
                                <div class="col-md-8 charselect_label_r">
                                    {{ getTime(character.level, character.exp) }}
                                    Stunden</div>
                            </div>
                        </div>
                    </div>
                </div>
                <div class="charselect_footer"> </div>
            </div>

            <div v-if="characterData.length > 0" class="col-md-12 d-flex charselect_top charselect_top_spacer">
                <div class="col-md-12 d-flex">
                    <div class="col-md-12 d-flex charselect_title"><span class="charselect_title_line">Weitere
                            Charaktere</span></div>
                </div>
            </div>
            <div v-if="characterData.length > 0" class="charselect_content">
                <div v-for="character in characterData" :key="character.id">
                    <div class="charselect_sub" v-if="selected != character.id">
                        <div class="d-flex flex-column charselect_content_spacer">
                            <div class="d-flex col-md-12 charselect_info">
                                <div class="col-md-4 charselect_label_l">Name</div>
                                <div class="col-md-8 charselect_label_r">{{ character.name }}</div>
                            </div>
                            <div class="d-flex col-md-12 charselect_info">
                                <div class="col-md-4 charselect_label_l">Bargeld</div>
                                <div class="col-md-8 charselect_label_r">$
                                    {{ character.money.toLocaleString('de-DE') }}</div>
                            </div>
                            <div class="d-flex col-md-12 charselect_info">
                                <div class="col-md-4 charselect_label_l">Bank</div>
                                <div class="col-md-8 charselect_label_r">$
                                    {{ character.moneyBank.toLocaleString('de-DE') }}</div>
                            </div>
                            <div class="d-flex col-md-12 charselect_info">
                                <div class="col-md-4 charselect_label_l">Spielzeit</div>
                                <div class="col-md-8 charselect_label_r">
                                    {{ getTime(character.level, character.exp) }} Stunden</div>
                            </div>
                            <button v-on:click="select(character.id)" class="charselect_btn_blue">Auswählen</button>
                        </div>
                    </div>
                </div>
                <div class="charselect_footer"> </div>
            </div>
            <button v-if="characterData.length > 0" class="charselect_btn_green" v-on:click="login()">Einreisen</button>
            <button v-if="canCreate" class="charselect_btn_blue charselect_btn_spaced" v-on:click="openCreate()">Neuer
                Charakter</button>
            </div>

        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    function parseData(raw) {
        const d = JSON.parse(raw || '[]');
        if (Array.isArray(d)) return { characters: d, canCreate: false };
        return { characters: Array.isArray(d.characters) ? d.characters : [], canCreate: d.canCreate === true };
    }

    export default Windows.register({
        name: "CharSelect",
        props: {
            data: String
        },
        data() {
            return {
                // 13.12.2026: Server sendet { characters, maxCharacters, canCreate }; ältere Daten (nur Liste) bleiben gültig
                characterData: parseData(this.data).characters,
                canCreate: parseData(this.data).canCreate,
                creating: false,
                sending: false,
                createError: '',
                form: { firstname: '', lastname: '', birthDate: '', gender: -1, referral: '' },
                /*characterData: [
                    {id: 1, name: "Zachary Clark", money: 255.69, moneyBank: 1190268.98, level: 26, exp: 23},
                    {id: 1275, name: "John Hunter", money: 2149.90, moneyBank: 157143.93, level: 4, exp: 6 }
                ],*/
                selected: 0,
                selectedChar: 0,
                logedIn: false
            }
        },
        methods: {
            close: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            getTime: function (level, exp) {
                var time = 0;
                for (var i = 0; i < level; i++) {
                    time += i * 3;
                }
                time = time + exp;
                return time;
            },
            select: function (id) {
                this.selected = id;
                for (var i = 0; i < this.characterData.length; i++) {
                    if (this.characterData[i].id == id) {
                        this.selectedChar = i;
                    }
                }
                this.setCloth()
            },
            login: function () {
                if (this.selected == 0) {

                } else {
                    if (!this.logedIn) {
                        this.logedIn = true
                        mp.trigger("login_select", this.selected)
                        this.close();
                    }
                }
            },
            openCreate: function () {
                if (!this.canCreate) return;
                this.creating = true;
                this.createError = '';
            },
            /** 15.12.2026: Geburtsdatum TT.MM.JJJJ – nur Ziffern, Punkte setzt das Feld selbst (das native Datumsfeld zeigte im Spiel mm/dd/yyyy) */
            birthInput: function (e) {
                const digits = String(e.target.value || '').replace(/\D/g, '').slice(0, 8);
                let v = digits.slice(0, 2);
                if (digits.length > 2) v += '.' + digits.slice(2, 4);
                if (digits.length > 4) v += '.' + digits.slice(4);
                this.form.birthDate = v;
                e.target.value = v;
            },
            cancelCreate: function () {
                if (this.sending) return;
                this.creating = false;
                this.createError = '';
            },
            submitCreate: function () {
                if (this.sending) return;
                const f = this.form;
                if (!f.firstname.trim() || !f.lastname.trim() || !f.birthDate || (f.gender !== 0 && f.gender !== 1)) {
                    this.createError = 'Bitte alle Felder ausfüllen.';
                    return;
                }
                // 15.12.2026: deutsches Format; Kalender- und Altersprüfung bleibt serverseitig (parseBirthDate)
                if (!/^\d{2}\.\d{2}\.\d{4}$/.test(f.birthDate)) {
                    this.createError = 'Geburtsdatum bitte als TT.MM.JJJJ angeben.';
                    return;
                }
                this.createError = '';
                this.sending = true;
                // Prüfung und Anlage nur serverseitig (Antwort über createResult)
                mp.trigger("charselect_create", f.firstname.trim(), f.lastname.trim(), f.birthDate, f.gender, (f.referral || '').trim());
            },
            /** Antwort des Servers: Erfolg → Creator öffnet sich (Fenster wird ersetzt), sonst Fehlermeldung */
            createResult: function (ok, text) {
                if (ok) return;
                this.sending = false;
                this.createError = text || 'Anlegen fehlgeschlagen.';
            },
            setCloth: function () {
                if (this.selected == 0) {

                } else if (this.characterData[this.selectedChar].preview !== false) {
                    // 12.12.2026: Server setzt das vollständige Aussehen (Tattoos, Gesichtszüge, Accessoires …)
                    mp.trigger("charselect_preview", this.selected)
                } else {
                    mp.trigger("charselect_gender", this.characterData[this.selectedChar].gender)
                    this.resetCloth();
                    for (var i = 1; i < this.characterData[this.selectedChar].cloth.length; i++) {
                        mp.trigger("charselect_setcloth", this.characterData[this.selectedChar].cloth[i]
                            .component, this.characterData[this.selectedChar].cloth[i].drawable, this
                            .characterData[this.selectedChar].cloth[i].texture)
                    }
                    mp.trigger("charselect_skin", this.characterData[this.selectedChar].skin.hairPrimary,
                        this.characterData[this.selectedChar].skin.hairSecondary, this.characterData[
                            this.selectedChar].skin.shape, this.characterData[this.selectedChar].skin
                        .skin, this.characterData[this.selectedChar].skin.mother, this.characterData[
                            this.selectedChar].skin.father, this.characterData[this.selectedChar].skin
                        .eyecolor);
                }
            },
            resetCloth: function () {
                for (var i = 1; i < 12; i++) {
                    mp.trigger("charselect_setcloth", i, 0, 0)
                }
            }
        },
        mounted: function () {
            if (this.characterData.length > 0) {
                this.selected = this.characterData[0].id;
                this.selectedChar = 0;
                this.setCloth();
            } else if (this.canCreate) {
                this.creating = true; // ohne Charakter direkt das Formular
            }
            mp.trigger("mouse_set", true)
        }
    });
</script>

<style scoped src="../../style/charselect.css"></style>
<style scoped src="../../style/theme/gen/charselect.css"></style>