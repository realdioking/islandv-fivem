<template>
    <div class="fluid-container">
        <div class="support_comp_bg">
            <div id="gifts_app">
                <div class="support_comp_content_home">
                    <div class="support_comp_top_bar">
                        <div class="support_comp_title"><img class="support_comp_logo" v-bind:src="path('gifts.svg')"> GIFTS</div>
                    </div>
                    <div class="support_comp_sub_bar">
                        <button v-on:click="makeActive('createActive')" :class="['support_comp_nav_item flex-fill', { 'active': isActiveTab('createActive') }]">
                            <i class="fas fa-plus-circle support_comp_nav_item_i"></i> Code erstellen
                        </button>
                        <button v-on:click="makeActive('codesActive')" :class="['support_comp_nav_item flex-fill', { 'active': isActiveTab('codesActive') }]">
                            <i class="fas fa-list support_comp_nav_item_i"></i> Codes
                        </button>
                    </div>

                    <div id="codes" v-show="isActiveTab('codesActive')" class="gifts_tab_body">
                        <div class="support_comp_db_tile_titlebar gifts_titlebar">Aktuelle Gift-Codes</div>
                        <div class="support_comp_content_max_support gifts_scroll">
                            <div class="support_emergency_sub support_emergency_sub_cat row gifts_row">
                                <div class="support_emergency_sub_1 col-2">Code</div>
                                <div class="support_emergency_sub_2 col-1">Max</div>
                                <div class="support_emergency_sub_3 col-1">Used</div>
                                <div class="support_emergency_sub_4 col-4">Inhalt</div>
                                <div class="support_emergency_sub_5 col-4">Ersteller · Datum</div>
                            </div>
                            <div class="support_emergency_sub row gifts_row" v-for="c in codes" :key="c.id">
                                <div class="support_emergency_sub_1 col-2">{{ c.code }}</div>
                                <div class="support_emergency_sub_2 col-1">{{ c.maxRedemptions }}</div>
                                <div class="support_emergency_sub_3 col-1">{{ c.currentRedemptions }}</div>
                                <div class="support_emergency_sub_4 col-4 support_emergency_sub_2">{{ c.rewardSummary }}</div>
                                <div class="support_emergency_sub_5 col-4 support_emergency_sub_1">{{ c.createdBy }} · {{ c.createdAt }}</div>
                            </div>
                            <div v-if="codes.length === 0" class="gifts_empty_state">Keine Codes vorhanden.</div>
                        </div>
                    </div>

                    <div id="create" v-show="isActiveTab('createActive')" class="gifts_tab_body">
                        <div class="support_comp_db_tile_titlebar gifts_titlebar">Neuen Gift-Code erstellen</div>
                        <div class="support_comp_content_max_support gifts_scroll gifts_create_content">
                            <div class="gifts_form_compact">
                                <div class="support_emergency_sub row gifts_row">
                                    <div class="support_emergency_sub_1 col-2">Code</div>
                                    <div class="support_emergency_sub_2 col-4">
                                        <input v-model="form.code" type="text" class="support_search_input gifts_inline_input" placeholder="z.B. JABRA65" maxlength="32" />
                                    </div>
                                    <div class="support_emergency_sub_1 col-2">Max</div>
                                    <div class="support_emergency_sub_2 col-2">
                                        <input v-model.number="form.maxRedemptions" type="number" class="support_search_input gifts_input_small" min="1" />
                                    </div>
                                </div>

                                <div class="support_comp_db_tile_titlebar gifts_section_title">Items</div>
                                <div class="support_emergency_sub row gifts_row" v-for="(item, idx) in form.items" :key="'item'+idx">
                                    <div class="support_emergency_sub_1 col-1">ID</div>
                                    <div class="support_emergency_sub_2 col-2">
                                        <input v-model.number="item.itemID" type="number" class="support_search_input gifts_input_small" min="0" placeholder="ItemID" />
                                    </div>
                                    <div class="support_emergency_sub_2 col-3 gifts_name_display">{{ getItemName(item.itemID) || '—' }}</div>
                                    <div class="support_emergency_sub_1 col-1">Anz.</div>
                                    <div class="support_emergency_sub_2 col-1">
                                        <input v-model.number="item.amount" type="number" class="support_search_input gifts_input_small" min="1" />
                                    </div>
                                    <div class="support_emergency_sub_5 col-auto">
                                        <button type="button" class="support_emergency_btn_red support_emergency_btn_small" @click="removeItem(idx)"><i class="fas fa-times"></i></button>
                                    </div>
                                </div>
                                <div class="gifts_btn_row">
                                    <button type="button" class="support_emergency_btn_green support_emergency_btn_small" @click="addItem"><i class="fas fa-plus"></i> Item</button>
                                </div>

                                <div class="support_comp_db_tile_titlebar gifts_section_title">Geld</div>
                                <div class="support_emergency_sub row gifts_row gifts_row_inline">
                                    <div class="support_emergency_sub_1 col-2">Bargeld ($)</div>
                                    <div class="support_emergency_sub_2 col-2">
                                        <input v-model.number="form.moneyHand" type="number" class="support_search_input gifts_input_small" min="0" step="0.01" placeholder="0" />
                                    </div>
                                    <div class="support_emergency_sub_1 col-2">Bank ($)</div>
                                    <div class="support_emergency_sub_2 col-2">
                                        <input v-model.number="form.moneyBank" type="number" class="support_search_input gifts_input_small" min="0" step="0.01" placeholder="0" />
                                    </div>
                                </div>

                                <div class="support_comp_db_tile_titlebar gifts_section_title">Fahrzeuge</div>
                                <div class="support_emergency_sub row gifts_row" v-for="(veh, idx) in form.vehicles" :key="'veh'+idx">
                                    <div class="support_emergency_sub_1 col-1">ID</div>
                                    <div class="support_emergency_sub_2 col-2">
                                        <input v-model.number="veh.vehicleID" type="number" class="support_search_input gifts_input_small" min="0" placeholder="VehID" />
                                    </div>
                                    <div class="support_emergency_sub_2 col-3 gifts_name_display">{{ getVehicleDisplayName(veh.vehicleID) || '—' }}</div>
                                    <div class="support_emergency_sub_1 col-1">Anz.</div>
                                    <div class="support_emergency_sub_2 col-1">
                                        <input v-model.number="veh.amount" type="number" class="support_search_input gifts_input_small" min="1" />
                                    </div>
                                    <div class="support_emergency_sub_5 col-auto">
                                        <button type="button" class="support_emergency_btn_red support_emergency_btn_small" @click="removeVehicle(idx)"><i class="fas fa-times"></i></button>
                                    </div>
                                </div>
                                <div class="gifts_btn_row">
                                    <button type="button" class="support_emergency_btn_green support_emergency_btn_small" @click="addVehicle"><i class="fas fa-plus"></i> Fahrzeug</button>
                                </div>

                                <div class="gifts_btn_row gifts_submit_row">
                                    <button type="button" class="support_emergency_btn_green" @click="createCode"><i class="fas fa-check"></i> Code erstellen</button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
    import { laptopIcon } from "./laptop-icon.js" // ICONS-v2 15.12.2026: neue Tablet-Symbole (icons/v2/laptop)
    import Windows from "../../windows.js"

    export default Windows.register({
        name: 'GIFTS',
        props: { data: String, giftsData: Object },
        watch: {
            giftsData: {
                handler(val) {
                    if (val) {
                        this.itemList = val.items || []
                        this.vehicleList = val.vehicles || []
                        this.codes = val.codes || []
                    }
                },
                immediate: true,
                deep: true
            }
        },
        data() {
            return {
                choice: 'createActive',
                itemList: [],
                vehicleList: [],
                codes: [],
                form: {
                    code: '',
                    maxRedemptions: 1,
                    items: [{ itemID: 0, amount: 1 }],
                    moneyHand: 0,
                    moneyBank: 0,
                    vehicles: [{ vehicleID: 0, amount: 1 }]
                }
            }
        },
        methods: {
            path(img) { return laptopIcon(img) },
            isActiveTab(val) { return this.choice === val },
            makeActive(val) {
                this.choice = val
                mp.trigger("laptop_gifts_" + val)
            },
            getItemName(id) {
                if (!id) return ''
                const n = parseInt(id, 10)
                const found = this.itemList.find(i => i.id === n)
                return found ? found.name : ''
            },
            getVehicleDisplayName(id) {
                if (!id) return ''
                const n = parseInt(id, 10)
                const found = this.vehicleList.find(v => v.id === n)
                return found ? found.displayName : ''
            },
            setData(val) {
                try {
                    if (!val || val === '') return
                    const d = JSON.parse(val)
                    this.itemList = d.items || []
                    this.vehicleList = d.vehicles || []
                    this.codes = d.codes || []
                } catch (e) {
                    console.error('GIFTS setData error', e)
                }
            },
            addItem() {
                this.form.items.push({ itemID: 0, amount: 1 })
            },
            removeItem(idx) {
                this.form.items.splice(idx, 1)
                if (this.form.items.length === 0) this.form.items.push({ itemID: 0, amount: 1 })
            },
            addVehicle() {
                this.form.vehicles.push({ vehicleID: 0, amount: 1 })
            },
            removeVehicle(idx) {
                this.form.vehicles.splice(idx, 1)
                if (this.form.vehicles.length === 0) this.form.vehicles.push({ vehicleID: 0, amount: 1 })
            },
            createCode() {
                const code = (this.form.code || '').trim().toUpperCase()
                if (!code) {
                    if (typeof mp !== 'undefined' && mp.trigger) mp.trigger('notification_send', JSON.stringify({ color: 'red', header: 'Fehler', text: 'Bitte Code eingeben!', time: 5000 })) // Audit 12.12.2026: notification_show hatte keinen Empfänger
                    return
                }
                const itemsFiltered = this.form.items.filter(i => i.itemID > 0 && i.amount > 0)
                const vehiclesFiltered = this.form.vehicles.filter(v => v.vehicleID > 0 && v.amount > 0)
                const itemsJson = JSON.stringify(itemsFiltered.length ? itemsFiltered : [])
                const vehiclesJson = JSON.stringify(vehiclesFiltered.length ? vehiclesFiltered : [])
                const moneyHand = parseFloat(this.form.moneyHand) || 0
                const moneyBank = parseFloat(this.form.moneyBank) || 0
                const maxRedemptions = Math.max(1, parseInt(this.form.maxRedemptions) || 1)
                mp.trigger("laptop_gifts_createCode", code, maxRedemptions, itemsJson, moneyHand, moneyBank, vehiclesJson)
            }
        },
        mounted() {
            mp.trigger("laptop_gifts_load")
        }
    })
