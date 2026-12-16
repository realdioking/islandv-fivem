<template>
	<div class="fluid-container">
		<!-- TABLETAPPS 15.12.2026: eigene Tablet-App „Streifen“ (vorher Reiter in LSMC/LSPD/FIB/DRIVING/GOVERMENT/ARMY).
		     Ansichten (Fraktionen) kommen vom Server (server/laptop/service-apps.ts) – genau die Fraktions-Apps, in denen der
		     Spieler den Reiter „Streifen“ sah; jede Wahl prüft der Server erneut. -->
		<!-- SPECIAL-Verwaltung 15.12.2026: Ansicht „Special Units“ (Kennung 99 vom Server, vorher Reiter der App „Special Units“):
		     Special-Streifen aller Fraktionen; Anlegen nur im Special Duty (laptop_special_streifen_create), Rechte unverändert. -->
		<!-- IVBLUE 16.12.2026: IslandV-Blau (laptop_dienstapps.css .dapp_islandv), Kopfleiste in Fraktionsfarbe nur in einer Fraktions-Ansicht -->
		<div class="dapp_comp_bg dapp_islandv" :class="bgClass">
			<div class="dapp_comp_content_home">
				<div class="dapp_comp_top_bar">
					<div class="dapp_comp_title"><i class="fas fa-car-side dapp_comp_logo"></i> Streifen{{ showOverview ? ' – Übersicht' : currentLabel ? ' – ' + currentLabel : '' }}</div>
				</div>
				<div class="dapp_comp_sub_bar">
					<!-- STREIFENOVERVIEW 16.12.2026: Reiter „Übersicht“ (Freigabe, DEFCON, Leitstellen, Mitglieder online) -->
					<button v-if="current" type="button" @click="openOverview()"
						class="lap_laptop_btn_null_nav dapp_comp_nav_item flex-fill" :class="{ dapp_nav_active: showOverview }"
						title="Streifendienstfreigabe, DEFCON, Leitstellen und Mitglieder online">
						<i class="fas dapp_comp_nav_item_i fa-tachometer-alt"></i> Übersicht
					</button>
					<button v-for="ctx in contexts" :key="ctx.id" type="button" @click="selectContext(ctx.id)"
						class="lap_laptop_btn_null_nav dapp_comp_nav_item flex-fill" :class="{ dapp_nav_active: ctx.id === current && !showOverview }"
						:title="contextTitle(ctx)">
						<i class="fas dapp_comp_nav_item_i" :class="contextIcon(ctx)"></i> {{ ctx.label }}
					</button>
				</div>

				<div v-if="!loaded" class="dapp_empty"><i class="fas fa-spinner fa-spin dapp_empty_icon"></i>Lade Streifen …</div>
				<div v-else-if="!current" class="dapp_empty"><i class="fas fa-lock dapp_empty_icon"></i>Keine Streifen verfügbar (nur im Dienst einer Fraktion mit Streifendienst).</div>
				<div v-else-if="showOverview" class="so_wrap">
					<div v-if="!overview" class="dapp_empty"><i class="fas fa-spinner fa-spin dapp_empty_icon"></i>Lade Übersicht …</div>
					<template v-else>
						<div class="so_cards">
							<div class="so_card" :class="overview.clearance.active ? 'so_on' : 'so_off'">
								<div class="so_card_head"><i class="fas fa-shield-alt"></i> Streifendienstfreigabe</div>
								<div class="so_card_value">{{ overview.clearance.active ? "Erteilt" : "Nicht erteilt" }}</div>
								<div class="so_card_sub">{{ overview.clearance.by }}<template v-if="overview.clearance.since"> · seit {{ overview.clearance.since }}</template></div>
							</div>
							<div class="so_card" :class="'so_defcon' + overview.defcon">
								<div class="so_card_head"><i class="fas fa-exclamation-triangle"></i> DEFCON-Stufe</div>
								<div class="so_card_value">DEFCON {{ overview.defcon }}</div>
								<div class="so_card_sub">{{ defconText(overview.defcon) }}</div>
							</div>
						</div>
						<div class="so_table">
							<div class="so_row so_row_head">
								<span class="so_col_name">Behörde</span>
								<span class="so_col_ls">Leitstelle</span>
								<span class="so_col_num">Im Dienst</span>
							</div>
							<div v-for="r in overview.rows" :key="r.id" class="so_row">
								<span class="so_col_name">{{ r.label }}</span>
								<span class="so_col_ls" :class="r.leitstelle ? 'so_on' : 'so_off'"><i class="fas fa-circle so_dot"></i> {{ r.leitstelle ? "Aktiv" : "Inaktiv" }}<span v-if="r.number" class="so_ls_num">({{ r.number }})</span></span>
								<span class="so_col_num" :class="{ so_hidden: r.duty === null }" :title="r.duty === null ? 'Nur für FIB und Special Units sichtbar' : ''">{{ r.duty === null ? "–" : r.duty }}</span>
							</div>
						</div>
						<div class="so_foot">
							<span>{{ hasHidden ? "Die Dienstzahl von FIB und Special Units sehen nur FIB und Special Units." : "" }}</span>
							<button type="button" class="so_refresh" @click="refreshOverview()"><i class="fas fa-sync-alt"></i> Aktualisieren</button>
						</div>
					</template>
				</div>
				<STREIFEN v-else
					ref="streifenComponent"
					:fractionId="isSpecial ? 0 : current"
					:userFractionId="isSpecial ? null : ownFraction"
					:eventPrefix="isSpecial ? 'special' : ''"
					:activeTab="'streifenActive'"
					:streifen="streifen"
					:selectedStreifen="selectedStreifen"
					:showCreateModal="showCreateModal"
					:showMemberModal="showMemberModal"
					:showEditModal="showEditModal"
					@select-streifen="selectStreifen"
					@open-create-modal="showCreateModal = true"
					@open-edit-modal="showEditModal = true"
					@close-create-modal="showCreateModal = false"
					@close-member-modal="showMemberModal = false"
					@close-edit-modal="showEditModal = false"
				/>
			</div>
		</div>
	</div>
