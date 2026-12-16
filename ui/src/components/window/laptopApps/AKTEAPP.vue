<template>
	<div class="fluid-container">
		<!-- TABLETAPPS 15.12.2026: eigene Tablet-App „Akten“ (vorher Reiter „Akte“ in LSPD/FIB/GOVERMENT/ARMY). Der App-Präfix
		     (lspd/fib/GOVERMENT/army) kommt vom Server aus der Fraktion (server/laptop/service-apps.ts); jede Akten-Aktion prüft
		     Fraktion und Dienst serverseitig erneut (laptop/akte.ts). AKTE.vue bleibt unverändert eingebunden. -->
		<!-- AKTEBLUE 16.12.2026: IslandV-Blau wie Streifen-/Einsatz-App (laptop_dienstapps.css .dapp_islandv), Kopfleiste in Fraktionsfarbe -->
		<div class="dapp_comp_bg dapp_islandv" :class="fractionId ? 'dapp_f' + fractionId : ''">
			<div class="dapp_comp_content_home">
				<div class="dapp_comp_top_bar">
					<div class="dapp_comp_title"><i class="fas fa-folder-open dapp_comp_logo"></i> Akten{{ label ? ' – ' + label : '' }}</div>
				</div>
				<div class="dapp_comp_sub_bar">
					<button type="button" @click="makeActive('searchActive')" class="lap_laptop_btn_null_nav dapp_comp_nav_item flex-fill"
						:class="{ dapp_nav_active: choice === 'searchActive' }">
						<i class="fas fa-users dapp_comp_nav_item_i"></i> Personensuche
					</button>
					<button v-if="choice === 'detailActive' || choice === 'createcaseActive'" type="button" class="lap_laptop_btn_null_nav dapp_comp_nav_item dapp_nav_active flex-fill">
						<i class="fas fa-id-card dapp_comp_nav_item_i"></i> {{ choice === 'createcaseActive' ? 'Akte anlegen' : 'Akte' }}
					</button>
				</div>

				<div v-if="!loaded" class="dapp_empty"><i class="fas fa-spinner fa-spin dapp_empty_icon"></i>Lade Akten …</div>
				<div v-else-if="!prefix" class="dapp_empty"><i class="fas fa-lock dapp_empty_icon"></i>Akten gibt es nur im Dienst bei SAPD, FIB, GOV oder U.S. Army.</div>
				<AKTE v-else
					:fractionId="fractionId"
					:eventPrefix="prefix"
					:activeTab="choice"
					@search-player="searchPlayer"
					@make-active-extra-char="makeActiveExtraChar"
					@save-detail="saveDetail"
					@remove-crime="removeCrime"
					@remove-license="removeLicense"
					@issue-license="issueLicense"
					@extend-license-ban="extendLicenseBan"
					@request-paragraph="requestParagraph"
					ref="akteComponent"
				/>
			</div>
		</div>
	</div>
</template>

