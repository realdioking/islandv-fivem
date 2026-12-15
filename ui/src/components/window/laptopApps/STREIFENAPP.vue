<template>
	<div class="fluid-container">
		<!-- TABLETAPPS 15.12.2026: eigene Tablet-App „Streifen“ (vorher Reiter in LSMC/LSPD/FIB/DRIVING/GOVERMENT/ARMY).
		     Ansichten (Fraktionen) kommen vom Server (server/laptop/service-apps.ts) – genau die Fraktions-Apps, in denen der
		     Spieler den Reiter „Streifen“ sah; jede Wahl prüft der Server erneut. -->
		<!-- SPECIAL-Verwaltung 15.12.2026: Ansicht „Special Units“ (Kennung 99 vom Server, vorher Reiter der App „Special Units“):
		     Special-Streifen aller Fraktionen; Anlegen nur im Special Duty (laptop_special_streifen_create), Rechte unverändert. -->
		<div class="dapp_comp_bg" :class="bgClass">
			<div class="dapp_comp_content_home">
				<div class="dapp_comp_top_bar">
					<div class="dapp_comp_title"><i class="fas fa-car-side dapp_comp_logo"></i> Streifen{{ currentLabel ? ' – ' + currentLabel : '' }}</div>
				</div>
				<div class="dapp_comp_sub_bar">
					<button v-for="ctx in contexts" :key="ctx.id" type="button" @click="selectContext(ctx.id)"
						class="lap_laptop_btn_null_nav dapp_comp_nav_item flex-fill" :class="{ dapp_nav_active: ctx.id === current }"
						:title="contextTitle(ctx)">
						<i class="fas dapp_comp_nav_item_i" :class="contextIcon(ctx)"></i> {{ ctx.label }}
					</button>
				</div>

				<div v-if="!loaded" class="dapp_empty"><i class="fas fa-spinner fa-spin dapp_empty_icon"></i>Lade Streifen …</div>
				<div v-else-if="!current" class="dapp_empty"><i class="fas fa-lock dapp_empty_icon"></i>Keine Streifen verfügbar (nur im Dienst einer Fraktion mit Streifendienst).</div>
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
				showEditModal: false
			}
		},
		computed: {
			isSpecial() {
				return this.current === SPECIAL_CONTEXT
			},
			bgClass() {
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
			selectContext(id) {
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
	.dapp_fspecial {
		--streifen-primary-color: #151515;
		--streifen-primary-rgba: rgba(21, 21, 21, 0.7);
		--streifen-primary-light: rgba(21, 21, 21, 0.3);
		--streifen-primary-border: rgba(21, 21, 21, 0.5);
		--streifen-primary-text: rgba(255, 255, 255, 0.6);
	}
</style>