</template>

<script>
	import Windows from "../../windows.js"
	import STREIFEN from "./STREIFEN.vue"
	import { appStreifen, ownStreifenCount } from "./streifen-partner.js"

	/** SPECIAL-Verwaltung 15.12.2026: Kennung der Ansicht „Special Units“ (server/laptop/service-apps.ts SPECIAL_STREIFEN_CONTEXT) */
	const SPECIAL_CONTEXT = 99

	export default Windows.register({
		name: "STREIFENAPP",
		props: {
			data: String
		},
		components: {
			STREIFEN
		},
		data() {
			return {
				loaded: false,
				/** eigene Fraktion (vom Server) – in fremden Ansichten nur ansehen, orten, anfordern (STREIFEN.vue foreignApp) */
				ownFraction: null,
				/** gewählte Ansicht (Fraktions-ID) – nur vom Server gesetzt */
				current: 0,
				contexts: [],
				streifen: [],
				selectedStreifen: null,
				showCreateModal: false,
				showMemberModal: false,
				showEditModal: false,
				/** STREIFENOVERVIEW 16.12.2026: Reiter „Übersicht“ und Daten vom Server (laptop_streifenapp_setOverview); Startseite (Betreiber) */
				showOverview: true,
				overview: null
			}
		},
		computed: {
			/** Mindestens eine Dienstzahl ist für den Betrachter ausgeblendet (FIB/Special Units) */
			hasHidden() {
				return !!this.overview && this.overview.rows.some((r) => r.duty === null)
			},
			isSpecial() {
				return this.current === SPECIAL_CONTEXT
			},
			bgClass() {
				// STREIFENOVERVIEW: Übersicht ist fraktionsübergreifend – Kopfleiste dann im IslandV-Blau
				if (this.showOverview) return ""
				if (this.isSpecial) return "dapp_fspecial"
				return this.current ? "dapp_f" + this.current : ""
			},
			currentLabel() {
				const ctx = this.contexts.find((c) => c.id === this.current)
				return ctx ? ctx.label : ""
			}
		},
		methods: {
			hasMp() {
				return typeof mp !== "undefined" && typeof mp.trigger === "function"
			},
			/** laptop_streifenapp_setContexts: { ownFraction, current, contexts: [{ id, label }] } */
			setContexts(json) {
				let d
				try {
					d = typeof json === "string" ? JSON.parse(json) : json
				} catch (e) {
					return
				}
				if (!d || !Array.isArray(d.contexts)) return
				const next = Number(d.current) || 0
				if (next !== this.current) {
					// andere Ansicht: alte Liste und Auswahl verwerfen, bis die Liste der neuen Fraktion kommt
					this.streifen = []
					this.selectedStreifen = null
					this.showCreateModal = false
					this.showMemberModal = false
					this.showEditModal = false
					if (this.$refs.streifenComponent) this.$refs.streifenComponent.resetSelection()
				}
				this.contexts = d.contexts.filter((c) => c && Number.isInteger(c.id)).map((c) => ({ id: c.id, label: String(c.label || "") }))
				this.ownFraction = Number.isInteger(d.ownFraction) && d.ownFraction > 0 ? d.ownFraction : null
				this.current = next
				this.loaded = true
			},
			contextTitle(ctx) {
				if (ctx.id === SPECIAL_CONTEXT) return "Special-Streifen aller Fraktionen (Anlegen nur im Special Duty)"
				return ctx.id === this.ownFraction ? "Streifen der eigenen Fraktion" : "Streifen " + ctx.label + " (nur ansehen, orten, anfordern)"
			},
			contextIcon(ctx) {
				if (ctx.id === SPECIAL_CONTEXT) return "fa-user-secret"
				return ctx.id === this.ownFraction ? "fa-car-side" : "fa-eye"
			},
			/**
			 * SPECIAL-Verwaltung 15.12.2026: laptop_special_setStreifen('streifen', json) – Special-Streifen (vorher SPECIAL.vue
			 * setStreifen), nur in der Ansicht „Special Units“.
			 */
			setSpecialStreifen(win, data) {
				if (win !== "streifen" || !this.isSpecial) return
				let parsed
				try {
					parsed = JSON.parse(data)
				} catch (e) {
					return
				}
				const list = (Array.isArray(parsed) ? parsed : []).filter((s) => s && s.createdInSpecial === true).map((s) => Object.assign({}, s, { status: s.status || "available" }))
				const oldLength = this.streifen.length
				this.streifen = list
				if (this.showCreateModal && list.length > oldLength) this.showCreateModal = false
				if (this.selectedStreifen) {
					const updated = list.find((s) => s.id === this.selectedStreifen.id)
					this.selectedStreifen = updated || null
				}
			},
			/** STREIFENOVERVIEW: Übersicht zeigen und frisch laden */
			openOverview() {
				this.showOverview = true
				this.refreshOverview()
			},
			refreshOverview() {
				if (this.hasMp()) mp.trigger("laptop_streifenapp_overview")
			},
			/** laptop_streifenapp_setOverview: { defcon, clearance: { active, by, since }, rows: [{ id, label, online, duty, leitstelle, number }] } */
			setOverview(json) {
				let d
				try {
					d = typeof json === "string" ? JSON.parse(json) : json
				} catch (e) {
					return
				}
				if (!d || !Array.isArray(d.rows) || !d.clearance) return
				this.overview = d
			},
			defconText(level) {
				return ["", "Höchste Alarmstufe", "Erhöhte Alarmstufe", "Erhöhte Bereitschaft", "Normale Bereitschaft", "Normalzustand"][level] || ""
			},
			selectContext(id) {
				if (this.showOverview && id === this.current) {
					this.showOverview = false
					return
				}
				this.showOverview = false
				if (id === this.current || !this.hasMp()) return
				mp.trigger("laptop_streifenapp_select", id)
			},
			/**
			 * laptop_streifen_setData('streifen', json, fraktion): Listen anderer Fraktionen (Einsicht/Broadcasts) gehören nicht
			 * in die gewählte Ansicht; ohne Fraktion (leere Liste außer Dienst) gilt die Liste immer. Filter wie bisher in den
			 * Fraktions-Apps: Streifen der Fraktion ohne Special-Tab, dazu markierte Partnerstreifen (SAPD ↔ Army bei Freigabe).
			 */
			setStreifen(win, data, fraction) {
				// SPECIAL-Verwaltung 15.12.2026: Fraktionslisten nie in die Ansicht „Special Units“ (eigener Weg setSpecialStreifen)
				if (win !== "streifen" || !this.current || this.isSpecial) return
				if (fraction !== null && fraction !== undefined && Number(fraction) !== this.current) return
				let parsed
				try {
					parsed = JSON.parse(data)
				} catch (e) {
					return
				}
				const list = appStreifen(parsed, this.current)
				const oldLength = ownStreifenCount(this.streifen)
				this.streifen = list
				if (this.showCreateModal && ownStreifenCount(list) > oldLength) this.showCreateModal = false
				if (this.selectedStreifen) {
					const updated = list.find((s) => s.id === this.selectedStreifen.id)
					this.selectedStreifen = updated || null
				}
			},
			selectStreifen(s) {
				this.selectedStreifen = s
			}
		},
		mounted() {
			if (!this.hasMp()) {
				// Browser-Vorschau ohne Server: eine Ansicht, leere Liste
				this.setContexts({ ownFraction: 2, current: 2, contexts: [{ id: 2, label: "SAPD" }] })
				// STREIFENOVERVIEW: Beispieldaten für die Vorschau (Leitung: FIB und Special Units sichtbar)
				this.setOverview({ defcon: 3, clearance: { active: true, by: "DEFCON 3", since: "16.12.2026 18:42" }, rows: [
					{ id: 1, label: "SAMD", duty: 4, leitstelle: true, number: "914" },
					{ id: 2, label: "SAPD", duty: 11, leitstelle: true, number: "911" },
					{ id: 3, label: "FIB", duty: null, leitstelle: false, number: "912" },
					{ id: 4, label: "DMV", duty: 1, leitstelle: false, number: "915" },
					{ id: 6, label: "GOV", duty: 2, leitstelle: true, number: "910" },
					{ id: 7, label: "U.S.ARMY", duty: 7, leitstelle: false, number: "913" },
					{ id: 99, label: "Special Units", duty: null, leitstelle: true, number: "999" }
				] })
				return
			}
			mp.trigger("laptop_streifenapp_open")
		}
	})
