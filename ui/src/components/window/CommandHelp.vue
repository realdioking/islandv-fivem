<template>
    <div class="ch_wrap">
        <div class="ch_bg">
            <div class="ch_top">
                <div class="ch_title"><i class="fas fa-terminal"></i> Befehle <span class="ch_count">{{ shownCount }}<template v-if="query"> / {{ total }}</template></span></div>
                <button class="ch_close_btn" title="Schließen (ESC)" @click="close()"><i class="fas fa-times"></i></button>
            </div>
            <div class="ch_tools">
                <i class="fas fa-search ch_search_icon"></i>
                <input ref="filter" v-model="filter" class="ch_filter" type="text" maxlength="40" placeholder="Filtern (Befehl, Beschreibung, Gruppe) …">
                <button v-if="filter" class="ch_clear" title="Filter leeren" @click="clearFilter()"><i class="fas fa-times-circle"></i></button>
            </div>
            <div class="ch_main">
                <div class="ch_nav">
                    <button v-for="g in groups" :key="g.name" class="ch_nav_btn" :class="{ active: activeGroup === g.name, empty: !g.count }" :disabled="!g.count" @click="jump(g.name)">
                        <i class="fas" :class="groupIcon(g.name)"></i>
                        <span class="ch_nav_name">{{ g.name }}</span>
                        <span class="ch_nav_count">{{ g.count }}</span>
                    </button>
                </div>
                <div ref="list" class="ch_list" @scroll="onScroll">
                    <div v-if="!shownCount" class="ch_empty">Kein Befehl passt zu „{{ filter.trim() }}“.</div>
                    <div v-for="g in visibleGroups" :key="g.name" :ref="'group_' + g.name" class="ch_group" :data-group="g.name">
                        <div class="ch_group_head"><i class="fas" :class="groupIcon(g.name)"></i> {{ g.name }}</div>
                        <div v-for="s in g.sections" :key="s.title" class="ch_section">
                            <div v-if="s.title !== g.name" class="ch_section_head">{{ s.title }}</div>
                            <div
                                v-for="(e, i) in s.entries"
                                :key="s.title + '#' + i"
                                class="ch_item"
                                :class="{ marked: marked === s.title + '#' + e.u }"
                                title="Klicken: in die Chat-Eingabe übernehmen"
                                @click="use(s.title, e)"
                            >
                                <div class="ch_usage">{{ e.u }}</div>
                                <div class="ch_desc">
                                    <span>{{ e.d }}</span>
                                    <span v-if="e.duty === 'dienst'" class="ch_badge" title="Wirkt nur im Dienst">im Dienst</span>
                                    <span v-else-if="e.duty === 'admindienst'" class="ch_badge" title="Wirkt nur im Admindienst">im Admindienst</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <div class="ch_foot">
                <span>Klick auf einen Befehl übernimmt ihn in die Chat-Eingabe · ESC schließt</span>
                <span v-if="truncated" class="ch_warn">Liste gekürzt – Filter nutzen</span>
            </div>
        </div>
    </div>
