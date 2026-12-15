<template>
	<div class="fluid-container">
		<!-- TABLETAPPS 15.12.2026: eigene Tablet-App „Einsatz“ (vorher Reiter in LSPD/FIB/GOVERMENT/ARMY). Fraktion kommt vom
		     Server (server/laptop/service-apps.ts); alle Aktionen prüfen Dienst und Fraktion serverseitig (laptop/einsatz.ts). -->
		<div class="dapp_comp_bg" :class="fractionId ? 'dapp_f' + fractionId : ''">
			<div class="dapp_comp_content_home">
				<div class="dapp_comp_top_bar">
					<div class="dapp_comp_title"><i class="fas fa-clipboard-list dapp_comp_logo"></i> Einsatz{{ label ? ' – ' + label : '' }}</div>
				</div>
				<div class="dapp_comp_sub_bar">
					<button type="button" class="lap_laptop_btn_null_nav dapp_comp_nav_item dapp_nav_active flex-fill">
						<i class="fas fa-clipboard-list dapp_comp_nav_item_i"></i> Einsätze
					</button>
				</div>

				<div v-if="!loaded" class="dapp_empty"><i class="fas fa-spinner fa-spin dapp_empty_icon"></i>Lade Einsätze …</div>
				<div v-else-if="!fractionId" class="dapp_empty"><i class="fas fa-lock dapp_empty_icon"></i>Einsätze gibt es nur im Dienst bei SAPD, FIB, GOV oder U.S. Army.</div>
				<EINSATZ v-else
					:fractionId="fractionId"
					:eventPrefix="''"
					:activeTab="'einsatzActive'"
					:einsätze="einsätze"
					:showCreateModal="showCreateModal"
					:showEditModal="showEditModal"
					@open-create-modal="showCreateModal = true"
					@close-create-modal="showCreateModal = false"
					@open-edit-modal="showEditModal = true"
					@close-edit-modal="showEditModal = false"
				/>
			</div>
		</div>
	</div>
</template>

<script>
	import Windows from "../../windows.js"
	import EINSATZ from "./EINSATZ.vue"

	export default Windows.register({
		name: "EINSATZAPP",
		props: {
			data: String
		},
		components: {
			EINSATZ
		},
		data() {
			return {
				loaded: false,
				/** eigene Fraktion (vom Server), 0 = keine Einsatz-App */
				fractionId: 0,
				label: "",
				einsätze: [],
				showCreateModal: false,
				showEditModal: false
			}
		},
		methods: {
			/** laptop_einsatzapp_setContext: { fractionId, label } */
			setContext(json) {
				let d
				try {
					d = typeof json === "string" ? JSON.parse(json) : json
				} catch (e) {
					return
				}
				if (!d) return
				this.fractionId = Number.isInteger(d.fractionId) && d.fractionId > 0 ? d.fractionId : 0
				this.label = String(d.label || "")
				this.loaded = true
			},
			/** laptop_einsatz_setData('einsätze', json): wie bisher in den Fraktions-Apps – interne Einsätze nur der eigenen Fraktion */
			setEinsätze(win, data) {
				if (win !== "einsätze") return
				let parsed
				try {
					parsed = JSON.parse(data)
				} catch (e) {
					return
				}
				this.einsätze = (Array.isArray(parsed) ? parsed : []).filter((e) => !(e.isFactionInternal && e.fractionID !== this.fractionId))
			}
		},
		mounted() {
			if (typeof mp === "undefined" || typeof mp.trigger !== "function") {
				// Browser-Vorschau ohne Server
				this.setContext({ fractionId: 2, label: "SAPD" })
				return
			}
			mp.trigger("laptop_einsatzapp_open")
		}
	})
</script>

<style scoped src="../../../style/laptop_dienstapps.css"></style>
<style scoped src="../../../style/theme/gen/laptop_dienstapps.css"></style>
