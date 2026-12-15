<template>
    <div class="rp-wrap">
        <div class="rp-panel">
            <div class="rp-head">
                <div class="rp-title"><i class="fas fa-user-shield"></i> Rechteverwaltung</div>
                <div class="rp-tabs">
                    <button :class="{ active: tab === 'rights' }" @click="tab = 'rights'">Rechte (Mindestrang)</button>
                    <button :class="{ active: tab === 'roles' }" @click="tab = 'roles'">Zusatzrollen</button>
                </div>
                <button class="rp-close" @click="close()"><i class="fas fa-times"></i></button>
            </div>

            <div v-if="tab === 'rights'" class="rp-body">
                <div class="rp-tools">
                    <input v-model="search" type="text" placeholder="Recht oder Befehl suchen …">
                    <select v-model="category">
                        <option value="">Alle Kategorien</option>
                        <option v-for="c in categories" :key="c" :value="c">{{ c }}</option>
                    </select>
                    <span class="rp-hint">Projektleiter hat immer alle Rechte · <span class="rp-changed-dot"></span> abweichend vom Standard</span>
                </div>
                <!-- RIGHTS 14.12.2026 (Betreiberwunsch): je Recht ein Mindestrang statt Häkchen je Rang – höhere Ränge erben -->
                <div class="rp-hint rp-hint-block"><i class="fas fa-level-up-alt"></i> Der gewählte Rang gilt <b>ab diesem Rang aufwärts</b> – alle höheren Adminränge haben das Recht automatisch.</div>
                <div class="rp-table-wrap">
                    <table class="rp-table">
                        <thead>
                            <tr>
                                <th class="rp-label-col">Recht</th>
                                <th class="rp-min-col">Gilt ab Rang (aufwärts)</th>
                                <th class="rp-reset-col"></th>
                            </tr>
                        </thead>
                        <tbody>
                            <template v-for="group in grouped">
                                <tr :key="'c-' + group.category" class="rp-cat">
                                    <td colspan="2">{{ group.category }}</td>
                                    <td class="rp-reset-col"><button class="rp-reset" title="Ganze Kategorie auf Standard zurücksetzen" @click="resetCategory(group.category)"><i class="fas fa-undo"></i></button></td>
                                </tr>
                                <tr v-for="right in group.rights" :key="right.key">
                                    <td class="rp-label-col">
                                        <div>{{ right.label }}</div>
                                        <div class="rp-key">{{ right.key }}<span v-for="role in right.roles" :key="role" class="rp-role-tag">+ {{ panel.roles[role] }}</span></div>
                                    </td>
                                    <td class="rp-min-col">
                                        <select class="rp-min" :class="{ changed: right.minRank !== right.defaultMinRank }" @change="setMinRank(right, Number($event.target.value))">
                                            <option v-for="r in panel.ranks" :key="r.rank" :value="r.rank" :selected="r.rank === right.minRank">ab {{ r.name }} ({{ r.rank }}){{ r.rank === right.defaultMinRank ? ' · Standard' : '' }}</option>
                                            <option :value="panel.nobodyRank" :selected="panel.nobodyRank === right.minRank">Niemand (nur {{ panel.ownerName }}){{ panel.nobodyRank === right.defaultMinRank ? ' · Standard' : '' }}</option>
                                        </select>
                                    </td>
                                    <td class="rp-reset-col">
                                        <button v-if="right.minRank !== right.defaultMinRank" class="rp-reset" title="Auf Standard zurücksetzen" @click="resetRight(right)"><i class="fas fa-undo"></i></button>
                                    </td>
                                </tr>
                            </template>
                        </tbody>
                    </table>
                </div>
            </div>

            <div v-else class="rp-body">
                <div class="rp-tools">
                    <input v-model="roleTarget" type="text" placeholder="Accountname oder Vorname Nachname">
                    <select v-model="roleKey">
                        <option v-for="(label, key) in panel.roles" :key="key" :value="key">{{ label }}</option>
                    </select>
                    <button class="rp-btn" :disabled="!roleTarget.trim()" @click="setRole(roleTarget, roleKey, true)"><i class="fas fa-plus"></i> Vergeben</button>
                </div>
                <div class="rp-hint rp-hint-block">Zusatzrollen geben ihre Rechte unabhängig vom Adminrang (in der Rechte-Liste mit „+ Rolle“ markiert).</div>
                <table class="rp-table">
                    <thead><tr><th class="rp-label-col">Account</th><th class="rp-label-col">Rollen</th></tr></thead>
                    <tbody>
                        <tr v-if="!panel.holders.length"><td colspan="2" class="rp-empty">Niemand hat eine Zusatzrolle.</td></tr>
                        <tr v-for="h in panel.holders" :key="h.accountId">
                            <td class="rp-label-col">{{ h.username }}</td>
                            <td class="rp-label-col">
                                <span v-for="role in h.roles" :key="role" class="rp-chip">{{ panel.roles[role] }}
                                    <i class="fas fa-times" title="Rolle entziehen" @click="setRole(h.username, role, false)"></i>
                                </span>
                            </td>
                        </tr>
                    </tbody>
                </table>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "RightsPanel",
        props: {
            data: String
        },
        data() {
            return {
                panel: JSON.parse(this.data),
                tab: "rights",
                search: "",
                category: "",
                roleTarget: "",
                roleKey: "eventver"
            }
        },
        computed: {
            categories: function () {
                return [...new Set(this.panel.rights.map((r) => r.category))]
            },
            grouped: function () {
                const q = this.search.trim().toLowerCase()
                const groups = []
                for (const right of this.panel.rights) {
                    if (this.category && right.category !== this.category) continue
                    if (q && !right.label.toLowerCase().includes(q) && !right.key.includes(q)) continue
                    let g = groups.find((x) => x.category === right.category)
                    if (!g) groups.push((g = { category: right.category, rights: [] }))
                    g.rights.push(right)
                }
                return groups
            }
        },
        methods: {
            setData: function (data) {
                this.panel = JSON.parse(data)
            },
            setMinRank: function (right, rank) {
                // Sofort anzeigen; der Server prüft (nur Projektleiter, Rang 1–8) und schickt den maßgeblichen Stand zurück
                right.minRank = rank
                mp.trigger("rights_setMinRank", right.key, rank)
            },
            resetRight: function (right) {
                mp.trigger("rights_reset", right.key)
            },
            resetCategory: function (category) {
                mp.trigger("rights_resetCategory", category)
            },
            setRole: function (target, role, grant) {
                mp.trigger("rights_role", String(target).trim(), role, grant)
                if (grant) this.roleTarget = ""
            },
            close: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            }
        },
        mounted: function () {
            mp.trigger("mouse_set", true)
        }
    });