</template>
<script>
    import Windows from "../windows.js"

    /**
     * CMDSUI (14.12.2026) – /befehle als Fenster (Server chat/command-help.ts, Client modules/command-help.ts).
     * Der Server liefert nur die Befehle, die der Spieler gerade nutzen darf (gleiche Prüfung wie bei der Ausführung);
     * der Filter arbeitet nur auf dieser Liste. Klick auf einen Eintrag: Client schließt das Fenster und öffnet den Chat
     * mit dem Befehl (ohne Platzhalter) in der Eingabe – ausgeführt wird erst mit Enter.
     */
    const GROUPS = ["Allgemein", "Firma & Jobs", "Fraktion", "Events", "Team", "Testserver"]
    const ICONS = {
        "Allgemein": "fa-user",
        "Firma & Jobs": "fa-briefcase",
        "Fraktion": "fa-shield-alt",
        "Events": "fa-flag-checkered",
        "Team": "fa-user-shield",
        "Testserver": "fa-flask"
    }

    function parse(json) {
        try {
            const d = JSON.parse(json)
            return {
                filter: typeof d.filter === "string" ? d.filter : "",
                sections: Array.isArray(d.sections) ? d.sections : [],
                truncated: d.truncated === true
            }
        } catch (e) {
            return { filter: "", sections: [], truncated: false }
        }
    }

    export default Windows.register({
        name: "CommandHelp",
        props: {
            data: String
        },
        data() {
            const d = parse(this.data)
            return {
                sections: d.sections,
                truncated: d.truncated,
                filter: d.filter,
                activeGroup: "",
                marked: ""
            }
        },
        computed: {
            query: function () {
                return this.filter.trim().toLowerCase().split(/\s+/).filter((w) => w !== "")
            },
            total: function () {
                return this.sections.reduce((n, s) => n + s.entries.length, 0)
            },
            /** Gruppen in fester Reihenfolge mit den Überschriften und Einträgen, die zum Filter passen */
            filteredGroups: function () {
                const words = this.query
                const map = {}
                for (const s of this.sections) {
                    const entries = words.length
                        ? s.entries.filter((e) => {
                            const hay = (e.u + " " + e.d + " " + s.title + " " + (e.duty === "admindienst" ? "im admindienst" : e.duty ? "im dienst" : "")).toLowerCase()
                            return words.every((w) => hay.includes(w))
                        })
                        : s.entries
                    if (!map[s.group]) map[s.group] = []
                    if (entries.length) map[s.group].push({ title: s.title, entries: entries })
                }
                const known = GROUPS.filter((g) => map[g] !== undefined)
                const extra = Object.keys(map).filter((g) => !GROUPS.includes(g))
                return known.concat(extra).map((g) => ({
                    name: g,
                    sections: map[g],
                    count: map[g].reduce((n, s) => n + s.entries.length, 0)
                }))
            },
            groups: function () {
                return this.filteredGroups
            },
            visibleGroups: function () {
                return this.filteredGroups.filter((g) => g.count > 0)
            },
            shownCount: function () {
                return this.filteredGroups.reduce((n, g) => n + g.count, 0)
            }
        },
        watch: {
            filter: function () {
                this.$nextTick(() => {
                    if (this.$refs.list) this.$refs.list.scrollTop = 0
                    this.onScroll()
                })
            }
        },
        methods: {
            /** Neue Liste vom Server (erneutes /befehle bei offenem Fenster) */
            setData: function (json) {
                const d = parse(json)
                this.sections = d.sections
                this.truncated = d.truncated
                this.filter = d.filter
            },
            groupIcon: function (name) {
                return ICONS[name] || "fa-list"
            },
            jump: function (name) {
                const ref = this.$refs["group_" + name]
                const el = Array.isArray(ref) ? ref[0] : ref
                const list = this.$refs.list
                if (!el || !list) return
                list.scrollTop = el.offsetTop
                this.activeGroup = name
            },
            /** Aktive Sprungmarke: letzte Gruppe, deren Kopf oben im sichtbaren Bereich liegt */
            onScroll: function () {
                const list = this.$refs.list
                if (!list) return
                let active = this.visibleGroups.length ? this.visibleGroups[0].name : ""
                for (const g of this.visibleGroups) {
                    const ref = this.$refs["group_" + g.name]
                    const el = Array.isArray(ref) ? ref[0] : ref
                    if (el && el.offsetTop <= list.scrollTop + 8) active = g.name
                }
                this.activeGroup = active
            },
            clearFilter: function () {
                this.filter = ""
                if (this.$refs.filter) this.$refs.filter.focus()
            },
            use: function (title, entry) {
                this.marked = title + "#" + entry.u
                mp.trigger("befehle_use", entry.u)
            },
            close: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            }
        },
        mounted: function () {
            mp.trigger("mouse_set", true)
            this.$nextTick(() => {
                this.onScroll()
                if (this.$refs.filter) this.$refs.filter.focus()
            })
        }
    });
