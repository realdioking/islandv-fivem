<template>
    <div class="fluid-container">
        <div class="paintball_comp_bg">
            <div class="d-flex inv_bg_shop_icons paintball_close_pos">
                <button class="inv_btn inv_btn_round" @click="close()"><i
                        class="fas fa-times inv_id_icon_close"></i></button>
            </div>
            <div id="app" class="paintball_comp_inner">
                <div class="paintball_comp_content_home">
                    <!-- Top Bar (ClothShop-Style) -->
                    <div class="inv_top">
                        <div class="row">
                            <div class="col-md-12 d-flex flex-column">
                                <div class="d-flex">
                                    <div class="col-md-12 text-center">
                                        <div class="inv_title"><span class="inv_title_line"><i class="fas fa-crosshairs paintball_comp_logo"></i> Paintball Lobbys</span></div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Sub Bar (Tabs - ClothShop Kategorien-Style) -->
                    <div class="paintball_comp_sub_bar">
                        <button v-on:click="currentTab = 'overview'" 
                                :class="['inv_btn_catselect paintball_tab_btn', { 'inv_selected': currentTab === 'overview' }]">
                            <i class="fas fa-list"></i> Lobby Übersicht
                        </button>
                        <button v-on:click="currentTab = 'create'" 
                                :class="['inv_btn_catselect paintball_tab_btn', { 'inv_selected': currentTab === 'create' }]">
                            <i class="fas fa-plus"></i> Lobby Erstellen
                        </button>
                    </div>

                    <!-- Content Area -->
                    <div class="paintball_content_area">
                        <!-- Lobby Übersicht -->
                        <div v-if="currentTab === 'overview'" class="paintball_overview_container">
                            <div class="paintball_list_header">
                                <span>Verfügbare Lobbys</span>
                                <span v-if="lobbies.length > 0" class="paintball_lobby_count">{{ lobbies.length }} Lobby{{ lobbies.length !== 1 ? 's' : '' }}</span>
                            </div>
                            
                            <div class="paintball_list_scroll">
                                <div v-if="lobbies.length === 0" class="paintball_empty_state">
                                    <i class="fas fa-inbox paintball_empty_icon"></i>
                                    <p>Keine Lobbys verfügbar</p>
                                </div>

                                <div v-else class="paintball_list_items">
                                    <div v-for="lobby in lobbies" 
                                         :key="lobby.lobbyID" 
                                         :class="['paintball_list_item', { 'selected': false }]">
                                        <div class="paintball_list_item_content">
                                            <div class="paintball_list_item_name">
                                                {{ lobby.arenaName }}
                                            </div>
                                            <div class="paintball_list_item_info">
                                                <span class="paintball_list_item_info_text">
                                                    <i class="fas fa-user"></i> {{ lobby.creatorName }}
                                                </span>
                                                <span class="paintball_list_item_spacer">|</span>
                                                <span class="paintball_list_item_info_text">
                                                    <i class="fas fa-users"></i> {{ lobby.currentPlayers }}/{{ lobby.maxPlayers }}
                                                </span>
                                                <span v-if="lobby.hasPassword" class="paintball_list_item_spacer">|</span>
                                                <span v-if="lobby.hasPassword" class="paintball_list_item_info_text">
                                                    <i class="fas fa-lock"></i> Passwort
                                                </span>
                                                <span v-if="lobby.pot > 0" class="paintball_list_item_spacer">|</span>
                                                <span v-if="lobby.pot > 0" class="paintball_list_item_info_text">
                                                    <i class="fas fa-dollar-sign"></i> {{ lobby.pot.toFixed(0) }}$
                                                </span>
                                            </div>
                                        </div>
                                        <button class="paintball_list_item_join" 
                                                @click="joinLobby(lobby.lobbyID)"
                                                :disabled="lobby.currentPlayers >= lobby.maxPlayers">
                                            <i class="fas fa-sign-in-alt"></i> Beitreten
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <!-- Lobby Erstellen -->
                        <div v-if="currentTab === 'create'" class="paintball_create_container">
                            <div class="paintball_create_scroll">
                                <div class="paintball_create_form">
                                    <!-- Map Auswahl -->
                                    <div class="paintball_form_section">
                                        <label class="paintball_form_label">Map:</label>
                                        <div class="paintball_button_grid">
                                            <button 
                                                v-for="arena in arenas" 
                                                :key="arena.id" 
                                                class="paintball_option_btn"
                                                :class="{ active: createForm.arenaID === arena.id }"
                                                @click="createForm.arenaID = arena.id">
                                                {{ arena.name }}
                                            </button>
                                        </div>
                                    </div>

                                    <!-- Passwort -->
                                    <div class="paintball_form_section">
                                        <label class="paintball_form_label">Passwort (optional):</label>
                                        <input type="text" class="paintball_form_input" v-model="createForm.password"
                                            placeholder="Leer lassen für öffentliche Lobby">
                                    </div>

                                    <!-- Spieleranzahl -->
                                    <div class="paintball_form_section">
                                        <label class="paintball_form_label">Max. Spieler (2-12):</label>
                                        <input type="number" class="paintball_form_input" v-model="createForm.maxPlayers"
                                            min="2" max="12">
                                    </div>

                                    <!-- Spielzeit -->
                                    <div class="paintball_form_section">
                                        <label class="paintball_form_label">Spielzeit (Minuten, 5-30):</label>
                                        <input type="number" class="paintball_form_input" v-model="createForm.gameTimeMinutes"
                                            min="5" max="30">
                                    </div>

                                    <!-- Primärwaffe -->
                                    <div class="paintball_form_section">
                                        <label class="paintball_form_label">Primärwaffe (Gewehre):</label>
                                        <div class="paintball_button_grid">
                                            <button 
                                                v-for="weapon in primaryWeapons" 
                                                :key="weapon.value" 
                                                class="paintball_option_btn"
                                                :class="{ active: createForm.primaryWeapon === weapon.value }"
                                                @click="createForm.primaryWeapon = weapon.value">
                                                {{ weapon.name }}
                                            </button>
                                        </div>
                                    </div>

                                    <!-- Sekundärwaffe -->
                                    <div class="paintball_form_section">
                                        <label class="paintball_form_label">Sekundärwaffe (Pistolen):</label>
                                        <div class="paintball_button_grid">
                                            <button 
                                                v-for="weapon in secondaryWeapons" 
                                                :key="weapon.value" 
                                                class="paintball_option_btn"
                                                :class="{ active: createForm.secondaryWeapon === weapon.value }"
                                                @click="createForm.secondaryWeapon = weapon.value">
                                                {{ weapon.name }}
                                            </button>
                                        </div>
                                    </div>

                                    <!-- Pot -->
                                    <div class="paintball_form_section">
                                        <label class="paintball_form_label">Pot (optional, 500-10000$):</label>
                                        <input type="number" class="paintball_form_input" v-model="createForm.pot"
                                            min="0" max="10000" placeholder="0 für keinen Pot">
                                    </div>

                                    <!-- Erstellen Button -->
                                    <div class="paintball_form_section">
                                        <button class="paintball_create_button" @click="createLobby()">
                                            <i class="fas fa-plus"></i> Lobby Erstellen
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <!-- Password Dialog -->
        <div v-if="showPasswordDialog" class="paintball_password_overlay">
            <div class="paintball_password_dialog">
                <div class="paintball_password_title">Passwort eingeben</div>
                <div class="paintball_password_content">
                    <input type="password" class="paintball_password_input" v-model="passwordInput" 
                        placeholder="Passwort" @keyup.enter="confirmPasswordJoin" autofocus>
                </div>
                <div class="paintball_password_buttons">
                    <button class="paintball_password_btn_confirm" @click="confirmPasswordJoin">Bestätigen</button>
                    <button class="paintball_password_btn_cancel" @click="cancelPasswordJoin">Abbrechen</button>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "PaintballLobbyMenu",
        props: {
            data: String
        },
        data() {
            const data = this.data ? JSON.parse(this.data) : {};
            const lobbies = data.lobbies || [];
            const arenas = data.arenas || [];
            return {
                currentTab: 'overview',
                lobbies: lobbies,
                arenas: arenas,
                showPasswordDialog: false,
                passwordDialogLobbyID: null,
                passwordInput: '',
                primaryWeapons: [
                    { name: "Sniper Rifle", value: "Sniperrifle" },
                    { name: "Assault Rifle", value: "Assaultrifle" },
                    { name: "Gusenberg", value: "Gusenberg" },
                    { name: "Mini SMG", value: "Minismg" },
                    { name: "Bullpup Rifle", value: "Bullpuprifle" },
                    { name: "Advanced Rifle", value: "Advancedrifle" },
                    { name: "Carbine Rifle", value: "Carbinerifle" },
                    { name: "Special Carbine", value: "Specialcarbine" },
                    { name: "Combat PDW", value: "Combatpdw" },
                    { name: "Pump Shotgun", value: "Pumpshotgun" },
                    { name: "Sawed-Off Shotgun", value: "Sawedoffshotgun" },
                    { name: "Assault Shotgun", value: "Assaultshotgun" },
                    { name: "Compact Rifle", value: "Compactrifle" },
                    { name: "MG", value: "Mg" },
                    { name: "Combat MG", value: "Combatmg" }
                ],
                secondaryWeapons: [
                    { name: "Navy Revolver", value: "NavyRevolver" },
                    { name: "Pistol", value: "Pistol" },
                    { name: "Combat Pistol", value: "Combatpistol" },
                    { name: "AP Pistol", value: "Appistol" },
                    { name: "SNS Pistol", value: "Snspistol" },
                    { name: "Heavy Pistol", value: "Heavypistol" },
                    { name: "Vintage Pistol", value: "Vintagepistol" },
                    { name: "Marksman Pistol", value: "Marksmanpistol" },
                    { name: "Revolver", value: "Revolver" },
                    { name: "Double Action Revolver", value: "Doubleaction" },
                    { name: "Perico Pistol", value: "Pericopistol" },
                    { name: "Ceramic Pistol", value: "Ceramicpistol" }
                ],
                createForm: {
                    arenaID: (data.arenas && data.arenas.length > 0) ? parseInt(data.arenas[0].id) : 1,
                    password: "",
                    maxPlayers: 8,
                    gameTimeMinutes: 15,
                    primaryWeapon: "Assaultrifle",
                    secondaryWeapon: "Pistol",
                    pot: 0
                }
            }
        },
        methods: {
            close: function () {
                mp.trigger("mouse_set", false)
                mp.trigger("paintball_lobby_menuClosed")
                this.dismiss()
            },
            joinLobby: function (lobbyID) {
                const lobby = this.lobbies.find(l => l.lobbyID === lobbyID);
                if (lobby && lobby.hasPassword) {
                    // For password-protected lobbies, call paintball_lobby_join first
                    // to set pendingPaintballLobbyID on the server
                    // Then show password dialog
                    mp.trigger("paintball_lobby_join", lobbyID);
                    // Show password dialog after calling join (server sets pendingPaintballLobbyID)
                    this.passwordDialogLobbyID = lobbyID;
                    this.passwordInput = '';
                    this.showPasswordDialog = true;
                } else {
                    // Join directly without password
                    mp.trigger("paintball_lobby_join", lobbyID);
                }
            },
            confirmPasswordJoin: function () {
                if (this.passwordDialogLobbyID) {
                    mp.trigger("paintball_lobby_joinWithPassword", this.passwordInput);
                    this.showPasswordDialog = false;
                    this.passwordDialogLobbyID = null;
                    this.passwordInput = '';
                }
            },
            cancelPasswordJoin: function () {
                this.showPasswordDialog = false;
                this.passwordDialogLobbyID = null;
                this.passwordInput = '';
            },
            createLobby: function () {
                // Validate inputs
                if (!this.createForm.arenaID || this.createForm.arenaID <= 0) {
                    return;
                }
                if (!this.createForm.maxPlayers || this.createForm.maxPlayers < 2 || this.createForm.maxPlayers > 12) {
                    return;
                }
                if (!this.createForm.gameTimeMinutes || this.createForm.gameTimeMinutes < 5 || this.createForm.gameTimeMinutes > 30) {
                    return;
                }
                if (this.createForm.pot > 0 && (this.createForm.pot < 500 || this.createForm.pot > 10000)) {
                    return;
                }
                if (!this.createForm.primaryWeapon) {
                    return;
                }
                if (!this.createForm.secondaryWeapon) {
                    return;
                }
                
                // Ensure all values are properly set
                const arenaID = parseInt(this.createForm.arenaID) || 1;
                const password = String(this.createForm.password || "");
                const maxPlayers = parseInt(this.createForm.maxPlayers) || 8;
                const primaryWeapon = String(this.createForm.primaryWeapon || "Assaultrifle");
                const secondaryWeapon = String(this.createForm.secondaryWeapon || "Pistol");
                const pot = parseFloat(this.createForm.pot) || 0;
                const gameTimeMinutes = parseInt(this.createForm.gameTimeMinutes) || 15;
                
                // Ensure no undefined or null values
                if (isNaN(arenaID) || isNaN(maxPlayers) || isNaN(gameTimeMinutes) || isNaN(pot)) {
                    return;
                }
                
                if (!primaryWeapon || !secondaryWeapon) {
                    return;
                }
                
                mp.trigger("paintball_lobby_create", 
                    arenaID,
                    password,
                    maxPlayers,
                    primaryWeapon,
                    secondaryWeapon,
                    pot,
                    gameTimeMinutes
                )
                this.close()
            },
            updateLobbies: function (lobbiesJson) {
                try {
                    if (typeof lobbiesJson === 'string') {
                        this.lobbies = JSON.parse(lobbiesJson);
                    } else {
                        this.lobbies = lobbiesJson;
                    }
                } catch (e) {
                    // Silent error handling
                }
            }
        },
        mounted: function () {
            mp.trigger("mouse_set", true)
        },
        beforeDestroy: function() {
            mp.trigger("paintball_lobby_menuClosed")
        }
    })
