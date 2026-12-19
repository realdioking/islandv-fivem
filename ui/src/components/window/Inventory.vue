<template>
    <div class="container">
        <div class="inv_main">
            <!-- Inventar Anfang -->
            <div class="inv_bg inv_bg_own" v-on:mouseover="hoverInventory(0)">

                <div class="inv_top">

                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex">
                                <div class="col-md-12 text-center">
                                    <div class="inv_title"><span class="inv_title_line">Inventar</span></div>
                                </div>

                            </div>
                        </div>
                    </div>
                </div>

                <div class="inv_content">

                    <div class="row m-0">
                        <div class="col-md-12 p-0">
                            <div class="d-flex inv_weight">
                                <div v-if="inventoryWeight >= 7" class="inv_layer inv_weight_layer_red"
                                    v-bind:style="{width: inventoryBar+'%'}"></div>
                                <div v-if="inventoryWeight >= 4 && inventoryWeight < 7"
                                    class="inv_layer inv_weight_layer_yellow" v-bind:style="{width: inventoryBar+'%'}">
                                </div>
                                <div v-if="inventoryWeight < 4" class="inv_layer inv_weight_layer_green"
                                    v-bind:style="{width: inventoryBar+'%'}"></div>
                                <div class="inv_label_weight">{{ inventoryWeight.toFixed(2) }}/{{ (playerData.maxInventoryWeight || 10).toFixed(0) }}kg</div>
                            </div>
                        </div>
                    </div>

                    <!-- Core Anfang -->

                    <div class="d-flex flex-column inv_inner">

                        <!-- Blank Item -->
                        <div v-if="dragItem && !dragSlot && !panelLayout(0)" class="d-flex inv_item" v-on:mouseover="hoverInventory(0)">

                            <div class="col-md-2 d-flex" v-on:mouseover="hoverInventory(0)">
                                <div class="inv_img" v-on:mouseover="hoverInventory(0)">
                                    <img class="inv_img_scale" v-on:mouseover="hoverInventory(0)"
                                        :src="path('blank.png')"></div>
                            </div>


                            <div class="col-md-8 d-flex flex-column" v-on:mouseover="hoverInventory(0)">

                                <div class="d-flex inv_item_name" v-on:mouseover="hoverInventory(0)"></div>
                                <div class="d-flex inv_item_info" v-on:mouseover="hoverInventory(0)">
                                    <span class="inv_item_weight" v-on:mouseover="hoverInventory(0)">
                                    </span>
                                    <span class="inv_item_spacer" v-on:mouseover="hoverInventory(0)"></span>
                                    <span class="inv_item_amount" v-on:mouseover="hoverInventory(0)">
                                    </span>
                                </div>

                            </div>
                        </div>
                        <!-- Blank Item Ende -->
                        <!-- Item Anfang -->
                        <!-- Vue-3-Migration Schritt 0: Bedingung hängt nicht am Eintrag – v-if außen, gleiche Anzeige wie mit Vue-2-Vorrang -->
                        <!-- SLOTINV Phase 3: Raster, sobald der Server eine Slot-Anordnung liefert (sonst die Liste darunter) -->
                        <SlotGrid v-if="slotLayoutFor('inventory')" :layout="slotLayoutFor('inventory')" :items="playerData.inventoryItems || []" :panel="0"
                            :read-only="slotReadOnly()" :source="dragSlot" :target="hoverSlot || slotMenu" @cell-hover="slotHover" @cell-leave="slotLeave"
                            @cell-down="slotMouseDown" @cell-use="slotUse" @cell-menu="slotMenuOpen"></SlotGrid>
                        <!-- SLOTINV Phase 3: Ziehen auf „Wegwerfen“ (Mengen-Dialog wie bisher) -->
                        <div v-if="dragSlot" class="slot_trash" :class="{ slot_trash_active: hoverSlot && hoverSlot.trash }"
                            @mouseenter="hoverSlot = { trash: true }" @mouseleave="hoverSlot = null">
                            <i class="fas fa-trash-alt"></i> Wegwerfen
                        </div>
                        <template v-if="playerData.inventoryItems.length > 0 && !slotLayoutFor('inventory')">
                            <div class="d-flex inv_item inv_item_with_tooltip"
                                v-for="item in playerData.inventoryItems" :key="item.id" v-on:mouseover="hoverInventory(0)"
                                @mouseenter="hoveredEvidenceItem = (item.id === 375) ? item : null"
                                @mouseleave="hoveredEvidenceItem = null"
                                :title="item.id === 375 ? (item.ammoEvidence || 'Keine Beweisdaten.') : null">

                                <div v-if="hoveredEvidenceItem === item && item.id === 375" class="inv_evidence_tooltip inv_evidence_tooltip_below">{{ item.ammoEvidence || 'Keine Beweisdaten.' }}</div>
                                <div class="col-md-2 d-flex" v-on:mousedown="mouseDown(item)">
                                    <div class="inv_img" v-on:mousedown="mouseDown(item)">
                                        <img class="inv_img_scale" v-on:mousedown="mouseDown(item)" :src="path(item.image, item.id)"><img v-if="officerSeal(item)" class="item_seal" src="icons/officer-seal.svg" title="Beamtenausrüstung" draggable="false">
                                    </div>
                                </div>


                                <div class="col-md-8 d-flex flex-column" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(0)">

                                    <div class="d-flex inv_item_name" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(0)">{{ item.name }}</div>
                                    <div class="d-flex inv_item_info" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(0)">
                                        <span class="inv_item_weight" v-on:mousedown="mouseDown(item)"
                                            v-on:mouseover="hoverInventory(0)"><i class="inv_icon fas fa-weight-hanging"
                                                v-on:mousedown="mouseDown(item)"></i>
                                            {{ (item.weight*item.amount).toFixed(2) }}kg</span>
                                        <span class="inv_item_spacer" v-on:mousedown="mouseDown(item)"
                                            v-on:mouseover="hoverInventory(0)">|</span>
                                        <span class="inv_item_amount" v-on:mousedown="mouseDown(item)"
                                            v-on:mouseover="hoverInventory(0)"><i class="inv_icon fas fa-archive"
                                                v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(0)"></i>
                                            x{{ item.amount }}</span>
                                    </div>

                                </div>

                                <div class="col-md-2 d-flex flex-nowrap align-items-stretch p-0 inv_item_actions">
                                    <template v-if="playerData.ownInventory && !playerData.giveItem">
                                        <button class="inv_btn_use inv_btn_item" @click="useItem(item)"><i class="fas fa-caret-right inv_btn_use_x"></i></button>
                                        <button class="inv_btn_throwaway inv_btn_item" @click="throwaway(item,0)"><i class="fas fa-trash-alt inv_btn_throwaway_x"></i></button>
                                    </template>
                                    <template v-else-if="playerData.giveItem">
                                        <button class="inv_btn_use inv_btn_item" @click="giveItemPlayer(item)"><i class="fas fa-plus inv_btn_use_x"></i></button>
                                        <button class="inv_btn_throwaway inv_btn_item" @click="throwaway(item,0)"><i class="fas fa-trash-alt inv_btn_throwaway_x"></i></button>
                                    </template>
                                    <template v-else>
                                        <button class="inv_btn_throwaway inv_btn_item" @click="throwaway(item,0)"><i class="fas fa-trash-alt inv_btn_throwaway_x"></i></button>
                                    </template>
                                </div>

                            </div>
                        </template>
                        <!-- Item Ende -->

                    </div>
                    <!-- Core Ende -->
                </div>

                <div class="d-flex inv_bg_icons">
                    <button @click="showPerso()" class="inv_btn inv_btn_first"><i
                            class="fas fa-id-card inv_id_icon"></i></button>
                    <button @click="showLicense()" class="inv_btn"><i
                            class="fas fa-id-card-alt inv_id_icon"></i></button>
                    <!-- SEARCHUI 15.12.2026 (Betreiber): Schlüssel und Kleidung nur im eigenen Inventar, nicht beim Durchsuchen -->
                    <button v-if="playerData.ownInventory" @click="showKeys()" class="inv_btn"><i
                            class="fas fa-key inv_id_icon"></i></button>
                    <button v-if="playerData.ownInventory" @click="showClothMenu()" class="inv_btn"><i
                            class="fas fa-tshirt inv_id_icon"></i></button>
                    <!-- UIFIX 18.12.2026 (Betreiber: „unten jetzt 2 $ zeichen“): Symbol und Betrag in einem Feld, ohne zweites „$“ -->
                    <button class="inv_btn inv_btn_dollar inv_btn_last"><i class="fas fa-dollar-sign inv_id_icon_dollar"></i>{{ $money(playerData.money) }}</button>

                    <!-- DISABLED <button class="inv_btn"><i class="fas fa-tshirt inv_id_icon"></i></button>
                    <button class="inv_btn inv_btn_last"><i class="fas fa-key inv_id_icon"></i></button>
                    <button class="inv_btn"><i class="fas fa-graduation-cap inv_id_icon"></i></button> -->
                </div>
                <!-- INVACT2 16.12.2026 (Betreiber: „nicht runterscrollen müssen“): Aktionen des angeklickten Items fest an der Stelle der Leiste „Waffe wegwerfen“ (die solange ausgeblendet ist), außerhalb des Scrollbereichs -->
                <div v-if="slotMenu && !dragSlot" class="slot_actions slot_actions_bar">
                    <div class="slot_actions_title">
                        <span>{{ slotMenu.item ? slotMenu.item.name : 'Gegenstand' }} <small>({{ slotMenu.amount }}x)</small></span>
                        <i class="fas fa-times slot_actions_close" title="Schließen" @click="slotMenu = null"></i>
                    </div>
                    <div class="slot_actions_buttons">
                        <button v-if="canUseSlot(slotMenu)" class="slot_actions_btn slot_actions_use" @click="slotUse(slotMenu)"><i class="fas fa-hand-pointer"></i> Benutzen</button>
                        <button v-if="canSplitSlot(slotMenu)" class="slot_actions_btn" @click="slotSplit(slotMenu)"><i class="fas fa-cut"></i> Teilen</button>
                        <!-- WAFFEN2 19.12.2026: Waffe mit Aufsätzen → Basis-Waffe + Aufsatz-Items (Server prüft Platz) -->
                        <button v-if="canRemoveAttachments(slotMenu)" class="slot_actions_btn slot_actions_attach" :title="slotMenu.item.attachments.join(', ')" @click="slotRemoveAttachments(slotMenu)"><i class="fas fa-wrench"></i> Aufsätze entfernen</button>
                        <button v-if="playerData.giveItem && slotMenu.panel === 0" class="slot_actions_btn" @click="slotGive(slotMenu)"><i class="fas fa-hand-holding"></i> Geben</button>
                        <button v-if="canThrowSlot(slotMenu)" class="slot_actions_btn slot_actions_throw" @click="slotThrow(slotMenu)"><i class="fas fa-trash-alt"></i> Wegwerfen</button>
                    </div>
                </div>
                <div v-if="!(slotMenu && !dragSlot)" class="d-flex inv_bg_icons_cash">
                    <button class="inv_btn inv_btn_first inv_btn_warning_l"><i
                            class="fas fa-trash-alt inv_id_icon inv_btn_warning_icon"></i></button>
                    <button class="inv_btn inv_btn_cash inv_btn_warning_r" @click="dropGun()"
                        v-if="playerData.ownInventory">Waffe wegwerfen</button>
                    <button class="inv_btn" v-if="playerData.ownInventory"><i
                            class="fas fa-archive inv_id_icon"></i></button>
                    <button class="inv_btn inv_btn_cash inv_btn_last inv_btn_dismantle" @click="packGun()"
                        v-if="playerData.ownInventory">Waffe zerlegen</button>
                    <!--<button class="inv_btn" v-if="!playerData.ownInventory"><i class="fas fa-trash-alt inv_id_icon"></i></button>-->
                    <button class="inv_btn inv_btn_cash inv_btn_last inv_btn_dismantle inv_btn_warning_r" @click="removeGuns()"
                        v-if="!playerData.ownInventory">Waffe entziehen</button>
                </div>

            </div>
            <!-- Inventar Ende -->

            <!-- Rucksack Anfang -->

            <div class="inv_bg" v-if="playerData.backpack" v-on:mouseover="hoverInventory(1)">

                <div class="inv_top">

                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex">
                                <div class="col-md-12 text-center">
                                    <div class="inv_title"><span class="inv_title_line">Rucksack</span></div>
                                </div>

                            </div>
                        </div>
                    </div>
                </div>

                <div class="inv_content">
                    <!--  v-on:mouseout="hoverInventory(-1)" -->

                    <div class="row m-0">
                        <div class="col-md-12 p-0">
                            <div class="d-flex inv_weight">
                                <div v-if="backpackWeight >= 15" class="inv_layer inv_weight_layer_red"
                                    v-bind:style="{width: backpackBar+'%'}"></div>
                                <div v-if="backpackWeight >= 9 && backpackWeight < 15"
                                    class="inv_layer inv_weight_layer_yellow" v-bind:style="{width: backpackBar+'%'}">
                                </div>
                                <div v-if="backpackWeight < 9" class="inv_layer inv_weight_layer_green"
                                    v-bind:style="{width: backpackBar+'%'}"></div>
                                <div class="inv_label_weight">
                                    {{ backpackWeight.toFixed(2) }}/{{ playerData.maxBackpackWeight.toFixed(2) }}kg
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Core Anfang -->

                    <div class="d-flex flex-column inv_inner">

                        <!-- Blank Item -->
                        <div v-if="dragItem && !dragSlot && !panelLayout(1)" class="d-flex inv_item" v-on:mouseover="hoverInventory(1)">

                            <div class="col-md-2 d-flex" v-on:mouseover="hoverInventory(1)">
                                <div class="inv_img" v-on:mouseover="hoverInventory(1)">
                                    <img class="inv_img_scale" v-on:mouseover="hoverInventory(1)"
                                        :src="path('blank.png')"></div>
                            </div>


                            <div class="col-md-8 d-flex flex-column" v-on:mouseover="hoverInventory(1)">

                                <div class="d-flex inv_item_name" v-on:mouseover="hoverInventory(1)"></div>
                                <div class="d-flex inv_item_info" v-on:mouseover="hoverInventory(1)">
                                    <span class="inv_item_weight" v-on:mouseover="hoverInventory(1)">
                                    </span>
                                    <span class="inv_item_spacer" v-on:mouseover="hoverInventory(1)"></span>
                                    <span class="inv_item_amount" v-on:mouseover="hoverInventory(1)">
                                    </span>
                                </div>

                            </div>
                        </div>
                        <!-- Blank Item Ende -->
                        <!-- Item Anfang -->
                        <!-- SLOTINV Phase 3: Raster, sobald der Server eine Slot-Anordnung liefert (sonst die Liste darunter) -->
                        <SlotGrid v-if="slotLayoutFor('backpack')" :layout="slotLayoutFor('backpack')" :items="playerData.backpackItems || []" :panel="1"
                            :read-only="slotReadOnly()" :source="dragSlot" :target="hoverSlot || slotMenu" @cell-hover="slotHover" @cell-leave="slotLeave"
                            @cell-down="slotMouseDown" @cell-use="slotUse" @cell-menu="slotMenuOpen"></SlotGrid>
                        <div :class="{ slot_list_hidden: !!slotLayoutFor('backpack') }" class="d-flex inv_item inv_item_with_tooltip" v-for="item in playerData.backpackItems" :key="item.id"
                            v-on:mouseover="hoverInventory(1)"
                            @mouseenter="hoveredEvidenceItem = (item.id === 375) ? item : null"
                            @mouseleave="hoveredEvidenceItem = null"
                            :title="item.id === 375 ? (item.ammoEvidence || 'Keine Beweisdaten.') : null">

                            <div v-if="hoveredEvidenceItem === item && item.id === 375" class="inv_evidence_tooltip inv_evidence_tooltip_below">{{ item.ammoEvidence || 'Keine Beweisdaten.' }}</div>
                            <div class="col-md-2 d-flex" v-on:mousedown="mouseDown(item)">
                                <div class="inv_img" v-on:mousedown="mouseDown(item)">
                                    <img class="inv_img_scale" v-on:mousedown="mouseDown(item)" :src="path(item.image, item.id)"><img v-if="officerSeal(item)" class="item_seal" src="icons/officer-seal.svg" title="Beamtenausrüstung" draggable="false">
                                </div>
                            </div>


                            <div class="col-md-9 d-flex flex-column" v-on:mousedown="mouseDown(item)"
                                v-on:mouseover="hoverInventory(1)">

                                <div class="d-flex inv_item_name" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(1)">{{ item.name }}</div>
                                <div class="d-flex inv_item_info" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(1)">
                                    <span class="inv_item_weight" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(1)"><i class="inv_icon fas fa-weight-hanging"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(1)"></i>
                                        {{ (item.weight*item.amount).toFixed(2) }}kg</span>
                                    <span class="inv_item_spacer" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(1)">|</span>
                                    <span class="inv_item_amount" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(1)"><i class="inv_icon fas fa-archive"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(1)"></i>
                                        x{{ item.amount }}</span>
                                </div>

                            </div>

                            <div class="col-md-1 d-flex p-0">
                                <button class="inv_btn_throwaway" v-if="!playerData.giveItem"
                                    @click="throwaway(item,1)"><i
                                        class="fas fa-trash-alt inv_btn_throwaway_x"></i></button>
                            </div>

                        </div>
                        <!-- Item Ende -->

                    </div>
                    <!-- Core Ende -->

                </div>
            </div>
            <!-- Rucksack Ende -->

            <!-- Kofferraum Anfang -->

            <div class="inv_bg" v-if="playerData.trunk" v-on:mouseover="hoverInventory(2)">

                <div class="inv_top">

                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex">
                                <div class="col-md-12 text-center">
                                    <div class="inv_title"><span class="inv_title_line">Fahrzeug</span></div>
                                </div>

                            </div>
                        </div>
                    </div>
                </div>

                <div class="inv_content">

                    <div class="row m-0">
                        <div class="col-md-12 p-0">
                            <div class="d-flex inv_weight">
                                <div v-if="trunkWeight >= parseInt((playerData.trunkMaxWeight/4)*3)"
                                    class="inv_layer inv_weight_layer_red" v-bind:style="{width: trunkBar+'%'}"></div>
                                <div v-if="trunkWeight >= (playerData.trunkMaxWeight/4) && trunkWeight < parseInt((playerData.trunkMaxWeight/4)*3)"
                                    class="inv_layer inv_weight_layer_yellow" v-bind:style="{width: trunkBar+'%'}">
                                </div>
                                <div v-if="trunkWeight < (playerData.trunkMaxWeight/4)"
                                    class="inv_layer inv_weight_layer_green" v-bind:style="{width: trunkBar+'%'}"></div>
                                <div class="inv_label_weight">
                                    {{ trunkWeight.toFixed(2) }}/{{ parseInt(playerData.trunkMaxWeight) }}kg</div>
                            </div>
                        </div>
                    </div>

                    <!-- Core Anfang -->

                    <div class="d-flex flex-column inv_inner">

                        <!-- Blank Item -->
                        <div v-if="dragItem && !dragSlot && !panelLayout(2)" class="d-flex inv_item" v-on:mouseover="hoverInventory(2)">

                            <div class="col-md-2 d-flex" v-on:mouseover="hoverInventory(2)">
                                <div class="inv_img" v-on:mouseover="hoverInventory(2)">
                                    <img class="inv_img_scale" v-on:mouseover="hoverInventory(2)"
                                        :src="path('blank.png')"></div>
                            </div>


                            <div class="col-md-8 d-flex flex-column" v-on:mouseover="hoverInventory(2)">

                                <div class="d-flex inv_item_name" v-on:mouseover="hoverInventory(2)"></div>
                                <div class="d-flex inv_item_info" v-on:mouseover="hoverInventory(2)">
                                    <span class="inv_item_weight" v-on:mouseover="hoverInventory(2)">
                                    </span>
                                    <span class="inv_item_spacer" v-on:mouseover="hoverInventory(2)"></span>
                                    <span class="inv_item_amount" v-on:mouseover="hoverInventory(2)">
                                    </span>
                                </div>

                            </div>
                        </div>
                        <!-- Blank Item Ende -->
                        <!-- Item Anfang -->
                        <!-- SLOTINV Phase 3: Raster, sobald der Server eine Slot-Anordnung liefert (sonst die Liste darunter) -->
                        <SlotGrid v-if="slotLayoutFor('trunk')" :layout="slotLayoutFor('trunk')" :items="playerData.trunkItems || []" :panel="2"
                            :read-only="slotReadOnly()" :source="dragSlot" :target="hoverSlot || slotMenu" @cell-hover="slotHover" @cell-leave="slotLeave"
                            @cell-down="slotMouseDown" @cell-use="slotUse" @cell-menu="slotMenuOpen"></SlotGrid>
                        <div :class="{ slot_list_hidden: !!slotLayoutFor('trunk') }" class="d-flex inv_item" v-for="item in playerData.trunkItems" :key="item.id"
                            v-on:mouseover="hoverInventory(2)">

                            <div class="col-md-2 d-flex" v-on:mousedown="mouseDown(item)">
                                <div class="inv_img" v-on:mousedown="mouseDown(item)">
                                    <img class="inv_img_scale" v-on:mousedown="mouseDown(item)" :src="path(item.image, item.id)"><img v-if="officerSeal(item)" class="item_seal" src="icons/officer-seal.svg" title="Beamtenausrüstung" draggable="false">
                                </div>
                            </div>


                            <div class="col-md-9 d-flex flex-column" v-on:mousedown="mouseDown(item)"
                                v-on:mouseover="hoverInventory(2)">

                                <div class="d-flex inv_item_name" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(2)">{{ item.name }}</div>
                                <div class="d-flex inv_item_info" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(2)">
                                    <span class="inv_item_weight" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(2)"><i class="inv_icon fas fa-weight-hanging"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(2)"></i>
                                        {{ (item.weight*item.amount).toFixed(2) }}kg</span>
                                    <span class="inv_item_spacer" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(2)">|</span>
                                    <span class="inv_item_amount" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(2)"><i class="inv_icon fas fa-archive"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(2)"></i>
                                        x{{ item.amount }}</span>
                                </div>

                            </div>

                            <div class="col-md-1 d-flex p-0">
                                <button class="inv_btn_throwaway" v-if="!playerData.giveItem"
                                    @click="throwaway(item,2)"><i
                                        class="fas fa-trash-alt inv_btn_throwaway_x"></i></button>
                            </div>

                        </div>
                        <!-- Item Ende -->
                    </div>
                    <!-- Core Ende -->
                </div>
            </div>
            <!-- Kofferraum Ende -->

            <!-- Fraklager Anfang -->

            <div class="inv_bg" v-if="playerData.frac" v-on:mouseover="hoverInventory(3)">

                <div class="inv_top">

                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex">
                                <div class="col-md-12 text-center">
                                    <div class="inv_title"><span class="inv_title_line">Lager</span></div>
                                </div>

                            </div>
                        </div>
                    </div>
                </div>

                <div class="inv_content">

                    <div class="row m-0">
                        <div class="col-md-12 p-0">
                            <div class="d-flex inv_weight">
                                <div v-if="fracWeight >= 400" class="inv_layer inv_weight_layer_red"
                                    v-bind:style="{width: fracBar+'%'}"></div>
                                <div v-if="fracWeight >= 150 && fracWeight < 400"
                                    class="inv_layer inv_weight_layer_yellow" v-bind:style="{width: fracBar+'%'}"></div>
                                <div v-if="fracWeight < 150" class="inv_layer inv_weight_layer_green"
                                    v-bind:style="{width: fracBar+'%'}"></div>
                                <div class="inv_label_weight">
                                    {{ fracWeight != 0 ? fracWeight.toFixed(2) : 0.00 }}/{{ playerData.fracMaxWeight }}kg
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Core Anfang -->

                    <div class="d-flex flex-column inv_inner">

                        <!-- Blank Item -->
                        <div v-if="dragItem && !dragSlot && !panelLayout(3)" class="d-flex inv_item" v-on:mouseover="hoverInventory(3)">

                            <div class="col-md-2 d-flex" v-on:mouseover="hoverInventory(3)">
                                <div class="inv_img" v-on:mouseover="hoverInventory(3)">
                                    <img class="inv_img_scale" v-on:mouseover="hoverInventory(3)"
                                        :src="path('blank.png')"></div>
                            </div>


                            <div class="col-md-8 d-flex flex-column" v-on:mouseover="hoverInventory(3)">

                                <div class="d-flex inv_item_name" v-on:mouseover="hoverInventory(3)"></div>
                                <div class="d-flex inv_item_info" v-on:mouseover="hoverInventory(3)">
                                    <span class="inv_item_weight" v-on:mouseover="hoverInventory(3)">
                                    </span>
                                    <span class="inv_item_spacer" v-on:mouseover="hoverInventory(3)"></span>
                                    <span class="inv_item_amount" v-on:mouseover="hoverInventory(3)">
                                    </span>
                                </div>

                            </div>
                        </div>
                        <!-- Blank Item Ende -->
                        <!-- Item Anfang -->
                        <!-- SLOTINV Phase 3: Raster, sobald der Server eine Slot-Anordnung liefert (sonst die Liste darunter) -->
                        <SlotGrid v-if="slotLayoutFor('frac')" :layout="slotLayoutFor('frac')" :items="playerData.fracItems || []" :panel="3"
                            :read-only="slotReadOnly()" :source="dragSlot" :target="hoverSlot || slotMenu" @cell-hover="slotHover" @cell-leave="slotLeave"
                            @cell-down="slotMouseDown" @cell-use="slotUse" @cell-menu="slotMenuOpen"></SlotGrid>
                        <div :class="{ slot_list_hidden: !!slotLayoutFor('frac') }" class="d-flex inv_item" v-for="item in playerData.fracItems" :key="item.id"
                            v-on:mouseover="hoverInventory(3)">

                            <div class="col-md-2 d-flex" v-on:mousedown="mouseDown(item)">
                                <div class="inv_img" v-on:mousedown="mouseDown(item)">
                                    <img class="inv_img_scale" v-on:mousedown="mouseDown(item)" :src="path(item.image, item.id)"><img v-if="officerSeal(item)" class="item_seal" src="icons/officer-seal.svg" title="Beamtenausrüstung" draggable="false">
                                </div>
                            </div>


                            <div class="col-md-9 d-flex flex-column" v-on:mousedown="mouseDown(item)"
                                v-on:mouseover="hoverInventory(3)">

                                <div class="d-flex inv_item_name" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(3)">{{ item.name }}</div>
                                <div class="d-flex inv_item_info" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(3)">
                                    <span class="inv_item_weight" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(3)"><i class="inv_icon fas fa-weight-hanging"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(3)"></i>
                                        {{ (item.weight*item.amount).toFixed(2) }}kg</span>
                                    <span class="inv_item_spacer" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(3)">|</span>
                                    <span class="inv_item_amount" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(3)"><i class="inv_icon fas fa-archive"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(3)"></i>
                                        x{{ item.amount }}</span>
                                </div>

                            </div>

                            <div class="col-md-1 d-flex p-0">
                                <button class="inv_btn_throwaway" v-if="!playerData.giveItem"
                                    @click="throwaway(item,3)"><i
                                        class="fas fa-trash-alt inv_btn_throwaway_x"></i></button>
                            </div>

                        </div>
                        <!-- Item Ende -->
                    </div>
                    <!-- Core Ende -->
                </div>
            </div>
            <!-- Fraklager Ende -->
            <!-- Labor Anfang -->

            <div class="inv_bg" v-if="playerData.lab" v-on:mouseover="hoverInventory(4)">

                <div class="inv_top">

                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex">
                                <div class="col-md-12 text-center">
                                    <div class="inv_title"><span class="inv_title_line">Labor</span></div>
                                </div>

                            </div>
                        </div>
                    </div>
                </div>

                <div class="inv_content">

                    <div class="row m-0">
                        <div class="col-md-12 p-0">
                            <div class="d-flex inv_weight">
                                <div v-if="labWeight >= 150" class="inv_layer inv_weight_layer_red"
                                    v-bind:style="{width: labBar+'%'}"></div>
                                <div v-if="labWeight >= 50 && labWeight < 150" class="inv_layer inv_weight_layer_yellow"
                                    v-bind:style="{width: labBar+'%'}"></div>
                                <div v-if="labWeight < 50" class="inv_layer inv_weight_layer_green"
                                    v-bind:style="{width: labBar+'%'}"></div>
                                <div class="inv_label_weight">{{ labWeight != 0 ? labWeight.toFixed(2) : 0.00 }}/80kg
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Core Anfang -->

                    <div class="d-flex flex-column inv_inner">

                        <!-- Blank Item -->
                        <div v-if="dragItem && !dragSlot && !panelLayout(4)" class="d-flex inv_item" v-on:mouseover="hoverInventory(4)">

                            <div class="col-md-2 d-flex" v-on:mouseover="hoverInventory(4)">
                                <div class="inv_img" v-on:mouseover="hoverInventory(4)">
                                    <img class="inv_img_scale" v-on:mouseover="hoverInventory(4)"
                                        :src="path('blank.png')"></div>
                            </div>


                            <div class="col-md-8 d-flex flex-column" v-on:mouseover="hoverInventory(4)">

                                <div class="d-flex inv_item_name" v-on:mouseover="hoverInventory(4)"></div>
                                <div class="d-flex inv_item_info" v-on:mouseover="hoverInventory(4)">
                                    <span class="inv_item_weight" v-on:mouseover="hoverInventory(4)">
                                    </span>
                                    <span class="inv_item_spacer" v-on:mouseover="hoverInventory(4)"></span>
                                    <span class="inv_item_amount" v-on:mouseover="hoverInventory(4)">
                                    </span>
                                </div>

                            </div>
                        </div>
                        <!-- Blank Item Ende -->
                        <!-- Item Anfang -->
                        <!-- SLOTINV Phase 5: Raster ohne gespeicherte Anordnung (Ziehen/Wegwerfen über die bisherigen Events) -->
                        <SlotGrid v-if="slotLayoutFor('lab')" :layout="slotLayoutFor('lab')" :items="playerData.labItems" :panel="4"
                            :read-only="slotReadOnly()" :source="dragSlot" :target="hoverSlot || slotMenu" @cell-hover="slotHover" @cell-leave="slotLeave"
                            @cell-down="slotMouseDown" @cell-use="slotUse" @cell-menu="slotMenuOpen"></SlotGrid>
                        <div :class="{ slot_list_hidden: !!slotLayoutFor('lab') }" class="d-flex inv_item" v-for="item in playerData.labItems" :key="item.id"
                            v-on:mouseover="hoverInventory(4)">

                            <div class="col-md-2 d-flex" v-on:mousedown="mouseDown(item)">
                                <div class="inv_img" v-on:mousedown="mouseDown(item)">
                                    <img class="inv_img_scale" v-on:mousedown="mouseDown(item)" :src="path(item.image, item.id)"><img v-if="officerSeal(item)" class="item_seal" src="icons/officer-seal.svg" title="Beamtenausrüstung" draggable="false">
                                </div>
                            </div>


                            <div class="col-md-9 d-flex flex-column" v-on:mousedown="mouseDown(item)"
                                v-on:mouseover="hoverInventory(4)">

                                <div class="d-flex inv_item_name" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(4)">{{ item.name }}</div>
                                <div class="d-flex inv_item_info" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(4)">
                                    <span class="inv_item_weight" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(4)"><i class="inv_icon fas fa-weight-hanging"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(4)"></i>
                                        {{ (item.weight*item.amount).toFixed(2) }}kg</span>
                                    <span class="inv_item_spacer" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(4)">|</span>
                                    <span class="inv_item_amount" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(4)"><i class="inv_icon fas fa-archive"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(4)"></i>
                                        x{{ item.amount }}</span>
                                </div>

                            </div>

                            <div class="col-md-1 d-flex p-0">
                                <button class="inv_btn_throwaway" v-if="!playerData.giveItem"
                                    @click="throwaway(item,4)"><i
                                        class="fas fa-trash-alt inv_btn_throwaway_x"></i></button>
                            </div>

                        </div>
                        <!-- Item Ende -->
                    </div>
                    <!-- Core Ende -->
                </div>
            </div>
            <!-- Labor Ende -->
            <!-- Human Labs Anfang -->

            <div class="inv_bg" v-if="playerData.humanLab" v-on:mouseover="hoverInventory(5)">

                <div class="inv_top">

                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex">
                                <div class="col-md-12 text-center">
                                    <div class="inv_title"><span class="inv_title_line">Human Labs</span></div>
                                </div>

                            </div>
                        </div>
                    </div>
                </div>

                <div class="inv_content">

                    <div class="row m-0">
                        <div class="col-md-12 p-0">
                            <div class="d-flex inv_weight">
                                <div class="inv_label_weight">
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Core Anfang -->

                    <div class="d-flex flex-column inv_inner">

                        <!-- Blank Item -->
                        <div v-if="dragItem && !dragSlot && !panelLayout(5)" class="d-flex inv_item" v-on:mouseover="hoverInventory(5)">

                            <div class="col-md-2 d-flex" v-on:mouseover="hoverInventory(5)">
                                <div class="inv_img" v-on:mouseover="hoverInventory(5)">
                                    <img class="inv_img_scale" v-on:mouseover="hoverInventory(5)"
                                        :src="path('blank.png')"></div>
                            </div>


                            <div class="col-md-8 d-flex flex-column" v-on:mouseover="hoverInventory(5)">

                                <div class="d-flex inv_item_name" v-on:mouseover="hoverInventory(5)"></div>
                                <div class="d-flex inv_item_info" v-on:mouseover="hoverInventory(5)">
                                    <span class="inv_item_weight" v-on:mouseover="hoverInventory(5)">
                                    </span>
                                    <span class="inv_item_spacer" v-on:mouseover="hoverInventory(5)"></span>
                                    <span class="inv_item_amount" v-on:mouseover="hoverInventory(5)">
                                    </span>
                                </div>

                            </div>
                        </div>
                        <!-- Blank Item Ende -->
                        <!-- Item Anfang -->
                        <!-- SLOTINV Phase 5: Raster ohne gespeicherte Anordnung (Ziehen/Wegwerfen über die bisherigen Events) -->
                        <SlotGrid v-if="slotLayoutFor('humanLab')" :layout="slotLayoutFor('humanLab')" :items="playerData.humanLabItems" :panel="5"
                            :read-only="slotReadOnly()" :source="dragSlot" :target="hoverSlot || slotMenu" @cell-hover="slotHover" @cell-leave="slotLeave"
                            @cell-down="slotMouseDown" @cell-use="slotUse" @cell-menu="slotMenuOpen"></SlotGrid>
                        <div :class="{ slot_list_hidden: !!slotLayoutFor('humanLab') }" class="d-flex inv_item" v-for="item in playerData.humanLabItems" :key="item.id"
                            v-on:mouseover="hoverInventory(5)">

                            <div class="col-md-2 d-flex" v-on:mousedown="mouseDown(item)">
                                <div class="inv_img" v-on:mousedown="mouseDown(item)">
                                    <img class="inv_img_scale" v-on:mousedown="mouseDown(item)" :src="path(item.image, item.id)"><img v-if="officerSeal(item)" class="item_seal" src="icons/officer-seal.svg" title="Beamtenausrüstung" draggable="false">
                                </div>
                            </div>


                            <div class="col-md-9 d-flex flex-column" v-on:mousedown="mouseDown(item)"
                                v-on:mouseover="hoverInventory(5)">

                                <div class="d-flex inv_item_name" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(5)">{{ item.name }}</div>
                                <div class="d-flex inv_item_info" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(5)">
                                    <span class="inv_item_weight" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(5)"><i class="inv_icon fas fa-weight-hanging"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(5)"></i>
                                        {{ (item.weight*item.amount).toFixed(2) }}kg</span>
                                    <span class="inv_item_spacer" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(5)">|</span>
                                    <span class="inv_item_amount" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(5)"><i class="inv_icon fas fa-archive"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(5)"></i>
                                        x{{ item.amount }}</span>
                                </div>

                            </div>

                            <div class="col-md-1 d-flex p-0">
                                <button class="inv_btn_throwaway" v-if="!playerData.giveItem"
                                    @click="throwaway(item,5)"><i
                                        class="fas fa-trash-alt inv_btn_throwaway_x"></i></button>
                            </div>

                        </div>
                        <!-- Item Ende -->
                    </div>
                    <!-- Core Ende -->
                </div>
            </div>
            <!-- Human Labs Ende -->
            <!-- Staatsbank Anfang -->

            <div class="inv_bg" v-if="playerData.stateBank" v-on:mouseover="hoverInventory(6)">

                <div class="inv_top">

                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex">
                                <div class="col-md-12 text-center">
                                    <div class="inv_title"><span class="inv_title_line">Schließfach</span></div>
                                </div>

                            </div>
                        </div>
                    </div>
                </div>

                <div class="inv_content">

                    <div class="row m-0">
                        <div class="col-md-12 p-0">
                            <div class="d-flex inv_weight">
                                <div class="inv_label_weight">
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- Core Anfang -->

                    <div class="d-flex flex-column inv_inner">

                        <!-- Blank Item -->
                        <div v-if="dragItem && !dragSlot && !panelLayout(6)" class="d-flex inv_item" v-on:mouseover="hoverInventory(6)">

                            <div class="col-md-2 d-flex" v-on:mouseover="hoverInventory(6)">
                                <div class="inv_img" v-on:mouseover="hoverInventory(6)">
                                    <img class="inv_img_scale" v-on:mouseover="hoverInventory(6)"
                                        :src="path('blank.png')"></div>
                            </div>


                            <div class="col-md-8 d-flex flex-column" v-on:mouseover="hoverInventory(6)">

                                <div class="d-flex inv_item_name" v-on:mouseover="hoverInventory(6)"></div>
                                <div class="d-flex inv_item_info" v-on:mouseover="hoverInventory(6)">
                                    <span class="inv_item_weight" v-on:mouseover="hoverInventory(6)">
                                    </span>
                                    <span class="inv_item_spacer" v-on:mouseover="hoverInventory(6)"></span>
                                    <span class="inv_item_amount" v-on:mouseover="hoverInventory(6)">
                                    </span>
                                </div>

                            </div>
                        </div>
                        <!-- Blank Item Ende -->
                        <!-- Item Anfang -->
                        <!-- SLOTINV Phase 5: Raster ohne gespeicherte Anordnung (Ziehen/Wegwerfen über die bisherigen Events) -->
                        <SlotGrid v-if="slotLayoutFor('stateBank')" :layout="slotLayoutFor('stateBank')" :items="playerData.stateBankItems" :panel="6"
                            :read-only="slotReadOnly()" :source="dragSlot" :target="hoverSlot || slotMenu" @cell-hover="slotHover" @cell-leave="slotLeave"
                            @cell-down="slotMouseDown" @cell-use="slotUse" @cell-menu="slotMenuOpen"></SlotGrid>
                        <div :class="{ slot_list_hidden: !!slotLayoutFor('stateBank') }" class="d-flex inv_item" v-for="item in playerData.stateBankItems" :key="item.id"
                            v-on:mouseover="hoverInventory(6)">

                            <div class="col-md-2 d-flex" v-on:mousedown="mouseDown(item)">
                                <div class="inv_img" v-on:mousedown="mouseDown(item)">
                                    <img class="inv_img_scale" v-on:mousedown="mouseDown(item)" :src="path(item.image, item.id)"><img v-if="officerSeal(item)" class="item_seal" src="icons/officer-seal.svg" title="Beamtenausrüstung" draggable="false">
                                </div>
                            </div>


                            <div class="col-md-9 d-flex flex-column" v-on:mousedown="mouseDown(item)"
                                v-on:mouseover="hoverInventory(6)">

                                <div class="d-flex inv_item_name" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(6)">{{ item.name }}</div>
                                <div class="d-flex inv_item_info" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(6)">
                                    <span class="inv_item_weight" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(6)"><i class="inv_icon fas fa-weight-hanging"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(6)"></i>
                                        {{ (item.weight*item.amount).toFixed(2) }}kg</span>
                                    <span class="inv_item_spacer" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(6)">|</span>
                                    <span class="inv_item_amount" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(6)"><i class="inv_icon fas fa-archive"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(6)"></i>
                                        x{{ item.amount }}</span>
                                </div>

                            </div>

                            <div class="col-md-1 d-flex p-0">
                                <button class="inv_btn_throwaway" v-if="!playerData.giveItem"
                                    @click="throwaway(item,6)"><i
                                        class="fas fa-trash-alt inv_btn_throwaway_x"></i></button>
                            </div>

                        </div>
                        <!-- Item Ende -->
                    </div>
                    <!-- Core Ende -->
                </div>
            </div>
            <!-- Staatsbank Ende -->
            <!-- Camper Anfang -->

            <div class="inv_bg" v-if="playerData.camperInv" v-on:mouseover="hoverInventory(7)">

                <div class="inv_top">

                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex">
                                <div class="col-md-12 text-center">
                                    <div class="inv_title"><span class="inv_title_line">Camper</span></div>
                                </div>

                            </div>
                        </div>
                    </div>
                </div>

                <div class="inv_content">

                    <div class="row m-0">
                        <div class="col-md-12 p-0">
                            <div class="d-flex inv_weight">
                                <div v-if="camperWeight >= parseInt((80/4)*3)" class="inv_layer inv_weight_layer_red"
                                    v-bind:style="{width: camperBar+'%'}"></div>
                                <div v-if="camperWeight >= (80/4) && camperWeight < parseInt((80/4)*3)"
                                    class="inv_layer inv_weight_layer_yellow" v-bind:style="{width: camperBar+'%'}">
                                </div>
                                <div v-if="camperWeight < (80/4)" class="inv_layer inv_weight_layer_green"
                                    v-bind:style="{width: camperBar+'%'}"></div>
                                <div class="inv_label_weight">
                                    {{ camperWeight.toFixed(2) }}/{{ parseInt(80) }}kg</div>
                            </div>
                        </div>
                    </div>

                    <!-- Core Anfang -->

                    <div class="d-flex flex-column inv_inner">

                        <!-- Blank Item -->
                        <div v-if="dragItem && !dragSlot && !panelLayout(7)" class="d-flex inv_item" v-on:mouseover="hoverInventory(7)">

                            <div class="col-md-2 d-flex" v-on:mouseover="hoverInventory(7)">
                                <div class="inv_img" v-on:mouseover="hoverInventory(7)">
                                    <img class="inv_img_scale" v-on:mouseover="hoverInventory(7)"
                                        :src="path('blank.png')"></div>
                            </div>


                            <div class="col-md-8 d-flex flex-column" v-on:mouseover="hoverInventory(7)">

                                <div class="d-flex inv_item_name" v-on:mouseover="hoverInventory(7)"></div>
                                <div class="d-flex inv_item_info" v-on:mouseover="hoverInventory(7)">
                                    <span class="inv_item_weight" v-on:mouseover="hoverInventory(7)">
                                    </span>
                                    <span class="inv_item_spacer" v-on:mouseover="hoverInventory(7)"></span>
                                    <span class="inv_item_amount" v-on:mouseover="hoverInventory(7)">
                                    </span>
                                </div>

                            </div>
                        </div>
                        <!-- Blank Item Ende -->
                        <!-- Item Anfang -->
                        <!-- SLOTINV Phase 3: Raster, sobald der Server eine Slot-Anordnung liefert (sonst die Liste darunter) -->
                        <SlotGrid v-if="slotLayoutFor('camper')" :layout="slotLayoutFor('camper')" :items="playerData.camperItems || []" :panel="7"
                            :read-only="slotReadOnly()" :source="dragSlot" :target="hoverSlot || slotMenu" @cell-hover="slotHover" @cell-leave="slotLeave"
                            @cell-down="slotMouseDown" @cell-use="slotUse" @cell-menu="slotMenuOpen"></SlotGrid>
                        <div :class="{ slot_list_hidden: !!slotLayoutFor('camper') }" class="d-flex inv_item" v-for="item in playerData.camperItems" :key="item.id"
                            v-on:mouseover="hoverInventory(7)">

                            <div class="col-md-2 d-flex" v-on:mousedown="mouseDown(item)">
                                <div class="inv_img" v-on:mousedown="mouseDown(item)">
                                    <img class="inv_img_scale" v-on:mousedown="mouseDown(item)" :src="path(item.image, item.id)"><img v-if="officerSeal(item)" class="item_seal" src="icons/officer-seal.svg" title="Beamtenausrüstung" draggable="false">
                                </div>
                            </div>


                            <div class="col-md-9 d-flex flex-column" v-on:mousedown="mouseDown(item)"
                                v-on:mouseover="hoverInventory(7)">

                                <div class="d-flex inv_item_name" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(7)">{{ item.name }}</div>
                                <div class="d-flex inv_item_info" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(7)">
                                    <span class="inv_item_weight" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(7)"><i class="inv_icon fas fa-weight-hanging"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(7)"></i>
                                        {{ (item.weight*item.amount).toFixed(2) }}kg</span>
                                    <span class="inv_item_spacer" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(7)">|</span>
                                    <span class="inv_item_amount" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(7)"><i class="inv_icon fas fa-archive"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(7)"></i>
                                        x{{ item.amount }}</span>
                                </div>

                            </div>

                            <div class="col-md-1 d-flex p-0">
                                <button class="inv_btn_throwaway" v-if="!playerData.giveItem"
                                    @click="throwaway(item,7)"><i
                                        class="fas fa-trash-alt inv_btn_throwaway_x"></i></button>
                            </div>

                        </div>
                        <!-- Item Ende -->
                    </div>
                    <!-- Core Ende -->
                </div>
            </div>
            <!-- Camper Ende -->
            <!-- Lager Anfang -->

            <div class="inv_bg" v-if="playerData.storageInv" v-on:mouseover="hoverInventory(8)">

                <div class="inv_top">

                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex">
                                <div class="col-md-12 text-center">
                                    <div class="inv_title"><span class="inv_title_line">Lager</span></div>
                                </div>

                            </div>
                        </div>
                    </div>
                </div>

                <div class="inv_content">

                    <div class="row m-0">
                        <div class="col-md-12 p-0">
                            <div class="d-flex inv_weight">
                                <div v-if="storageWeight >= parseInt((playerData.storageMax/4)*3)"
                                    class="inv_layer inv_weight_layer_red" v-bind:style="{width: storageBar+'%'}"></div>
                                <div v-if="storageWeight >= (playerData.storageMax/4) && storageWeight < parseInt((playerData.storageMax/4)*3)"
                                    class="inv_layer inv_weight_layer_yellow" v-bind:style="{width: storageBar+'%'}">
                                </div>
                                <div v-if="storageWeight < (playerData.storageMax/4)"
                                    class="inv_layer inv_weight_layer_green" v-bind:style="{width: storageBar+'%'}">
                                </div>
                                <div class="inv_label_weight">
                                    {{ storageWeight.toFixed(2) }}/{{ parseInt(playerData.storageMax) }}kg</div>
                            </div>
                        </div>
                    </div>

                    <!-- Core Anfang -->

                    <div class="d-flex flex-column inv_inner">

                        <!-- Blank Item -->
                        <div v-if="dragItem && !dragSlot && !panelLayout(8)" class="d-flex inv_item" v-on:mouseover="hoverInventory(8)">

                            <div class="col-md-2 d-flex" v-on:mouseover="hoverInventory(8)">
                                <div class="inv_img" v-on:mouseover="hoverInventory(8)">
                                    <img class="inv_img_scale" v-on:mouseover="hoverInventory(8)"
                                        :src="path('blank.png')"></div>
                            </div>


                            <div class="col-md-8 d-flex flex-column" v-on:mouseover="hoverInventory(8)">

                                <div class="d-flex inv_item_name" v-on:mouseover="hoverInventory(8)"></div>
                                <div class="d-flex inv_item_info" v-on:mouseover="hoverInventory(8)">
                                    <span class="inv_item_weight" v-on:mouseover="hoverInventory(8)">
                                    </span>
                                    <span class="inv_item_spacer" v-on:mouseover="hoverInventory(8)"></span>
                                    <span class="inv_item_amount" v-on:mouseover="hoverInventory(8)">
                                    </span>
                                </div>

                            </div>
                        </div>
                        <!-- Blank Item Ende -->
                        <!-- Item Anfang -->
                        <!-- SLOTINV Phase 3: Raster, sobald der Server eine Slot-Anordnung liefert (sonst die Liste darunter) -->
                        <SlotGrid v-if="slotLayoutFor('storage')" :layout="slotLayoutFor('storage')" :items="playerData.storageItems || []" :panel="8"
                            :read-only="slotReadOnly()" :source="dragSlot" :target="hoverSlot || slotMenu" @cell-hover="slotHover" @cell-leave="slotLeave"
                            @cell-down="slotMouseDown" @cell-use="slotUse" @cell-menu="slotMenuOpen"></SlotGrid>
                        <div :class="{ slot_list_hidden: !!slotLayoutFor('storage') }" class="d-flex inv_item" v-for="item in playerData.storageItems" :key="item.id"
                            v-on:mouseover="hoverInventory(8)">

                            <div class="col-md-2 d-flex" v-on:mousedown="mouseDown(item)">
                                <div class="inv_img" v-on:mousedown="mouseDown(item)">
                                    <img class="inv_img_scale" v-on:mousedown="mouseDown(item)" :src="path(item.image, item.id)"><img v-if="officerSeal(item)" class="item_seal" src="icons/officer-seal.svg" title="Beamtenausrüstung" draggable="false">
                                </div>
                            </div>


                            <div class="col-md-9 d-flex flex-column" v-on:mousedown="mouseDown(item)"
                                v-on:mouseover="hoverInventory(8)">

                                <div class="d-flex inv_item_name" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(8)">{{ item.name }}</div>
                                <div class="d-flex inv_item_info" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(8)">
                                    <span class="inv_item_weight" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(8)"><i class="inv_icon fas fa-weight-hanging"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(8)"></i>
                                        {{ (item.weight*item.amount).toFixed(2) }}kg</span>
                                    <span class="inv_item_spacer" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(8)">|</span>
                                    <span class="inv_item_amount" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(8)"><i class="inv_icon fas fa-archive"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(8)"></i>
                                        x{{ item.amount }}</span>
                                </div>

                            </div>

                            <div class="col-md-1 d-flex p-0">
                                <button class="inv_btn_throwaway" v-if="!playerData.giveItem"
                                    @click="throwaway(item,8)"><i
                                        class="fas fa-trash-alt inv_btn_throwaway_x"></i></button>
                            </div>

                        </div>
                        <!-- Item Ende -->
                    </div>
                    <!-- Core Ende -->
                </div>
            </div>
            <!-- Lager Ende -->
            <!-- Automatisiertes Verarbeiten Anfang -->

            <div class="inv_bg" v-if="playerData.workingInv" v-on:mouseover="hoverInventory(9)">

                <div class="inv_top">

                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex">
                                <div class="col-md-12 text-center">
                                    <div class="inv_title"><span
                                            class="inv_title_line">{{ playerData.workingName }}</span></div>
                                </div>

                            </div>
                        </div>
                    </div>
                </div>

                <div class="inv_content">

                    <div class="row m-0">
                        <div class="col-md-12 p-0">
                            <div class="d-flex inv_weight">
                                <div v-if="workingWeight >= parseInt((400/4)*3)" class="inv_layer inv_weight_layer_red"
                                    v-bind:style="{width: workingBar+'%'}"></div>
                                <div v-if="workingWeight >= (400/4) && workingWeight < parseInt((400/4)*3)"
                                    class="inv_layer inv_weight_layer_yellow" v-bind:style="{width: workingBar+'%'}">
                                </div>
                                <div v-if="workingWeight < (400/4)" class="inv_layer inv_weight_layer_green"
                                    v-bind:style="{width: workingBar+'%'}"></div>
                                <div class="inv_label_weight">
                                    {{ workingWeight.toFixed(2) }}/{{ parseInt(400) }}kg</div>
                            </div>
                        </div>
                    </div>

                    <!-- Core Anfang -->

                    <div class="d-flex flex-column inv_inner">

                        <!-- Blank Item -->
                        <div v-if="dragItem && !dragSlot && !panelLayout(9)" class="d-flex inv_item" v-on:mouseover="hoverInventory(9)">

                            <div class="col-md-2 d-flex" v-on:mouseover="hoverInventory(9)">
                                <div class="inv_img" v-on:mouseover="hoverInventory(9)">
                                    <img class="inv_img_scale" v-on:mouseover="hoverInventory(9)"
                                        :src="path('blank.png')"></div>
                            </div>


                            <div class="col-md-8 d-flex flex-column" v-on:mouseover="hoverInventory(9)">

                                <div class="d-flex inv_item_name" v-on:mouseover="hoverInventory(9)"></div>
                                <div class="d-flex inv_item_info" v-on:mouseover="hoverInventory(9)">
                                    <span class="inv_item_weight" v-on:mouseover="hoverInventory(9)">
                                    </span>
                                    <span class="inv_item_spacer" v-on:mouseover="hoverInventory(9)"></span>
                                    <span class="inv_item_amount" v-on:mouseover="hoverInventory(9)">
                                    </span>
                                </div>

                            </div>
                        </div>
                        <!-- Blank Item Ende -->
                        <!-- Item Anfang -->
                        <!-- SLOTINV Phase 3: Raster, sobald der Server eine Slot-Anordnung liefert (sonst die Liste darunter) -->
                        <SlotGrid v-if="slotLayoutFor('working')" :layout="slotLayoutFor('working')" :items="playerData.workingItems || []" :panel="9"
                            :read-only="slotReadOnly()" :source="dragSlot" :target="hoverSlot || slotMenu" @cell-hover="slotHover" @cell-leave="slotLeave"
                            @cell-down="slotMouseDown" @cell-use="slotUse" @cell-menu="slotMenuOpen"></SlotGrid>
                        <div :class="{ slot_list_hidden: !!slotLayoutFor('working') }" class="d-flex inv_item" v-for="item in playerData.workingItems" :key="item.id"
                            v-on:mouseover="hoverInventory(9)">

                            <div class="col-md-2 d-flex" v-on:mousedown="mouseDown(item)">
                                <div class="inv_img" v-on:mousedown="mouseDown(item)">
                                    <img class="inv_img_scale" v-on:mousedown="mouseDown(item)" :src="path(item.image, item.id)"><img v-if="officerSeal(item)" class="item_seal" src="icons/officer-seal.svg" title="Beamtenausrüstung" draggable="false">
                                </div>
                            </div>


                            <div class="col-md-9 d-flex flex-column" v-on:mousedown="mouseDown(item)"
                                v-on:mouseover="hoverInventory(9)">

                                <div class="d-flex inv_item_name" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(9)">{{ item.name }}</div>
                                <div class="d-flex inv_item_info" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(9)">
                                    <span class="inv_item_weight" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(9)"><i class="inv_icon fas fa-weight-hanging"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(9)"></i>
                                        {{ (item.weight*item.amount).toFixed(2) }}kg</span>
                                    <span class="inv_item_spacer" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(9)">|</span>
                                    <span class="inv_item_amount" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(9)"><i class="inv_icon fas fa-archive"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(9)"></i>
                                        x{{ item.amount }}</span>
                                </div>

                            </div>
                            <!--
                            <div class="col-md-1 d-flex p-0">
                                <button class="inv_btn_throwaway" v-if="!playerData.giveItem"
                                    @click="throwaway(item,9)"><i
                                        class="fas fa-trash-alt inv_btn_throwaway_x"></i></button>
                            </div>
                            -->
                        </div>
                        <!-- Item Ende -->
                    </div>
                    <!-- Core Ende -->
                </div>
            </div>
            <!-- Automatisiertes Verarbeiten Ende -->
            <!-- Haus Anfang -->

            <div class="inv_bg" v-if="playerData.houseInv" v-on:mouseover="hoverInventory(10)">

                <div class="inv_top">

                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex">
                                <div class="col-md-12 text-center">
                                    <div class="inv_title"><span
                                            class="inv_title_line">Keller</span></div>
                                </div>

                            </div>
                        </div>
                    </div>
                </div>

                <div class="inv_content">

                    <div class="row m-0">
                        <div class="col-md-12 p-0">
                            <div class="d-flex inv_weight">
                                <div v-if="houseWeight >= parseInt((playerData.houseMax/4)*3)" class="inv_layer inv_weight_layer_red"
                                    v-bind:style="{width: houseBar+'%'}"></div>
                                <div v-if="houseWeight >= (playerData.houseMax/4) && houseWeight < parseInt((playerData.houseMax/4)*3)"
                                    class="inv_layer inv_weight_layer_yellow" v-bind:style="{width: houseBar+'%'}">
                                </div>
                                <div v-if="houseWeight < (playerData.houseMax/4)" class="inv_layer inv_weight_layer_green"
                                    v-bind:style="{width: houseBar+'%'}"></div>
                                <div class="inv_label_weight">
                                    {{ houseWeight.toFixed(2) }}/{{ parseInt(playerData.houseMax) }}kg</div>
                            </div>
                        </div>
                    </div>

                    <!-- Core Anfang -->

                    <div class="d-flex flex-column inv_inner">

                        <!-- Blank Item -->
                        <div v-if="dragItem && !dragSlot && !panelLayout(10)" class="d-flex inv_item" v-on:mouseover="hoverInventory(10)">

                            <div class="col-md-2 d-flex" v-on:mouseover="hoverInventory(10)">
                                <div class="inv_img" v-on:mouseover="hoverInventory(10)">
                                    <img class="inv_img_scale" v-on:mouseover="hoverInventory(10)"
                                        :src="path('blank.png')"></div>
                            </div>


                            <div class="col-md-8 d-flex flex-column" v-on:mouseover="hoverInventory(10)">

                                <div class="d-flex inv_item_name" v-on:mouseover="hoverInventory(10)"></div>
                                <div class="d-flex inv_item_info" v-on:mouseover="hoverInventory(10)">
                                    <span class="inv_item_weight" v-on:mouseover="hoverInventory(10)">
                                    </span>
                                    <span class="inv_item_spacer" v-on:mouseover="hoverInventory(10)"></span>
                                    <span class="inv_item_amount" v-on:mouseover="hoverInventory(10)">
                                    </span>
                                </div>

                            </div>
                        </div>
                        <!-- Blank Item Ende -->
                        <!-- Item Anfang -->
                        <!-- SLOTINV Phase 3: Raster, sobald der Server eine Slot-Anordnung liefert (sonst die Liste darunter) -->
                        <SlotGrid v-if="slotLayoutFor('house')" :layout="slotLayoutFor('house')" :items="playerData.houseItems || []" :panel="10"
                            :read-only="slotReadOnly()" :source="dragSlot" :target="hoverSlot || slotMenu" @cell-hover="slotHover" @cell-leave="slotLeave"
                            @cell-down="slotMouseDown" @cell-use="slotUse" @cell-menu="slotMenuOpen"></SlotGrid>
                        <div :class="{ slot_list_hidden: !!slotLayoutFor('house') }" class="d-flex inv_item" v-for="item in playerData.houseItems" :key="item.id"
                            v-on:mouseover="hoverInventory(10)">

                            <div class="col-md-2 d-flex" v-on:mousedown="mouseDown(item)">
                                <div class="inv_img" v-on:mousedown="mouseDown(item)">
                                    <img class="inv_img_scale" v-on:mousedown="mouseDown(item)" :src="path(item.image, item.id)"><img v-if="officerSeal(item)" class="item_seal" src="icons/officer-seal.svg" title="Beamtenausrüstung" draggable="false">
                                </div>
                            </div>


                            <div class="col-md-9 d-flex flex-column" v-on:mousedown="mouseDown(item)"
                                v-on:mouseover="hoverInventory(10)">

                                <div class="d-flex inv_item_name" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(10)">{{ item.name }}</div>
                                <div class="d-flex inv_item_info" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(10)">
                                    <span class="inv_item_weight" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(10)"><i class="inv_icon fas fa-weight-hanging"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(10)"></i>
                                        {{ (item.weight*item.amount).toFixed(2) }}kg</span>
                                    <span class="inv_item_spacer" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(10)">|</span>
                                    <span class="inv_item_amount" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(10)"><i class="inv_icon fas fa-archive"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(10)"></i>
                                        x{{ item.amount }}</span>
                                </div>

                            </div>
                            <!--
                            <div class="col-md-1 d-flex p-0">
                                <button class="inv_btn_throwaway" v-if="!playerData.giveItem"
                                    @click="throwaway(item,9)"><i
                                        class="fas fa-trash-alt inv_btn_throwaway_x"></i></button>
                            </div>
                            -->
                        </div>
                        <!-- Item Ende -->
                    </div>
                    <!-- Core Ende -->
                </div>
            </div>
            <!-- Haus Ende -->
            <!-- Ausbau-Materiallager (Keller/Garage) Anfang -->
            <div class="inv_bg" v-if="playerData.houseExpansionInv" v-on:mouseover="hoverInventory(17)">
                <div class="inv_top">
                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex">
                                <div class="col-md-12 text-center">
                                    <div class="inv_title"><span class="inv_title_line">Ausbau-Materiallager</span></div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
                <div class="inv_content">
                    <div class="row m-0">
                        <div class="col-md-12 p-0">
                            <div class="d-flex inv_weight">
                                <div v-if="houseExpansionWeight >= parseInt((playerData.houseExpansionMax/4)*3)" class="inv_layer inv_weight_layer_red" v-bind:style="{width: houseExpansionBar+'%'}"></div>
                                <div v-if="houseExpansionWeight >= (playerData.houseExpansionMax/4) && houseExpansionWeight < parseInt((playerData.houseExpansionMax/4)*3)" class="inv_layer inv_weight_layer_yellow" v-bind:style="{width: houseExpansionBar+'%'}"></div>
                                <div v-if="houseExpansionWeight < (playerData.houseExpansionMax/4)" class="inv_layer inv_weight_layer_green" v-bind:style="{width: houseExpansionBar+'%'}"></div>
                                <div class="inv_label_weight">{{ houseExpansionWeight.toFixed(2) }}/{{ parseInt(playerData.houseExpansionMax) }}kg</div>
                            </div>
                        </div>
                    </div>
                    <div class="d-flex flex-column inv_inner">
                        <div v-if="dragItem && !dragSlot && !panelLayout(17)" class="d-flex inv_item" v-on:mouseover="hoverInventory(17)">
                            <div class="col-md-2 d-flex" v-on:mouseover="hoverInventory(17)">
                                <div class="inv_img" v-on:mouseover="hoverInventory(17)">
                                    <img class="inv_img_scale" v-on:mouseover="hoverInventory(17)" :src="path('blank.png')"></div>
                            </div>
                            <div class="col-md-8 d-flex flex-column" v-on:mouseover="hoverInventory(17)">
                                <div class="d-flex inv_item_name" v-on:mouseover="hoverInventory(17)"></div>
                                <div class="d-flex inv_item_info" v-on:mouseover="hoverInventory(17)">
                                    <span class="inv_item_weight" v-on:mouseover="hoverInventory(17)"></span>
                                    <span class="inv_item_spacer" v-on:mouseover="hoverInventory(17)"></span>
                                    <span class="inv_item_amount" v-on:mouseover="hoverInventory(17)"></span>
                                </div>
                            </div>
                        </div>
                        <!-- SLOTINV Phase 3: Raster, sobald der Server eine Slot-Anordnung liefert (sonst die Liste darunter) -->
                        <SlotGrid v-if="slotLayoutFor('houseExpansion')" :layout="slotLayoutFor('houseExpansion')" :items="playerData.houseExpansionItems || []" :panel="17"
                            :read-only="slotReadOnly()" :source="dragSlot" :target="hoverSlot || slotMenu" @cell-hover="slotHover" @cell-leave="slotLeave"
                            @cell-down="slotMouseDown" @cell-use="slotUse" @cell-menu="slotMenuOpen"></SlotGrid>
                        <div :class="{ slot_list_hidden: !!slotLayoutFor('houseExpansion') }" class="d-flex inv_item" v-for="item in playerData.houseExpansionItems" :key="item.id" v-on:mouseover="hoverInventory(17)">
                            <div class="col-md-2 d-flex" v-on:mousedown="mouseDown(item)">
                                <div class="inv_img" v-on:mousedown="mouseDown(item)">
                                    <img class="inv_img_scale" v-on:mousedown="mouseDown(item)" :src="path(item.image, item.id)"><img v-if="officerSeal(item)" class="item_seal" src="icons/officer-seal.svg" title="Beamtenausrüstung" draggable="false">
                                </div>
                            </div>
                            <div class="col-md-9 d-flex flex-column" v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(17)">
                                <div class="d-flex inv_item_name" v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(17)">{{ item.name }}</div>
                                <div class="d-flex inv_item_info" v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(17)">
                                    <span class="inv_item_weight" v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(17)"><i class="inv_icon fas fa-weight-hanging" v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(17)"></i> {{ (item.weight*item.amount).toFixed(2) }}kg</span>
                                    <span class="inv_item_spacer" v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(17)">|</span>
                                    <span class="inv_item_amount" v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(17)"><i class="inv_icon fas fa-archive" v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(17)"></i> x{{ item.amount }}</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <!-- Ausbau-Materiallager Ende -->
            <!-- Labor Loot (Angreifer nach Aufbruch) Anfang -->
            <div class="inv_bg" v-if="playerData.lootInv" v-on:mouseover="hoverInventory(16)">
                <div class="inv_top">
                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex">
                                <div class="col-md-12 text-center">
                                    <div class="inv_title"><span class="inv_title_line">{{ playerData.lootName || 'Labor Loot' }}</span></div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
                <div class="inv_content">
                    <div class="d-flex flex-column inv_inner">
                        <div v-if="dragItem && !dragSlot && !panelLayout(16)" class="d-flex inv_item" v-on:mouseover="hoverInventory(16)">
                            <div class="col-md-2 d-flex" v-on:mouseover="hoverInventory(16)">
                                <div class="inv_img" v-on:mouseover="hoverInventory(16)">
                                    <img class="inv_img_scale" :src="path('blank.png')"></div>
                            </div>
                            <div class="col-md-8 d-flex flex-column" v-on:mouseover="hoverInventory(16)">
                                <div class="d-flex inv_item_name" v-on:mouseover="hoverInventory(16)"></div>
                                <div class="d-flex inv_item_info" v-on:mouseover="hoverInventory(16)">
                                    <span class="inv_item_weight" v-on:mouseover="hoverInventory(16)"></span>
                                    <span class="inv_item_spacer" v-on:mouseover="hoverInventory(16)">|</span>
                                    <span class="inv_item_amount" v-on:mouseover="hoverInventory(16)"></span>
                                </div>
                            </div>
                        </div>
                        <!-- SLOTINV Phase 5: Raster ohne gespeicherte Anordnung (Ziehen/Wegwerfen über die bisherigen Events) -->
                        <SlotGrid v-if="slotLayoutFor('loot')" :layout="slotLayoutFor('loot')" :items="(playerData.lootItems || [])" :panel="16"
                            :read-only="slotReadOnly()" :source="dragSlot" :target="hoverSlot || slotMenu" @cell-hover="slotHover" @cell-leave="slotLeave"
                            @cell-down="slotMouseDown" @cell-use="slotUse" @cell-menu="slotMenuOpen"></SlotGrid>
                        <div :class="{ slot_list_hidden: !!slotLayoutFor('loot') }" class="d-flex inv_item" v-for="item in (playerData.lootItems || [])" :key="item.id"
                            v-on:mouseover="hoverInventory(16)">
                            <div class="col-md-2 d-flex" v-on:mousedown="mouseDown(item)">
                                <div class="inv_img" v-on:mousedown="mouseDown(item)">
                                    <img class="inv_img_scale" v-on:mousedown="mouseDown(item)" :src="path(item.image, item.id)"><img v-if="officerSeal(item)" class="item_seal" src="icons/officer-seal.svg" title="Beamtenausrüstung" draggable="false">
                                </div>
                            </div>
                            <div class="col-md-9 d-flex flex-column" v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(16)">
                                <div class="d-flex inv_item_name" v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(16)">{{ item.name }}</div>
                                <div class="d-flex inv_item_info" v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(16)">
                                    <span class="inv_item_weight" v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(16)"><i class="inv_icon fas fa-weight-hanging"></i> {{ (item.weight*item.amount).toFixed(2) }}kg</span>
                                    <span class="inv_item_spacer" v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(16)">|</span>
                                    <span class="inv_item_amount" v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(16)"><i class="inv_icon fas fa-archive"></i> x{{ item.amount }}</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <!-- Labor Loot Ende -->
            <!-- Flecca Anfang -->

            <div class="inv_bg" v-if="playerData.fleccaInv" v-on:mouseover="hoverInventory(11)">

                <div class="inv_top">

                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex">
                                <div class="col-md-12 text-center">
                                    <div class="inv_title"><span
                                            class="inv_title_line">Flecca Bank</span></div>
                                </div>

                            </div>
                        </div>
                    </div>
                </div>

                <div class="inv_content">

                    <div class="row m-0">
                        <div class="col-md-12 p-0">
                            <div class="d-flex inv_weight">
                                <div v-if="houseWeight >= parseInt((playerData.houseMax/4)*3)" class="inv_layer inv_weight_layer_red"
                                    v-bind:style="{width: houseBar+'%'}"></div>
                                <div v-if="houseWeight >= (playerData.houseMax/4) && houseWeight < parseInt((playerData.houseMax/4)*3)"
                                    class="inv_layer inv_weight_layer_yellow" v-bind:style="{width: houseBar+'%'}">
                                </div>
                                <div v-if="houseWeight < (playerData.houseMax/4)" class="inv_layer inv_weight_layer_green"
                                    v-bind:style="{width: houseBar+'%'}"></div>
                                <div class="inv_label_weight">
                                    {{ houseWeight.toFixed(2) }}/{{ parseInt(playerData.houseMax) }}kg</div>
                            </div>
                        </div>
                    </div>

                    <!-- Core Anfang -->

                    <div class="d-flex flex-column inv_inner">

                        <!-- Blank Item -->
                        <div v-if="dragItem && !dragSlot && !panelLayout(11)" class="d-flex inv_item" v-on:mouseover="hoverInventory(11)">

                            <div class="col-md-2 d-flex" v-on:mouseover="hoverInventory(11)">
                                <div class="inv_img" v-on:mouseover="hoverInventory(11)">
                                    <img class="inv_img_scale" v-on:mouseover="hoverInventory(11)"
                                        :src="path('blank.png')"></div>
                            </div>


                            <div class="col-md-8 d-flex flex-column" v-on:mouseover="hoverInventory(11)">

                                <div class="d-flex inv_item_name" v-on:mouseover="hoverInventory(11)"></div>
                                <div class="d-flex inv_item_info" v-on:mouseover="hoverInventory(11)">
                                    <span class="inv_item_weight" v-on:mouseover="hoverInventory(11)">
                                    </span>
                                    <span class="inv_item_spacer" v-on:mouseover="hoverInventory(11)"></span>
                                    <span class="inv_item_amount" v-on:mouseover="hoverInventory(11)">
                                    </span>
                                </div>

                            </div>
                        </div>
                        <!-- Blank Item Ende -->
                        <!-- Item Anfang -->
                        <!-- SLOTINV Phase 5: Raster ohne gespeicherte Anordnung (Ziehen/Wegwerfen über die bisherigen Events) -->
                        <SlotGrid v-if="slotLayoutFor('flecca')" :layout="slotLayoutFor('flecca')" :items="playerData.fleccaItems" :panel="11"
                            :read-only="slotReadOnly()" :source="dragSlot" :target="hoverSlot || slotMenu" @cell-hover="slotHover" @cell-leave="slotLeave"
                            @cell-down="slotMouseDown" @cell-use="slotUse" @cell-menu="slotMenuOpen"></SlotGrid>
                        <div :class="{ slot_list_hidden: !!slotLayoutFor('flecca') }" class="d-flex inv_item" v-for="item in playerData.fleccaItems" :key="item.id"
                            v-on:mouseover="hoverInventory(11)">

                            <div class="col-md-2 d-flex" v-on:mousedown="mouseDown(item)">
                                <div class="inv_img" v-on:mousedown="mouseDown(item)">
                                    <img class="inv_img_scale" v-on:mousedown="mouseDown(item)" :src="path(item.image, item.id)"><img v-if="officerSeal(item)" class="item_seal" src="icons/officer-seal.svg" title="Beamtenausrüstung" draggable="false">
                                </div>
                            </div>


                            <div class="col-md-9 d-flex flex-column" v-on:mousedown="mouseDown(item)"
                                v-on:mouseover="hoverInventory(11)">

                                <div class="d-flex inv_item_name" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(11)">{{ item.name }}</div>
                                <div class="d-flex inv_item_info" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(11)">
                                    <span class="inv_item_weight" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(11)"><i class="inv_icon fas fa-weight-hanging"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(11)"></i>
                                        {{ (item.weight*item.amount).toFixed(2) }}kg</span>
                                    <span class="inv_item_spacer" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(11)">|</span>
                                    <span class="inv_item_amount" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(11)"><i class="inv_icon fas fa-archive"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(11)"></i>
                                        x{{ item.amount }}</span>
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->
                    </div>
                    <!-- Core Ende -->
                </div>
            </div>
            <!-- Flecca Ende -->
            <!-- Glove Box Anfang -->

            <div class="inv_bg" v-if="playerData.gloveBoxInv " v-on:mouseover="hoverInventory(12)">

                <div class="inv_top">

                    <div class="row">
                        <div class="col-md-12 d-flex flex-column">
                            <div class="d-flex">
                                <div class="col-md-12 text-center">
                                    <div class="inv_title"><span
                                            class="inv_title_line">Handschuhfach</span></div>
                                </div>

                            </div>
                        </div>
                    </div>
                </div>

                <div class="inv_content">

                    <div class="row m-0">
                        <div class="col-md-12 p-0">
                            <div class="d-flex inv_weight">
                                <!-- Gesamtprüfung 13.12.2026: Tragkraft vom Server (Einstellung vehicles.gloveBoxMaxWeight) statt fest 3 kg -->
                                <div v-if="gloveBoxWeight >= parseInt((gloveBoxMax()/4)*3)" class="inv_layer inv_weight_layer_red"
                                    v-bind:style="{width: gloveBoxBar+'%'}"></div>
                                <div v-if="gloveBoxWeight >= (gloveBoxMax()/4) && gloveBoxWeight < parseInt((gloveBoxMax()/4)*3)"
                                    class="inv_layer inv_weight_layer_yellow" v-bind:style="{width: gloveBoxBar+'%'}">
                                </div>
                                <div v-if="gloveBoxWeight < (gloveBoxMax()/4)" class="inv_layer inv_weight_layer_green"
                                    v-bind:style="{width: gloveBoxBar+'%'}"></div>
                                <div class="inv_label_weight">
                                    {{ gloveBoxWeight.toFixed(2) }}/{{ gloveBoxMax() }}kg</div>
                            </div>
                        </div>
                    </div>

                    <!-- Core Anfang -->

                    <div class="d-flex flex-column inv_inner">

                        <!-- Blank Item -->
                        <div v-if="dragItem && !dragSlot && !panelLayout(12)" class="d-flex inv_item" v-on:mouseover="hoverInventory(12)">

                            <div class="col-md-2 d-flex" v-on:mouseover="hoverInventory(12)">
                                <div class="inv_img" v-on:mouseover="hoverInventory(12)">
                                    <img class="inv_img_scale" v-on:mouseover="hoverInventory(12)"
                                        :src="path('blank.png')"></div>
                            </div>


                            <div class="col-md-8 d-flex flex-column" v-on:mouseover="hoverInventory(12)">

                                <div class="d-flex inv_item_name" v-on:mouseover="hoverInventory(12)"></div>
                                <div class="d-flex inv_item_info" v-on:mouseover="hoverInventory(12)">
                                    <span class="inv_item_weight" v-on:mouseover="hoverInventory(12)">
                                    </span>
                                    <span class="inv_item_spacer" v-on:mouseover="hoverInventory(12)"></span>
                                    <span class="inv_item_amount" v-on:mouseover="hoverInventory(12)">
                                    </span>
                                </div>

                            </div>
                        </div>
                        <!-- Blank Item Ende -->
                        <!-- Item Anfang -->
                        <!-- SLOTINV Phase 3: Raster, sobald der Server eine Slot-Anordnung liefert (sonst die Liste darunter) -->
                        <SlotGrid v-if="slotLayoutFor('gloveBox')" :layout="slotLayoutFor('gloveBox')" :items="playerData.gloveBoxItems || []" :panel="12"
                            :read-only="slotReadOnly()" :source="dragSlot" :target="hoverSlot || slotMenu" @cell-hover="slotHover" @cell-leave="slotLeave"
                            @cell-down="slotMouseDown" @cell-use="slotUse" @cell-menu="slotMenuOpen"></SlotGrid>
                        <div :class="{ slot_list_hidden: !!slotLayoutFor('gloveBox') }" class="d-flex inv_item" v-for="item in playerData.gloveBoxItems" :key="item.id"
                            v-on:mouseover="hoverInventory(12)">

                            <div class="col-md-2 d-flex" v-on:mousedown="mouseDown(item)">
                                <div class="inv_img" v-on:mousedown="mouseDown(item)">
                                    <img class="inv_img_scale" v-on:mousedown="mouseDown(item)" :src="path(item.image, item.id)"><img v-if="officerSeal(item)" class="item_seal" src="icons/officer-seal.svg" title="Beamtenausrüstung" draggable="false">
                                </div>
                            </div>


                            <div class="col-md-9 d-flex flex-column" v-on:mousedown="mouseDown(item)"
                                v-on:mouseover="hoverInventory(12)">

                                <div class="d-flex inv_item_name" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(12)">{{ item.name }}</div>
                                <div class="d-flex inv_item_info" v-on:mousedown="mouseDown(item)"
                                    v-on:mouseover="hoverInventory(12)">
                                    <span class="inv_item_weight" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(12)"><i class="inv_icon fas fa-weight-hanging"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(12)"></i>
                                        {{ (item.weight*item.amount).toFixed(2) }}kg</span>
                                    <span class="inv_item_spacer" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(12)">|</span>
                                    <span class="inv_item_amount" v-on:mousedown="mouseDown(item)"
                                        v-on:mouseover="hoverInventory(12)"><i class="inv_icon fas fa-archive"
                                            v-on:mousedown="mouseDown(item)" v-on:mouseover="hoverInventory(12)"></i>
                                        x{{ item.amount }}</span>
                                </div>

                            </div>
                        </div>
                        <!-- Item Ende -->
                    </div>
                    <!-- Core Ende -->
                </div>
            </div>
            <!-- Glove Box Ende -->
            <!-- AmountWindow Start -->
            <img id="dragItem" v-if="dragItem" width="48px" height="48px" style="position: absolute; pointer-events: none;"
                :src="path(draggeditem.image)">


            <div class="give_money_bg" v-if="itemmove" style="position: absolute;" v-on:keyup.enter="setAmount()">
                <div class="col-md-12 d-flex flex-column">


                    <div class="row text-center">
                        <div class="give_money_top">
                            <div class="give_money_title text-center"><span class="give_money_title_line">Anzahl</span>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="give_money_content">
                    <div class="row">
                        <div class="col-md-12 d-flex flex-column text-center">
                            <!-- Anfang - Normal -->
                            <div class="d-flex p-0">
                                <div class="col-md-12 p-0">
                                    <div class="give_money_div">
                                        <span class="fas fa-sort-amount-up-alt"></span>
                                        <input class="give_input" v-on:keyup.enter="setAmount()" v-model="amount"
                                            type="number" id="text">
                                    </div>
                                </div>
                                <!-- Ende -->
                            </div>

                        </div>


                    </div>

                </div>

                <div class="give_money_footer">
                    <div class="col-md-12 text-center">
                        <a @click="closeAmount()">Schließen</a>
                    </div>
                </div>
                <div class="give_accept_footer">
                    <div class="col-md-12 text-center">
                        <a @click="setAmount()">Verschieben</a>
                    </div>
                </div>

            </div>
            <!-- AmountWindow Ende -->
            <!-- Wegwerfen Start -->
            <div class="container" v-if="throwawayState" style="position: absolute;">
                <div class="yn_bg">
                    <div class="col-md-12 d-flex flex-column">


                        <div class="row text-center">
                            <div class="yn_top">
                                <div class="yn_title text-center"><span class="yn_title_line">Bestätigung</span></div>
                            </div>
                        </div>
                    </div>

                    <div class="yn_content">
                        <div class="row">
                            <div class="col-md-12 d-flex flex-column text-center">
                                <div class="yn_label_c">Menge zum wegwerfen angeben und mit ENTER bestätigen:</div>

                                <div class="yn_pre_input"><input v-model="throwawayAmount" class="yn_input" id="normal"
                                        type="text" name="password123"> <span class="yn_label_amount">Stück</span></div>

                            </div>

                        </div>
                    </div>

                    <div class="yn_footer">
                        <div class="col-md-12 text-center">
                            <a @click="sendThrowaway()">Wegwerfen</a>
                        </div>
                    </div>

                </div>
            </div>
            <!-- Wegwerfen Start -->
            <!-- GiveItem Start -->
            <div class="container" v-if="giveItemState" style="position: absolute;">
                <div class="yn_bg">
                    <div class="col-md-12 d-flex flex-column">


                        <div class="row text-center">
                            <div class="yn_top">
                                <div class="yn_title text-center"><span class="yn_title_line">Bestätigung</span></div>
                            </div>
                        </div>
                    </div>

                    <div class="yn_content">
                        <div class="row">
                            <div class="col-md-12 d-flex flex-column text-center">
                                <div class="yn_label_c">Menge zum übergeben angeben und mit ENTER bestätigen:</div>

                                <div class="yn_pre_input"><input v-model="giveItemAmount" class="yn_input" id="normal"
                                        type="text" name="password123"> <span class="yn_label_amount">Stück</span></div>

                            </div>

                        </div>
                    </div>

                    <div class="yn_footer">
                        <div class="col-md-12 text-center">
                            <a @click="sendGiveItem()">Geben</a>
                        </div>
                    </div>

                </div>
            </div>
            <!-- GiveItem Start -->
        </div>
    </div>