</script>

<style scoped src="../../../style/laptop_dienstapps.css"></style>
<style scoped src="../../../style/theme/gen/laptop_dienstapps.css"></style>
<style scoped>
	/* SPECIAL-Verwaltung 15.12.2026: Ansicht „Special Units“ in den Farben der App „Special Units“ (laptop_special.css);
	   Design „Neu“: Kopfleiste wie alle Dienst-Apps über theme/gen/laptop_dienstapps.css */
	.dapp_fspecial .dapp_comp_top_bar { background-color: #151515; }
	.dapp_fspecial .dapp_comp_title { color: rgba(255, 255, 255, 0.6); }
	/* STREIFENOVERVIEW 16.12.2026: Reiter „Übersicht“ – Design „Alt“ im Stil der Dienst-Apps */
	.so_wrap { padding: 2vh 3vh; height: calc(100% - 7vh); overflow-y: auto; box-sizing: border-box; }
	.so_cards { display: flex; gap: 1.5vh; margin-bottom: 2vh; }
	.so_card { flex: 1; background: rgba(0, 0, 0, 0.3); border-radius: 0.5vh; padding: 1.4vh 1.8vh; border-left: 0.5vh solid rgba(255, 255, 255, 0.25); }
	.so_card_head { font-size: 1.2vh; text-transform: uppercase; letter-spacing: 0.05vh; color: rgba(255, 255, 255, 0.6); font-weight: bold; }
	.so_card_head i { margin-right: 0.6vh; }
	.so_card_value { font-size: 2.6vh; font-weight: bold; margin: 0.6vh 0 0.3vh; }
	.so_card_sub { font-size: 1.15vh; color: rgba(255, 255, 255, 0.55); }
	.so_card.so_on { border-left-color: #4f826f; }
	.so_card.so_on .so_card_value { color: #8cc5b0; }
	.so_card.so_off { border-left-color: #824f4f; }
	.so_card.so_off .so_card_value { color: #bd7171; }
	.so_defcon1 { border-left-color: #c0392b; } .so_defcon1 .so_card_value { color: #e57368; }
	.so_defcon2 { border-left-color: #d35400; } .so_defcon2 .so_card_value { color: #f0955a; }
	.so_defcon3 { border-left-color: #b99c2c; } .so_defcon3 .so_card_value { color: #fec627; }
	.so_defcon4 { border-left-color: #4f99c3; } .so_defcon4 .so_card_value { color: #8cc3e3; }
	.so_defcon5 { border-left-color: #4f826f; } .so_defcon5 .so_card_value { color: #8cc5b0; }
	.so_table { background: rgba(0, 0, 0, 0.3); border-radius: 0.5vh; overflow: hidden; }
	.so_row { display: flex; align-items: center; padding: 1vh 1.8vh; font-size: 1.35vh; border-bottom: 0.1vh dashed rgba(255, 255, 255, 0.08); }
	.so_row:last-child { border-bottom: 0; }
	.so_row_head { background: rgba(0, 0, 0, 0.3); font-size: 1.1vh; text-transform: uppercase; color: rgba(255, 255, 255, 0.55); font-weight: bold; }
	.so_col_name { flex: 1.2; font-weight: bold; }
	.so_row_head .so_col_name { font-weight: bold; }
	.so_col_ls { flex: 1.4; }
	.so_col_num { flex: 0.7; text-align: right; }
	.so_dot { font-size: 0.9vh; margin-right: 0.5vh; vertical-align: middle; }
	.so_col_num.so_hidden { color: rgba(255, 255, 255, 0.35); cursor: help; }
	.so_col_ls.so_on { color: #8cc5b0; }
	.so_col_ls.so_off { color: rgba(255, 255, 255, 0.45); }
	.so_ls_num { margin-left: 0.6vh; color: rgba(255, 255, 255, 0.4); font-size: 1.15vh; }
	.so_foot { display: flex; align-items: center; justify-content: space-between; margin-top: 1.2vh; font-size: 1.1vh; color: rgba(255, 255, 255, 0.45); }
	.so_refresh { background: rgba(0, 0, 0, 0.3); color: rgba(255, 255, 255, 0.8); border: 0; border-radius: 0.3vh; padding: 0.6vh 1.2vh; font-size: 1.15vh; cursor: pointer; }
	.so_refresh:hover { background: rgba(0, 0, 0, 0.5); color: #fff; }
	/* Design „Neu“: Flächen und Akzent aus den Theme-Variablen */
	body.theme-new .so_card, body.theme-new .so_table { background: var(--iv-surface); border: 1px solid var(--iv-border); border-radius: var(--iv-radius); }
	body.theme-new .so_card { border-left-width: 4px; }
	body.theme-new .so_row_head { background: var(--iv-surface-2); color: var(--iv-muted); }
	body.theme-new .so_row { border-bottom: 1px solid var(--iv-border); }
	body.theme-new .so_card_head, body.theme-new .so_card_sub, body.theme-new .so_foot, body.theme-new .so_ls_num { color: var(--iv-muted); }
	body.theme-new .so_refresh { background: var(--iv-surface-2); border: 1px solid var(--iv-border); border-radius: var(--iv-radius-s); color: var(--iv-text); }
	body.theme-new .so_refresh:hover { border-color: rgb(var(--iv-accent-rgb)); }
	.dapp_fspecial {
		--streifen-primary-color: #151515;
		--streifen-primary-rgba: rgba(21, 21, 21, 0.7);
		--streifen-primary-light: rgba(21, 21, 21, 0.3);
		--streifen-primary-border: rgba(21, 21, 21, 0.5);
		--streifen-primary-text: rgba(255, 255, 255, 0.6);
	}
</style>