</script>

<style>
    /* Vue-3-Migration Schritt 1 (14.12.2026): bisher zwei <style src> ohne scoped. @vitejs/plugin-vue2 2.3 legt ungescopte
       src-Stile nur unter dem Dateinamen ab – nutzen mehrere Komponenten dieselbe Datei, findet es den Block nicht
       mehr (Build-Abbruch). @import in einem ungescopten Block wirkt gleich: global, an derselben Stelle. */
    @import "../../style/ClothShop.css";
    @import "../../style/theme/gen/ClothShop.css";
</style>
<style scoped>
.fluid-container {
    display: flex;
    justify-content: center;
    align-items: center;
    width: 100%;
    height: 100vh;
    position: fixed;
    top: 0;
    left: 0;
}

.paintball_comp_bg {
    width: 95vh;
    max-width: 92vw;
    height: 70vh;
    max-height: 88vh;
    overflow: hidden;
    border-radius: 0.6vh;
    position: relative;
    display: flex;
    flex-direction: column;
    box-shadow: 0 0.8vh 3vh rgba(0, 0, 0, 0.5);
    box-sizing: border-box;
}

.paintball_close_pos {
    position: absolute;
    top: 0.5vh;
    right: 0.5vh;
    z-index: 100;
}

.paintball_comp_inner {
    flex: 1;
    min-height: 0;
    width: 100%;
    min-width: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
}