</script>

<style scoped>
.gifts_tab_body { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.gifts_scroll { flex: 1; min-height: 0; overflow-y: auto !important; overflow-x: hidden; -webkit-overflow-scrolling: touch; }
.gifts_titlebar { height: 2.5vh; font-size: 1vh; flex-shrink: 0; }
.gifts_create_content { padding: 0.6vh 1.5vh 1vh; }
.gifts_form_compact { padding-bottom: 1vh; }
.gifts_row { padding: 0.5vh 1.5vh 0.5vh 1vh !important; margin: 0.4vh 1vh 0.4vh 1.5vh !important; font-size: 1vh; }
.gifts_row_inline { margin: 0.4vh 1vh 0.4vh 1.5vh !important; }
.gifts_section_title { height: 2vh; font-size: 1vh; margin-top: 0.5vh; }
.gifts_input_small { height: 2vh; padding: 0.3vh 0.6vh; font-size: 1vh; max-width: 8vh; }
.gifts_inline_input { height: 2vh; padding: 0.3vh 0.6vh; font-size: 1vh; }
.gifts_name_display { color: #71bd7a; font-size: 1vh; font-style: italic; }
.gifts_btn_row { padding: 0.3vh 1vh 0.3vh 1.5vh; }
.gifts_submit_row { margin-top: 0.8vh; padding-top: 0.5vh; }
.gifts_empty_state {
    color: rgba(255,255,255,0.5);
    font-size: 1.2vh;
    padding: 3vh 2vh;
    margin: 1vh 1.5vh;
    text-align: center;
    background: rgba(0, 0, 0, 0.25);
    border-radius: 0.3vh;
    border: 0.1vh dashed rgba(255,255,255,0.15);
}
.support_comp_nav_item.active { background: rgba(80, 199, 50, 0.2) !important; color: #71bd7a; }
</style>
<style scoped src="../../../style/theme/gen/components/window/laptopApps/GIFTS.css"></style>
<style scoped src="../../../style/laptop_support.css"></style>
<style scoped src="../../../style/theme/gen/laptop_support.css"></style>
<style scoped src="../../../style/scrollbar_laptop.css"></style>
