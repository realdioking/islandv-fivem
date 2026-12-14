<template>
	<div>
		<div id="info" v-show="activeTab === 'vehicleActive'">
			<div class="lspd_comp_db_tile_titlebar">Kennzeichen</div>
			<div class="lspd_search">
				<input
					class="lspd_search_input"
					type="text"
					name="kennzeichensearch"
					placeholder="Kennzeichen oder Fahrzeug-ID..."
					v-on:keyup.enter="checkVehicleSearchString()"
					v-model="searchString"
				>
			</div>
			<div class="lspd_comp_content_max_vehicle">
				<div v-if="vehicles.length === 0 && searchString.length >= 1" class="kennzeichen_search_warning">
					Keine Ergebnisse gefunden
				</div>
				<div v-else-if="searchString.length === 0" class="kennzeichen_search_warning">
					Bitte Kennzeichen oder Fahrzeug-ID eingeben
				</div>
				<div v-for="vehicle in vehicles" v-bind:key="vehicle.id" class="lspd_emergency_sub">
					<div class="lspd_emergency_sub_1 col-3 text-left">{{ vehicle.plate }}</div>
					<div class="lspd_emergency_sub_2 col-7 text-left">Besitzer: {{ vehicle.owner }}</div>
					<div class="lspd_emergency_sub_3 col-2 text-right">ID: {{ vehicle.id }}</div>
				</div>
			</div>
		</div>
	</div>
</template>

<script>
    export default {
        name: 'KENNZEICHEN',
        // Vue-3-Migration Schritt 0: ausgelöste Ereignisse deklariert (Vue 2.6 ignoriert die Option; Vue 3 hängt
        // deklarierte Ereignisse nicht zusätzlich als DOM-Listener an das Wurzelelement – Verhalten wie in Vue 2)
        emits: ['search-vehicle'],
        props: {
            fractionId: {
                type: Number,
                required: true
            },
            eventPrefix: {
                type: String,
                required: true
            },
            activeTab: {
                type: String,
                required: true
            }
        },
        data() {
            return {
                searchString: "",
                vehicles: []
            }
        },
        methods: {
            checkVehicleSearchString: function() {
				const q = this.searchString ? this.searchString.trim() : ""
				if (q.length >= 1) {
					this.$emit('search-vehicle', q)
				} else {
					this.vehicles = []
				}
            },
            setVehicleData: function(data) {
                this.vehicles = JSON.parse(JSON.stringify(data));
            }
        }
    }
</script>

<style scoped src="../../../style/laptop_lspd.css"></style>
<style scoped src="../../../style/theme/gen/laptop_lspd.css"></style>
<style scoped src="../../../style/laptop_kennzeichen.css"></style>
<style scoped src="../../../style/theme/gen/laptop_kennzeichen.css"></style>