<script>
	import Windows from "../../windows.js"
	import AKTE from "./AKTE.vue"

	/** Präfixe der Akte (server/laptop/akte.ts isAllowedFractionForEvent) – andere Werte vom Server werden ignoriert */
	const AKTE_PREFIXES = ["lspd", "fib", "GOVERMENT", "army"]

	export default Windows.register({
		name: "AKTEAPP",
		props: {
			data: String
		},
		components: {
			AKTE
		},
		// Laptop.vue: Akte aus einer anderen App öffnen (FIB › Gesucht) – optional, ohne Laptop.vue einfach Personensuche
		inject: {
			laptopNav: { default: null }
		},
		data() {
			return {
				loaded: false,
				prefix: "",
				fractionId: 0,
				label: "",
				choice: "searchActive",
				/** Charakter-ID, deren Akte nach dem Öffnen direkt angezeigt wird (aus einer anderen App) */
				pendingDetail: 0
			}
		},
		methods: {
			hasMp() {
				return typeof mp !== "undefined" && typeof mp.trigger === "function"
			},
			trigger(action, ...args) {
				if (!this.prefix || !this.hasMp()) return
				// Präfix setzt der Client aus dem Server-Kontext (laptop_akteapp_setContext) – hier nur die Aktion
				mp.trigger("laptop_akteapp_action", action, ...args)
			},
			/** laptop_akteapp_setContext: { prefix, fractionId, label } */
			setContext(json) {
				let d
				try {
					d = typeof json === "string" ? JSON.parse(json) : json
				} catch (e) {
					return
				}
				if (!d) return
				this.prefix = AKTE_PREFIXES.includes(d.prefix) ? d.prefix : ""
				this.fractionId = this.prefix && Number.isInteger(d.fractionId) ? d.fractionId : 0
				this.label = this.prefix ? String(d.label || "") : ""
				this.loaded = true
				if (!this.prefix) return
				this.$nextTick(() => {
					const id = this.pendingDetail
					this.pendingDetail = 0
					if (id > 0) this.makeActiveExtraChar("detailActive", id)
					else this.makeActive("searchActive")
				})
			},
			makeActive(val) {
				this.choice = val
				// wie bisher die Fraktions-Apps: laptop_<präfix>_searchActive (SAPD: leere Suche, sonst ohne Server-Ereignis)
				this.trigger(val)
			},
			makeActiveExtraChar(val, id) {
				this.choice = val
				this.trigger("extra_" + val, id)
			},
			searchPlayer(searchString) {
				this.trigger("searchPlayer", searchString)
			},
			saveDetail(characterId, house, belong, note) {
				this.trigger("saveDetails", characterId, house, belong, note)
			},
			// AKTE.vue liefert (id, paragraph_id, reason_id). Der SAPD-Server erwartet (id, reason_id, paragraph_id) wie LSPD.vue,
			// FIB/GOV/Army (id, paragraph_id, reason_id) wie FIB.vue/GOVERMENT.vue/ARMY.vue – Reihenfolge unverändert übernommen
			removeCrime(characterId, paragraphId, reasonId) {
				if (this.prefix === "lspd") this.trigger("removeCrime", characterId, reasonId, paragraphId)
				else this.trigger("removeCrime", characterId, paragraphId, reasonId)
			},
			issueLicense(characterId, licenseId) {
				this.trigger("issueLicense", characterId, licenseId)
			},
			removeLicense(characterId, licenseId) {
				this.trigger("removeLicense", characterId, licenseId)
			},
			extendLicenseBan(characterId, licenseId) {
				this.trigger("extendLicenseBan", characterId, licenseId)
			},
			requestParagraph(category) {
				this.trigger("requestParagraph", category)
			},
			// AKTEKLAERUNG 15.12.2026: givePlayerCrimes/giveCrime (Einträge ohne Fall und Begründung) entfernt – AKTE.vue legt Fälle
			// direkt über laptop_<präfix>_akteCaseCreate/akteCaseAdd an; der Server lehnt giveCrime ab
			// Antworten laptop_<präfix>_set… (Client: callSubComponent('AKTEAPP', ['akteComponent'], …) mit diesen als Rückfall)
			setSearchActive(data) {
				if (this.$refs.akteComponent) this.$refs.akteComponent.setSearchActive(data)
			},
			setDetailActive(data) {
				if (this.$refs.akteComponent) this.$refs.akteComponent.setDetailActive(data)
			},
			setCategory(data) {
				if (this.$refs.akteComponent) this.$refs.akteComponent.setCategory(data)
			},
			setSubMenu(data) {
				if (this.$refs.akteComponent) this.$refs.akteComponent.setSubMenu(data)
			},
			setWarrantStatus(data) {
				if (this.$refs.akteComponent) this.$refs.akteComponent.setWarrantStatus(data)
			}
		},
		mounted() {
			const args = this.laptopNav ? this.laptopNav.take("AKTEAPP") : null
			if (args && Number.isInteger(args.detail) && args.detail > 0) this.pendingDetail = args.detail
			if (!this.hasMp()) {
				// Browser-Vorschau ohne Server: AKTE.vue zeigt ihren Test-Charakter
				this.setContext({ prefix: "lspd", fractionId: 2, label: "SAPD" })
				return
			}
			mp.trigger("laptop_akteapp_open")
		}
	})
</script>

<style scoped src="../../../style/laptop_dienstapps.css"></style>
<style scoped src="../../../style/theme/gen/laptop_dienstapps.css"></style>
