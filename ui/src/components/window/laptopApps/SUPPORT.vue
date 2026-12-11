<template>
    <div class="fluid-container">
        <!----------------------------------- Support Navigation Anfang ------------------------------------>
        <div class="support_comp_bg">
            <div id="app">
                <div class="support_comp_content_home">
                    <div class="support_comp_top_bar">
                        <div class="support_comp_title"><img class="support_comp_logo"
                                v-bind:src="path('support.png')"> IslandV</div>
                    </div>
                    <div class="support_comp_sub_bar">
                        <button v-on:click="makeActive('supporthomeActive')" class="support_comp_nav_item flex-fill">
                            <i class="fas fa-clipboard-list support_comp_nav_item_i"></i> Tickets
                        </button>
                        <button v-on:click="makeActive('supportplayerlistActive')" class="support_comp_nav_item flex-fill">
                            <i class="fas fa-users support_comp_nav_item_i"></i> Spielerliste
                        </button>
                        <button v-on:click="makeActive('supportteamActive')" class="support_comp_nav_item flex-fill">
                            <i class="fas fa-heart support_comp_nav_item_i"></i> Team
                        </button>
                    </div>

                    <!----------------------------------- Support Navigation Ende ------------------------------------>

                    <!----------------------------------- Support Dashboard Anfang ----------------------------------->
                    <div id="home" v-show="isActiveTab('supporthomeActive')">

                        <div class="support_comp_db_tile_titlebar">Offene Tickets</div>

                        <div class="support_comp_content_max_support">

                            <div class="support_emergency_sub row" v-for="ticket in tickets" :key="ticket.id">
                                <div class="support_emergency_sub_1 col-2">{{ ticket.charName }}</div>
                                <div class="support_emergency_sub_2 col-5">{{ ticket.reason }}</div>
                                <div class="support_emergency_sub_4 col-auto"><button type="submit" v-on:click="acceptTicket(ticket.id)"
                                        class="support_emergency_btn_green">Annehmen</button></div>
                                <div class="support_emergency_sub_4 col-auto"><button type="submit" v-on:click="chat(ticket.id)"
                                        class="support_emergency_btn_green">Chat</button></div>
                                <div class="support_emergency_sub_5 col-auto"><button type="submit" v-on:click="teleport(ticket.id)"
                                        class="support_emergency_btn_red">Teleport</button></div>
                                <div class="support_emergency_sub_5 col-auto"><button type="submit" v-on:click="removeTicket(ticket.id)"
                                        class="support_emergency_btn_red">Beenden</button></div>
                            </div>
                        </div>
                    </div>


                    <!------------------------------------ Support Dashboard Ende ------------------------------------>


                    <!----------------------------------- Spieler Dashboard Anfang ----------------------------------->
                    <div id="home" v-show="isActiveTab('supportplayerlistActive')">

                        <div class="support_comp_db_tile_titlebar">Spielerliste</div>

                        <div class="support_search">
                            <input 
                                type="text" 
                                class="support_search_input" 
                                placeholder="Nach Vorname oder Nachname suchen..."
                                v-model="playerSearchQuery"
                            />
                        </div>

                        <div class="support_comp_content_max_support">

                            <div class="support_emergency_sub support_emergency_sub_cat row">
                                <div class="support_emergency_sub_1 col-1">ID</div>
                                <div class="support_emergency_sub_2 col-3">Spielername</div>
                                <div class="support_emergency_sub_3 col-2">Forumname</div>
                                <div class="support_emergency_sub_4 col-2">Voice Hash</div>
                                <div class="support_emergency_sub_5 col-4">Aktionen</div>
                            </div>

                            <div class="support_emergency_sub row" v-for="member in filteredPlayers" :key="member.id">
                                <div class="support_emergency_sub_1 col-1">{{ member.id }}</div>
                                <div class="support_emergency_sub_2 col-3">{{ member.charName }}</div>
                                <div class="support_emergency_sub_3 col-2">{{ member.accName }}</div>
                                <div class="support_emergency_sub_4 col-2">IV{{ member.voiceHash }}</div>
                                <div class="support_emergency_sub_5 col-4">
                                    <button type="submit" v-on:click="openAdminPanel(member)"
                                        class="support_emergency_btn_green support_emergency_btn_small">Adminpanel</button>
                                </div>
                            </div>

                        </div>
                    </div>


                    <!------------------------------------ Spieler Dashboard Ende ------------------------------------>


                    <!----------------------------------------- Team Anfang ------------------------------------->

                    <div id="info" v-show="isActiveTab('supportteamActive')">

                        <div class="support_comp_db_tile_titlebar">Team Mitglieder</div>

                        <div class="support_comp_content_max_support" v-if="team != []">

                            <div class="support_emergency_sub row" v-for="member in team" :key="member.id">
                                <div class="support_emergency_sub_1 col-md-9">{{ member.charName + " - " + member.accName }}</div>
                                <!--
                                    <div class="support_emergency_sub_1 col-md-3"><button type="submit"
                                        class="support_emergency_btn_green support_emergency_btn_100">Teleport</button>
                                </div>
                                -->
                            </div>

                        </div>
                    </div>

                    <!---------------------------------------- Team Ende ---------------------------------------->

                </div>

                <!-- Adminpanel Modal -->
                <div v-if="showAdminPanelModal" class="support_modal" @click.self="closeAdminPanel">
                    <div class="support_modal_content">
                        <div class="support_modal_header">
                            <h3>Adminpanel - {{ selectedPlayer ? selectedPlayer.charName : '' }}</h3>
                            <button class="support_modal_close" @click="closeAdminPanel">
                                <i class="fas fa-times"></i>
                            </button>
                        </div>

                        <div class="support_modal_body">
                            <div class="support_modal_actions_grid">
                                <button type="submit" v-on:click="handleTeleportPlayer" 
                                    class="support_emergency_btn_green support_modal_btn">
                                    Zu Spieler
                                </button>
                                <button type="submit" v-on:click="handleTeleportPlayerToMe" 
                                    class="support_emergency_btn_blue support_modal_btn">
                                    Zu Mir
                                </button>
                                <button type="submit" v-on:click="handleToggleChat" 
                                    class="support_emergency_btn_yellow support_modal_btn">
                                    Chat
                                </button>
                                <button type="submit" v-on:click="openKickModal" 
                                    class="support_emergency_btn_red support_modal_btn">
                                    Kick
                                </button>
                                <button type="submit" v-on:click="openBanModal" 
                                    class="support_emergency_btn_red support_modal_btn">
                                    Ban
                                </button>
                                <button type="submit" v-on:click="handleRevive" 
                                    class="support_emergency_btn_green support_modal_btn">
                                    Revive
                                </button>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Kick Modal -->
                <div v-if="showKickModal" class="support_modal" @click.self="closeKickModal">
                    <div class="support_modal_content">
                        <div class="support_modal_header">
                            <h3>Spieler kicken - {{ selectedPlayer ? selectedPlayer.charName : '' }}</h3>
                            <button class="support_modal_close" @click="closeKickModal">
                                <i class="fas fa-times"></i>
                            </button>
                        </div>

                        <div class="support_modal_body">
                            <div class="support_modal_input_group">
                                <label>
                                    <i class="fas fa-exclamation-triangle"></i>
                                    Grund
                                </label>
                                <input 
                                    v-model="kickReason" 
                                    placeholder="Grund für den Kick eingeben..."
                                    @keyup.enter="confirmKick"
                                    maxlength="100"
                                />
                            </div>
                        </div>

                        <div class="support_modal_actions">
                            <button class="support_emergency_btn_red support_modal_btn" @click="confirmKick">
                                <i class="fas fa-check"></i>
                                Bestätigen
                            </button>
                            <button class="support_emergency_btn_blue support_modal_btn" @click="closeKickModal">
                                <i class="fas fa-times"></i>
                                Abbrechen
                            </button>
                        </div>
                    </div>
                </div>

                <!-- Ban Modal -->
                <div v-if="showBanModal" class="support_modal" @click.self="closeBanModal">
                    <div class="support_modal_content">
                        <div class="support_modal_header">
                            <h3>Spieler bannen - {{ selectedPlayer ? selectedPlayer.charName : '' }}</h3>
                            <button class="support_modal_close" @click="closeBanModal">
                                <i class="fas fa-times"></i>
                            </button>
                        </div>

                        <div class="support_modal_body">
                            <div class="support_modal_input_group">
                                <label>
                                    <i class="fas fa-ban"></i>
                                    Grund
                                </label>
                                <input 
                                    v-model="banReason" 
                                    placeholder="Grund für den Ban eingeben..."
                                    @keyup.enter="confirmBan"
                                    maxlength="100"
                                />
                            </div>
                        </div>

                        <div class="support_modal_actions">
                            <button class="support_emergency_btn_red support_modal_btn" @click="confirmBan">
                                <i class="fas fa-check"></i>
                                Bestätigen
                            </button>
                            <button class="support_emergency_btn_blue support_modal_btn" @click="closeBanModal">
                                <i class="fas fa-times"></i>
                                Abbrechen
                            </button>
                        </div>
                    </div>
                </div>

            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../../windows.js"

    export default Windows.register({
        name: 'SUPPORT',
        props: {
            data: String
        },
        data() {
            return {
                tickets: [],
                players: [],
                team: [],
                /*
                tickets: [
                    { id: 1, charName: "Zachary Clark", reason: "Stecke im Burrito fest" },
                    { id: 2, charName: "Zachary Clark", reason: "Stecke im Burrito fest" },
                ],
                players: [
                    { id: 1, charName: "Zachary Clark", accName: "MKI", voiceHash: "IV16L33S4" },
                    { id: 2, charName: "Zachary Clark", accName: "MKI", voiceHash: "IV16L33S4" },
                ],
                team: [
                    { id: 1, charName: "Zachary Clark", accName: "MKI", rank: 8 },
                    { id: 2, charName: "Zachary Clark", accName: "MKI", rank: 7 },
                ],
                */
                choice: 'supporthomeActive',
                playerSearchQuery: '',
                showAdminPanelModal: false,
                selectedPlayer: null,
                showKickModal: false,
                showBanModal: false,
                kickReason: '',
                banReason: '',
            }
        },
        computed: {
            filteredPlayers() {
                if (!this.playerSearchQuery) {
                    return this.players;
                }
                
                const query = this.playerSearchQuery.toLowerCase().trim();
                return this.players.filter(player => {
                    const charName = player.charName ? player.charName.toLowerCase() : '';
                    // Split charName into firstname and lastname
                    const nameParts = charName.split(' ');
                    const firstname = nameParts[0] || '';
                    const lastname = nameParts.slice(1).join(' ') || '';
                    
                    return firstname.includes(query) || lastname.includes(query) || charName.includes(query);
                });
            }
        },
        methods: {  
            path: function(img){
                return 'icons/laptop/'+img
            },
            isActiveTab: function (val) {
                return this.choice === val;
            },
            makeActive: function (val) {
                this.choice = val;
                mp.trigger("laptop_support_" + val)
            },
            setData(window, val){
                if(window == "ticket"){
                    this.tickets = JSON.parse(val);
                }
                if(window == "player"){
                    this.players = JSON.parse(val);
                }
                if(window == "team"){
                    this.team = JSON.parse(val);
                }
            },
            acceptTicket: function (val) {
                mp.trigger("laptop_support_acceptTicket", val)
            },
            chat: function (val) {
                mp.trigger("laptop_support_chat", val)
            },
            teleport: function (val) {
                mp.trigger("laptop_support_teleport", val)
            },
            teleportPlayer: function (val) {
                mp.trigger("laptop_support_teleport_player", val)
            },
            teleportPlayerToMe: function (val) {
                mp.trigger("laptop_support_teleport_player_to_me", val)
            },
            toggleChat: function (val) {
                mp.trigger("laptop_support_toggle_chat", val)
            },
            removeTicket: function (val) {
                mp.trigger("laptop_support_removeTicket", val)
            },
            openAdminPanel: function (player) {
                this.selectedPlayer = player;
                this.showAdminPanelModal = true;
            },
            closeAdminPanel: function () {
                this.showAdminPanelModal = false;
                this.selectedPlayer = null;
            },
            handleTeleportPlayer: function () {
                if (this.selectedPlayer) {
                    this.teleportPlayer(this.selectedPlayer.accName);
                    this.closeAdminPanel();
                }
            },
            handleTeleportPlayerToMe: function () {
                if (this.selectedPlayer) {
                    this.teleportPlayerToMe(this.selectedPlayer.accName);
                    this.closeAdminPanel();
                }
            },
            handleToggleChat: function () {
                if (this.selectedPlayer) {
                    this.toggleChat(this.selectedPlayer.accName);
                    this.closeAdminPanel();
                }
            },
            openKickModal: function () {
                this.showKickModal = true;
                this.kickReason = '';
            },
            closeKickModal: function () {
                this.showKickModal = false;
                this.kickReason = '';
            },
            confirmKick: function () {
                if (this.selectedPlayer) {
                    const reason = this.kickReason.trim() || 'Kein Grund angegeben';
                    mp.trigger("laptop_support_kick", this.selectedPlayer.accName, reason);
                    this.closeKickModal();
                    this.closeAdminPanel();
                }
            },
            openBanModal: function () {
                this.showBanModal = true;
                this.banReason = '';
            },
            closeBanModal: function () {
                this.showBanModal = false;
                this.banReason = '';
            },
            confirmBan: function () {
                if (this.selectedPlayer) {
                    const reason = this.banReason.trim() || 'Kein Grund angegeben';
                    mp.trigger("laptop_support_ban", this.selectedPlayer.accName, reason);
                    this.closeBanModal();
                    this.closeAdminPanel();
                }
            },
            handleRevive: function () {
                if (this.selectedPlayer) {
                    mp.trigger("laptop_support_revive", this.selectedPlayer.accName);
                    this.closeAdminPanel();
                }
            },
        },
        mounted: function () {
            mp.trigger("laptop_support_" + this.choice)
        }
    })
</script>

<style scoped src="../../../style/laptop_support.css"></style>
<style scoped src="../../../style/scrollbar_laptop.css"></style>