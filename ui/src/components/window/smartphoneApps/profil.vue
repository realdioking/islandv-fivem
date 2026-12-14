<template>
    <div class="sp_phone_bg_sub">
        <div class="sp_phone_content_head" v-if="view === 'profil'">
            <div class="sp_phone_sub_cat2 flex-fill">Profil</div>
        </div>
        <div class="d-flex flex-row sp_phone_content_head" v-else>
            <button @click="view = 'profil'" class="d-flex sp_phone_btn_null_bar sp_phone_sub_cat_nav_l flex-fill">
                <i class="fas fa-chevron-left sp_phone_sub_cat_nav_icon"></i> Profil
            </button>
        </div>

        <!-- GOALS 14.12.2026: Tages-/Wochenziele und Gemeinschaftsziel (Server: character/goals.ts, events/community-goal.ts) -->
        <div v-if="view === 'goals'" v-dragscroll="true" class="sp_phone_content_sub ach">
            <div v-if="!goals" class="ach_hint">Lade …</div>
            <div v-else-if="!goals.enabled" class="ach_hint">Tages- und Wochenziele sind gerade pausiert.</div>
            <div v-for="sec in goalSections" :key="sec.kind">
                <div class="ach_category">{{ sec.label }}</div>
                <div class="ach_season_meta">{{ sec.data.until }}<span v-if="sec.data.rerollsLeft > 0"> · noch {{ sec.data.rerollsLeft }}× tauschen möglich</span></div>
                <div v-for="g in sec.data.goals" :key="sec.kind + '_' + g.slot" class="ach_item" :class="{ ach_locked: !g.done }">
                    <div class="ach_icon"><i :class="g.done ? 'fas fa-check' : g.icon"></i></div>
                    <div class="ach_body">
                        <div class="ach_title">{{ g.title }}</div>
                        <div class="ach_bar"><div class="ach_bar_fill" :style="{ width: percent(g.progress, g.target) + '%' }"></div></div>
                        <div class="ach_meta">
                            <span>{{ number(g.progress) }} / {{ number(g.target) }} {{ g.unit }}<span v-if="g.xp > 0"> · +{{ g.xp }} Erfahrung</span></span>
                            <span v-if="g.done">Erledigt</span>
                            <span v-else-if="g.canReroll" class="goal_reroll" @click="reroll(sec.index, g.slot)"><i class="fas fa-random"></i> Tauschen</span>
                        </div>
                    </div>
                </div>
            </div>
            <div v-if="goals && goals.community">
                <div class="ach_category">Gemeinschaftsziel der Woche</div>
                <div class="ach_summary goal_community">
                    <div class="ach_title"><i :class="goals.community.icon"></i> {{ goals.community.title }}</div>
                    <div class="ach_summary_count">{{ number(goals.community.progress) }} / {{ number(goals.community.target) }} {{ goals.community.unit }}</div>
                    <div class="ach_bar"><div class="ach_bar_fill" :style="{ width: percent(goals.community.progress, goals.community.target) + '%' }"></div></div>
                    <div class="ach_summary_label goal_community_meta">{{ goals.community.reached ? 'Erreicht!' : goals.community.until }} · Belohnung: {{ goals.community.reward }}</div>
                    <div class="ach_summary_label">Dein Beitrag: {{ number(goals.community.own) }} {{ goals.community.unit }} · {{ goals.community.participants }} {{ goals.community.participants === 1 ? 'Person' : 'Personen' }} dabei</div>
                </div>
                <div v-for="t in goals.community.top" :key="'top_' + t.place" class="goal_top_row" :class="{ goal_top_own: t.own }">
                    <span>{{ t.place }}. {{ t.name }}</span>
                    <span>{{ number(t.value) }} {{ goals.community.unit }}</span>
                </div>
                <div v-if="!goals.community.top.length" class="ach_hint">Noch keine Beiträge – fang an!</div>
            </div>
        </div>

        <!-- 13.12.2026: Erfolge (Server: character/achievements.ts) – nur Anzeige, keine Belohnung -->
        <div v-else-if="view === 'achievements'" v-dragscroll="true" class="sp_phone_content_sub ach">
            <div class="ach_summary" v-if="achievements">
                <div class="ach_summary_count">{{ achievements.unlocked }} / {{ achievements.total }}</div>
                <div class="ach_summary_label">Erfolge freigeschaltet</div>
                <div class="ach_bar"><div class="ach_bar_fill" :style="{ width: percent(achievements.unlocked, achievements.total) + '%' }"></div></div>
            </div>
            <div v-if="!achievements" class="ach_hint">Lade …</div>
            <!-- ACH-Erweiterung: Saison-Ziele (live, nur Anzeige, nicht in der Gesamtzahl) -->
            <div v-if="achievements && achievements.season">
                <div class="ach_category">Saison „{{ achievements.season.name }}“</div>
                <div class="ach_season_meta">{{ achievements.season.label }} · noch {{ achievements.season.daysLeft }} {{ achievements.season.daysLeft === 1 ? 'Tag' : 'Tage' }}</div>
                <div v-for="g in achievements.season.goals" :key="g.id" class="ach_item" :class="{ ach_locked: !g.unlocked }">
                    <div class="ach_icon ach_icon_season"><i :class="g.unlocked ? g.icon : 'fas fa-lock'"></i></div>
                    <div class="ach_body">
                        <div class="ach_title">{{ g.title }}</div>
                        <div class="ach_desc">{{ g.description }}</div>
                        <div class="ach_bar"><div class="ach_bar_fill ach_bar_season" :style="{ width: percent(g.progress, g.target) + '%' }"></div></div>
                        <div class="ach_meta">
                            <span>{{ number(g.progress) }} / {{ number(g.target) }}</span>
                            <span>{{ g.unlocked ? 'Erreicht' : 'Diese Saison' }}</span>
                        </div>
                    </div>
                </div>
            </div>
            <div v-for="group in groups" :key="group.name">
                <div class="ach_category">{{ group.name }}</div>
                <div v-for="a in group.list" :key="a.id" class="ach_item" :class="{ ach_locked: !a.unlocked }">
                    <div class="ach_icon"><i :class="a.unlocked ? a.icon : 'fas fa-lock'"></i></div>
                    <div class="ach_body">
                        <div class="ach_title">{{ a.title }}</div>
                        <div class="ach_desc">{{ a.description }}</div>
                        <div class="ach_bar"><div class="ach_bar_fill" :style="{ width: percent(a.progress, a.target) + '%' }"></div></div>
                        <div class="ach_meta">
                            <span>{{ number(a.progress) }} / {{ number(a.target) }}{{ a.unit ? " " + a.unit : "" }}</span>
                            <span v-if="a.unlocked">Freigeschaltet am {{ a.unlockedAt }}</span>
                            <span v-else>Gesperrt</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <div v-else v-dragscroll="true" class="sp_phone_content_sub">

            <div class="d-flex flex-row sp_phone_sub_line_b ach_link" @click="openAchievements()">
                <div class="sp_phone_sub_line flex-fill"><i class="fas fa-trophy"></i> Erfolge</div>
                <div class="sp_phone_sub_line">{{ achievements ? achievements.unlocked + ' / ' + achievements.total : '' }} <i class="fas fa-chevron-right"></i></div>
            </div>

            <!-- GOALS 14.12.2026 -->
            <div class="d-flex flex-row sp_phone_sub_line_b ach_link" @click="openGoals()">
                <div class="sp_phone_sub_line flex-fill"><i class="fas fa-bullseye"></i> Ziele</div>
                <div class="sp_phone_sub_line">{{ goalsDoneText }} <i class="fas fa-chevron-right"></i></div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Name</div>
                <div class="sp_phone_sub_line">{{ firstname }} {{ lastname }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Geburtstag</div>
                <div class="sp_phone_sub_line">{{ birthDate }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Level</div>
                <div class="sp_phone_sub_line">{{ level }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Telefonnummer</div>
                <div class="sp_phone_sub_line">{{ phoneNumber }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Fraktion</div>
                <div class="sp_phone_sub_line">{{ fractionName }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Rang</div>
                <div class="sp_phone_sub_line">{{ fracRank }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Dienstnummer</div>
                <div class="sp_phone_sub_line">{{ dienstnummer }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Fraktions Sperre</div>
                <div class="sp_phone_sub_line">{{ frakSperre }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Bankdaten</div>
                <div class="sp_phone_sub_line">{{ bankID }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Business</div>
                <div class="sp_phone_sub_line">{{ businessName }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Ehepartner</div>
                <div class="sp_phone_sub_line">{{ marriedName  }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Lebensversicherung</div>
                <div class="sp_phone_sub_line">{{ healthInsurance }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Traininglevel</div>
                <div class="sp_phone_sub_line">{{ trainingLevel }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Farming-Skill</div>
                <div class="sp_phone_sub_line">{{ farmSkill }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Visa</div>
                <div class="sp_phone_sub_line">{{ createdDate }}</div>
            </div>

        </div>
    </div>
</template>

<script>
    import Windows from "../../windows.js"

    import {
        dragscroll
    } from 'vue-dragscroll'

    export default Windows.register({
        name: 'profil',
        directives: {
            'dragscroll': dragscroll
        },
        props: {
            data: String
        },
        data() {
            return {
                firstname: "",
                lastname: "",
                birthDate: "",
                phoneNumber: 0,
                fractionName: "",       // ⚠ war fractionID
                fracRank: 0,
                dienstnummer: "",
                frakSperre: "",
                bankID: "",
                businessName: "",       // ⚠ war businessID
                marriedName: "",        // ⚠ war marriedCharacterID
                healthInsurance: "",
                trainingLevel: 0,
                createdDate: "",
                level: 0,
                farmSkill: "",
                // 13.12.2026: Erfolge
                view: "profil",
                achievements: null,
                // GOALS 14.12.2026: Tages-/Wochenziele, Gemeinschaftsziel
                goals: null
            }
        },
        computed: {
            /** GOALS 14.12.2026: Abschnitte Tages-/Wochenziele (index = Art für goals_reroll: 0 Tag, 1 Woche) */
            goalSections() {
                if (!this.goals || !this.goals.enabled) return []
                return [
                    { kind: 'daily', index: 0, label: 'Tagesziele', data: this.goals.daily },
                    { kind: 'weekly', index: 1, label: 'Wochenziele', data: this.goals.weekly }
                ].filter((s) => s.data && Array.isArray(s.data.goals) && s.data.goals.length)
            },
            goalsDoneText() {
                const d = this.goals && this.goals.enabled && this.goals.daily
                if (!d || !Array.isArray(d.goals) || !d.goals.length) return ''
                return 'heute ' + d.goals.filter((g) => g.done).length + ' / ' + d.goals.length
            },
            /** Erfolge nach Kategorie in Server-Reihenfolge */
            groups() {
                if (!this.achievements) return []
                const out = []
                for (const a of this.achievements.list) {
                    let g = out.find((x) => x.name === a.category)
                    if (!g) out.push(g = { name: a.category, list: [] })
                    g.list.push(a)
                }
                return out
            }
        },
        methods: {
            setAchievements(data) {
                if (data && Array.isArray(data.list)) this.achievements = data
            },
            setGoals(data) {
                if (data && typeof data === 'object') this.goals = data
            },
            openGoals() {
                this.view = "goals"
                mp.trigger('goals_request')
            },
            reroll(kind, slot) {
                mp.trigger('goals_reroll', kind, slot)
            },
            openAchievements() {
                this.view = "achievements"
                mp.trigger('achievements_request')
            },
            percent(value, total) {
                if (!total) return 0
                return Math.max(0, Math.min(100, Math.round((value / total) * 100)))
            },
            number(n) {
                return Number(n || 0).toLocaleString('de-DE')
            },
            setProfil(
                firstname, lastname, birthDate, phoneNumber, fractionName, fracRank,
                dienstnummer, frakSperre, bankID, businessName, marriedName,
                healthInsurance, trainingLevel, createdDate, level, farmSkill
            ) {
                this.firstname = firstname || "";
                this.lastname = lastname || "";
                this.birthDate = birthDate || "-";
                this.phoneNumber = phoneNumber || 0;
                this.fractionName = fractionName || "Keine Fraktion";
                this.fracRank = fracRank || 0;
                this.dienstnummer = dienstnummer || "-";
                this.frakSperre = frakSperre || "-";
                this.bankID = bankID || "-";
                this.businessName = businessName || "Kein Business";
                this.marriedName = marriedName || "-";
                this.healthInsurance = healthInsurance || "Nein";
                this.trainingLevel = trainingLevel || 0;
                this.createdDate = createdDate || "-";
                this.level = level || 0;
                this.farmSkill = farmSkill || "Kein Skill";
            }
        },
        mounted: function () {
            mp.trigger('smartphone_requestProfil');
            mp.trigger('achievements_request');
            mp.trigger('goals_request');
        },
    })
</script>

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>

<style scoped>
.ach_link { cursor: pointer; }
.ach { color: #fff; font-size: 1.05vh; }
.ach_summary {
    background: linear-gradient(135deg, #c6ab01 0%, #9c8401 100%);
    border-radius: 1vh;
    padding: 1vh 1.2vh 1.1vh;
    margin-bottom: 1vh;
}
.ach_summary_count { font-size: 2vh; font-weight: 300; font-variant-numeric: tabular-nums; }
.ach_summary_label { font-size: 0.9vh; opacity: 0.85; margin-bottom: 0.6vh; }
.ach_category { margin: 1vh 0 0.4vh; font-size: 0.9vh; text-transform: uppercase; letter-spacing: 0.15vh; color: rgba(255, 255, 255, 0.6); }
.ach_item { display: flex; gap: 0.8vh; padding: 0.7vh 0.4vh; border-bottom: 0.1vh solid rgba(255, 255, 255, 0.08); }
.ach_icon { width: 2.8vh; height: 2.8vh; flex: 0 0 2.8vh; border-radius: 0.7vh; display: flex; align-items: center; justify-content: center; background: #2f8f52; font-size: 1.3vh; }
.ach_locked .ach_icon { background: rgba(255, 255, 255, 0.12); color: rgba(255, 255, 255, 0.55); }
.ach_body { flex: 1; min-width: 0; }
.ach_title { font-size: 1.1vh; }
.ach_locked .ach_title { color: rgba(255, 255, 255, 0.75); }
.ach_desc { font-size: 0.9vh; color: rgba(255, 255, 255, 0.6); margin-top: 0.1vh; }
.ach_bar { height: 0.5vh; border-radius: 0.3vh; background: rgba(255, 255, 255, 0.12); margin-top: 0.5vh; overflow: hidden; }
.ach_bar_fill { height: 100%; background: #2f8f52; }
.ach_summary .ach_bar_fill { background: #fff; }
.ach_meta { display: flex; justify-content: space-between; font-size: 0.85vh; color: rgba(255, 255, 255, 0.55); margin-top: 0.3vh; font-variant-numeric: tabular-nums; }
.ach_season_meta { font-size: 0.85vh; color: rgba(255, 255, 255, 0.55); margin-bottom: 0.2vh; }
.ach_icon_season { background: #2b6cb0; }
.ach_bar_season { background: #2b6cb0; }
.goal_reroll { cursor: pointer; color: #c6ab01; }
.goal_community { background: linear-gradient(135deg, #2b6cb0 0%, #1f4f82 100%); }
.goal_community_meta { margin-top: 0.5vh; }
.goal_top_row { display: flex; justify-content: space-between; padding: 0.45vh 0.4vh; font-size: 0.95vh; border-bottom: 0.1vh solid rgba(255, 255, 255, 0.08); font-variant-numeric: tabular-nums; }
.goal_top_own { color: #c6ab01; }
.ach_hint { margin-top: 0.8vh; font-size: 0.9vh; color: rgba(255, 255, 255, 0.6); text-align: center; }
</style>
