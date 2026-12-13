<template>
	<div class="container">
		<div class="hud_car">

			<!-- Anfang - Engine -->
			<div class="d-flex hud_car_block_single">
				<div v-if="vehicleData.engine" class="hud_car_pre hud_car_pre_on">
					<div class="hud_car_icon"><i class="fas fa-car-battery hud_car_icon"></i></div>
				</div>
				<div v-else class="hud_car_pre hud_car_pre_off">
					<div class="hud_car_icon"><i class="fas fa-car-battery hud_car_icon"></i></div>
				</div>
			</div>
			<!-- Ende - Engine -->

			<!-- Anfang - Lock -->
			<div class="d-flex hud_car_block_single">
				<div v-if="!vehicleData.locked" class="hud_car_pre hud_car_pre_on">
					<div class="hud_car_icon"><i class="fas fa-unlock hud_car_icon"></i></div>
				</div>
				<div v-else class="hud_car_pre hud_car_pre_off">
					<div class="hud_car_icon"><i class="fas fa-lock hud_car_icon"></i></div>
				</div>
			</div>
			<!-- Ende - Lock -->

			<!-- Anfang - Fuel -->
			<div class="d-flex hud_car_block">
				<div class="hud_car_pre">
					<div class="hud_car_icon"><i class="fas fa-gas-pump hud_car_icon"></i></div>
				</div>
				<div class="hud_car_text" v-bind:class="{'hud_car_blink' : (vehicleData.fuel < 4)}">{{ vehicleData.fuel.toFixed(2) }} L</div>
			</div>
			<!-- Ende - Fuel -->

			<!-- Anfang - Speedo -->
			<div class="d-flex hud_car_block">
				<div class="hud_car_pre">
					<div class="hud_car_icon"><i class="fas fa-tachometer-alt hud_car_icon"></i></div>
				</div>
				<div class="hud_car_text">{{ Math.round(speed) }} KM/H</div>
			</div>
			<!-- Ende - Speedo -->

			<!-- Anfang - Speedo -->
			<div class="d-flex hud_car_block">
				<div class="hud_car_pre">
					<div class="hud_car_icon"><i class="fas fa-tachometer-alt hud_car_icon"  v-bind:style="{ 'color': (speedlock ? '#3d7936' : '#ab3636')}"></i></div>
				</div>
				<div v-if="speedlock" class="hud_car_text">{{ Math.round(maxSpeed) }} KM/H</div>
				<div v-if="!speedlock" class="hud_car_text">AUS</div>
			</div>
			<!-- Ende - Speedo -->

			<!-- Anfang - Distance -->
			<div class="d-flex hud_car_block_drove">
				<div class="hud_car_pre">
					<div class="hud_car_icon"><i class="fas fa-road hud_car_icon"></i></div>
				</div>
				<div class="hud_car_text">{{ vehicleData.km.toFixed(2) }} KM</div>
			</div>
			<!-- Ende - Distance -->

			<!-- Anfang - Wartung (13.12.2026 MAINT: nur wenn Ölwechsel/Reifen überfällig, Text vom Server) -->
			<div v-if="vehicleData.service" class="d-flex hud_car_block">
				<div class="hud_car_pre hud_car_pre_off">
					<div class="hud_car_icon"><i class="fas fa-wrench hud_car_icon"></i></div>
				</div>
				<div class="hud_car_text">{{ vehicleData.service }}</div>
			</div>
			<!-- Ende - Wartung -->

		</div>
    </div>
</template>

<script>
    import Components from "../components"

    export default Components.register({
        name: "VehicleGui",
        props: {
            data: String
        },
        data() {
            return {
				speed: 0,
				speedlock: false,
				maxSpeed: 100,
				vehMaxSpeed: 0,
				vehicleData: JSON.parse(this.data),
				/*vehicleData: {
					fuel: 0.0,
					km: 0.000,
					locked: false,
					engine: false,             
				}*/
        	}
        },
		methods: {
			setSpeed: function (speed) {
				this.speed = speed;
			},
			setDoor: function (status) {
				this.vehicleData.locked = status
			},
			setMotor: function (status) {
				this.vehicleData.engine = status
			},
			setFuel: function (amount) {
				this.vehicleData.fuel = amount
			},
			setSpeedLock: function (value) {
				this.speedlock = value
			},
			setSpeedLimit: function (value) {
				if(value == 10){
					if((this.maxSpeed+10) > this.vehMaxSpeed) this.maxSpeed = this.vehMaxSpeed
					else this.maxSpeed += 10
				} else {
					if(this.vehMaxSpeed -10 > 10){
						if((this.maxSpeed-10) < 10) this.maxSpeed = 10
						else this.maxSpeed -= 10
					}
				}
				mp.trigger('vehicleGui_setMaxSpeed', parseInt(this.maxSpeed/4.8));
			},
			setMaxSpeed: function (amount) {
				this.maxSpeed = amount
			},
			setVehMaxSpeed: function (amount, currentSpeed) {
				this.vehMaxSpeed = amount
				this.maxSpeed = currentSpeed
			},
			responseVehicleData(data) {
				this.vehicleData = JSON.parse(data)
			},
		},
		mounted: function () {
			mp.trigger('vehicleGui_requestVehicleData')
		}
	});
</script>

<style scoped src="../../style/vehicleGUI.css"></style>