.paintball_comp_content_home {
    background: linear-gradient(180deg, rgba(38, 40, 47, 0.95) 0%, rgba(32, 34, 40, 0.95) 100%);
    flex: 1;
    min-height: 0;
    width: 100%;
    min-width: 0;
    overflow: hidden;
    z-index: 10;
    display: flex;
    flex-direction: column;
    border-style: solid;
    border-width: 0 0.1vh 0.1vh 0.1vh;
    border-color: rgba(0, 0, 0, 0.25);
    border-radius: 0 0 0.6vh 0.6vh;
}

.paintball_comp_content_home .inv_top {
    padding: 0.8vh 0;
    width: 100%;
    box-sizing: border-box;
}

.paintball_comp_content_home .inv_top .row,
.paintball_comp_content_home .inv_top [class*="col-"] {
    max-width: 100%;
}

.paintball_comp_sub_bar {
    width: 100%;
    box-sizing: border-box;
}

.paintball_comp_logo {
    font-size: 1vh;
    margin-right: 0.4vh;
    color: #afc2d0;
}

.paintball_comp_sub_bar {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.8vh;
    padding: 1.0vh 1vh;
    flex-shrink: 0;
    background: linear-gradient(180deg, rgba(0, 0, 0, 0.35) 0%, rgba(0, 0, 0, 0.2) 100%);
    border-bottom: 0.1vh solid rgba(175, 194, 208, 0.08);
    width: 100%;
    box-sizing: border-box;
}