</script>

<style scoped>
    .rp-wrap { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-family: inherit; }
    .rp-panel { width: 1180px; max-width: 94vw; height: 78vh; display: flex; flex-direction: column; background: rgba(18, 20, 26, 0.96); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 10px; color: #e8e8ec; box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5); }
    .rp-head { display: flex; align-items: center; gap: 16px; padding: 14px 18px; border-bottom: 1px solid rgba(255, 255, 255, 0.08); }
    .rp-title { font-size: 18px; font-weight: 600; }
    .rp-title i { color: #6ea8ff; margin-right: 6px; }
    .rp-tabs { display: flex; gap: 6px; flex: 1; }
    .rp-tabs button, .rp-btn { background: rgba(255, 255, 255, 0.06); color: inherit; border: 0; border-radius: 6px; padding: 6px 12px; cursor: pointer; }
    .rp-tabs button.active { background: rgba(59, 111, 216, 0.3); box-shadow: inset 0 -2px 0 #3b6fd8; }
    .rp-btn { background: #3b6fd8; }
    .rp-btn:disabled { opacity: 0.4; cursor: default; }
    .rp-close { background: none; border: 0; color: #aaa; font-size: 18px; cursor: pointer; }
    .rp-body { flex: 1; display: flex; flex-direction: column; min-height: 0; padding: 12px 18px; }
    .rp-tools { display: flex; gap: 10px; align-items: center; margin-bottom: 10px; }
    .rp-tools input, .rp-tools select { background: rgba(255, 255, 255, 0.06); color: inherit; border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 6px; padding: 6px 10px; }
    .rp-tools input { width: 280px; }
    .rp-tools select option { background: #1a1d24; }
    .rp-hint { font-size: 12px; color: #9a9aa6; margin-left: auto; }
    .rp-hint-block { margin: 0 0 10px; }
    .rp-table-wrap { flex: 1; overflow: auto; }
    .rp-table { width: 100%; border-collapse: collapse; font-size: 13px; }
    .rp-table th { position: sticky; top: 0; background: #1a1d24; font-weight: 600; padding: 8px 6px; text-align: left; z-index: 1; }
    .rp-table td { padding: 6px; border-bottom: 1px solid rgba(255, 255, 255, 0.04); }
    .rp-min-col { width: 300px; }
    .rp-reset-col { width: 40px; text-align: center !important; }
    .rp-min { width: 100%; background: rgba(255, 255, 255, 0.06); color: inherit; border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 6px; padding: 5px 8px; }
    .rp-min option { background: #1a1d24; }
    .rp-min.changed { box-shadow: 0 0 0 2px #e0b44c; }
    .rp-label-col { text-align: left; }
    .rp-key { font-size: 11px; color: #8a8a96; }
    .rp-role-tag { margin-left: 6px; color: #e0b44c; }
    .rp-cat td { background: rgba(110, 168, 255, 0.08); color: #9cc1ff; font-weight: 600; padding: 6px 8px; }
    .rp-reset { background: none; border: 0; color: #8a8a96; cursor: pointer; font-size: 11px; }
    .rp-reset:hover { color: #fff; }
    .rp-changed-dot { display: inline-block; width: 9px; height: 9px; border-radius: 2px; box-shadow: 0 0 0 2px #e0b44c; margin: 0 4px; }
    .rp-chip { display: inline-flex; align-items: center; gap: 6px; background: rgba(224, 180, 76, 0.15); color: #e0b44c; border-radius: 12px; padding: 2px 10px; margin: 2px 6px 2px 0; }
    .rp-chip i { cursor: pointer; }
    .rp-empty { color: #8a8a96; text-align: center; padding: 18px; }
</style>
<!-- UI-ALT 15.12.2026: Design „Alt“ (nur body:not(.theme-new)), Stil der Bestandsfenster -->
<style scoped src="../../style/theme/alt/admin-panels.css"></style>
