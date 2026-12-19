<template>
    <div class="fluid-container">
        <!----------------------------------- Support Navigation Anfang ------------------------------------>
        <div class="support_comp_bg">
            <div id="app">
                <div class="support_comp_content_home">
                    <div class="support_comp_top_bar">
                        <div class="support_comp_title"><img class="support_comp_logo"
                                v-bind:src="path('support.svg')"> IslandV</div>
                    </div>
                    <div class="support_comp_sub_bar">
                        <button v-on:click="makeActive('supportticketsActive')" class="support_comp_nav_item flex-fill">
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
                        <button v-on:click="openLocalTab('supportmoneyflowActive')" class="support_comp_nav_item flex-fill">
                            <i class="fas fa-coins support_comp_nav_item_i"></i> Geldfluss
                        </button>
                        <button v-on:click="openLocalTab('supportitemflowActive')" class="support_comp_nav_item flex-fill">
                            <i class="fas fa-boxes support_comp_nav_item_i"></i> Itemfluss
                        </button>
                        <button v-on:click="openLocalTab('supportlifeinvaderActive')" class="support_comp_nav_item flex-fill">
                            <i class="fas fa-bullhorn support_comp_nav_item_i"></i> Lifeinvader
                        </button>
                    </div>

                    <!----------------------------------- Support Navigation Ende ------------------------------------>

                    <!----------------------------------- Support Dashboard Anfang ----------------------------------->
                    <!-- Ticketsystem 12.12.2026: gespeicherte Tickets mit Status, Zuweisung, Verlauf und internen Notizen.
                         Ersetzt die reine Live-Liste; Annehmen/Chat/Teleport/Beenden stecken in der Ticketansicht
                         (Übernehmen, Chat, Teleport, Status „erledigt“). -->
                    <div id="home" class="tk_tab" v-show="isActiveTab('supportticketsActive')">

                        <div class="support_comp_db_tile_titlebar">Tickets</div>

                        <div class="tk_toolbar">
                            <select v-model="ticketFilter" class="tk_select" @change="loadTickets">
                                <option value="active">Offen + in Bearbeitung</option>
                                <option value="open">Offen</option>
                                <option value="in_progress">In Bearbeitung</option>
                                <option value="done">Erledigt</option>
                                <option value="all">Alle</option>
                            </select>
                            <input v-model="ticketSearch" class="support_search_input tk_search" maxlength="60"
                                placeholder="Suche: Nr., Name, Account, Text, Bearbeiter" @keyup.enter="loadTickets">
                            <label class="tk_check"><input v-model="onlyMine" type="checkbox"> nur meine</label>
                            <label class="tk_check"><input v-model="onlyFree" type="checkbox"> nur frei</label>
                            <button class="support_emergency_btn_blue tk_btn" title="Aktualisieren" @click="loadTickets"><i class="fas fa-sync-alt"></i></button>
                        </div>

                        <!-- 12.12.2026: Live-Anfragen ohne gespeichertes Ticket (Datenbank bei /support nicht erreichbar) –
                             Bedienung wie die frühere Live-Liste; der Server prüft jede Aktion (eigenes/freies/Override) -->
                        <div v-if="liveCalls.length" class="tk_live">
                            <div class="tk_live_title">Live-Anfragen (ohne Ticket)</div>
                            <div v-for="l in liveCalls" :key="l.id" class="tk_live_row">
                                <div class="tk_live_text"><b>{{ l.charName }}</b> · {{ l.reason }}</div>
                                <button class="support_emergency_btn_green tk_btn" @click="liveAction('acceptTicket', l.id)">Übernehmen</button>
                                <button class="support_emergency_btn_yellow tk_btn" @click="liveAction('chat', l.id)">Chat</button>
                                <button class="support_emergency_btn_blue tk_btn" title="nur im Admindienst" @click="liveAction('teleport', l.id)">Teleport</button>
                                <button class="support_emergency_btn_red tk_btn" @click="liveAction('removeTicket', l.id)">Entfernen</button>
                            </div>
                        </div>

                        <!-- 13.12.2026: laufender Support-Chat (server/laptop/support-chat.ts). Ticket-Chats laufen im
                             Ticketverlauf (Push bei jeder Chatzeile); Chats ohne Ticket zeigen hier ihren Verlauf. -->
                        <div v-if="liveChat" class="tk_chat">
                            <div class="tk_live_row">
                                <div class="tk_live_text tk_live_title">
                                    Support-Chat mit {{ liveChat.partnerName }} ({{ liveChat.partnerAccount }})<template v-if="liveChat.ticketId"> · Ticket #{{ liveChat.ticketId }}</template>
                                </div>
                                <button v-if="liveChat.ticketId && openTicketId !== liveChat.ticketId" class="support_emergency_btn_blue tk_btn" @click="openTicket(liveChat.ticketId)">Ticket öffnen</button>
                                <button class="support_emergency_btn_red tk_btn" @click="endLiveChat">Chat beenden</button>
                            </div>
                            <div v-if="liveChat.ticketId" class="tk_chat_hint">Chatzeilen beider Seiten stehen im Ticketverlauf – antworten per normalem Chat oder „An Spieler senden“.</div>
                            <template v-else>
                                <div ref="liveChatLines" class="tk_chat_lines">
                                    <div v-if="!liveChat.lines.length" class="tk_chat_hint">Noch keine Nachrichten (ohne Ticket – wird nicht gespeichert).</div>
                                    <div v-for="(l, k) in liveChat.lines" :key="k" :class="{ tk_chat_team: l.team }">{{ l.time }} · <b>{{ l.from }}</b>: {{ l.text }}</div>
                                </div>
                                <div class="tk_live_row">
                                    <input v-model="liveChatText" class="support_search_input tk_chat_input" maxlength="500" placeholder="Antwort im Support-Chat …" @keyup.enter="sendLiveChat">
                                    <button class="support_emergency_btn_green tk_btn" @click="sendLiveChat">Senden</button>
                                </div>
                            </template>
                        </div>

                        <div class="tk_split" :class="{ tk_split_short: liveCalls.length }" :style="{ height: ticketSplitHeight + 'vh' }">
                            <div class="tk_list">
                                <div v-if="!visibleTickets.length" class="sp_empty tk_pad">Keine Tickets für diesen Filter.</div>
                                <div v-for="t in visibleTickets" :key="t.id" class="tk_item"
                                    :class="{ tk_sel: openTicketId === t.id }" @click="openTicket(t.id)">
                                    <div class="tk_item_head">
                                        <b>#{{ t.id }}</b> {{ t.characterName }}
                                        <i v-if="t.online" class="fas fa-circle tk_online" title="online"></i>
                                        <span class="tk_badge" :class="'tk_badge_' + t.status">{{ t.statusLabel }}</span>
                                    </div>
                                    <div class="tk_item_text">{{ t.text }}</div>
                                    <div class="tk_item_meta">{{ t.assigneeName ? 'Bearbeiter: ' + t.assigneeName : 'nicht zugewiesen' }} · {{ t.updatedAt }}</div>
                                </div>
                            </div>

                            <div class="tk_detail">
                                <div v-if="!ticketDetail" class="sp_empty tk_pad">Ticket links auswählen.</div>
                                <template v-else>
                                    <div class="tk_detail_head">
                                        <div class="tk_detail_title">
                                            #{{ ticketDetail.ticket.id }} · {{ ticketDetail.ticket.characterName }} ({{ ticketDetail.ticket.accountName }})
                                            <span class="tk_badge" :class="'tk_badge_' + ticketDetail.ticket.status">{{ ticketDetail.ticket.statusLabel }}</span>
                                        </div>
                                        <div class="tk_detail_meta">
                                            Erstellt {{ ticketDetail.ticket.createdAt }} ·
                                            {{ ticketDetail.ticket.assigneeName ? 'Bearbeiter: ' + ticketDetail.ticket.assigneeName : 'nicht zugewiesen' }} ·
                                            <span :class="ticketDetail.online ? 'sp_ok' : 'sp_bad'">{{ ticketDetail.online ? 'online' : 'offline' }}</span>
                                        </div>
                                        <div v-if="ticketDetail.ticket.nearby" class="tk_detail_meta">In der Nähe: {{ ticketDetail.ticket.nearby }}</div>
                                        <!-- OPS 13.12.2026: Spielerzustand bei der letzten /support-Anfrage (Server ops/support-context.ts) -->
                                        <details v-if="ticketDetail.context" class="tk_detail_meta">
                                            <summary>Kontext bei der Anfrage ({{ ticketDetail.context.at }})</summary>
                                            <div>Ort: {{ ticketDetail.context.position.x }} / {{ ticketDetail.context.position.y }} / {{ ticketDetail.context.position.z }} · Dim {{ ticketDetail.context.dimension }}<template v-if="ticketDetail.context.location"> · {{ [ticketDetail.context.location.zone, ticketDetail.context.location.street].filter(Boolean).join(', ') }} (laut Client)</template></div>
                                            <div>Zustand: Gesundheit {{ ticketDetail.context.health }} · Weste {{ ticketDetail.context.armor }}<b v-if="ticketDetail.context.dead" class="sp_bad"> · tot</b> · Bar {{ $money(ticketDetail.context.moneyHand) }} $ · Bank {{ $money(ticketDetail.context.moneyBank) }} $</div>
                                            <div>Fahrzeug: <template v-if="ticketDetail.context.vehicle">{{ ticketDetail.context.vehicle.name }} ({{ ticketDetail.context.vehicle.plate || 'ohne Kennzeichen' }}<template v-if="ticketDetail.context.vehicle.id">, #{{ ticketDetail.context.vehicle.id }}</template>) · {{ ticketDetail.context.vehicle.driver ? 'Fahrer' : 'Mitfahrer' }}</template><template v-else>keins</template></div>
                                            <div>Letzter Tod: <template v-if="ticketDetail.context.lastDeath">{{ ticketDetail.context.lastDeath.at }} · {{ ticketDetail.context.lastDeath.cause }}{{ ticketDetail.context.lastDeath.killer ? ' durch ' + ticketDetail.context.lastDeath.killer : '' }}</template><template v-else>keiner seit Serverstart</template></div>
                                            <div>Spieler in der Nähe: <template v-if="ticketDetail.context.nearby.length">{{ ticketDetail.context.nearby.map(n => n.name + ' (' + n.account + ', ' + n.distance + ' m)').join(', ') }}</template><template v-else>niemand</template></div>
                                            <div>Letzte Fehler: <template v-if="!ticketDetail.context.errors.length">keine</template></div>
                                            <div v-for="(e, k) in ticketDetail.context.errors" :key="'ctxerr' + k" class="sp_entry">{{ e.at }} · {{ e.source }}{{ e.window ? ' (' + e.window + ')' : '' }} · {{ e.count }}× · {{ e.message }}</div>
                                        </details>
                                    </div>

                                    <div class="tk_actions">
                                        <button v-if="canClaim" class="support_emergency_btn_green tk_btn" @click="ticketAction('claim')">Übernehmen</button>
                                        <button v-if="canRelease" class="support_emergency_btn_yellow tk_btn" @click="ticketAction('release')">Abgeben</button>
                                        <template v-if="canEditTicket">
                                            <button v-if="ticketDetail.ticket.status !== 'open'" class="support_emergency_btn_blue tk_btn" @click="ticketAction('status', 'open')">{{ ticketDetail.ticket.status === 'done' ? 'Wieder öffnen' : 'Auf offen' }}</button>
                                            <button v-if="ticketDetail.ticket.status !== 'in_progress'" class="support_emergency_btn_blue tk_btn" @click="ticketAction('status', 'in_progress')">In Bearbeitung</button>
                                            <button v-if="ticketDetail.ticket.status !== 'done'" class="support_emergency_btn_red tk_btn" @click="ticketAction('status', 'done')">Erledigt</button>
                                        </template>
                                        <button class="support_emergency_btn_blue tk_btn" title="nur im Admindienst" @click="ticketAction('teleport')">Teleport</button>
                                        <button v-if="ticketDetail.online" class="support_emergency_btn_yellow tk_btn" @click="ticketAction('chat')">Chat</button>
                                    </div>

                                    <div ref="ticketMessages" class="tk_messages">
                                        <div v-for="m in ticketDetail.messages" :key="m.id" class="tk_msg" :class="'tk_msg_' + m.kind">
                                            <div class="tk_msg_head">{{ kindLabel(m.kind) }} · {{ m.authorName }} · {{ m.createdAt }}</div>
                                            <div class="tk_msg_text">{{ m.text }}</div>
                                        </div>
                                    </div>

                                    <div class="tk_reply">
                                        <textarea v-model="replyText" class="tk_textarea" maxlength="500"
                                            :placeholder="ticketDetail.ticket.status === 'done' ? 'Ticket erledigt – zum Antworten wieder öffnen' : 'Antwort an den Spieler oder interne Notiz …'"></textarea>
                                        <div class="tk_reply_btns">
                                            <span class="tk_count">{{ replyText.length }}/500</span>
                                            <button v-if="ticketDetail.canNotes" class="support_emergency_btn_yellow tk_btn" @click="sendReply('note')">Interne Notiz</button>
                                            <button class="support_emergency_btn_green tk_btn" :disabled="ticketDetail.ticket.status === 'done'" @click="sendReply('reply')">An Spieler senden</button>
                                        </div>
                                    </div>
                                </template>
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

                    <!-- 13.12.2026 Geldfluss: Zu-/Abgänge je Spieler (1/24/72 h) und serverweite Top 10 (Recht support.moneyflow, Admin-Log beim Abruf) -->
                    <div id="moneyflow" class="tk_tab" v-show="isActiveTab('supportmoneyflowActive')">
                        <div class="support_comp_db_tile_titlebar">Geldfluss</div>
                        <div class="tk_toolbar">
                            <input v-model="mf.query" class="support_search_input tk_search" maxlength="64" placeholder="Name, Accountname oder Charakter-ID" @keyup.enter="mfSearch()">
                            <button class="support_emergency_btn_green tk_btn" @click="mfSearch()">Suchen</button>
                            <select v-model.number="mf.hours" class="tk_select" @change="mfReload()">
                                <option v-for="h in mfHours" :key="h" :value="h">letzte {{ h }} h</option>
                            </select>
                            <button class="support_emergency_btn_blue tk_btn" @click="mfLoadTop()">Top 10 Zuwächse</button>
                        </div>
                        <div class="tk_split">
                            <div class="tk_list">
                                <div v-if="!mf.hits.length" class="sp_empty tk_pad">Spieler suchen (auch offline).</div>
                                <div v-for="h in mf.hits" :key="h.id" class="tk_item" :class="{ tk_sel: mf.view === 'player' && mf.result && mf.result.character.id === h.id }" @click="mfLoad(h.id)">
                                    <div class="tk_item_head"><b>{{ h.name }}</b></div>
                                    <div class="tk_item_meta">{{ h.account }} · Charakter #{{ h.id }}</div>
                                </div>
                            </div>
                            <div class="tk_detail">
                                <div v-if="mf.loading" class="sp_empty tk_pad">Lade …</div>
                                <div v-else-if="mf.view === 'top' && mf.top" class="tk_messages">
                                    <div class="tk_detail_title">Top {{ mf.top.top.length }} Netto-Zuwächse · letzte {{ mf.top.hours }} h</div>
                                    <div v-if="!mf.top.top.length" class="sp_empty">Keine Buchungen im Zeitraum.</div>
                                    <table v-else class="mf_table">
                                        <tr><th>#</th><th>Spieler</th><th>Account</th><th class="mf_num">Netto</th><th class="mf_num">Eingänge</th><th class="mf_num">Buchungen</th></tr>
                                        <tr v-for="(t, i) in mf.top.top" :key="t.characterId" class="mf_click" @click="mfLoad(t.characterId)">
                                            <td>{{ i + 1 }}</td><td>{{ t.name }} (#{{ t.characterId }})</td><td>{{ t.account }}</td>
                                            <td class="mf_num" :class="t.net >= 0 ? 'mf_in' : 'mf_out'">{{ $money(t.net) }} $</td><td class="mf_num">{{ $money(t.gross) }} $</td><td class="mf_num">{{ t.count }}</td>
                                        </tr>
                                    </table>
                                </div>
                                <div v-else-if="mf.view === 'player' && mf.result" class="tk_messages">
                                    <div class="tk_detail_title">{{ mf.result.character.name }} ({{ mf.result.character.account }}, #{{ mf.result.character.id }}) · letzte {{ mf.result.hours }} h</div>
                                    <div class="tk_detail_meta">
                                        Eingänge <b class="mf_in">{{ $money(mf.result.totals.in) }} $</b> ·
                                        Ausgänge <b class="mf_out">{{ $money(mf.result.totals.out) }} $</b> ·
                                        Netto <b :class="mf.result.totals.net >= 0 ? 'mf_in' : 'mf_out'">{{ $money(mf.result.totals.net) }} $</b> ·
                                        {{ mf.result.totals.count }} Buchungen (Bar/Bank)
                                    </div>
                                    <div v-for="sec in mfSections" :key="sec.key" class="mf_section">
                                        <div class="mf_section_title">{{ sec.title }}</div>
                                        <div v-if="!mf.result[sec.key].length" class="sp_empty">Keine Buchungen.</div>
                                        <table v-else class="mf_table">
                                            <tr><th>Grund / Quelle</th><th>{{ sec.source }}</th><th class="mf_num">Anzahl</th><th class="mf_num">Summe</th><th>Zuletzt</th></tr>
                                            <tr v-for="(g, i) in mf.result[sec.key]" :key="i">
                                                <td class="mf_reason">{{ g.reason }}</td><td>{{ g.source }}</td><td class="mf_num">{{ g.count }}</td>
                                                <td class="mf_num" :class="g.total >= 0 ? 'mf_in' : 'mf_out'">{{ $money(g.total) }} $</td><td>{{ g.last }}</td>
                                            </tr>
                                        </table>
                                    </div>
                                </div>
                                <div v-else class="sp_empty tk_pad">Spieler wählen oder „Top 10 Zuwächse“ laden. Jeder Abruf wird im Admin-Log vermerkt.</div>
                            </div>
                        </div>
                    </div>

                    <!-- OPS2 14.12.2026 Itemfluss: Herkunft von Items je Spieler aus den Item-Logs (Weitergaben, Verschiebungen, Entfernen, Benutzen),
                         optional ein Item; serverweit größte Item-Zuwächse (Dupe-Frühwarnung). Recht support.itemflow, Admin-Log beim Abruf. -->
                    <div id="itemflow" class="tk_tab" v-show="isActiveTab('supportitemflowActive')">
                        <div class="support_comp_db_tile_titlebar">Itemfluss</div>
                        <div class="tk_toolbar">
                            <input v-model="itf.query" class="support_search_input tk_search" maxlength="64" placeholder="Name, Accountname oder Charakter-ID" @keyup.enter="itfSearch()">
                            <button class="support_emergency_btn_green tk_btn" @click="itfSearch()">Suchen</button>
                            <input v-model="itf.itemId" class="support_search_input tk_btn" maxlength="9" placeholder="Item-ID (leer = alle)" @keyup.enter="itfReload()">
                            <select v-model.number="itf.hours" class="tk_select" @change="itfReload()">
                                <option v-for="h in itfHours" :key="h" :value="h">letzte {{ h }} h</option>
                            </select>
                            <button class="support_emergency_btn_blue tk_btn" @click="itfLoadTop()">Größte Zuwächse</button>
                        </div>
                        <div class="tk_split">
                            <div class="tk_list">
                                <div v-if="!itf.hits.length" class="sp_empty tk_pad">Spieler suchen (auch offline).</div>
                                <div v-for="h in itf.hits" :key="h.id" class="tk_item" :class="{ tk_sel: itf.view === 'player' && itf.result && itf.result.character.id === h.id }" @click="itfLoad(h.id)">
                                    <div class="tk_item_head"><b>{{ h.name }}</b></div>
                                    <div class="tk_item_meta">{{ h.account }} · Charakter #{{ h.id }}</div>
                                </div>
                            </div>
                            <div class="tk_detail">
                                <div v-if="itf.loading" class="sp_empty tk_pad">Lade …</div>
                                <div v-else-if="itf.view === 'top' && itf.top" class="tk_messages">
                                    <div class="tk_detail_title">Größte Item-Zuwächse · letzte {{ itf.top.hours }} h</div>
                                    <div class="tk_detail_meta">auffällig ab {{ itf.top.amountThreshold }} Stück je Item bzw. {{ itf.top.movesThreshold }} Verschiebungen (/settings, Kategorie Betrieb)</div>
                                    <div class="mf_section">
                                        <div class="mf_section_title">Zuwächse je Charakter und Item</div>
                                        <div v-if="!itf.top.gains.length" class="sp_empty">Keine Auffälligkeiten.</div>
                                        <table v-else class="mf_table">
                                            <tr><th>Spieler</th><th>Item</th><th>Weg</th><th class="mf_num">Vorgänge</th><th class="mf_num">Stück</th></tr>
                                            <tr v-for="(g, i) in itf.top.gains" :key="'g' + i" :class="{ mf_click: g.characterId }" @click="g.characterId && itfLoad(g.characterId)">
                                                <td>{{ g.name }}<span v-if="g.characterId"> (#{{ g.characterId }})</span></td><td>{{ g.item }} ({{ g.itemId }})</td><td>{{ g.via }}</td>
                                                <td class="mf_num">{{ g.count }}</td><td class="mf_num mf_in">+{{ g.amount }}</td>
                                            </tr>
                                        </table>
                                    </div>
                                    <div class="mf_section">
                                        <div class="mf_section_title">Viele Verschiebungen</div>
                                        <div v-if="!itf.top.moves.length" class="sp_empty">Keine Auffälligkeiten.</div>
                                        <table v-else class="mf_table">
                                            <tr><th>Spieler</th><th class="mf_num">Verschiebungen</th><th class="mf_num">Stück</th></tr>
                                            <tr v-for="m in itf.top.moves" :key="'m' + m.characterId" class="mf_click" @click="itfLoad(m.characterId)">
                                                <td>{{ m.name }} (#{{ m.characterId }})</td><td class="mf_num">{{ m.moves }}</td><td class="mf_num">{{ m.amount }}</td>
                                            </tr>
                                        </table>
                                    </div>
                                </div>
                                <div v-else-if="itf.view === 'player' && itf.result" class="tk_messages">
                                    <div class="tk_detail_title">{{ itf.result.character.name }} ({{ itf.result.character.account }}, #{{ itf.result.character.id }}) · letzte {{ itf.result.hours }} h<span v-if="itf.result.item"> · {{ itf.result.item }} ({{ itf.result.itemId }})</span></div>
                                    <div class="tk_detail_meta">Aus den Item-Logs. Käufe, Herstellung, Farming und Admin-Vergaben werden nicht protokolliert und fehlen hier.</div>
                                    <div v-for="sec in itfSections" :key="sec.key" class="mf_section">
                                        <div class="mf_section_title">{{ sec.title }}</div>
                                        <div v-if="!itf.result[sec.key].length" class="sp_empty">Keine Einträge.</div>
                                        <table v-else class="mf_table">
                                            <tr><th>Item</th><th>{{ sec.via }}</th><th class="mf_num">Vorgänge</th><th class="mf_num">Stück</th><th>Zuletzt</th></tr>
                                            <tr v-for="(e, i) in itf.result[sec.key]" :key="i">
                                                <td>{{ e.item }} ({{ e.itemId }})</td><td class="mf_reason">{{ e.via }}</td><td class="mf_num">{{ e.count }}</td>
                                                <td class="mf_num" :class="sec.sign > 0 ? 'mf_in' : sec.sign < 0 ? 'mf_out' : ''">{{ e.amount }}</td><td>{{ e.last }}</td>
                                            </tr>
                                        </table>
                                    </div>
                                </div>
                                <div v-else class="sp_empty tk_pad">Spieler wählen oder „Größte Zuwächse“ laden. Jeder Abruf wird im Admin-Log vermerkt.</div>
                            </div>
                        </div>
                    </div>

                    <!-- 13.12.2026 Lifeinvader-Moderation: gemeldete/ausgeblendete Anzeigen, Aktionen mit Grund (Recht welt.lifeinvaderModerate, Admin-Log) -->
                    <div id="lifeinvader" class="tk_tab" v-show="isActiveTab('supportlifeinvaderActive')">
                        <div class="support_comp_db_tile_titlebar">Lifeinvader- und Weazel-News-Moderation</div>
                        <div class="tk_toolbar">
                            <select v-model="li.filter" class="tk_select" @change="liLoad()">
                                <option value="reported">Gemeldete Anzeigen</option>
                                <option value="hidden">Ausgeblendete Anzeigen</option>
                                <!-- 13.12.2026 Weazel News (Recht welt.weazelModerate): veröffentlichte Artikel/laufende Werbung, ausgeblendete -->
                                <option value="weazel">Weazel News: veröffentlicht</option>
                                <option value="weazelHidden">Weazel News: ausgeblendet</option>
                            </select>
                            <button class="support_emergency_btn_blue tk_btn" @click="liLoad()">Aktualisieren</button>
                            <span class="tk_count">{{ li.ads.length }} Anzeigen</span>
                        </div>
                        <div class="support_comp_content_max_support li_list">
                            <div v-if="li.loaded && !li.ads.length" class="sp_empty tk_pad">{{ liEmptyText() }}</div>
                            <div v-for="ad in li.ads" :key="liKey(ad)" class="tk_item li_ad">
                                <div class="tk_item_head">
                                    <b>#{{ ad.id }} · {{ ad.categoryLabel }}</b>
                                    <span class="tk_item_meta">{{ ad.author }} ({{ ad.account }}) · Tel {{ ad.phone }} · {{ ad.createdAt }}</span>
                                    <span class="tk_badge" :class="ad.status === 'active' && !ad.expired ? 'tk_badge_in_progress' : 'tk_badge_open'">{{ liStatus(ad) }}</span>
                                </div>
                                <div v-if="ad.title" class="tk_item_text"><b>{{ ad.title }}</b></div>
                                <div class="tk_item_text li_text">{{ ad.text }}</div>
                                <div v-if="ad.moderationReason" class="tk_item_meta">Moderation: {{ ad.moderationReason }}</div>
                                <div v-for="r in ad.reports" :key="r.id" class="tk_item_meta li_report" :class="{ li_report_done: r.status !== 'open' }">
                                    {{ r.createdAt }} · {{ r.reporter }}: {{ r.reason }}<template v-if="r.status !== 'open'"> ({{ r.status === 'resolved' ? 'erledigt' : 'verworfen' }})</template>
                                </div>
                                <div class="sp_form li_form">
                                    <input v-model="li.reasons[liKey(ad)]" class="sp_wide" maxlength="255" placeholder="Grund (Pflicht)">
                                    <button v-if="ad.status === 'active'" class="support_emergency_btn_yellow tk_btn" @click="liAction(ad, 'hide')">Ausblenden</button>
                                    <button v-if="ad.status !== 'deleted'" class="support_emergency_btn_red tk_btn" @click="liAction(ad, 'delete')">Löschen</button>
                                    <button v-if="ad.openReports > 0" class="support_emergency_btn_blue tk_btn" @click="liAction(ad, 'dismiss')">Meldungen verwerfen</button>
                                    <button v-if="ad.status === 'hidden' && !ad.expired" class="support_emergency_btn_green tk_btn" @click="liAction(ad, 'restore')">Einblenden</button>
                                </div>
                            </div>
                        </div>
                    </div>

                </div>

                <!-- Adminpanel (ADMPANEL 19.12.2026: Aufbau und Aussehen wie das Fenster „Dienstzeiten“, kompakte Knöpfe) -->
                <div v-if="showAdminPanelModal" class="support_modal" @click.self="closeAdminPanel">
                    <div class="ap_window ap_window_wide">
                        <div class="ap_head">
                            <span class="ap_title">Adminpanel – {{ selectedPlayer ? selectedPlayer.charName : '' }}</span>
                            <button type="button" class="ap_close" title="Schließen" @click="closeAdminPanel"><i class="fas fa-times"></i></button>
                        </div>
                        <div class="ap_bar">
                            <span v-if="detail">{{ detail.account }} (#{{ detail.accountId }}) · Charakter #{{ detail.characterId }} · Level {{ detail.level }}<template v-if="detail.teamRank"> · Team-Rang {{ detail.teamRank }}</template></span>
                            <span v-else>Lade Spielerdaten …</span>
                            <button type="button" class="ap_btn" title="Aktualisieren" @click="reloadDetail"><i class="fas fa-sync-alt"></i></button>
                        </div>

                        <div v-if="detail" class="ap_content">
                            <div class="ap_tiles">
                                <div class="ap_tile"><div class="ap_tile_label">Bargeld</div><div class="ap_tile_value">{{ $money(detail.moneyHand) }} $</div></div>
                                <div class="ap_tile"><div class="ap_tile_label">Bank</div><div class="ap_tile_value">{{ $money(detail.moneyBank) }} $</div></div>
                                <div class="ap_tile"><div class="ap_tile_label">{{ detail.fractionName || 'Fraktion' }}</div><div class="ap_tile_value" :title="detail.fracRankName">{{ detail.fractionId ? 'Rang ' + detail.fracRank : 'keine' }}</div></div>
                                <div class="ap_tile"><div class="ap_tile_label">Gesundheit / Weste</div><div class="ap_tile_value">{{ detail.health }} / {{ detail.armor }}</div></div>
                                <div class="ap_tile" :class="{ ap_tile_bad: statusList.length }"><div class="ap_tile_label">Status</div><div class="ap_tile_value" :title="statusList.join(', ')">{{ statusList.join(', ') || 'normal' }}</div></div>
                            </div>
                            <div class="ap_hint">
                                Ort {{ detail.position.x }} / {{ detail.position.y }} / {{ detail.position.z }} · Dimension {{ detail.dimension }} ·
                                Charaktere {{ detail.characterCount }} von {{ detail.maxCharacters }}<template v-if="detail.frakSperre"> · Fraktionssperre bis {{ new Date(detail.frakSperre).toLocaleString('de-DE') }}</template><template v-if="detail.aduty"> · im Admindienst</template>
                            </div>

                            <div class="ap_subtitle">Schnellaktionen</div>
                            <div class="ap_actions">
                                <button v-if="can('goto')" type="button" class="ap_btn" title="nur im Admindienst" @click="handleTeleportPlayer"><i class="fas fa-location-arrow"></i> Zu Spieler</button>
                                <button v-if="can('gethere')" type="button" class="ap_btn" title="nur im Admindienst" @click="handleTeleportPlayerToMe"><i class="fas fa-user-plus"></i> Zu mir</button>
                                <button type="button" class="ap_btn" @click="handleToggleChat"><i class="fas fa-comments"></i> Chat</button>
                                <button type="button" class="ap_btn" @click="openMoneyflow"><i class="fas fa-coins"></i> Geldfluss</button>
                                <button type="button" class="ap_btn" @click="openItemflow"><i class="fas fa-boxes"></i> Itemfluss</button>
                                <button v-if="can('revive')" type="button" class="ap_btn ap_green" @click="handleRevive"><i class="fas fa-heartbeat"></i> Revive</button>
                                <button v-if="can('heal')" type="button" class="ap_btn ap_green" title="Gesundheit, Hunger und Durst auf 100" @click="act('heal')"><i class="fas fa-medkit"></i> Heilen</button>
                                <button v-if="can('armor')" type="button" class="ap_btn ap_green" @click="act('armor')"><i class="fas fa-shield-alt"></i> Weste</button>
                                <button v-if="can('uncuff')" type="button" class="ap_btn ap_green" title="nur im Admindienst" @click="act('uncuff')"><i class="fas fa-unlock"></i> Entfesseln</button>
                                <button v-if="can('freeze')" type="button" class="ap_btn ap_yellow" title="einfrieren bzw. auftauen, nur im Admindienst" @click="act('freeze')"><i class="fas fa-snowflake"></i> Festsetzen / Lösen</button>
                                <button v-if="can('setdim') && detail.dimension !== 0" type="button" class="ap_btn ap_yellow" title="nur im Admindienst" @click="act('setdim', { dimension: 0 })"><i class="fas fa-globe"></i> Dimension 0</button>
                                <button v-if="can('remfs') && detail.frakSperre" type="button" class="ap_btn ap_yellow" @click="act('remfs')"><i class="fas fa-lock-open"></i> Fraktionssperre aufheben</button>
                                <button v-if="can('recreate')" type="button" class="ap_btn ap_yellow" @click="confirmAc('recreate')"><i class="fas fa-user-edit"></i> {{ acConfirm === 'recreate' ? 'Wirklich neu erstellen?' : 'Charakter neu erstellen' }}</button>
                                <button v-if="can('uajail') && detail.adminJail" type="button" class="ap_btn ap_green" @click="act('uajail')"><i class="fas fa-door-open"></i> Aus Admin-Knast holen</button>
                                <button v-if="can('ucpjail') && detail.cpjail" type="button" class="ap_btn ap_green" @click="act('ucpjail')"><i class="fas fa-door-open"></i> Aus CP-Prison holen</button>
                                <button v-if="can('kick')" type="button" class="ap_btn ap_red" @click="openKickModal"><i class="fas fa-sign-out-alt"></i> Kick</button>
                                <button v-if="can('ban')" type="button" class="ap_btn ap_red" @click="openBanModal"><i class="fas fa-ban"></i> Ban</button>
                            </div>

                            <div class="ap_columns">
                                <div v-if="canAny('message', 'moneyGive', 'moneyTake', 'giveitem', 'tppos', 'maxchars')">
                                    <div class="ap_subtitle">Spieler und Account</div>
                                    <div v-if="can('message')" class="ap_form">
                                        <label>Nachricht</label>
                                        <input v-model="form.message" class="ap_grow" maxlength="200" placeholder="Text an den Spieler" @keyup.enter="sendMessage">
                                        <button type="button" class="ap_btn" @click="sendMessage">Senden</button>
                                    </div>
                                    <div v-if="can('moneyGive') || can('moneyTake')" class="ap_form">
                                        <label>Geld</label>
                                        <select v-model="form.kind"><option value="hand">Bar</option><option value="bank">Bank</option></select>
                                        <input v-model="form.amount" placeholder="Betrag $"><input v-model="form.moneyReason" class="ap_grow" placeholder="Grund (Pflicht)">
                                        <button v-if="can('moneyGive')" type="button" class="ap_btn ap_green" @click="act('moneyGive', { kind: form.kind, amount: form.amount, reason: form.moneyReason })">Geben</button>
                                        <button v-if="can('moneyTake')" type="button" class="ap_btn ap_red" @click="act('moneyTake', { kind: form.kind, amount: form.amount, reason: form.moneyReason })">Nehmen</button>
                                    </div>
                                    <div v-if="can('giveitem')" class="ap_form">
                                        <label>Item geben</label>
                                        <input v-model="form.itemId" class="ap_grow" placeholder="Item-ID"><input v-model="form.itemAmount" placeholder="Anzahl">
                                        <button type="button" class="ap_btn ap_green" @click="act('giveitem', { itemId: form.itemId, amount: form.itemAmount })">Geben</button>
                                    </div>
                                    <div v-if="can('tppos')" class="ap_form">
                                        <label>Teleport zu</label>
                                        <input v-model="form.x" class="ap_grow" placeholder="X"><input v-model="form.y" class="ap_grow" placeholder="Y"><input v-model="form.z" class="ap_grow" placeholder="Z">
                                        <button type="button" class="ap_btn" @click="act('tppos', { x: form.x, y: form.y, z: form.z })">Teleport</button>
                                    </div>
                                    <div v-if="can('maxchars')" class="ap_form">
                                        <label>Charaktere</label>
                                        <select v-model="form.maxChars" class="ap_grow"><option v-for="n in 10" :key="n" :value="n" :disabled="n < detail.characterCount">{{ n }} erlaubt</option></select>
                                        <button type="button" class="ap_btn" @click="act('maxchars', { count: form.maxChars })">Speichern</button>
                                    </div>
                                </div>
                                <div v-if="canAny('warn', 'ajail', 'cpjail', 'tban')">
                                    <div class="ap_subtitle">Strafen</div>
                                    <div v-if="can('warn')" class="ap_form">
                                        <label>Verwarnung</label>
                                        <input v-model="form.warnReason" class="ap_grow" placeholder="Grund (Pflicht)">
                                        <button type="button" class="ap_btn ap_yellow" @click="act('warn', { reason: form.warnReason })">Verwarnen</button>
                                    </div>
                                    <div v-if="can('ajail')" class="ap_form">
                                        <label>Admin-Knast</label>
                                        <input v-model="form.minutes" placeholder="Minuten"><input v-model="form.jailReason" class="ap_grow" placeholder="Grund (Pflicht)">
                                        <button type="button" class="ap_btn ap_red" @click="act('ajail', { minutes: form.minutes, reason: form.jailReason })">Einsperren</button>
                                    </div>
                                    <div v-if="can('cpjail')" class="ap_form">
                                        <label>CP-Prison</label>
                                        <input v-model="form.count" :placeholder="'1–' + detail.cpMax"><input v-model="form.cpReason" class="ap_grow" placeholder="Grund (Pflicht)">
                                        <button type="button" class="ap_btn ap_red" @click="act('cpjail', { count: form.count, reason: form.cpReason })">Einsperren</button>
                                    </div>
                                    <div v-if="can('tban')" class="ap_form">
                                        <label>Zeitbann</label>
                                        <select v-model="form.tbanHours"><option v-for="o in tbanPresets" :key="o[0]" :value="o[0]">{{ o[1] }}</option></select>
                                        <input v-model="form.tbanReason" class="ap_grow" placeholder="Grund (Pflicht)">
                                        <button type="button" class="ap_btn ap_red" @click="act('tban', { hours: form.tbanHours, reason: form.tbanReason })">Bannen</button>
                                    </div>
                                </div>
                            </div>

                            <template v-if="detail.ac">
                                <div class="ap_subtitle">Anti-Cheat-Akte</div>
                                <div class="ap_hint">
                                    Verstöße {{ detail.ac.offences }} · Bewährung {{ detail.ac.probation ? 'bis ' + detail.ac.probation : 'keine' }}<template v-if="detail.ac.lastRefund > 0"> · Rückbuchung {{ $money(detail.ac.lastRefund) }} $</template><template v-if="detail.ac.note"> · Vermerk: {{ detail.ac.note }}</template>
                                </div>
                                <table v-if="detail.ac.detections.length" class="ap_table">
                                    <tr><th>Zeit</th><th>Erkennung</th><th>Details</th></tr>
                                    <tr v-for="(d, k) in detail.ac.detections" :key="k" :class="{ ap_bad: d.confirmed }"><td class="ap_nowrap">{{ d.time }}</td><td>{{ d.label }} ({{ d.severity }})</td><td>{{ d.details }}</td></tr>
                                </table>
                                <div v-if="canAny('acnote', 'acrelease', 'acpardon')" class="ap_form">
                                    <input v-if="can('acnote')" v-model="form.acNote" class="ap_grow" placeholder="Vermerk/Einspruch („-“ löscht)" maxlength="500">
                                    <button v-if="can('acnote')" type="button" class="ap_btn" @click="act('acnote', { note: form.acNote }); form.acNote = ''">Vermerk</button>
                                    <button v-if="can('acrelease')" type="button" class="ap_btn ap_yellow" @click="confirmAc('acrelease')">{{ acConfirm === 'acrelease' ? 'Wirklich aufheben?' : 'Strafe aufheben' }}</button>
                                    <button v-if="can('acpardon')" type="button" class="ap_btn ap_red" @click="confirmAc('acpardon')">{{ acConfirm === 'acpardon' ? 'Wirklich zurücksetzen?' : 'Akte zurücksetzen' }}</button>
                                </div>
                            </template>

                            <div class="ap_subtitle">Verwarnungen ({{ detail.warns.filter(w => !w.revoked).length }} aktiv)</div>
                            <div v-if="!detail.warns.length" class="ap_hint">Keine Verwarnungen.</div>
                            <table v-else class="ap_table">
                                <tr><th>Nr.</th><th>Datum</th><th>Von</th><th>Grund</th><th></th></tr>
                                <tr v-for="w in detail.warns" :key="w.id" :class="{ ap_revoked: w.revoked }">
                                    <td>#{{ w.id }}</td><td class="ap_nowrap">{{ w.created }}</td><td class="ap_nowrap">{{ w.admin }}</td><td>{{ w.reason }}</td>
                                    <td class="ap_right"><button v-if="can('unwarn') && !w.revoked" type="button" class="ap_btn" @click="act('unwarn', { id: w.id })">Zurücknehmen</button></td>
                                </tr>
                            </table>

                            <div class="ap_subtitle">Letzte Admin-Aktionen</div>
                            <div v-if="!detail.adminLog.length" class="ap_hint">Keine Einträge.</div>
                            <table v-else class="ap_table">
                                <tr><th>Zeit</th><th>Art</th><th>Text</th></tr>
                                <tr v-for="(l, k) in detail.adminLog" :key="k"><td class="ap_nowrap">{{ l.time }}</td><td class="ap_nowrap">{{ l.type }}</td><td>{{ l.text }}</td></tr>
                            </table>
                        </div>
                    </div>
                </div>

                <!-- Kick / Ban: Grund abfragen -->
                <div v-if="showKickModal || showBanModal" class="support_modal" @click.self="closeReason">
                    <div class="ap_window">
                        <div class="ap_head">
                            <span class="ap_title">{{ showKickModal ? 'Kicken' : 'Bannen' }} – {{ selectedPlayer ? selectedPlayer.charName : '' }}</span>
                            <button type="button" class="ap_close" title="Schließen" @click="closeReason"><i class="fas fa-times"></i></button>
                        </div>
                        <div class="ap_form">
                            <label>Grund</label>
                            <input v-if="showKickModal" v-model="kickReason" class="ap_grow" maxlength="100" placeholder="Grund für den Kick" @keyup.enter="confirmKick">
                            <input v-else v-model="banReason" class="ap_grow" maxlength="100" placeholder="Grund für den Bann" @keyup.enter="confirmBan">
                        </div>
                        <div class="ap_actions ap_end">
                            <button type="button" class="ap_btn" @click="closeReason">Abbrechen</button>
                            <button type="button" class="ap_btn ap_red" @click="showKickModal ? confirmKick() : confirmBan()">{{ showKickModal ? 'Kicken' : 'Bannen' }}</button>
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
                choice: 'supportticketsActive',
                // Ticketsystem (12.12.2026)
                ticketData: { me: 0, canNotes: false, canOverride: false, tickets: [] },
                ticketFilter: 'active',
                ticketSearch: '',
                onlyMine: false,
                onlyFree: false,
                openTicketId: 0,
                ticketDetail: null,
                replyText: '',
                // Support-Chat (13.12.2026): { ticketId, partnerName, partnerAccount, lines } oder null
                liveChat: null,
                liveChatText: '',
                playerSearchQuery: '',
                showAdminPanelModal: false,
                selectedPlayer: null,
                showKickModal: false,
                showBanModal: false,
                kickReason: '',
                banReason: '',
                detail: null,
                form: { x: '', y: '', z: '', minutes: '', jailReason: '', count: '', cpReason: '', kind: 'hand', amount: '', moneyReason: '', warnReason: '', acNote: '', tbanHours: 24, tbanReason: '', maxChars: 1, message: '', itemId: '', itemAmount: '' },
                // Zeitbann-Dauern (Stunden, Server prüft 1–8760)
                tbanPresets: [[1, '1 Stunde'], [6, '6 Stunden'], [12, '12 Stunden'], [24, '1 Tag'], [48, '2 Tage'], [72, '3 Tage'], [168, '1 Woche'], [336, '2 Wochen'], [720, '30 Tage'], [2160, '90 Tage'], [8760, '1 Jahr']],
                acSettings: { canEdit: false, settings: [] },
                acEdit: {},
                acConfirm: '',
                // Geldfluss (13.12.2026); view: 'player' | 'top'
                mfHours: [1, 24, 72],
                mfSections: [
                    { key: 'incoming', title: 'Größte Zugänge (Bar/Bank)', source: 'Konto' },
                    { key: 'outgoing', title: 'Größte Abgänge (Bar/Bank)', source: 'Konto' },
                    { key: 'fraction', title: 'Buchungen in Fraktionskassen (+ = in die Kasse)', source: 'Fraktion' },
                    { key: 'business', title: 'Buchungen in Business-Kassen (+ = in die Kasse)', source: 'Business' },
                ],
                mf: { query: '', hours: 24, hits: [], result: null, top: null, view: '', loading: false },
                // Itemfluss (OPS2 14.12.2026); view: 'player' | 'top'; sign: Richtung für die Farbe
                itfHours: [1, 24, 72, 168],
                itfSections: [
                    { key: 'received', title: 'Erhalten von Spielern (Weitergabe)', via: 'Von', sign: 1 },
                    { key: 'given', title: 'Gegeben an Spieler', via: 'An', sign: -1 },
                    { key: 'moved', title: 'Verschiebungen zwischen Inventaren', via: 'Weg', sign: 0 },
                    { key: 'removed', title: 'Entfernt/weggeworfen (durch ihn)', via: 'Wo', sign: -1 },
                    { key: 'removedByOthers', title: 'Bei ihm entfernt durch andere', via: 'Wer', sign: -1 },
                    { key: 'used', title: 'Benutzt', via: '', sign: -1 },
                ],
                itf: { query: '', hours: 24, itemId: '', hits: [], result: null, top: null, view: '', loading: false },
                // Lifeinvader-Moderation (13.12.2026)
                li: { filter: 'reported', ads: [], reasons: {}, loaded: false },
            }
        },
        computed: {
            /** Auffälliger Zustand des Spielers im Adminpanel */
            statusList() {
                const d = this.detail || {};
                return [d.dead && 'tot', d.cuffed && 'gefesselt', d.adminJail && 'Admin-Knast', d.cpjail && 'CP-Prison'].filter(Boolean);
            },
            /** Live-Einträge ohne gespeichertes Ticket (Einträge mit Ticket stehen in der Ticketliste) */
            /** Höhe der Ticketliste je nach Live-Anfragen und Support-Chat-Bereich (13.12.2026) */
            ticketSplitHeight() {
                let h = 44;
                if (this.liveCalls.length) h -= 10;
                if (this.liveChat) h -= this.liveChat.ticketId ? 5 : 16;
                return h;
            },
            liveCalls() {
                return this.tickets.filter(t => t.ticketId === undefined || t.ticketId === null);
            },
            /** Liste nach „nur meine“/„nur frei“ (Status und Suche filtert der Server) */
            visibleTickets() {
                const me = this.ticketData.me;
                return this.ticketData.tickets.filter(t => (!this.onlyMine || t.assigneeAccountId === me) && (!this.onlyFree || t.assigneeAccountId === null));
            },
            ticketMine() {
                return !!this.ticketDetail && this.ticketDetail.ticket.assigneeAccountId === this.ticketDetail.me;
            },
            ticketFree() {
                return !!this.ticketDetail && this.ticketDetail.ticket.assigneeAccountId === null;
            },
            /** Anzeige der Knöpfe – der Server prüft jede Aktion erneut */
            canEditTicket() {
                return !!this.ticketDetail && (this.ticketMine || this.ticketFree || this.ticketDetail.canOverride);
            },
            canClaim() {
                return this.canEditTicket && !this.ticketMine && this.ticketDetail.ticket.status !== 'done';
            },
            canRelease() {
                return !!this.ticketDetail && !this.ticketFree && this.ticketDetail.ticket.status !== 'done' && (this.ticketMine || this.ticketDetail.canOverride);
            },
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
                return laptopIcon(img)
            },
            isActiveTab: function (val) {
                return this.choice === val;
            },
            makeActive: function (val) {
                this.choice = val;
                if (val === 'supportticketsActive') return this.loadTickets();
                mp.trigger("laptop_support_" + val)
            },
            /** Reiter ohne Legacy-Ladeevent (Geldfluss, Lifeinvader – 13.12.2026) */
            openLocalTab: function (val) {
                this.choice = val;
                if (val === 'supportlifeinvaderActive') this.liLoad();
            },
            loadTickets: function () {
                mp.trigger("laptop_support_supportticketsActive", this.ticketFilter, this.ticketSearch.trim());
                mp.trigger("laptop_support_supporthomeActive");
            },
            /** Aktion an einer Live-Anfrage (Legacy-Events); Entfernen schickt die Liste selbst zurück */
            liveAction: function (action, id) {
                mp.trigger("laptop_support_" + action, id);
                if (action !== 'removeTicket') mp.trigger("laptop_support_supporthomeActive");
            },
            openTicket: function (id) {
                if (this.openTicketId !== id) this.replyText = '';
                this.openTicketId = id;
                mp.trigger("laptop_support_ticket_open", id);
            },
            ticketAction: function (action, value) {
                if (!this.ticketDetail) return;
                mp.trigger("laptop_support_ticket_action", this.ticketDetail.ticket.id, action, value || '');
            },
            sendReply: function (kind) {
                const text = this.replyText.trim();
                if (!text || !this.ticketDetail) return;
                this.ticketAction(kind, text);
                this.replyText = '';
            },
            /** Chatzeile bei Support-Chats ohne Ticket (Server prüft Recht, Chat und Spam-Schutz) */
            sendLiveChat: function () {
                const text = this.liveChatText.trim();
                if (!text || !this.liveChat) return;
                mp.trigger("laptop_support_chat_send", text);
                this.liveChatText = '';
            },
            endLiveChat: function () {
                mp.trigger("laptop_support_chat_end");
            },
            kindLabel: function (kind) {
                return { player: 'Spieler', support: 'Antwort', internal: 'Interne Notiz', system: 'System' }[kind] || kind;
            },
            setData(window, val){
                if(window == "ticket"){
                    this.tickets = JSON.parse(val);
                }
                if(window == "tickets"){
                    const d = JSON.parse(val);
                    this.ticketData = d;
                    this.ticketFilter = d.filter || 'active';
                    this.ticketSearch = d.search || '';
                }
                // 13.12.2026: neue Nachricht im offenen Ticket (Support-Chat, /ticket) – ohne Doppelung per ID
                if(window == "ticketMessage"){
                    const d = JSON.parse(val);
                    if (this.ticketDetail && d.ticketId === this.ticketDetail.ticket.id && !this.ticketDetail.messages.some(m => m.id === d.message.id)) {
                        this.ticketDetail.messages.push(d.message);
                        this.$nextTick(() => { const el = this.$refs.ticketMessages; if (el) el.scrollTop = el.scrollHeight });
                    }
                }
                if(window == "liveChat"){
                    this.liveChat = JSON.parse(val);
                    if (!this.liveChat) this.liveChatText = '';
                    this.$nextTick(() => { const el = this.$refs.liveChatLines; if (el) el.scrollTop = el.scrollHeight });
                }
                if(window == "ticketDetail"){
                    const d = JSON.parse(val);
                    if (d.ticket && d.ticket.id === this.openTicketId) {
                        this.ticketDetail = d;
                        this.$nextTick(() => { const el = this.$refs.ticketMessages; if (el) el.scrollTop = el.scrollHeight });
                    }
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
                if(window == "moneyflowSearch"){
                    this.mf.hits = JSON.parse(val);
                }
                if(window == "moneyflow"){
                    this.mf.result = JSON.parse(val);
                    this.mf.view = 'player';
                    this.mf.loading = false;
                }
                if(window == "moneyflowTop"){
                    this.mf.top = JSON.parse(val);
                    this.mf.view = 'top';
                    this.mf.loading = false;
                }
                if(window == "itemflowSearch"){
                    this.itf.hits = JSON.parse(val);
                }
                if(window == "itemflow"){
                    this.itf.result = JSON.parse(val);
                    this.itf.view = 'player';
                    this.itf.loading = false;
                }
                if(window == "itemflowTop"){
                    this.itf.top = JSON.parse(val);
                    this.itf.view = 'top';
                    this.itf.loading = false;
                }
                if(window == "lifeinvader"){
                    const d = JSON.parse(val);
                    if (d.filter === this.li.filter) {
                        this.li.ads = d.ads;
                        this.li.loaded = true;
                    }
                }
                if(window == "playerDetail"){
                    const d = JSON.parse(val);
                    if (this.selectedPlayer && this.selectedPlayer.accName === d.account) { this.detail = d; this.form.maxChars = d.maxCharacters || 1 }
                }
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
            openAdminPanel: function (player) {
                this.selectedPlayer = player;
                this.detail = null;
                Object.assign(this.form, { amount: '', moneyReason: '', warnReason: '', minutes: '', jailReason: '', count: '', cpReason: '', tbanReason: '', acNote: '', message: '', itemId: '', itemAmount: '' });
                this.showAdminPanelModal = true;
                mp.trigger("laptop_support_player_open", player.accName);
            },
            closeAdminPanel: function () {
                this.showAdminPanelModal = false;
                this.selectedPlayer = null;
                this.detail = null;
            },
            reloadDetail: function () {
                if (this.selectedPlayer) mp.trigger("laptop_support_player_open", this.selectedPlayer.accName);
            },
            canAny: function (...actions) {
                return actions.some((a) => this.can(a));
            },
            sendMessage: function () {
                if (this.form.message.trim().length < 2) return;
                this.act('message', { text: this.form.message });
                this.form.message = '';
            },
            closeReason: function () {
                this.closeKickModal();
                this.closeBanModal();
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
            mfSearch: function () {
                const q = this.mf.query.trim();
                if (q.length < 2) return;
                mp.trigger("laptop_support_moneyflow_search", q);
            },
            mfLoad: function (characterId) {
                this.mf.loading = true;
                this.mf.view = 'player';
                mp.trigger("laptop_support_moneyflow_load", characterId, this.mf.hours);
                // Antwort bleibt bei Fehlern (Meldung) aus – Ladeanzeige nicht hängen lassen
                setTimeout(() => { this.mf.loading = false }, 5000);
            },
            mfLoadTop: function () {
                this.mf.loading = true;
                this.mf.view = 'top';
                mp.trigger("laptop_support_moneyflow_top", this.mf.hours);
                setTimeout(() => { this.mf.loading = false }, 5000);
            },
            /** Zeitraum geändert: aktuelle Ansicht neu laden */
            mfReload: function () {
                if (this.mf.view === 'top') return this.mfLoadTop();
                if (this.mf.view === 'player' && this.mf.result) return this.mfLoad(this.mf.result.character.id);
            },
            /** aus dem Adminpanel: Geldfluss des Charakters öffnen */
            openMoneyflow: function () {
                if (!this.detail) return;
                const id = this.detail.characterId;
                this.closeAdminPanel();
                this.choice = 'supportmoneyflowActive';
                this.mfLoad(id);
            },
            itfSearch: function () {
                const q = this.itf.query.trim();
                if (q.length < 2) return;
                mp.trigger("laptop_support_itemflow_search", q);
            },
            /** Item-ID aus dem Feld: leer/ungültig = alle Items (0); der Server prüft erneut */
            itfItemId: function () {
                const n = parseInt(String(this.itf.itemId).trim(), 10);
                return Number.isInteger(n) && n > 0 ? n : 0;
            },
            itfLoad: function (characterId) {
                this.itf.loading = true;
                this.itf.view = 'player';
                mp.trigger("laptop_support_itemflow_load", characterId, this.itf.hours, this.itfItemId());
                setTimeout(() => { this.itf.loading = false }, 5000);
            },
            itfLoadTop: function () {
                this.itf.loading = true;
                this.itf.view = 'top';
                mp.trigger("laptop_support_itemflow_top", this.itf.hours);
                setTimeout(() => { this.itf.loading = false }, 5000);
            },
            itfReload: function () {
                if (this.itf.view === 'top') return this.itfLoadTop();
                if (this.itf.view === 'player' && this.itf.result) return this.itfLoad(this.itf.result.character.id);
            },
            /** aus dem Adminpanel: Itemfluss des Charakters öffnen */
            openItemflow: function () {
                if (!this.detail) return;
                const id = this.detail.characterId;
                this.closeAdminPanel();
                this.choice = 'supportitemflowActive';
                this.itfLoad(id);
            },
            liLoad: function () {
                this.li.loaded = false;
                mp.trigger("laptop_support_li_list", this.li.filter);
            },
            liAction: function (ad, action) {
                const key = this.liKey(ad);
                const reason = String(this.li.reasons[key] || '').trim();
                if (reason.length < 3) return;
                // Weazel News (13.12.2026): Art ('article'/'ad') als fünfter Parameter; Lifeinvader wie bisher
                mp.trigger("laptop_support_li_action", ad.id, action, reason, this.li.filter, ad.kind || 'lifeinvader');
                this.$set(this.li.reasons, key, '');
            },
            /** Artikel und Werbung können dieselbe ID haben – Schlüssel mit Art */
            liKey: function (ad) {
                return (ad.kind || 'lifeinvader') + '-' + ad.id;
            },
            liEmptyText: function () {
                if (this.li.filter === 'reported') return 'Keine offenen Meldungen.';
                if (this.li.filter === 'weazel') return 'Keine veröffentlichten Artikel oder laufende Werbung.';
                if (this.li.filter === 'weazelHidden') return 'Nichts ausgeblendet.';
                return 'Keine ausgeblendeten Anzeigen.';
            },
            liStatus: function (ad) {
                if (ad.status === 'hidden') return 'ausgeblendet';
                if (ad.status === 'deleted') return 'gelöscht';
                return ad.expired ? 'abgelaufen' : 'aktiv';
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
            // Tickets-Reiter lädt Ticketliste und Live-Anfragen (makeActive → loadTickets)
            this.makeActive('supportticketsActive')
        }
    })
</script>

<style scoped src="../../../style/laptop_support.css"></style>
<style scoped src="../../../style/theme/gen/laptop_support.css"></style>
<style scoped>
    .sp_bad { color: #ff6b6b; margin-right: 6px; }
    .sp_ok { color: #6bd68a; margin-right: 6px; }
    .ac_row { padding: 4px 0; border-bottom: 1px solid rgba(255,255,255,0.05); }
    .ac_label { flex: 1; }
    .ac_label small { display: block; opacity: 0.5; }
    .sp_form { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .sp_form label { min-width: 150px; font-size: 13px; opacity: 0.8; }
    .sp_form button { flex: 0 0 auto; white-space: nowrap; }
    .sp_form input, .sp_form select { width: 90px; background: rgba(255,255,255,0.07); border: 1px solid rgba(255,255,255,0.12); color: inherit; border-radius: 4px; padding: 4px 6px; }
    .sp_form select option { background: #1b1e25; }
    .sp_form .sp_wide { flex: 1; width: auto; }
    .sp_entry { padding: 2px 0; border-bottom: 1px solid rgba(255,255,255,0.05); }
    .sp_empty { opacity: 0.6; font-size: 13px; padding: 6px 0; }
    /* ADMPANEL 19.12.2026: Maße und Farben wie StaffRecords.vue/DUTYTIME.vue (Fenster „Dienstzeiten“) */
    .ap_window { width: 46vh; max-width: 94%; max-height: 94%; display: flex; flex-direction: column; overflow: hidden; padding: 1.1vh 1.3vh 1.3vh; border-radius: 0.5vh; background: rgb(38, 40, 47); border: 1px solid rgba(79, 108, 130, 0.6); color: rgba(255, 255, 255, 0.85); text-align: left; font-size: 1.2vh; }
    .ap_window_wide { width: 110vh; }
    .ap_head { display: flex; justify-content: space-between; align-items: center; gap: 1vh; margin-bottom: 0.75vh; flex-shrink: 0; }
    .ap_title { font-size: 1.4vh; font-weight: 600; color: rgb(162, 193, 216); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ap_close { border: 0; background: transparent; color: inherit; font-size: 1.5vh; cursor: pointer; opacity: 0.8; flex-shrink: 0; }
    .ap_close:hover { opacity: 1; }
    .ap_bar { display: flex; justify-content: space-between; align-items: center; padding: 0.55vh 1.11vh; font-weight: 600; background: rgba(255, 255, 255, 0.06); border-radius: 0.56vh; flex-shrink: 0; }
    .ap_content { flex: 1; min-height: 0; overflow-y: auto; padding: 0.74vh 0.5vh 0 0; }
    .ap_tiles { display: flex; gap: 0.74vh; }
    .ap_tile { flex: 1 1 0; min-width: 0; padding: 0.6vh 0.93vh; border-radius: 0.56vh; background: rgba(255, 255, 255, 0.05); border-left: 3px solid rgb(79, 108, 130); }
    .ap_tile_bad { border-left-color: rgb(189, 89, 89); }
    .ap_tile_label { font-size: 1.05vh; opacity: 0.75; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ap_tile_value { font-size: 1.5vh; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ap_hint { font-size: 1.11vh; opacity: 0.7; padding: 0.5vh 0 0; word-break: break-word; }
    .ap_subtitle { margin-top: 1.1vh; margin-bottom: 0.45vh; font-weight: 600; opacity: 0.85; }
    .ap_actions { display: flex; flex-wrap: wrap; gap: 0.4vh; }
    .ap_end { justify-content: flex-end; margin-top: 0.9vh; }
    .ap_columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(45vh, 1fr)); gap: 0 2vh; }
    .ap_form { display: flex; align-items: center; gap: 0.4vh; margin-top: 0.4vh; }
    .ap_form label { flex: 0 0 9vh; margin: 0; font-size: 1.11vh; opacity: 0.75; white-space: nowrap; }
    .ap_form input, .ap_form select { width: 7.5vh; min-width: 0; height: 2.3vh; padding: 0 0.6vh; font-size: 1.1vh; border-radius: 0.37vh; border: 1px solid rgba(255, 255, 255, 0.2); background: rgba(0, 0, 0, 0.25); color: inherit; }
    .ap_form select { width: 9vh; }
    .ap_form select option { background: rgb(38, 40, 47); }
    .ap_form .ap_grow { flex: 1 1 0; width: auto; }
    .ap_btn { flex: 0 0 auto; font-size: 1.05vh; line-height: 1.2; padding: 0.35vh 0.8vh; border-radius: 0.4vh; border: 1px solid rgba(79, 108, 130, 0.6); background: rgba(79, 108, 130, 0.25); color: rgba(255, 255, 255, 0.85); cursor: pointer; white-space: nowrap; }
    .ap_btn:hover { background: rgba(79, 108, 130, 0.45); }
    .ap_btn.ap_green { border-color: rgba(79, 130, 111, 0.8); background: rgba(79, 130, 111, 0.35); }
    .ap_btn.ap_green:hover { background: rgba(79, 130, 111, 0.6); }
    .ap_btn.ap_yellow { border-color: rgba(185, 156, 44, 0.6); background: rgba(185, 156, 44, 0.22); }
    .ap_btn.ap_yellow:hover { background: rgba(185, 156, 44, 0.4); }
    .ap_btn.ap_red { border-color: rgba(189, 89, 89, 0.7); background: rgba(189, 89, 89, 0.28); }
    .ap_btn.ap_red:hover { background: rgba(189, 89, 89, 0.5); }
    .ap_table { width: 100%; border-collapse: collapse; font-size: 1.11vh; }
    .ap_table th { text-align: left; font-weight: 600; opacity: 0.8; padding: 0.3vh 0.56vh; border-bottom: 1px solid rgba(255, 255, 255, 0.15); }
    .ap_table td { padding: 0.3vh 0.56vh; border-bottom: 1px solid rgba(255, 255, 255, 0.05); word-break: break-word; }
    .ap_nowrap { white-space: nowrap; }
    .ap_right { text-align: right; }
    .ap_bad { color: rgb(229, 115, 115); }
    .ap_revoked { opacity: 0.45; text-decoration: line-through; }
    /* Ticketsystem (12.12.2026) – Farben aus der Bestandspalette, damit das Design „Neu“ sie umfärbt */
    /* Höhe fest wie der Tablet-Bildschirm (66 vh) abzüglich Kopf-, Reiter-, Titelleiste, Werkzeugleiste und Dock */
    .tk_tab { display: flex; flex-direction: column; }
    .tk_pad { padding: 1vh 1.5vh; }
    .tk_toolbar { display: flex; align-items: center; gap: 0.8vh; padding: 0.6vh 1.5vh; flex-shrink: 0; font-size: 1.1vh; color: rgba(255,255,255,0.75); }
    .tk_select { background: rgba(38, 40, 47, 1); color: rgba(255,255,255,0.85); border: 1px solid rgba(79, 108, 130, 0.7); border-radius: 0.3vh; padding: 0.3vh 0.6vh; font-size: 1.1vh; }
    .tk_search { flex: 1; height: 2.6vh; font-size: 1.1vh; margin: 0; }
    .tk_check { display: flex; align-items: center; gap: 0.4vh; white-space: nowrap; margin: 0; }
    .tk_btn { padding: 0.4vh 1vh; font-size: 1.1vh; white-space: nowrap; }
    .tk_btn:disabled { opacity: 0.45; cursor: default; }
    .tk_split { height: 44vh; display: flex; gap: 1vh; padding: 0 1.5vh 1vh; }
    .tk_list { width: 38%; overflow-y: auto; min-height: 0; }
    .tk_item { padding: 0.7vh 1vh; margin-bottom: 0.5vh; border-radius: 0.4vh; background: rgba(38, 40, 47, 0.85); border-left: 0.3vh solid rgba(79, 108, 130, 0.7); cursor: pointer; font-size: 1.1vh; color: rgba(255,255,255,0.85); }
    .tk_item:hover { background: rgba(79, 108, 130, 0.35); }
    .tk_item.tk_sel { background: rgba(79, 108, 130, 0.55); }
    .tk_item_head { display: flex; align-items: center; gap: 0.6vh; }
    .tk_item_text { opacity: 0.8; margin: 0.3vh 0; word-break: break-word; }
    .tk_item_meta { opacity: 0.55; font-size: 1vh; }
    .tk_online { color: rgba(113, 189, 122, 1); font-size: 0.8vh; }
    .tk_badge { margin-left: auto; padding: 0.1vh 0.7vh; border-radius: 1vh; font-size: 0.95vh; white-space: nowrap; }
    .tk_badge_open { background: rgba(185, 156, 44, 0.35); color: rgba(254, 198, 39, 1); }
    .tk_badge_in_progress { background: rgba(79, 108, 130, 0.6); color: rgba(162, 193, 216, 1); }
    .tk_badge_done { background: rgba(79, 130, 111, 0.45); color: rgba(140, 197, 176, 1); }
    .tk_detail { flex: 1; min-width: 0; display: flex; flex-direction: column; background: rgba(38, 40, 47, 0.6); border-radius: 0.4vh; color: rgba(255,255,255,0.85); font-size: 1.15vh; }
    .tk_detail_head { padding: 0.8vh 1.2vh; border-bottom: 1px solid rgba(255,255,255,0.06); }
    .tk_detail_title { display: flex; align-items: center; gap: 0.6vh; font-weight: bold; font-size: 1.3vh; }
    .tk_detail_meta { opacity: 0.65; font-size: 1.05vh; margin-top: 0.3vh; word-break: break-word; }
    .tk_actions { display: flex; flex-wrap: wrap; gap: 0.5vh; padding: 0.6vh 1.2vh; }
    .tk_messages { flex: 1; min-height: 0; overflow-y: auto; padding: 0.6vh 1.2vh; }
    .tk_msg { margin-bottom: 0.6vh; padding: 0.5vh 0.8vh; border-radius: 0.4vh; background: rgba(26, 27, 31, 0.8); word-break: break-word; }
    .tk_msg_head { opacity: 0.6; font-size: 0.95vh; margin-bottom: 0.2vh; }
    .tk_msg_player { border-left: 0.3vh solid rgba(79, 108, 130, 1); }
    .tk_msg_support { border-left: 0.3vh solid rgba(79, 130, 111, 1); }
    .tk_msg_internal { border-left: 0.3vh solid rgba(185, 156, 44, 1); background: rgba(111, 101, 64, 0.35); }
    .tk_msg_system { opacity: 0.6; font-style: italic; background: transparent; }
    .tk_reply { padding: 0.6vh 1.2vh 1vh; border-top: 1px solid rgba(255,255,255,0.06); }
    .tk_textarea { width: 100%; height: 6vh; resize: none; background: rgba(26, 27, 31, 1); color: rgba(255,255,255,0.9); border: 1px solid rgba(79, 108, 130, 0.7); border-radius: 0.3vh; padding: 0.5vh 0.8vh; font-size: 1.15vh; }
    .tk_reply_btns { display: flex; justify-content: flex-end; align-items: center; gap: 0.6vh; margin-top: 0.4vh; }
    .tk_count { margin-right: auto; opacity: 0.5; font-size: 1vh; }
    /* Live-Anfragen ohne Ticket (12.12.2026): feste Höhe, Ticketbereich wird entsprechend kürzer */
    .tk_live { max-height: 9vh; overflow-y: auto; margin: 0 1.5vh 0.6vh; padding: 0.4vh 0.8vh; border-radius: 0.4vh; background: rgba(111, 101, 64, 0.35); border-left: 0.3vh solid rgba(185, 156, 44, 1); color: rgba(255,255,255,0.85); font-size: 1.1vh; flex-shrink: 0; }
    .tk_live_title { font-weight: bold; margin-bottom: 0.3vh; }
    .tk_live_row { display: flex; align-items: center; gap: 0.5vh; padding: 0.2vh 0; }
    .tk_live_text { flex: 1; min-width: 0; word-break: break-word; }
    .tk_split.tk_split_short { height: 34vh; }
    /* Support-Chat (13.12.2026) */
    .tk_chat { margin: 0 1.5vh 0.6vh; padding: 0.4vh 0.8vh; border-radius: 0.4vh; background: rgba(64, 80, 111, 0.35); border-left: 0.3vh solid rgba(90, 140, 220, 1); color: rgba(255,255,255,0.85); font-size: 1.1vh; flex-shrink: 0; }
    .tk_chat_lines { height: 8vh; overflow-y: auto; padding: 0.2vh 0; word-break: break-word; }
    .tk_chat_team { color: rgba(170, 200, 255, 1); }
    .tk_chat_hint { opacity: 0.7; padding: 0.2vh 0; }
    .tk_chat_input { flex: 1; min-width: 0; }
    /* Geldfluss und Lifeinvader-Moderation (13.12.2026) */
    .mf_table { width: 100%; border-collapse: collapse; font-size: 1.05vh; margin-top: 0.4vh; }
    .mf_table th { text-align: left; opacity: 0.6; font-weight: normal; padding: 0.2vh 0.4vh; border-bottom: 1px solid rgba(255,255,255,0.08); }
    .mf_table td { padding: 0.25vh 0.4vh; border-bottom: 1px solid rgba(255,255,255,0.04); vertical-align: top; }
    .mf_num { text-align: right; white-space: nowrap; }
    .mf_reason { word-break: break-word; }
    .mf_in { color: rgba(113, 189, 122, 1); }
    .mf_out { color: #ff8a80; }
    .mf_click { cursor: pointer; }
    .mf_click:hover { background: rgba(79, 108, 130, 0.35); }
    .mf_section { margin-top: 1vh; }
    .mf_section_title { font-weight: bold; font-size: 1.15vh; }
    .li_list { height: 44vh; padding: 0 1.5vh 1vh; }
    .li_ad { cursor: default; }
    .li_ad .tk_item_meta { margin-left: 0.6vh; }
    .li_report { margin: 0.2vh 0 0 0 !important; }
    .li_report_done { text-decoration: line-through; }
    .li_form { margin-top: 0.5vh; }
    .li_text { white-space: pre-line; max-height: 14vh; overflow-y: auto; }
</style>
<style scoped src="../../../style/theme/gen/components/window/laptopApps/SUPPORT.css"></style>
<style scoped src="../../../style/scrollbar_laptop.css"></style>