</template>

<script>
    import { isOfficerItem, itemIconPath } from './inventory/item-icon.js'
    import Windows from "../windows.js"
    import SlotGrid from "./inventory/SlotGrid.vue"

    /** SLOTINV: Panel-Nummer (hoverInventory) → Schlüssel der Slot-Anordnung */
    const PANEL_KEYS = { 0: 'inventory', 1: 'backpack', 2: 'trunk', 3: 'frac', 4: 'lab', 5: 'humanLab', 6: 'stateBank', 7: 'camper', 8: 'storage', 9: 'working', 10: 'house', 11: 'flecca', 12: 'gloveBox', 16: 'loot', 17: 'houseExpansion' }
    /** SLOTINV Phase 5: Lager ohne Server-Anordnung (Anzeige-/Sonderlager) → Item-Liste im Inventar-JSON */
    const LIST_GRID_ITEMS = { lab: 'labItems', humanLab: 'humanLabItems', stateBank: 'stateBankItems', loot: 'lootItems', flecca: 'fleccaItems' }
    /** Raster in Listenreihenfolge, mindestens zwei Reihen; keine Slot-Grenze (list: true) */
    export function listGridLayout(items) {
        if (!Array.isArray(items)) return null
        var stacks = items.map(function (it, i) { return [i, it.id, it.amount] })
        // HOTROW 17.12.2026: 4 Slots je Reihe
        return { limit: Math.max(8, Math.ceil(items.length / 4) * 4), quick: 0, quickFrom: 0, columns: 4, stacks: stacks, list: true }
    }

    export default Windows.register({
        name: "Inventory",
        components: { SlotGrid },
        props: {
            data: String
        },
        data() {
            return {
                playerData: JSON.parse(this.data),
                /*playerData: {
                    inventoryItems: [{
                        id: 2,
                        image: "consumable/repairKit.png",
                        name: "Repair Kit",
                        weight: 0.3,
                        amount: 30,
                        usable: false
                    }, ],
                    backpack: false,
                    maxBackpackWeight: 0.00,
                    backpackItems: [],
                    trunk: false,
                    trunkItems: [],
                    trunkMaxWeight: 50.00,
                    frac: false,
                    fracItems: [],
                    lab: false,
                    labItems: [],
                    type: -1,
                    money: 33.33,
                    ownInventory: true,
                    accID: -1,
                },*/
                inventoryWeight: 0.0,
                backpackWeight: 0.0,
                trunkWeight: 0.0,
                fracWeight: 0.0,
                labWeight: 0.0,
                camperWeight: 0.0,
                storageWeight: 0.0,
                workingWeight: 0.0,
                houseWeight: 0.0,
                houseExpansionWeight: 0.0,
                fleccaWeight: 0.0,
                gloveBoxWeight: 0.0,
                inventoryBar: 0.0,
                backpackBar: 0.0,
                trunkBar: 0.0,
                fracBar: 0.0,
                labBar: 0.0,
                camperBar: 0.0,
                storageBar: 0.0,
                workingBar: 0.0,
                houseBar: 0.0,
                houseExpansionBar: 0.0,
                fleccaBar: 0.0,
                gloveBoxBar: 0.0,
                oldInv: -1,
                newInv: -1,
                dragItem: false,
                draggeditem: null,
                interval: false,
                itemmove: false,
                amount: 0,
                itemWeight: 0,
                throwItem: null,
                throwawayState: false,
                hoveredEvidenceItem: null,
                throwawayAmount: 0,
                throwawayFrom: -1,
                giveItemState: false,
                giveItemAmount: 1,
                giveItem: false,
                giveItemItem: null,
                // SLOTINV Phase 3: Ziehen zwischen Slots ({ panel, slot, itemId, amount }), Ziel unter der Maus, Menü
                dragSlot: null,
                hoverSlot: null,
                slotTarget: null,
                splitMode: false,
                slotMenu: null,
                throwSlot: null,
            }
        },
        methods: {
            /** Gesamtprüfung 13.12.2026: Handschuhfach-Tragkraft aus dem Inventar-JSON (gloveBoxMaxWeight); 3 kg nur als Rückfall */
            gloveBoxMax: function () {
                const max = Number(this.playerData && this.playerData.gloveBoxMaxWeight);
                return max > 0 ? max : 3;
            },
            setData: function (data) {
                this.playerData = JSON.parse(data)
                this.setInventoryWeight()
            },
            showPerso: function () {
                mp.trigger("inventory_showPerso", this.playerData.accID)
            },
            showLicense: function () {
                mp.trigger("inventory_showLicense", this.playerData.accID)
            },
            throwaway: function (item, from) {
                if (!this.playerData.ownInventory) {
                    mp.trigger("inventory_dropItem_other", item.id, from, this.playerData.accID)
                } else {
                    this.throwItem = item
                    this.throwawayState = true
                    this.throwawayFrom = from
                }
            },
            giveItemPlayer(item) {
                this.giveItemItem = item
                this.giveItemState = true
                this.giveItemAmount = 0
            },
            sendGiveItem() {
                if (this.giveItemItem.amount >= this.giveItemAmount) {
                    if (this.giveItemAmount == 0) {
                        this.giveItemItem = null
                        this.giveItemState = false
                        this.giveItemAmount = 0
                    } else {
                        mp.trigger("inventory_giveItem", this.giveItemItem.id, this.giveItemAmount, this
                            .playerData.accID)
                        this.giveItemItem = null
                        this.giveItemState = false
                        this.giveItemAmount = 0
                    }
                }
            },
            exitThrowaway: function () {
                this.throwSlot = null
                this.throwItem = null
                this.throwawayState = false
                this.throwawayFrom = -1
                this.throwawayAmount = 0
            },
            sendThrowaway: function () {
                if (this.throwSlot && this.throwawayAmount > 0) {
                    // SLOTINV Phase 3: aus genau diesem Slot
                    mp.trigger("inventory_dropSlot", this.actualInv(this.throwSlot.panel), this.throwSlot.slot, this.throwawayAmount, this.playerData.type)
                } else if (!this.throwSlot && this.throwawayAmount >= 0) {
                    mp.trigger("inventory_dropItem", this.throwItem.id, this.throwawayAmount, this
                        .throwawayFrom, this.playerData.type)
                }
                this.throwSlot = null
                this.throwItem = null
                this.throwawayState = false
                this.throwawayFrom = -1
                this.throwawayAmount = 0
            },
            path: function (img, id) {
                return itemIconPath(img, id)
            },
            officerSeal: function (item) {
                return isOfficerItem(item)
            },
            setInventoryWeight: function () {
                this.inventoryWeight = 0.0;
                this.backpackWeight = 0.0;
                this.trunkWeight = 0.0;
                this.camperWeight = 0.0
                this.fracWeight = 0.0;
                this.labWeight = 0.0;
                this.storageWeight = 0.0
                this.workingWeight = 0.0
                this.houseWeight = 0.0
                this.houseExpansionWeight = 0.0
                this.fleccaWeight = 0.0

                for (var i = 0; i < this.playerData.inventoryItems.length; i++) {
                    this.inventoryWeight += (this.playerData.inventoryItems[i].amount * this.playerData
                        .inventoryItems[i].weight)
                }
                this.inventoryBar = ((this.inventoryWeight / (this.playerData.maxInventoryWeight || 10)) * 100)

                if (this.playerData.backpack)
                    for (var i = 0; i < this.playerData.backpackItems.length; i++) {
                        this.backpackWeight += (this.playerData.backpackItems[i].amount * this.playerData
                            .backpackItems[i].weight)
                    }
                this.backpackBar = ((this.backpackWeight / this.playerData.maxBackpackWeight) * 100)

                if (this.playerData.trunk)
                    for (var i = 0; i < this.playerData.trunkItems.length; i++) {
                        this.trunkWeight += (this.playerData.trunkItems[i].amount * this.playerData
                            .trunkItems[i].weight)
                    }
                this.trunkBar = ((this.trunkWeight / this.playerData.trunkMaxWeight) * 100)

                if (this.playerData.frac)
                    for (var i = 0; i < this.playerData.fracItems.length; i++) {
                        this.fracWeight += (this.playerData.fracItems[i].amount * this.playerData
                            .fracItems[i].weight)
                    }
                this.fracBar = ((this.fracWeight / this.playerData.fracMaxWeight) * 100)

                if (this.playerData.lab)
                    for (var i = 0; i < this.playerData.labItems.length; i++) {
                        this.labWeight += (this.playerData.labItems[i].amount * this.playerData
                            .labItems[i].weight)
                    }
                this.labBar = ((this.labWeight / 80.00) * 100)

                if (this.playerData.camperInv)
                    for (var i = 0; i < this.playerData.camperItems.length; i++) {
                        this.camperWeight += (this.playerData.camperItems[i].amount * this.playerData
                            .camperItems[i].weight)
                    }
                this.camperBar = ((this.camperWeight / 80.00) * 100)

                if (this.playerData.storageInv)
                    for (var i = 0; i < this.playerData.storageItems.length; i++) {
                        this.storageWeight += (this.playerData.storageItems[i].amount * this.playerData
                            .storageItems[i].weight)
                    }
                this.storageBar = ((this.storageWeight / this.playerData.storageMax) * 100)

                if (this.playerData.workingInv)
                    for (var i = 0; i < this.playerData.workingItems.length; i++) {
                        this.workingWeight += (this.playerData.workingItems[i].amount * this.playerData
                            .workingItems[i].weight)
                    }
                this.workingBar = ((this.workingWeight / 400.00) * 100)

                if (this.playerData.houseInv)
                    for (var i = 0; i < this.playerData.houseItems.length; i++) {
                        this.houseWeight += (this.playerData.houseItems[i].amount * this.playerData
                            .houseItems[i].weight)
                    }
                this.houseBar = ((this.houseWeight / this.playerData.houseMax) * 100)

                if (this.playerData.houseExpansionInv && this.playerData.houseExpansionItems)
                    for (var i = 0; i < this.playerData.houseExpansionItems.length; i++) {
                        this.houseExpansionWeight += (this.playerData.houseExpansionItems[i].amount * this.playerData
                            .houseExpansionItems[i].weight)
                    }
                this.houseExpansionBar = (this.playerData.houseExpansionMax > 0 ? (this.houseExpansionWeight / this.playerData.houseExpansionMax) * 100 : 0)

                if (this.playerData.fleccaInv)
                    for (var i = 0; i < this.playerData.fleccaItems.length; i++) {
                        this.fleccaWeight += (this.playerData.fleccaItems[i].amount * this.playerData
                            .fleccaItems[i].weight)
                    }
                this.fleccaBar = ((this.fleccaWeight / 50) * 100)

                if (this.playerData.gloveBoxInv )
                    for (var i = 0; i < this.playerData.gloveBoxItems .length; i++) {
                        this.gloveBoxWeight += (this.playerData.gloveBoxItems [i].amount * this.playerData
                            .gloveBoxItems [i].weight)
                    }
                this.gloveBoxBar = 0;
                this.gloveBoxBar = ((this.gloveBoxWeight / this.gloveBoxMax()) * 100) // Gesamtprüfung 13.12.2026: Tragkraft vom Server
            },
            useItem: function (item) {
                if (item.usable) {
                    mp.trigger("inventory_useItem", item.id)
                    this.setInventoryWeight()
                    this.close()
                }
            },
            packGun: function () {
                mp.trigger('inventory_packgun')
                this.close()
            },
            dropGun: function () {
                mp.trigger('inventory_dropgun')
                this.close()
            },
            showKeys: function () {
                mp.trigger('inventory_open_keymenu')
                this.close()
            },
            showClothMenu: function () {
                mp.trigger('inventory_open_clothMenu')
                this.close()
            },
            close: function () {
                mp.trigger("mouse_set", false)
                this.dismiss()
            },
            hoverInventory: function (id) {
                if (!this.itemmove) {
                    if (this.dragItem) {
                        this.newInv = id
                    } else {
                        this.oldInv = id
                    }
                }
            },
            closeAmount: function () {
                this.dragSlot = null
                this.hoverSlot = null
                this.slotTarget = null
                this.splitMode = false
                this.dragItem = false
                this.itemmove = false
                this.oldInv = -1;
                this.newInv = -1;
            },
            mouseMove: function (event) {
                if (this.dragItem) {
                    document.getElementById("dragItem").style.left = event.clientX + "px";
                    document.getElementById("dragItem").style.top = event.clientY + "px";
                }
            },
            mouseDown: function (item) {
                if (!this.dragItem && this.playerData.ownInventory) {
                    this.dragItem = true
                    this.draggeditem = item
                    this.amount = item.amount
                    this.itemWeight = item.weight
                }
            },
            mouseUp: function (event) {
                if (this.dragSlot) return this.slotMouseUp(event);
                if (this.dragItem) {
                    if (this.newInv != this.oldInv && this.newInv != -1) {
                        this.itemmove = true

                        var maxWeight = this.freeWeightFor(this.newInv);

                        if(this.amount > (maxWeight/this.itemWeight))
                            this.amount = parseInt((maxWeight/this.itemWeight))
                    } else {
                        this.dragItem = false
                        this.itemmove = false
                        this.oldInv = -1;
                        this.newInv = -1;
                    }
                } else {
                    this.dragItem = false
                    this.itemmove = false
                    this.oldInv = -1;
                    this.newInv = -1;
                }
            },
            /** Freies Gewicht im Ziel-Panel (Mengenvorschlag beim Verschieben; der Server prüft selbst) */
            freeWeightFor: function (inv) {
                var maxWeight = 0.0;
                if(inv == 0) maxWeight = (((this.playerData.maxInventoryWeight || 10) - this.inventoryWeight) > 0 ? ((this.playerData.maxInventoryWeight || 10) - this.inventoryWeight) : 0);
                if(inv == 1) maxWeight = ((this.playerData.maxBackpackWeight - this.backpackWeight) > 0 ? (this.playerData.maxBackpackWeight - this.backpackWeight) : 0);
                if(inv == 2) maxWeight = ((this.playerData.trunkMaxWeight - this.trunkWeight) > 0 ? (this.playerData.trunkMaxWeight - this.trunkWeight) : 0);
                if(inv == 3) maxWeight = ((this.playerData.fracMaxWeight - this.fracWeight) > 0 ? (this.playerData.fracMaxWeight - this.fracWeight) : 0);
                if(inv == 7) maxWeight = ((80 - this.camperWeight) > 0 ? (80 - this.camperWeight) : 0);
                if(inv == 8) {
                    // Prüfe ob es ein Spind ist (Character Spind: type == -1, Fraction Spind: type 1-10)
                    if(this.playerData.storageInv && (this.playerData.type == -1 || (this.playerData.type >= 1 && this.playerData.type <= 10))) {
                        // Spind verwendet die gleiche storageMax wie normales Storage
                        maxWeight = ((this.playerData.storageMax - this.storageWeight) > 0 ? (this.playerData.storageMax - this.storageWeight) : 0);
                    } else {
                        // Normales Storage
                        maxWeight = ((this.playerData.storageMax - this.storageWeight) > 0 ? (this.playerData.storageMax - this.storageWeight) : 0);
                    }
                }
                if(inv == 9) maxWeight = ((400 - this.workingWeight) > 0 ? (400 - this.workingWeight) : 0);
                if(inv == 11) maxWeight = ((400 - this.workingWeight) > 0 ? (400 - this.workingWeight) : 0); // Fraction Laboratory
                if(inv == 10) maxWeight = ((this.playerData.houseMax - this.houseWeight) > 0 ? (this.playerData.houseMax - this.houseWeight) : 0);
                if(inv == 17) maxWeight = ((this.playerData.houseExpansionMax - this.houseExpansionWeight) > 0 ? (this.playerData.houseExpansionMax - this.houseExpansionWeight) : 0); // Ausbau-Materiallager
                if(inv == 12) maxWeight = ((this.gloveBoxMax() - this.gloveBoxWeight) > 0 ? (this.gloveBoxMax() - this.gloveBoxWeight) : 0); // Gesamtprüfung 13.12.2026
                if(inv == 14) maxWeight = ((this.playerData.storageMax - this.storageWeight) > 0 ? (this.playerData.storageMax - this.storageWeight) : 0); // Character Spind
                if(inv == 15) maxWeight = ((this.playerData.storageMax - this.storageWeight) > 0 ? (this.playerData.storageMax - this.storageWeight) : 0); // Fraction Spind
                return maxWeight;
            },
            /* ---------- SLOTINV Phase 3: Slot-Raster ---------- */
            slotLayoutFor: function (key) {
                var l = this.playerData && this.playerData.slotLayouts;
                if (!l) return null;
                // SLOTINV Phase 5: Lager ohne Server-Anordnung als Raster in Listenreihenfolge (list: true)
                if (LIST_GRID_ITEMS[key]) return listGridLayout(this.playerData[LIST_GRID_ITEMS[key]]);
                if (key === 'working') return l.working || l.labWorking || null;
                return l[key] || null;
            },
            panelLayout: function (panel) {
                return PANEL_KEYS[panel] ? this.slotLayoutFor(PANEL_KEYS[panel]) : null;
            },
            /** Wegwerfen wie bisher: Raster mit Anordnung immer, Listen-Raster nur Labor/Humanlabor/Staatsbank */
            canThrowSlot: function (m) {
                var l = !!m && this.panelLayout(m.panel);
                if (!l) return false;
                return !l.list || m.panel === 4 || m.panel === 5 || m.panel === 6;
            },
            /** Mengenvorschlag wie im Bestand (freies Gewicht / Stückgewicht, sonst ganze Menge) */
            suggestAmount: function (panel, amount) {
                var max = this.freeWeightFor(panel);
                if (this.itemWeight > 0 && amount > max / this.itemWeight) return parseInt(max / this.itemWeight);
                return amount;
            },
            /** Slot-Ziehen in ein Panel ohne Server-Anordnung: bisheriger Weg inventory_moveItem (Mengen-Dialog) */
            slotToLegacy: function (src, panel) {
                this.dragSlot = null;
                this.hoverSlot = null;
                this.slotTarget = null;
                this.splitMode = false;
                this.oldInv = src.panel;
                this.newInv = panel;
                this.amount = this.suggestAmount(panel, src.amount);
                this.itemmove = true;
            },
            slotReadOnly: function () {
                return !this.playerData.ownInventory || !!this.playerData.giveItem;
            },
            /** Panel → Inventar-Nummer des Servers (Lager-Panel 8 kann ein Spind sein, Labor-Panel 9 ist 11) */
            actualInv: function (panel) {
                var inv = panel;
                if (panel == 8 && this.playerData.storageInv) {
                    var spind = this.spindSlot();
                    if (spind) inv = spind;
                }
                if (panel == 9 && this.playerData.workingName === 'Labor') inv = 11;
                return inv;
            },
            slotHover: function (panel, slot) {
                this.hoverInventory(panel);
                if (this.dragSlot && !this.itemmove) this.hoverSlot = { panel: panel, slot: slot };
            },
            slotLeave: function (panel, slot) {
                if (!this.itemmove && this.hoverSlot && this.hoverSlot.panel === panel && this.hoverSlot.slot === slot) this.hoverSlot = null;
            },
            slotMouseDown: function (cell, event) {
                this.slotMenu = null;
                if (this.slotReadOnly() || this.dragItem || this.itemmove) return;
                var pl = this.panelLayout(cell.panel);
                if (pl && pl.list) {
                    // Listen-Raster: Ziehen wie bisher (mouseDown/mouseUp → inventory_moveItem)
                    if (!cell.item) return;
                    this.oldInv = cell.panel;
                    this.mouseDown(cell.item);
                    return;
                }
                this.oldInv = cell.panel;
                this.dragSlot = { panel: cell.panel, slot: cell.slot, itemId: cell.itemId, amount: cell.amount };
                this.splitMode = !!(event && event.shiftKey);
                this.draggeditem = cell.item || { id: cell.itemId, image: 'blank.png', weight: 0, amount: cell.amount };
                this.amount = cell.amount;
                this.itemWeight = this.draggeditem.weight || 0;
                this.dragItem = true;
            },
            /** Loslassen beim Ziehen eines Slots: gleiches Panel → sofort (Umschalt: Teilen mit Menge), anderes Panel → Menge */
            slotMouseUp: function (event) {
                if (this.itemmove) return;
                // Auswahl gilt nur bis zum nächsten Klick/Ziehen (ein Klick auf ein Item öffnet sie unten neu)
                this.slotMenu = null;
                var src = this.dragSlot;
                var t = this.slotAt(event) || this.hoverSlot;
                if (t && t.trash) {
                    var m = { panel: src.panel, slot: src.slot, itemId: src.itemId, amount: src.amount, item: this.draggeditem };
                    this.resetSlotDrag();
                    return this.slotThrow(m);
                }
                // Ziel ohne Server-Anordnung oder nur das Panel (kein Feld) getroffen → bisheriger Weg
                if (t && !t.trash && t.panel !== src.panel) {
                    var tl = this.panelLayout(t.panel);
                    if (!tl || tl.list) return this.slotToLegacy(src, t.panel);
                }
                if (!t && this.newInv != -1 && this.newInv != src.panel) return this.slotToLegacy(src, this.newInv);
                if (!t) return this.resetSlotDrag();
                if (t.panel === src.panel && t.slot === src.slot) {
                    // 15.12.2026 (Betreiber): Klick auf ein Item zeigt Name und Aktionen (Benutzen, Wegwerfen …)
                    var clicked = { panel: src.panel, slot: src.slot, itemId: src.itemId, amount: src.amount, item: this.draggeditem && this.draggeditem.name ? this.draggeditem : null };
                    this.resetSlotDrag();
                    if (clicked.itemId > 0) this.slotMenuOpen(clicked, event);
                    return;
                }
                this.slotTarget = t;
                if (t.panel !== src.panel) {
                    this.oldInv = src.panel;
                    this.newInv = t.panel;
                    this.amount = this.suggestAmount(t.panel, src.amount);
                    this.itemmove = true;
                    return;
                }
                if (this.splitMode) {
                    this.amount = Math.max(1, Math.floor(src.amount / 2));
                    this.itemmove = true;
                    return;
                }
                this.sendSlotMove(src.amount);
            },
            /** Ziel unter dem Mauszeiger beim Loslassen (unabhängig von Hover-Ereignissen bei schnellen Bewegungen) */
            slotAt: function (event) {
                if (!event || typeof document === 'undefined' || !document.elementFromPoint) return null;
                var el = document.elementFromPoint(event.clientX, event.clientY);
                if (!el || !el.closest) return null;
                if (el.closest('.slot_trash')) return { trash: true };
                var cell = el.closest('.slot_cell');
                if (!cell || cell.dataset.panel === undefined) return null;
                return { panel: Number(cell.dataset.panel), slot: Number(cell.dataset.slot) };
            },
            sendSlotMove: function (amount) {
                var src = this.dragSlot;
                var t = this.slotTarget;
                var n = parseInt(amount);
                if (src && t && n > 0) {
                    mp.trigger("inventory_moveSlot", this.actualInv(src.panel), src.slot, this.actualInv(t.panel), t.slot, n, this.playerData.type);
                }
                this.resetSlotDrag();
            },
            resetSlotDrag: function () {
                this.dragSlot = null;
                this.hoverSlot = null;
                this.slotTarget = null;
                this.splitMode = false;
                this.dragItem = false;
                this.itemmove = false;
                this.oldInv = -1;
                this.newInv = -1;
                this.draggeditem = null;
                this.amount = 0;
            },
            slotMenuOpen: function (cell, event) {
                if (this.dragItem || this.itemmove) return;
                this.slotMenu = { panel: cell.panel, slot: cell.slot, itemId: cell.itemId, amount: cell.amount, item: cell.item, x: event.clientX, y: event.clientY };
            },
            canUseSlot: function (m) {
                return !!m && m.panel === 0 && !this.slotReadOnly() && !!m.item && !!m.item.usable;
            },
            canRemoveAttachments: function (m) {
                return !!m && m.panel === 0 && !this.slotReadOnly() && !!m.item && Array.isArray(m.item.attachments) && m.item.attachments.length > 0;
            },
            slotRemoveAttachments: function (m) {
                this.slotMenu = null;
                if (!this.canRemoveAttachments(m)) return;
                mp.trigger("inventory_removeAttachments", m.slot);
            },
            canSplitSlot: function (m) {
                return !!m && !this.slotReadOnly() && m.amount > 1 && m.itemId !== 375 && this.freeSlotIn(m.panel) >= 0;
            },
            /** Erster freier Slot im Panel (Schnelltasten-Slots zuletzt, wie der Server) */
            freeSlotIn: function (panel) {
                var l = this.panelLayout(panel);
                if (!l || l.list) return -1;
                var used = {};
                for (var i = 0; i < l.stacks.length; i++) used[l.stacks[i][0]] = true;
                // HOTROW 17.12.2026: Schnelltasten-Slots ab l.quickFrom (Tasche: 4–6)
                var qf = l.quickFrom || 0, qt = qf + (l.quick || 0);
                for (var s1 = 0; s1 < l.limit; s1++) if (!used[s1] && (s1 < qf || s1 >= qt)) return s1;
                for (var s2 = qf; s2 < Math.min(qt, l.limit); s2++) if (!used[s2]) return s2;
                return -1;
            },
            /** Doppelklick oder Menü „Benutzen“: nur Tasche, über den Slot (inventory_useSlot) */
            slotUse: function (cell) {
                this.slotMenu = null;
                if (!this.canUseSlot(cell)) return;
                mp.trigger("inventory_useSlot", 0, cell.slot);
                this.setInventoryWeight();
                this.close();
            },
            slotSplit: function (m) {
                this.slotMenu = null;
                var free = this.freeSlotIn(m.panel);
                if (free < 0) return;
                this.dragSlot = { panel: m.panel, slot: m.slot, itemId: m.itemId, amount: m.amount };
                this.slotTarget = { panel: m.panel, slot: free };
                this.draggeditem = m.item || { id: m.itemId, image: 'blank.png', weight: 0, amount: m.amount };
                this.amount = Math.max(1, Math.floor(m.amount / 2));
                this.itemmove = true;
            },
            slotGive: function (m) {
                this.slotMenu = null;
                if (m.item) this.giveItemPlayer(Object.assign({}, m.item, { amount: m.amount }));
            },
            slotThrow: function (m) {
                this.slotMenu = null;
                if (!m.item) return;
                var ml = this.panelLayout(m.panel);
                if (!this.playerData.ownInventory || (ml && ml.list)) return this.throwaway(m.item, m.panel);
                this.throwSlot = { panel: m.panel, slot: m.slot };
                this.throwaway(Object.assign({}, m.item, { amount: m.amount }), m.panel);
            },
            spindSlot: function () {
                if (this.playerData.spindInv !== undefined) return this.playerData.spindInv
                if (this.playerData.type == -1) return 14
                if (this.playerData.type >= 1 && this.playerData.type <= 10) return 15
                return 0
            },
            removeGuns: function () {
                mp.trigger("inventory_removeGuns", this.playerData.accID)
            },
            setAmount: function () {
                this.moveitem()
                this.setInventoryWeight()
            },
            moveitem: function () {
                // SLOTINV Phase 3: bestätigte Menge für einen Slot-Vorgang (Teilen oder anderes Panel)
                if (this.dragSlot && this.slotTarget) {
                    this.sendSlotMove(this.amount);
                    return;
                }
                if (this.dragItem) {
                    if (this.newInv != this.oldInv && this.newInv != -1) {
                        // Konvertiere Storage ID 8 zu Spind IDs basierend auf type
                        var actualNewInv = this.newInv
                        var actualOldInv = this.oldInv
                        
                        // Wenn newInv == 8 (Storage Panel), prüfe ob es ein Spind ist
                        // BUG-65: der Server sagt per spindInv, ob das Lager-Panel ein Spind ist (Lagerhallen 1–10 sind sonst nicht unterscheidbar)
                        if (this.newInv == 8 && this.playerData.storageInv) {
                            var spindNew = this.spindSlot()
                            if (spindNew) actualNewInv = spindNew
                        }
                        
                        // Wenn oldInv == 8 (Storage Panel), prüfe ob es ein Spind ist
                        if (this.oldInv == 8 && this.playerData.storageInv) {
                            var spindOld = this.spindSlot()
                            if (spindOld) actualOldInv = spindOld
                        }
                        // Fraction Laboratory: Panel nutzt workingInv (id 9), Server erwartet 11
                        if (this.playerData.workingName === 'Labor') {
                            if (actualNewInv === 9) actualNewInv = 11
                            if (actualOldInv === 9) actualOldInv = 11
                        }
                        
                        mp.trigger("inventory_moveItem", actualOldInv, actualNewInv, this.draggeditem.id, this
                            .amount, this.playerData.type)
                        this.dragItem = false
                        this.itemmove = false
                        this.oldInv = -1
                        this.newInv = -1
                        this.draggeditem = null
                        this.amount = 0
                        this.setInventoryWeight()
                    }
                }
            },
            onKeyPress: function (event) {
                switch (event.keyCode) {
                    case 27:
                        this.close()
                        break
                    case 69:
                        if (this.playerData.workingInv)
                            this.close()
                        break
                }
            },
        },
        mounted: function () {
            window.addEventListener("mousemove", this.mouseMove)
            window.addEventListener("mouseup", this.mouseUp)
            window.addEventListener("keyup", this.onKeyPress)
        },
        created: function () {
            this.setInventoryWeight();
        },
        destroyed: function () {
            window.removeEventListener("mousemove", this.mouseMove)
            window.removeEventListener("mouseup", this.mouseUp)
            window.removeEventListener("keyup", this.onKeyPress)
        }
    })
</script>

<style scoped src="../../style/inventory.css"></style>
<style scoped src="../../style/theme/gen/inventory.css"></style>
<style scoped src="../../style/theme/windows/inventory.css"></style>
<style scoped src="../../style/inventory_slots.css"></style>
<style scoped src="../../style/theme/gen/inventory_slots.css"></style>
<style scoped src="../../style/theme/windows/inventory_slots.css"></style>
<style scoped src="../../style/yesno.css"></style>
<style scoped src="../../style/theme/gen/yesno.css"></style>
<style scoped src="../../style/theme/windows/yesno.css"></style>
<style scoped src="../../style/setamount.css"></style>
<style scoped src="../../style/theme/gen/setamount.css"></style>
<style scoped src="../../style/scrollbar_inv.css"></style>
<style scoped src="../../style/theme/gen/scrollbar_inv.css"></style>