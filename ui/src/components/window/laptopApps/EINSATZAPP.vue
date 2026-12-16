<template>
	<div class="fluid-container">
		<!-- TABLETAPPS 15.12.2026: eigene Tablet-App „Einsatz“ (vorher Reiter in LSPD/FIB/GOVERMENT/ARMY). Fraktion kommt vom
		     Server (server/laptop/service-apps.ts); alle Aktionen prüfen Dienst und Fraktion serverseitig (laptop/einsatz.ts). -->
		<!-- SPECIAL-Verwaltung/Einsatz 15.12.2026: Ansicht „Special Units“ (vorher Reiter der App „Special Units“) und Auswahl
		     der Staatsfraktionen mit Zugriff im Plus-Fenster – Ansichten und Fraktionen kommen vom Server. -->
		<!-- IVBLUE 16.12.2026: IslandV-Blau (laptop_dienstapps.css .dapp_islandv), Kopfleiste in Fraktionsfarbe -->
		<div class="dapp_comp_bg dapp_islandv" :class="bgClass">
			<div class="dapp_comp_content_home">
				<div class="dapp_comp_top_bar">
					<div class="dapp_comp_title"><i class="fas fa-clipboard-list dapp_comp_logo"></i> Einsatz{{ titleLabel ? ' – ' + titleLabel : '' }}</div>
				</div>
				<div class="dapp_comp_sub_bar">
					<button v-if="views.length < 2" type="button" class="lap_laptop_btn_null_nav dapp_comp_nav_item dapp_nav_active flex-fill">
						<i class="fas fa-clipboard-list dapp_comp_nav_item_i"></i> Einsätze
					</button>
					<template v-else>
					<button v-for="v in views" :key="v.id || 'own'" type="button" @click="selectView(v.id)"
						class="lap_laptop_btn_null_nav dapp_comp_nav_item flex-fill" :class="{ dapp_nav_active: v.id === view }"
						:title="v.id === 'special' ? 'Gemeinsame Einsätze der Special Units (SAPD, FIB, GOV, Army)' : 'Einsätze mit Zugriff deiner Fraktion'">
						<i class="fas dapp_comp_nav_item_i" :class="v.id === 'special' ? 'fa-user-secret' : 'fa-clipboard-list'"></i> {{ v.label }}
					</button>
					</template>
				</div>

				<div v-if="!loaded" class="dapp_empty"><i class="fas fa-spinner fa-spin dapp_empty_icon"></i>Lade Einsätze …</div>
				<div v-else-if="!fractionId" class="dapp_empty"><i class="fas fa-lock dapp_empty_icon"></i>Einsätze gibt es nur im Dienst bei SAPD, FIB, GOV oder U.S. Army.</div>
				<EINSATZ v-else
					:fractionId="fractionId"
					:eventPrefix="''"
					:activeTab="'einsatzActive'"
					:einsätze="einsätze"
					:accessOptions="accessOptions"
					:listOnly="true"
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
				/** SPECIAL-Verwaltung/Einsatz 15.12.2026: '' = eigene Fraktion, 'special' = Special Units (nur vom Server gesetzt) */
				view: "",
				views: [],
				/** Staatsfraktionen für die Zugriffsauswahl [{ id, label }] */
				accessOptions: [],
				einsätze: [],
				showCreateModal: false,
				showEditModal: false
			}
		},
		computed: {
			bgClass() {
				if (this.view === "special") return "dapp_fspecial"
				return this.fractionId ? "dapp_f" + this.fractionId : ""
			},
			titleLabel() {
				if (this.view === "special") return "Special Units"
				return this.label
			}
		},
		methods: {
			/** SPECIAL-Verwaltung/Einsatz 15.12.2026: andere Ansicht – Server prüft die Berechtigung */
			selectView(id) {
				if (id === this.view || typeof mp === "undefined" || typeof mp.trigger !== "function") return
				mp.trigger("laptop_einsatzapp_select", id)
			},
			/** laptop_einsatzapp_setContext: { fractionId, label, view, views: [{ id, label }], accessOptions: [{ id, label }] } */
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
				const next = d.view === "special" ? "special" : ""
				if (next !== this.view) {
					// andere Ansicht: alte Liste verwerfen, bis die passende kommt
					this.einsätze = []
					this.showCreateModal = false
					this.showEditModal = false
				}
				this.view = next
				this.views = Array.isArray(d.views) ? d.views.filter((v) => v && (v.id === "" || v.id === "special")).map((v) => ({ id: v.id, label: String(v.label || "") })) : []
				this.accessOptions = Array.isArray(d.accessOptions) ? d.accessOptions.filter((o) => o && Number.isInteger(o.id)).map((o) => ({ id: o.id, label: String(o.label || "") })) : []
				this.loaded = true
			},
			/**
			 * laptop_einsatz_setData('einsätze', json[, 'special']): wie bisher in den Fraktions-Apps – interne Einsätze nur der
			 * eigenen Fraktion. SPECIAL-Verwaltung 15.12.2026: Liste mit Kennung 'special' nur in der Ansicht „Special Units“,
			 * ohne Kennung nur in der eigenen Ansicht.
			 */
			setEinsätze(win, data, view) {
				if (win !== "einsätze") return
				if ((view === "special" ? "special" : "") !== this.view) return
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
<style scoped>
	/* SPECIAL-Verwaltung 15.12.2026: Ansicht „Special Units“ in den Farben der App „Special Units“ (laptop_special.css);
	   Design „Neu“: Kopfleiste wie alle Dienst-Apps über theme/gen/laptop_dienstapps.css */
	.dapp_fspecial .dapp_comp_top_bar { background-color: #151515; }
	.dapp_fspecial .dapp_comp_title { color: rgba(255, 255, 255, 0.6); }
</style>