.paintball_tab_btn {
    width: auto !important;
    min-width: 46vh;
    padding: 0.4vh 0.8vh !important;
    font-size: 1.2vh !important;
    transition: all 0.25s ease;
    box-shadow: 0 0.15vh 0.4vh rgba(0, 0, 0, 0.2);
}

.paintball_tab_btn.inv_selected {
    box-shadow: inset 0 0.1vh 0.3vh rgba(0, 0, 0, 0.2);
}

.paintball_content_area {
    flex: 1;
    overflow: hidden;
    min-height: 0;
    width: 100%;
    min-width: 0;
    display: flex;
    flex-direction: column;
}

/* Overview Container - ClothShop-Style */
.paintball_overview_container {
    flex: 1;
    width: 100%;
    min-width: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: rgba(0, 0, 0, 0.2);
    min-height: 0;
}

.paintball_list_header {
    background: linear-gradient(180deg, #4f6c82 0%, #455d6f 100%);
    padding: 0.8vh 1.2vh;
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 1.05vh;
    font-weight: 600;
    color: #e8eef2;
    flex-shrink: 0;
    text-shadow: 0 0.05vh 0.1vh rgba(0, 0, 0, 0.3);
    border-bottom: 0.1vh solid rgba(0, 0, 0, 0.15);
}

.paintball_lobby_count {
    color: rgba(255, 255, 255, 0.65);
    font-size: 1.05vh;
    font-weight: 500;
}

.paintball_list_scroll {
    flex: 1;
    width: 100%;
    min-width: 0;
    overflow-y: auto;
    overflow-x: hidden;
    min-height: 0;
}

.paintball_list_items {
    display: flex;
    flex-direction: column;
}

.paintball_list_item {
    display: flex;
    align-items: center;
    padding: 0.9vh 1.2vh;
    border-bottom: 0.1vh solid rgba(175, 194, 208, 0.06);
    cursor: pointer;
    transition: all 0.22s ease;
    background: rgba(0, 0, 0, 0.2);
    position: relative;
    min-height: 2.8vh;
}

.paintball_list_item:hover {
    background: rgba(79, 108, 130, 0.18);
}

.paintball_list_item.selected {
    background: rgba(79, 108, 130, 0.35);
    border-left: 0.25vh solid #5a7e9a;
}

.paintball_list_item_content {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5vh;
}

.paintball_list_item_name {
    font-size: 1.2vh;
    font-weight: bold;
    color: rgba(255, 255, 255, 0.9);
    display: flex;
    align-items: center;
    gap: 0.5vh;
}

.paintball_list_item_info {
    font-size: 1vh;
    color: rgba(255, 255, 255, 0.5);
    display: flex;
    align-items: center;
    gap: 0.8vh;
    flex-wrap: wrap;
}

.paintball_list_item_info_text {
    display: flex;
    align-items: center;
    gap: 0.5vh;
}

.paintball_list_item_info_text i {
    font-size: 1vh;
    color: #afc2d0;
}

.paintball_list_item_spacer {
    color: rgba(255, 255, 255, 0.3);
}

.paintball_list_item_join {
    background: linear-gradient(180deg, #5cb85c 0%, #4a9a4a 100%);
    color: #fff;
    text-shadow: 0 0.05vh 0.1vh rgba(0, 0, 0, 0.3);
    font-weight: 600;
    padding: 0.6vh 1.2vh;
    border-radius: 0.35vh;
    font-size: 1.05vh;
    cursor: pointer;
    transition: all 0.25s ease;
    display: flex;
    align-items: center;
    gap: 0.6vh;
    flex-shrink: 0;
    margin-left: 1vh;
    border: 0;
    box-shadow: 0 0.2vh 0.5vh rgba(0, 0, 0, 0.25);
}

.paintball_list_item_join:hover:not(:disabled) {
    background: linear-gradient(180deg, #6bc96b 0%, #5cb85c 100%);
    box-shadow: 0 0.25vh 0.6vh rgba(92, 184, 92, 0.35);
    transform: translateY(-0.05vh);
}

.paintball_list_item_join:disabled {
    background: rgba(80, 80, 80, 0.6);
    color: rgba(255, 255, 255, 0.4);
    cursor: not-allowed;
    box-shadow: none;
}

.paintball_list_item_join i {
    font-size: 1vh;
}

/* Empty State - skaliert */
.paintball_empty_state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 3vh 2vh;
    color: rgba(255, 255, 255, 0.55);
    text-align: center;
    background: radial-gradient(ellipse at center, rgba(79, 108, 130, 0.06) 0%, transparent 70%);
}

.paintball_empty_icon {
    font-size: 4.5vh;
    margin-bottom: 1.2vh;
    opacity: 0.4;
    color: #5a7e9a;
    filter: drop-shadow(0 0.2vh 0.4vh rgba(0, 0, 0, 0.2));
}

.paintball_empty_state p {
    text-align: center;
    margin: 0;
    font-size: 1.1vh;
    font-weight: 500;
    color: #afc2d0;
    letter-spacing: 0.03vh;
}

/* Create Container */
.paintball_create_container {
    flex: 1;
    width: 100%;
    min-width: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: rgba(0, 0, 0, 0.1);
    min-height: 0;
}

.paintball_create_scroll {
    flex: 1;
    width: 100%;
    min-width: 0;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 1.2vh;
    min-height: 0;
}

.paintball_create_form {
    display: flex;
    flex-direction: column;
    gap: 1.2vh;
    max-width: 100%;
    margin: 0 auto;
    padding-bottom: 1.5vh;
}

.paintball_form_section {
    display: flex;
    flex-direction: column;
    gap: 0.5vh;
}

.paintball_form_label {
    color: #afc2d0;
    font-size: 1.05vh;
    font-weight: bold;
}

.paintball_form_input {
    padding: 0.6vh 1.2vh;
    height: 2.6vh;
    background-color: rgba(0, 0, 0, 0.35);
    border: 0.1vh solid rgba(175, 194, 208, 0.12);
    border-radius: 0.35vh;
    color: #e8eef2;
    font-size: 1.1vh;
    transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.paintball_form_input:focus {
    outline: none;
    border-color: rgba(79, 108, 130, 0.6);
    box-shadow: 0 0 0 0.15vh rgba(79, 108, 130, 0.2);
}

.paintball_button_grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(8vh, 1fr));
    gap: 0.5vh;
    width: 100%;
}

.paintball_option_btn {
    padding: 0.4vh 0.8vh;
    height: 2vh;
    min-height: 2vh;
    background: #4f6c82;
    background-image: linear-gradient(180deg, transparent, hsla(0, 0%, 100%, 0.1) 110%);
    color: #afc2d0;
    border-radius: 0.3vh;
    cursor: pointer;
    font-size: 1.1vh;
    font-weight: 500;
    transition: 0.5s all ease;
    text-align: center;
    border: 0;
    display: flex;
    align-items: center;
    justify-content: center;
}

.paintball_option_btn:hover {
    background: rgba(79, 108, 130, 0.8);
}

.paintball_option_btn.active {
    background: rgba(79, 108, 130, 0.9);
    color: #fff;
}

.paintball_create_button {
    background: linear-gradient(180deg, #5cb85c 0%, #4a9a4a 100%);
    color: #fff;
    text-shadow: 0 0.05vh 0.1vh rgba(0, 0, 0, 0.3);
    font-weight: 600;
    padding: 0.9vh 1.8vh;
    border-radius: 0.4vh;
    font-size: 1.05vh;
    cursor: pointer;
    transition: all 0.25s ease;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.6vh;
    margin-top: 0.8vh;
    border: 0;
    box-shadow: 0 0.2vh 0.5vh rgba(0, 0, 0, 0.25);
}

.paintball_create_button:hover {
    background: linear-gradient(180deg, #6bc96b 0%, #5cb85c 100%);
    box-shadow: 0 0.3vh 0.8vh rgba(92, 184, 92, 0.35);
    transform: translateY(-0.1vh);
}

.paintball_create_button i {
    font-size: 1.2vh;
}

/* Password Dialog */
.paintball_password_overlay {
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(0, 0, 0, 0.7);
    display: flex;
    justify-content: center;
    align-items: center;
    z-index: 2000;
}

.paintball_password_dialog {
    background: rgba(38, 40, 47, 0.95);
    border: 0.1vh solid rgba(0, 0, 0, 0.2);
    border-radius: 0 0 0.5vh 0.5vh;
    padding: 3vh;
    min-width: 40vh;
    box-shadow: 0 0 2vh rgba(0, 0, 0, 0.5);
}

.paintball_password_title {
    font-size: 1.2vh;
    color: #afc2d0;
    font-weight: 600;
    letter-spacing: 0.1vw;
    text-transform: uppercase;
    margin-bottom: 2vh;
    text-align: center;
}

.paintball_password_content {
    margin-bottom: 2vh;
}

.paintball_password_input {
    width: 100%;
    padding: 0.5vh 1vh;
    height: 2.5vh;
    background-color: rgba(0, 0, 0, 0.3);
    border: 0.1vh solid rgba(0, 0, 0, 0.2);
    border-radius: 0.25rem;
    color: #afc2d0;
    font-size: 1.1vh;
    box-sizing: border-box;
}

.paintball_password_input:focus {
    outline: none;
    border-color: rgba(79, 108, 130, 0.6);
}

.paintball_password_buttons {
    display: flex;
    gap: 1vh;
    justify-content: center;
}

.paintball_password_btn_confirm {
    background: rgba(79, 130, 111, 0.7);
    background-image: linear-gradient(180deg, transparent 0%, rgba(255, 255, 255, 0.1) 110%);
    color: rgba(140, 197, 176, 0.7);
    text-shadow: 0 1px 0 rgb(0 0 0 / 70%);
    font-weight: 500;
    padding: 0.8vh 1.8vh;
    border-radius: 0.3vh;
    font-size: 1.1vh;
    cursor: pointer;
    transition: 0.5s all ease;
    border: 0;
}

.paintball_password_btn_confirm:hover {
    background: rgba(79, 130, 111, 0.8);
}

.paintball_password_btn_cancel {
    background: rgba(130, 79, 79, 0.7);
    background-image: linear-gradient(180deg, transparent, hsla(0, 0%, 100%, 0.1) 110%);
    color: #af7474;
    text-shadow: 0 1px 0 rgb(0 0 0 / 70%);
    font-weight: 500;
    padding: 0.8vh 1.8vh;
    border-radius: 0.3vh;
    font-size: 1.1vh;
    cursor: pointer;
    transition: 0.5s all ease;
    border: 0;
}

.paintball_password_btn_cancel:hover {
    background: rgba(130, 79, 79, 0.8);
}

/* Scrollbar Styling */
.paintball_list_scroll::-webkit-scrollbar,
.paintball_create_scroll::-webkit-scrollbar {
    width: 0.5vh;
}

.paintball_list_scroll::-webkit-scrollbar-track,
.paintball_create_scroll::-webkit-scrollbar-track {
    background: rgba(0, 0, 0, 0.2);
}

.paintball_list_scroll::-webkit-scrollbar-thumb,
.paintball_create_scroll::-webkit-scrollbar-thumb {
    background: rgba(79, 108, 130, 0.5);
    border-radius: 0.25vh;
}

.paintball_list_scroll::-webkit-scrollbar-thumb:hover,
.paintball_create_scroll::-webkit-scrollbar-thumb:hover {
    background: rgba(79, 108, 130, 0.7);
}
</style>
<style scoped src="../../style/theme/gen/components/window/PaintballLobbyMenu.css"></style>