</script>
<style scoped>
    /* Design „Alt“ im Stil der Bestandsfenster (Garage, Fraktionsfahrzeuge) */
    .ch_wrap { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; }
    .ch_bg { width: 110vh; max-width: 94vw; height: 76vh; display: flex; flex-direction: column; font-size: 1.25vh; }
    .ch_top { display: flex; align-items: center; background: #4f6c82; background-image: linear-gradient(180deg, transparent 0%, rgba(255, 255, 255, 0.1) 110%); border-radius: 0.5vh 0.5vh 0 0; border: 0.1vh solid rgba(0, 0, 0, 0.2); border-bottom: 0; padding: 0.9vh 1.4vh; }
    .ch_title { flex: 1; color: #afc2d0; font-size: 1.5vh; font-weight: 600; letter-spacing: 0.1vw; text-transform: uppercase; text-shadow: 0 0.1vh 0 rgba(0, 0, 0, 0.7); }
    .ch_title i { margin-right: 0.6vh; }
    .ch_count { margin-left: 0.8vh; font-size: 1.15vh; font-weight: 500; background: rgba(0, 0, 0, 0.35); border-radius: 0.8vh; padding: 0.1vh 0.7vh; text-transform: none; }
    .ch_close_btn { background: transparent; border: 0; outline: 0; color: #afc2d0; font-size: 1.7vh; cursor: pointer; transition: 0.2s all ease; }
    .ch_close_btn:hover { color: #fff; }
    .ch_tools { display: flex; align-items: center; gap: 0.8vh; background: rgba(26, 27, 31, 0.95); padding: 0.8vh 1.4vh; }
    .ch_search_icon { color: #afc2d0; }
    .ch_filter { flex: 1; background: rgba(0, 0, 0, 0.35); border: 0.1vh solid rgba(175, 194, 208, 0.2); border-radius: 0.3vh; color: #fff; padding: 0.6vh 0.9vh; outline: 0; font-size: 1.25vh; }
    .ch_filter:focus { border-color: rgba(175, 194, 208, 0.6); }
    .ch_clear { background: transparent; border: 0; outline: 0; color: #afc2d0; cursor: pointer; font-size: 1.4vh; }
    .ch_clear:hover { color: #fff; }
    .ch_main { flex: 1; display: flex; min-height: 0; background: rgba(38, 40, 47, 0.95); }
    .ch_nav { flex: 0 0 18vh; display: flex; flex-direction: column; gap: 0.3vh; padding: 1vh 0.8vh; background: rgba(0, 0, 0, 0.25); overflow-y: auto; }
    .ch_nav_btn { display: flex; align-items: center; gap: 0.7vh; background: rgba(0, 0, 0, 0.3); border: 0; border-left: 0.3vh solid transparent; outline: 0; color: #afc2d0; padding: 0.8vh 0.9vh; cursor: pointer; text-align: left; font-size: 1.25vh; transition: 0.2s all ease; }
    .ch_nav_btn:hover { background: rgba(0, 0, 0, 0.45); color: #fff; }
    .ch_nav_btn.active { background: rgba(79, 108, 130, 0.9); border-left-color: #a2c1d8; color: #fff; }
    .ch_nav_btn.empty { opacity: 0.4; cursor: default; }
    .ch_nav_btn i { width: 1.6vh; text-align: center; }
    .ch_nav_name { flex: 1; }
    .ch_nav_count { font-size: 1.1vh; background: rgba(0, 0, 0, 0.35); border-radius: 0.8vh; padding: 0 0.6vh; }
    .ch_list { position: relative; flex: 1; overflow-y: auto; padding: 0.8vh 1.4vh 1.4vh; color: #fff; }
    .ch_empty { color: rgba(175, 194, 208, 0.7); padding: 2vh 0.5vh; }
    .ch_group { margin-bottom: 1.2vh; }
    .ch_group_head { position: sticky; top: -0.8vh; z-index: 1; background: rgba(26, 27, 31, 0.97); color: #afc2d0; font-size: 1.35vh; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05vw; padding: 0.7vh 0.8vh; border-bottom: 0.2vh solid #4f6c82; }
    .ch_group_head i { margin-right: 0.5vh; }
    .ch_section_head { color: #a2c1d8; font-size: 1.15vh; font-weight: 600; margin: 0.9vh 0 0.4vh 0.3vh; }
    .ch_item { display: flex; align-items: baseline; gap: 1.4vh; padding: 0.6vh 0.8vh; margin-top: 0.3vh; background: rgba(0, 0, 0, 0.3); border: 0.1vh solid rgba(175, 194, 208, 0.08); border-radius: 0.3vh; cursor: pointer; transition: 0.15s background ease; }
    .ch_item:hover { background: rgba(0, 0, 0, 0.45); }
    .ch_item.marked { background: rgba(79, 108, 130, 0.45); border-color: #a2c1d8; }
    .ch_usage { flex: 0 0 42%; font-family: Consolas, "Courier New", monospace; color: #a2c1d8; word-break: break-word; }
    .ch_desc { flex: 1; color: #fff; }
    .ch_badge { display: inline-block; margin-left: 0.6vh; font-size: 1.05vh; color: #fec627; border: 0.1vh solid rgba(254, 198, 39, 0.5); border-radius: 0.8vh; padding: 0 0.6vh; white-space: nowrap; }
    .ch_foot { display: flex; justify-content: space-between; gap: 1vh; background: rgba(26, 27, 31, 0.95); border-radius: 0 0 0.5vh 0.5vh; padding: 0.7vh 1.4vh; color: rgba(175, 194, 208, 0.7); font-size: 1.1vh; }
    .ch_warn { color: #fec627; }
</style>
<style scoped src="../../style/theme/gen/components/window/CommandHelp.css"></style>
<style scoped>
    /* Design „Neu“ (body.theme-new): Karte wie die übrigen neuen Fenster – Theme-Variablen aus style/theme/tokens.css */
    body.theme-new .ch_bg { background: var(--iv-bg); border: 1px solid var(--iv-border); border-radius: var(--iv-radius-l); box-shadow: var(--iv-shadow); font-family: var(--iv-font); overflow: hidden; backdrop-filter: var(--iv-blur); }
    body.theme-new .ch_top { background: var(--iv-surface-2); background-image: none; border: 0; border-bottom: 0.25vh solid var(--iv-accent); border-radius: 0; }
    body.theme-new .ch_title { color: var(--iv-text); text-shadow: none; letter-spacing: 0.02vw; }
    body.theme-new .ch_title i { color: var(--iv-accent); }
    body.theme-new .ch_count { background: var(--iv-accent-soft); color: var(--iv-accent-light); }
    body.theme-new .ch_close_btn, body.theme-new .ch_clear, body.theme-new .ch_search_icon { color: var(--iv-muted); }
    body.theme-new .ch_close_btn:hover, body.theme-new .ch_clear:hover { color: var(--iv-text); }
    body.theme-new .ch_tools { background: var(--iv-surface); border-bottom: 1px solid var(--iv-border); }
    body.theme-new .ch_filter { background: var(--iv-surface-2); border: 1px solid var(--iv-border); border-radius: var(--iv-radius-s); color: var(--iv-text); }
    body.theme-new .ch_filter:focus { border-color: var(--iv-accent); }
    body.theme-new .ch_main { background: transparent; }
    body.theme-new .ch_nav { background: var(--iv-surface); border-right: 1px solid var(--iv-border); }
    body.theme-new .ch_nav_btn { background: transparent; color: var(--iv-muted); border-left: 0; border-radius: var(--iv-radius-s); }
    body.theme-new .ch_nav_btn:hover { background: var(--iv-surface-2); color: var(--iv-text); }
    body.theme-new .ch_nav_btn.active { background: var(--iv-accent-soft); color: var(--iv-accent-light); }
    body.theme-new .ch_nav_count { background: var(--iv-surface-3); color: var(--iv-text); }
    body.theme-new .ch_list { color: var(--iv-text); }
    body.theme-new .ch_empty { color: var(--iv-muted); }
    body.theme-new .ch_group_head { background: var(--iv-bg); color: var(--iv-text); border-bottom: 1px solid var(--iv-border); }
    body.theme-new .ch_group_head i { color: var(--iv-accent); }
    body.theme-new .ch_section_head { color: var(--iv-accent); text-transform: uppercase; letter-spacing: 0.04em; font-size: 1.05vh; }
    body.theme-new .ch_item { background: var(--iv-surface-2); border: 1px solid transparent; border-radius: var(--iv-radius-s); }
    body.theme-new .ch_item:hover { background: var(--iv-surface-3); border-color: var(--iv-border-strong); }
    body.theme-new .ch_item.marked { background: var(--iv-accent-soft); border-color: var(--iv-accent); }
    body.theme-new .ch_usage { color: var(--iv-accent-light); }
    body.theme-new .ch_desc { color: var(--iv-text); }
    body.theme-new .ch_badge { color: var(--iv-warn-light); background: var(--iv-warn-soft); border-color: transparent; }
    body.theme-new .ch_foot { background: var(--iv-surface); border-top: 1px solid var(--iv-border); border-radius: 0; color: var(--iv-muted); }
    body.theme-new .ch_warn { color: var(--iv-warn-light); }
</style>
