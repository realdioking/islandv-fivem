<template>
	<div class="fluid-container">
		<!-- TABLETAPPS 15.12.2026: eigene Tablet-App „Streifen“ (vorher Reiter in LSMC/LSPD/FIB/DRIVING/GOVERMENT/ARMY).
		     Ansichten (Fraktionen) kommen vom Server (server/laptop/service-apps.ts) – genau die Fraktions-Apps, in denen der
		     Spieler den Reiter „Streifen“ sah; jede Wahl prüft der Server erneut. -->
		<div class="dapp_comp_bg" :class="current ? 'dapp_f' + current : ''">
			<div class="dapp_comp_content_home">
				<div class="dapp_comp_top_bar">
					<div class="dapp_comp_title"><i class="fas fa-car-side dapp_comp_logo"></i> Streifen{{ currentLabel ? ' – ' + currentLabel : '' }}</div>
				</div>
				<div class="dapp_comp_sub_bar">
					<button v-for="ctx in contexts" :key="ctx.id" type="button" @click="selectContext(ctx.id)"
						class="lap_laptop_btn_null_nav dapp_comp_nav_item flex-fill" :class="{ dapp_nav_active: ctx.id === current }"
						:title="ctx.id === ownFraction ? 'Streifen der eigenen Fraktion' : 'Streifen ' + ctx.label + ' (nur ansehen, orten, anfordern)'">
						<i class="fas dapp_comp_nav_item_i" :class="ctx.id === ownFraction ? 'fa-car-side' : 'fa-eye'"></i> {{ ctx.label }}
					</button>
				</div>

				<div v-if="!loaded" class="dapp_empty"><i class="fas fa-spinner fa-spin dapp_empty_icon"></i>Lade Streifen …</div>
				<div v-else-if="!current" class="dapp_empty"><i class="fas fa-lock dapp_empty_icon"></i>Keine Streifen verfügbar (nur im Dienst einer Fraktion mit Streifendienst).</div>
				<STREIFEN v-else
					ref="streifenComponent"
					:fractionId="current"
					:userFractionId="ownFraction"
					:eventPrefix="''"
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
				if (win !== "streifen" || !this.current) return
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
