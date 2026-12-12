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
                        <button v-on:click="makeActive('supportacActive')" class="support_comp_nav_item flex-fill">
                            <i class="fas fa-shield-alt support_comp_nav_item_i"></i> Anti-Cheat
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

                    <!-- Phase 3 Anti-Cheat-Schwellen (wie /acset; ändern nur mit Recht anticheat.acset) -->
                    <div id="ac" v-show="isActiveTab('supportacActive')">
                        <div class="support_comp_db_tile_titlebar">Anti-Cheat-Schwellen</div>
                        <div class="support_comp_content_max_support">
                            <div v-if="!acSettings.settings.length" class="sp_empty">Lade …</div>
                            <div v-for="st in acSettings.settings" :key="st.key" class="sp_form ac_row">
                                <label class="ac_label">{{ st.label }}<small>{{ st.key }} · {{ st.min }}–{{ st.max }}</small></label>
                                <template v-if="acSettings.canEdit">
                                    <input v-model="acEdit[st.key]" :placeholder="String(st.value)">
                                    <button class="support_emergency_btn_green" @click="saveAcSetting(st)">Speichern</button>
                                </template>
                                <b v-else>{{ st.value }}</b>
                            </div>
                            <div v-if="acSettings.settings.length && !acSettings.canEdit" class="sp_empty">Ändern nur mit Recht „/acset“ (Standard Rang 8).</div>
                        </div>
                    </div>

                </div>

                <!-- Adminpanel Modal -->
                <div v-if="showAdminPanelModal" class="support_modal" @click.self="closeAdminPanel">
                    <div class="support_modal_content support_modal_wide">
                        <div class="support_modal_header">
                            <h3>Adminpanel - {{ selectedPlayer ? selectedPlayer.charName : '' }}</h3>
                            <button class="support_modal_close" @click="closeAdminPanel">
                                <i class="fas fa-times"></i>
                            </button>
                        </div>

                        <div class="support_modal_body">
                            <div v-if="detail" class="sp_detail">
                                <div class="sp_facts">
                                    <div><span>Account</span>{{ detail.account }} (#{{ detail.accountId }})</div>
                                    <div><span>Charakter</span>{{ detail.name }} (#{{ detail.characterId }}) · Level {{ detail.level }}</div>
                                    <div><span>Fraktion</span>{{ detail.fractionId }} / Rang {{ detail.fracRank }}<template v-if="detail.teamRank"> · Team-Rang {{ detail.teamRank }}</template></div>
                                    <div><span>Geld</span>Bar {{ $money(detail.moneyHand) }} $ · Bank {{ $money(detail.moneyBank) }} $</div>
                                    <div><span>Charaktere</span>{{ detail.characterCount }} von {{ detail.maxCharacters }} erlaubt</div>
                                    <div><span>Fraktionssperre</span><template v-if="detail.frakSperre">bis {{ new Date(detail.frakSperre).toLocaleString('de-DE') }}</template><template v-else>keine</template></div>
                                    <div><span>Ort</span>{{ detail.position.x }} / {{ detail.position.y }} / {{ detail.position.z }} · Dim {{ detail.dimension }}</div>
                                    <div><span>Status</span>
                                        <b v-if="detail.dead" class="sp_bad">tot</b>
                                        <b v-if="detail.adminJail" class="sp_bad">Admin-Knast</b>
                                        <b v-if="detail.cpjail" class="sp_bad">CP-Prison</b>
                                        <b v-if="detail.aduty" class="sp_ok">Admindienst</b>
                                        <b v-if="!detail.dead && !detail.adminJail && !detail.cpjail && !detail.aduty">normal</b>
                                    </div>
                                </div>
                            </div>
                            <div v-else class="sp_loading">Lade Spielerdaten …</div>

                            <div class="support_modal_actions_grid">
                                <button v-if="can('goto')" type="submit" v-on:click="handleTeleportPlayer"
                                    class="support_emergency_btn_green support_modal_btn">
                                    Zu Spieler
                                </button>
                                <button v-if="can('gethere')" type="submit" v-on:click="handleTeleportPlayerToMe"
                                    class="support_emergency_btn_blue support_modal_btn">
                                    Zu Mir
                                </button>
                                <button type="submit" v-on:click="handleToggleChat"
                                    class="support_emergency_btn_yellow support_modal_btn">
                                    Chat
                                </button>
                                <button v-if="can('kick')" type="submit" v-on:click="openKickModal"
                                    class="support_emergency_btn_red support_modal_btn">
                                    Kick
                                </button>
                                <button v-if="can('ban')" type="submit" v-on:click="openBanModal"
                                    class="support_emergency_btn_red support_modal_btn">
                                    Ban
                                </button>
                                <button v-if="can('revive')" type="submit" v-on:click="handleRevive"
                                    class="support_emergency_btn_green support_modal_btn">
                                    Revive
                                </button>
                                <button v-if="can('recreate')" type="submit" v-on:click="confirmRecreate"
                                    class="support_emergency_btn_yellow support_modal_btn">
                                    Charakter neu erstellen
                                </button>
                            </div>

                            <div v-if="detail" class="sp_forms">
                                <div v-if="can('tppos')" class="sp_form">
                                    <label>An Position teleportieren</label>
                                    <input v-model="form.x" placeholder="X"><input v-model="form.y" placeholder="Y"><input v-model="form.z" placeholder="Z">
                                    <button class="support_emergency_btn_blue" @click="act('tppos', { x: form.x, y: form.y, z: form.z })">Teleport</button>
                                </div>
                                <div v-if="can('ajail')" class="sp_form">
                                    <label>Admin-Knast</label>
                                    <input v-model="form.minutes" placeholder="Minuten"><input v-model="form.jailReason" class="sp_wide" placeholder="Grund">
                                    <button class="support_emergency_btn_red" @click="act('ajail', { minutes: form.minutes, reason: form.jailReason })">Einsperren</button>
                                </div>
                                <div v-if="can('cpjail')" class="sp_form">
                                    <label>CP-Prison (max. {{ detail.cpMax }})</label>
                                    <input v-model="form.count" placeholder="Checkpoints"><input v-model="form.cpReason" class="sp_wide" placeholder="Grund">
                                    <button class="support_emergency_btn_red" @click="act('cpjail', { count: form.count, reason: form.cpReason })">Einsperren</button>
                                </div>
                                <div v-if="can('moneyGive') || can('moneyTake')" class="sp_form">
                                    <label>Geld</label>
                                    <select v-model="form.kind"><option value="hand">Bar</option><option value="bank">Bank</option></select>
                                    <input v-model="form.amount" placeholder="Betrag $"><input v-model="form.moneyReason" class="sp_wide" placeholder="Grund (Pflicht)">
                                    <button v-if="can('moneyGive')" class="support_emergency_btn_green" @click="act('moneyGive', { kind: form.kind, amount: form.amount, reason: form.moneyReason })">Geben</button>
                                    <button v-if="can('moneyTake')" class="support_emergency_btn_red" @click="act('moneyTake', { kind: form.kind, amount: form.amount, reason: form.moneyReason })">Nehmen</button>
                                </div>
                                <div v-if="can('remfs') && detail.frakSperre" class="sp_form">
                                    <label>Fraktionssperre</label>
                                    <button class="support_emergency_btn_green" @click="act('remfs', {})">Fraktionssperre aufheben</button>
                                </div>
                                <div v-if="can('maxchars')" class="sp_form">
                                    <label>Charaktere</label>
                                    <select v-model="form.maxChars"><option v-for="n in 10" :key="n" :value="n" :disabled="detail && n < detail.characterCount">{{ n }}</option></select>
                                    <button class="support_emergency_btn_green" @click="act('maxchars', { count: form.maxChars })">Erlaubte Anzahl speichern</button>
                                </div>
                                <div v-if="can('tban')" class="sp_form">
                                    <label>Zeitbann</label>
                                    <select v-model="form.tbanHours"><option v-for="o in tbanPresets" :key="o[0]" :value="o[0]">{{ o[1] }}</option></select>
                                    <input v-model="form.tbanReason" class="sp_wide" placeholder="Grund (Pflicht)">
                                    <button class="support_emergency_btn_red" @click="act('tban', { hours: form.tbanHours, reason: form.tbanReason })">Zeitbann</button>
                                </div>
                                <div v-if="can('warn')" class="sp_form">
                                    <label>Verwarnen</label>
                                    <input v-model="form.warnReason" class="sp_wide" placeholder="Grund">
                                    <button class="support_emergency_btn_yellow" @click="act('warn', { reason: form.warnReason })">Verwarnen</button>
                                </div>
                            </div>

                            <div v-if="detail && detail.ac" class="sp_ac">
                                <div class="sp_list_title">Anti-Cheat-Akte</div>
                                <div class="sp_facts">
                                    <div><span>Verstöße</span><b>{{ detail.ac.offences }}</b></div>
                                    <div><span>Bewährung</span><b>{{ detail.ac.probation ? 'bis ' + detail.ac.probation : 'keine' }}</b></div>
                                    <div v-if="detail.ac.lastRefund > 0"><span>Rückbuchung</span><b>{{ $money ? $money(detail.ac.lastRefund) : detail.ac.lastRefund + ' $' }}</b></div>
                                    <div v-if="detail.ac.note" class="ac_note"><span>Vermerk</span>{{ detail.ac.note }}</div>
                                </div>
                                <div class="sp_list">
                                    <div v-if="!detail.ac.detections.length" class="sp_empty">Keine Erkennungen gespeichert.</div>
                                    <div v-for="(d, k) in detail.ac.detections" :key="k" class="sp_entry" :class="{ ac_confirmed: d.confirmed }">{{ d.time }} · {{ d.label }} ({{ d.severity }}): {{ d.details }}</div>
                                </div>
                                <div class="sp_form">
                                    <input v-if="can('acnote')" v-model="form.acNote" class="sp_wide" placeholder="Vermerk/Einspruch („-“ löscht)" maxlength="500">
                                    <button v-if="can('acnote')" class="support_emergency_btn_blue" @click="act('acnote', { note: form.acNote }); form.acNote = ''">Vermerk</button>
                                    <button v-if="can('acrelease')" class="support_emergency_btn_yellow" @click="confirmAc('acrelease')">{{ acConfirm == 'acrelease' ? 'Wirklich aufheben?' : 'Strafe aufheben' }}</button>
                                    <button v-if="can('acpardon')" class="support_emergency_btn_red" @click="confirmAc('acpardon')">{{ acConfirm == 'acpardon' ? 'Wirklich zurücksetzen?' : 'Akte zurücksetzen' }}</button>
                                </div>
                            </div>

                            <div v-if="detail" class="sp_lists">
                                <div class="sp_list">
                                    <div class="sp_list_title">Verwarnungen ({{ detail.warns.filter(w => !w.revoked).length }} aktiv)</div>
                                    <div v-if="!detail.warns.length" class="sp_empty">keine</div>
                                    <div v-for="w in detail.warns" :key="w.id" class="sp_entry" :class="{ sp_revoked: w.revoked }">#{{ w.id }} · {{ w.created }} · {{ w.admin }}: {{ w.reason }}</div>
                                </div>
                                <div class="sp_list">
                                    <div class="sp_list_title">Letzte Admin-Aktionen</div>
                                    <div v-if="!detail.adminLog.length" class="sp_empty">keine</div>
                                    <div v-for="(l, k) in detail.adminLog" :key="k" class="sp_entry">{{ l.time }} · {{ l.type }}: {{ l.text }}</div>
                                </div>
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
                detail: null,
                form: { x: '', y: '', z: '', minutes: '', jailReason: '', count: '', cpReason: '', kind: 'hand', amount: '', moneyReason: '', warnReason: '', acNote: '', tbanHours: 24, tbanReason: '', maxChars: 1 },
                // Zeitbann-Dauern (Stunden, Server prüft 1–8760)
                tbanPresets: [[1, '1 Stunde'], [6, '6 Stunden'], [12, '12 Stunden'], [24, '1 Tag'], [48, '2 Tage'], [72, '3 Tage'], [168, '1 Woche'], [336, '2 Wochen'], [720, '30 Tage'], [2160, '90 Tage'], [8760, '1 Jahr']],
                acSettings: { canEdit: false, settings: [] },
                acEdit: {},
                acConfirm: '',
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
                if(window == "acSettings"){
                    this.acSettings = JSON.parse(val);
                    this.acEdit = {};
                }
                if(window == "playerDetail"){
                    const d = JSON.parse(val);
                    if (this.selectedPlayer && this.selectedPlayer.accName === d.account) { this.detail = d; this.form.maxChars = d.maxCharacters || 1 }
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
                this.detail = null;
                this.showAdminPanelModal = true;
                mp.trigger("laptop_support_player_open", player.accName);
            },
            closeAdminPanel: function () {
                this.showAdminPanelModal = false;
                this.selectedPlayer = null;
                this.detail = null;
            },
            /** Aktion im Fenster erlaubt? (Server prüft erneut) */
            can: function (action) {
                return !!(this.detail && this.detail.actions[action]);
            },
            /** zweiter Klick innerhalb von 4 s bestätigt (NUI hat keine Browser-Dialoge) */
            confirmAc: function (action) {
                if (this.acConfirm === action) {
                    this.acConfirm = '';
                    this.act(action, {});
                    return;
                }
                this.acConfirm = action;
                setTimeout(() => { if (this.acConfirm === action) this.acConfirm = '' }, 4000);
            },
            saveAcSetting: function (st) {
                const raw = String(this.acEdit[st.key] == null ? '' : this.acEdit[st.key]).replace(',', '.').trim();
                const value = Number(raw);
                if (raw === '' || !Number.isFinite(value)) return;
                mp.trigger("laptop_support_ac_set", st.key, value);
            },
            act: function (action, params) {
                if (!this.selectedPlayer) return;
                mp.trigger("laptop_support_player_action", this.selectedPlayer.accName, action, JSON.stringify(params || {}));
            },
            confirmRecreate: function () {
                if (!this.selectedPlayer) return;
                this.act('recreate', {});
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
<style scoped src="../../../style/theme/gen/laptop_support.css"></style>
<style scoped>
    .sp_detail { margin-bottom: 12px; }
    .sp_facts { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 18px; font-size: 13px; }
    .sp_facts span { display: inline-block; min-width: 78px; opacity: 0.6; }
    .sp_bad { color: #ff6b6b; margin-right: 6px; }
    .sp_ok { color: #6bd68a; margin-right: 6px; }
    .sp_loading, .sp_empty { opacity: 0.6; font-size: 13px; padding: 6px 0; }
    .sp_ac { margin-top: 12px; padding: 8px; border: 1px solid rgba(255,255,255,0.08); border-radius: 6px; }
    .sp_ac .sp_form { margin-top: 6px; flex-wrap: wrap; }
    .ac_note { grid-column: 1 / -1; }
    .ac_confirmed { color: #ff8a80; }
    .ac_row { padding: 4px 0; border-bottom: 1px solid rgba(255,255,255,0.05); }
    .ac_label { flex: 1; }
    .ac_label small { display: block; opacity: 0.5; }
    .sp_forms { margin-top: 12px; display: flex; flex-direction: column; gap: 6px; }
    .sp_form { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .sp_form label { min-width: 150px; font-size: 13px; opacity: 0.8; }
    .sp_form button { flex: 0 0 auto; white-space: nowrap; }
    /* Adminpanel: breit genug für alle Eingaben und Knöpfe einer Zeile (Ingame: „Nehmen“ war abgeschnitten) */
    .support_modal_content.support_modal_wide { width: 110vh; max-width: 94%; max-height: 94%; }
    .support_modal_wide .support_modal_body { flex: 1; min-height: 0; overflow-y: auto; }
    .sp_form input, .sp_form select { width: 90px; background: rgba(255,255,255,0.07); border: 1px solid rgba(255,255,255,0.12); color: inherit; border-radius: 4px; padding: 4px 6px; }
    .sp_form select option { background: #1b1e25; }
    .sp_form .sp_wide { flex: 1; width: auto; }
    .sp_lists { margin-top: 12px; display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .sp_list { max-height: 160px; overflow: auto; font-size: 12px; }
    .sp_list_title { font-weight: 600; margin-bottom: 4px; }
    .sp_entry { padding: 2px 0; border-bottom: 1px solid rgba(255,255,255,0.05); }
    .sp_revoked { opacity: 0.45; text-decoration: line-through; }
</style>
<style scoped src="../../../style/scrollbar_laptop.css"></style>