<template>
    <div class="cc_bg container-fluid">
        <div class="row">
            <div class="col-lg-12 d-flex">
                <div class="col-lg-3 d-flex flex-column" id="sidebarLeft" role="navigation">

                    <div class="cc_sidebar sidebar-nav">
                        <div class="cc_title">Charaktererstellung
                            <h6 class="cc_title_sub"><span class="cc_title_line">Gestalte jetzt deinen Charakter</span></h6>
                        </div>
                        <ul class="cc_nav d-flex flex-column">
                            <li><a @click="tab('parents')"><span class="step">1</span> Eltern</a></li>
                            <li><a @click="tab('appearance')"><span class="step">2</span> Aussehen</a></li>
                            <li><a @click="tab('face')"><span class="step">3</span> Gesicht</a></li>
                            <li v-if="!beautifyCharakter"><a @click="tab('hairy')"><span class="step">4</span> Behaarung</a></li>
                            <li><a @click="tab('makeup')"><span class="step">{{beautifyCharakter ? 4 : 5}}</span> Makeup</a></li>
                            <li><a @click="tab('marks')"><span class="step">{{beautifyCharakter ? 5 : 6}}</span> Merkmale</a></li>
                            <li><a @click="tab('age')"><span class="step">{{beautifyCharakter ? 6 : 7}}</span> Alter / Falten</a></li>
                            <li v-if="!beautifyCharakter && !recreate"><a @click="tab('cloth')"><span class="step">8</span> Kleidung</a></li>
                        </ul>
                    </div>

                    <div class="cc_tools">
                        <button type="button" class="cc_tool" @click="randomArea(false)" title="Aktuellen Bereich zufällig"><i class="fas fa-dice"></i> Bereich</button>
                        <button type="button" class="cc_tool" @click="randomArea(true)" title="Alle Bereiche zufällig"><i class="fas fa-dice-five"></i> Alles</button>
                        <button type="button" class="cc_tool" @click="resetArea()" title="Aktuellen Bereich zurücksetzen"><i class="fas fa-redo"></i> Zurücksetzen</button>
                        <button type="button" class="cc_tool" :disabled="undoStack.length == 0" @click="undo()" title="Letzte Änderung rückgängig"><i class="fas fa-undo"></i> Rückgängig</button>
                    </div>
                    <button v-if="!beautifyCharakter" type="button" class="cc_btn" @click="complete()">{{ recreate ? 'Fertig' : 'Einreisen' }}</button>
                    <button v-if="beautifyCharakter" type="button" class="cc_btn" @click="change()">Zur Operation</button>
                    <button v-if="beautifyCharakter" type="button" class="cc_btn_red" @click="exit()">Abbrechen</button>

                    <!--/.cc_sidebar -->
                </div>
                <!--/span-->


                <div class="col-lg-6 text-center">

                    <div class="cc_headline">
                        <div class="row">
                            <div class="col-lg-1 cc_center">
                                    <button @click="turn('left')" class="cc_btn_null cc_top_arrow_l"><</button>
                            </div>
                            <div class="col-lg-10 cc_center cc_top_turn_text">Ziehen zum Drehen · Mausrad zum Zoomen</div>
                            <div class="col-lg-1 cc_center">
                            <button @click="turn('right')" class="cc_btn_null cc_top_arrow_r">></button>
                            </div>
                        </div>

                    </div>
                    <div class="cc_camrow">
                        <button v-for="c in [['face','Gesicht'],['upper','Oberkörper'],['body','Ganzkörper'],['feet','Schuhe']]" :key="c[0]" type="button" class="cc_tool" :class="{ cc_tool_on: camArea == c[0] }" @click="cam(c[0])">{{ c[1] }}</button>
                    </div>
                    <div class="cc_dragzone" @mousedown="dragStart" @mousemove="dragMove" @wheel.prevent="wheel"></div>

                </div>
                <!--/row-->
                <!--/span-->


                <!-- Eltern auswählen-->
                <div v-if="window == 'parents'" class="col-lg-3 d-flex flex-column" id="sidebarRight" role="navigation">

                    <div class="cc_sidebar sidebar-nav">
                        <div class="cc_title"><span class="cc_title_line">Eltern</span></div>
                        <div class="cc_content">
                            <div class="cc_content_title">Mutter</div>
                            <div class="row cc_selection">
                                <div class="col-lg-3 cc_center">

                                        <button @click="left('mother')" class="cc_btn_null cc_side_arrow_l"><</button>

                                </div>
                                <div class="col-lg-6 cc_center cc_side_selection">{{ output.motherNames[selected.selectedMother] }}</div>
                                <div class="col-lg-3 cc_center">
                                    
                                        <button @click="right('mother')" class="cc_btn_null cc_side_arrow_r">></button>

                                </div>
                            </div>

                            <div class="cc_content_title">Vater</div>
                            <div class="row cc_selection">
                                <div class="col-lg-3 cc_center">
                                        <button @click="left('father')" class="cc_btn_null cc_side_arrow_r"><</button>
                                </div>
                                <div class="col-lg-6 cc_center cc_side_selection">{{ output.fatherNames[selected.selectedFather] }}</div>
                                <div class="col-lg-3 cc_center">
                                        <button @click="right('father')" class="cc_btn_null cc_side_arrow_r">></button>
                                </div>
                            </div>

                            <div class="cc_content_title">Ähnlichkeit</div>

                            <div class="row">
                                <div class="col-lg-3 cc_side_desc">
                                    Wert
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ parents.resemblace / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setParents()" v-model="parents.resemblace" type="range" class="morphologie" min="0" max="100">
                                </div>

                            </div>

                            <div class="cc_content_title">Skin</div>

                            <div class="row">
                                <div class="col-lg-3 cc_side_desc">
                                    Wert
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ parents.skinTone / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setParents()" v-model="parents.skinTone" type="range" class="morphologie" min="0" max="100">
                                </div>

                            </div>
                        </div>
                    </div>
                </div>


                <!-- Aussehen auswählen-->
                <div v-if="window == 'appearance'" class="col-lg-3 d-flex flex-column" id="sidebarRight" role="navigation">

                    <div class="cc_sidebar sidebar-nav">
                        <div class="cc_title"><span class="cc_title_line">Aussehen</span></div>
                        <div class="cc_content">
                            <div class="cc_content_title">Augenfarbe</div>
                            <div class="row cc_selection">
                                <div class="col-lg-3 cc_center">
                                        <button @click="left('eyeColor')" class="cc_btn_null cc_side_arrow_r"><</button>
                                </div>
                                <div class="col-lg-6 cc_center cc_side_selection">{{ output.eyeColor[appearance.eyeColorSelected] }}</div>
                                <div class="col-lg-3 cc_center">
                                        <button @click="right('eyeColor')" class="cc_btn_null cc_side_arrow_r">></button>
                                </div>
                            </div>

                            <div class="cc_content_title">Haare</div>
                            <div class="row cc_selection">
                                <div class="col-lg-3 cc_center">
                                        <button @click="left('hair')" class="cc_btn_null cc_side_arrow_r"><</button>
                                </div>
                                <div class="col-lg-6 cc_center cc_side_selection">
                                    {{ output.hairList[gender][appearance.hairListSelected].Name }}</div>
                                <div class="col-lg-3 cc_center">
                                        <button @click="right('hair')" class="cc_btn_null cc_side_arrow_r">></button>
                                </div>
                            </div>




                            <div class="cc_content_title">Haarfarbe</div>
                            <div class="row">
                                <div class="col-lg-3 cc_side_desc">
                                    Primär
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ appearance.primaryColor / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setHairColor(appearance.primaryColor,appearance.secondaryColor)" v-model="appearance.primaryColor" type="range" class="morphologie" min="0" max="63">
                                </div>

                                <div class="col-lg-3 cc_side_desc">
                                    Sekundär
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ appearance.secondaryColor / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setHairColor(appearance.primaryColor,appearance.secondaryColor)" v-model="appearance.secondaryColor" type="range" class="morphologie" min="0" max="63">
                                </div>

                            </div>

                        </div>
                    </div>
                </div>

                <!-- Gesicht auswählen-->
                <div v-if="window == 'face'" class="col-lg-3 d-flex flex-column" id="sidebarRight" role="navigation">

                    <div class="cc_sidebar sidebar-nav">
                        <div class="cc_title"><span class="cc_title_line">Optionen</span></div>
                        <div class="cc_content">
                            <div class="cc_content_title">Nase</div>




                            <div class="row">

                                <div class="col-lg-3 cc_side_desc">
                                    Breite
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ face.noseWidth / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setFace(0,face.noseWidth)" v-model="face.noseWidth" type="range" class="morphologie" min="-100" max="100">
                                </div>

                                <div class="col-lg-3 cc_side_desc">
                                    Höhe
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ face.noseBottomHeight / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setFace(1,face.noseBottomHeight)" v-model="face.noseBottomHeight" type="range" class="morphologie" min="-100" max="100">
                                </div>

                                <div class="col-lg-3 cc_side_desc">
                                    Länge
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ face.noseTipLength / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setFace(2,face.noseTipLength)" v-model="face.noseTipLength" type="range" class="morphologie" min="-100" max="100">
                                </div>

                                <div class="col-lg-3 cc_side_desc">
                                    Rücken
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ face.noseBridgeDepth / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setFace(3,face.noseBridgeDepth)" v-model="face.noseBridgeDepth" type="range" class="morphologie" min="-100" max="100">
                                </div>

                                <div class="col-lg-3 cc_side_desc">
                                    Spitze
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ face.noseTipHeight / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setFace(4,face.noseTipHeight)" v-model="face.noseTipHeight" type="range" class="morphologie" min="-100" max="100">
                                </div>

                                <div class="col-lg-3 cc_side_desc">
                                    Versch.
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ face.noseBroken / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setFace(5,face.noseBroken)" v-model="face.noseBroken" type="range" class="morphologie" min="-100" max="100">
                                </div>

                            </div>

                            <div class="cc_content_title">Augenbrauen</div>

                            <div class="row">

                                <div class="col-lg-3 cc_side_desc">
                                    Höhe
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ face.browHeight / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setFace(6,face.browHeight)" v-model="face.browHeight" type="range" class="morphologie" min="-100" max="100">
                                </div>

                                <div class="col-lg-3 cc_side_desc">
                                    Breite
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ face.browDepth / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setFace(7,face.browDepth)" v-model="face.browDepth" type="range" class="morphologie" min="-100" max="100">
                                </div>

                            </div>

                            <div class="cc_content_title">Wangen</div>

                            <div class="row">

                                <div class="col-lg-3 cc_side_desc">
                                    Kn. Höhe
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ face.cheekboneHeight / 100 }}
                                </div>
                                <div class="col-lg-7">

                                    <input @click="setFace(8,face.cheekboneHeight)" v-model="face.cheekboneHeight" type="range" class="morphologie" min="-100" max="100">

                                </div>

                                <div class="col-lg-3 cc_side_desc">
                                    Kn. Breite
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ face.cheekboneWidth / 100 }}
                                </div>
                                <div class="col-lg-7">

                                    <input @click="setFace(9,face.cheekboneWidth)" v-model="face.cheekboneWidth" type="range" class="morphologie" min="-100" max="100">

                                </div>

                                <div class="col-lg-3 cc_side_desc">
                                    Breite
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ face.cheekboneDepth / 100 }}
                                </div>
                                <div class="col-lg-7">

                                    <input @click="setFace(10,face.cheekboneDepth)" v-model="face.cheekboneDepth" type="range" class="morphologie" min="-100" max="100">

                                </div>

                            </div>


                            <div class="cc_content_title">Augen</div>

                            <div class="row">

                                <div class="col-lg-3 cc_side_desc">
                                    Größe
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ face.eyeSize / 100 }}
                                </div>
                                <div class="col-lg-7">

                                    <input @click="setFace(11,face.eyeSize)" v-model="face.eyeSize" type="range" class="morphologie" min="-100" max="100">

                                </div>


                            </div>


                            <div class="cc_content_title">Lippen</div>

                            <div class="row">

                                <div class="col-lg-3 cc_side_desc">
                                    Dicke
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ face.lipThickness / 100 }}
                                </div>
                                <div class="col-lg-7">

                                    <input @click="setFace(12,face.lipThickness)" v-model="face.lipThickness" type="range" class="morphologie" min="-100" max="100">
                                </div>


                            </div>


                            <div class="cc_content_title">Kiefer</div>

                            <div class="row">

                                <div class="col-lg-3 cc_side_desc">
                                    Breite
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ face.jawWidth / 100 }}
                                </div>
                                <div class="col-lg-7">

                                    <input @click="setFace(13,face.jawWidth)" v-model="face.jawWidth" type="range" class="morphologie" min="-100" max="100">

                                </div>

                                <div class="col-lg-3 cc_side_desc">
                                    Höhe
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ face.jawShape / 100 }}
                                </div>
                                <div class="col-lg-7">

                                    <input @click="setFace(14,face.jawShape)" v-model="face.jawShape" type="range" class="morphologie" min="-100" max="100">

                                </div>


                            </div>



                            <div class="cc_content_title">Kinn</div>

                            <div class="row">

                                <div class="col-lg-3 cc_side_desc">
                                    Länge
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ face.chinHeight / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setFace(15,face.chinHeight)" v-model="face.chinHeight" type="range" class="morphologie" min="-100" max="100">
                                </div>


                                <div class="col-lg-3 cc_side_desc">
                                    Position
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ face.chinDepth / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setFace(16,face.chinDepth)" v-model="face.chinDepth" type="range" class="morphologie" min="-100" max="100">
                                </div>

                                <div class="col-lg-3 cc_side_desc">
                                    Breite
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ face.chinWidth / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setFace(17,face.chinWidth)" v-model="face.chinWidth" type="range" class="morphologie" min="-100" max="100">
                                </div>

                                <div class="col-lg-3 cc_side_desc">
                                    Form
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ face.chinIndent / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setFace(18,face.chinIndent)" v-model="face.chinIndent" type="range" class="morphologie" min="-100" max="100">
                                </div>


                            </div>

                            <div class="cc_content_title">Nacken</div>

                            <div class="row">

                                <div class="col-lg-3 cc_side_desc">
                                    Breite
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ face.neckWidth / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setFace(19,face.neckWidth)" v-model="face.neckWidth" type="range" class="morphologie" min="-100" max="100">
                                </div>

                            </div>


                        </div>
                    </div>
                </div>

                <!-- Behaarung auswählen-->
                <div v-if="window == 'hairy'" class="col-lg-3 d-flex flex-column" id="sidebarRight" role="navigation">

                    <div class="cc_sidebar sidebar-nav">
                        <div class="cc_title"><span class="cc_title_line">Behaarung</span></div>
                        <div class="cc_content">
                            <div class="cc_content_title">Augenbrauen</div>
                            <div class="row cc_selection">
                                <div class="col-lg-3 cc_center">
                                        <button @click="left('eyebrows')" class="cc_btn_null cc_side_arrow_r"><</button>
                                </div>
                                <div class="col-lg-6 cc_center cc_side_selection">{{ output.eyebrows[hairy.eyebrowsSelected] }}</div>
                                <div class="col-lg-3 cc_center">
                                        <button @click="right('eyebrows')" class="cc_btn_null cc_side_arrow_r">></button>
                                </div>
                            </div>

                            <div class="cc_content_title">Transparenz</div>

                            <div class="row">
                                <div class="col-lg-3 cc_side_desc">
                                    Wert
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ hairy.eyebrowsTransparency / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setHeadOverlay(2, hairy.eyebrowsSelected, hairy.eyebrowsPrimary, hairy.eyebrowsSecondary, hairy.eyebrowsTransparency)" v-model="hairy.eyebrowsTransparency" type="range" class="morphologie" min="0" max="100">
                                </div>

                            </div>

                            <div class="cc_content_title">Augenbrauenfarbe</div>

                            <div class="row">

                                <div class="col-lg-3 cc_side_desc">
                                    Primär
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ hairy.eyebrowsPrimary / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setHeadOverlay(2, hairy.eyebrowsSelected, hairy.eyebrowsPrimary, hairy.eyebrowsSecondary, hairy.eyebrowsTransparency)" v-model="hairy.eyebrowsPrimary" type="range" class="morphologie" min="0" max="63">
                                </div>

                                <div class="col-lg-3 cc_side_desc">
                                    Sekundär
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ hairy.eyebrowsSecondary / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setHeadOverlay(2, hairy.eyebrowsSelected, hairy.eyebrowsPrimary, hairy.eyebrowsSecondary, hairy.eyebrowsTransparency)" v-model="hairy.eyebrowsSecondary" type="range" class="morphologie" min="0" max="63">
                                </div>

                            </div>

                            <div v-if="gender == 0" class="cc_content_title">Bart</div>
                            <div v-if="gender == 0" class="row cc_selection">
                                <div class="col-lg-3 cc_center">
                                        <button @click="left('beard')" class="cc_btn_null cc_side_arrow_r"><</button>
                                </div>
                                <div class="col-lg-6 cc_center cc_side_selection">{{ output.beard[hairy.beardSelected] }}</div>
                                <div class="col-lg-3 cc_center">
                                        <button @click="right('beard')" class="cc_btn_null cc_side_arrow_r">></button>
                                </div>
                            </div>

                            <div v-if="gender == 0" class="cc_content_title">Transparenz</div>

                            <div v-if="gender == 0" class="row">
                                <div class="col-lg-3 cc_side_desc">
                                    Wert
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ hairy.beardTransparency / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setHeadOverlay(1,hairy.beardSelected,hairy.beardPrimary,hairy.beardSecondary,hairy.beardTransparency)" v-model="hairy.beardTransparency" type="range" class="morphologie" min="0" max="100">
                                </div>

                            </div>

                            <div v-if="gender == 0" class="cc_content_title">Bartfarbe</div>

                            <div v-if="gender == 0" class="row">

                                <div class="col-lg-3 cc_side_desc">
                                    Primär
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ hairy.beardPrimary / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setHeadOverlay(1,hairy.beardSelected,hairy.beardPrimary,hairy.beardSecondary,hairy.beardTransparency)" v-model="hairy.beardPrimary" type="range" class="morphologie" min="0" max="63">
                                </div>

                                <div class="col-lg-3 cc_side_desc">
                                    Sekundär
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ hairy.beardSecondary / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setHeadOverlay(1,hairy.beardSelected,hairy.beardPrimary,hairy.beardSecondary,hairy.beardTransparency)" v-model="hairy.beardSecondary" type="range" class="morphologie" min="0" max="63">
                                </div>

                            </div>
                        </div>
                    </div>
                </div>

                <!-- Makeup auswählen-->
                <div v-if="window == 'makeup'" class="col-lg-3 d-flex flex-column" id="sidebarRight" role="navigation">

                    <div class="cc_sidebar sidebar-nav">
                        <div class="cc_title"><span class="cc_title_line">Makeup</span></div>
                        <div class="cc_content">
                            <div class="cc_content_title">Makeup</div>
                            <div class="row cc_selection">
                                <div class="col-lg-3 cc_center">
                                        <button @click="left('makeup')" class="cc_btn_null cc_side_arrow_r"><</button>
                                </div>
                                <div class="col-lg-6 cc_center cc_side_selection">{{ output.makeup[makeup.makeupSelected] }}</div>
                                <div class="col-lg-3 cc_center">
                                        <button @click="right('makeup')" class="cc_btn_null cc_side_arrow_r">></button>
                                </div>
                            </div>

                            <div class="cc_content_title">Transparenz</div>

                            <div class="row">
                                <div class="col-lg-3 cc_side_desc">
                                    Wert
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ makeup.makeupTransparency / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setHeadOverlay(4, makeup.makeupSelected, makeup.makeupPrimary, makeup.makeupSecondary, makeup.makeupTransparency)" v-model="makeup.makeupTransparency" type="range" class="morphologie" min="0" max="100">
                                </div>

                            </div>


                            <div class="cc_content_title">Farbe</div>

                            <div class="row">

                                <div class="col-lg-3 cc_side_desc">
                                    Primär
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ makeup.makeupPrimary / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setHeadOverlay(4, makeup.makeupSelected, makeup.makeupPrimary, makeup.makeupSecondary, makeup.makeupTransparency)" v-model="makeup.makeupPrimary" type="range" class="morphologie" min="0" max="63">
                                </div>

                                <div class="col-lg-3 cc_side_desc">
                                    Sekundär
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ makeup.makeupSecondary / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setHeadOverlay(4, makeup.makeupSelected, makeup.makeupPrimary, makeup.makeupSecondary, makeup.makeupTransparency)" v-model="makeup.makeupSecondary" type="range" class="morphologie" min="0" max="63">
                                </div>

                            </div>


                            <div class="cc_content_title">Lippenstift</div>
                            <div class="row cc_selection">
                                <div class="col-lg-3 cc_center">
                                        <button @click="left('lipstick')" class="cc_btn_null cc_side_arrow_r"><</button>
                                </div>
                                <div class="col-lg-6 cc_center cc_side_selection">{{ output.lipstick[makeup.lipstickSelected] }}</div>
                                <div class="col-lg-3 cc_center">
                                        <button @click="right('lipstick')" class="cc_btn_null cc_side_arrow_r">></button>
                                </div>
                            </div>

                            <div class="cc_content_title">Transparenz</div>

                            <div class="row">
                                <div class="col-lg-3 cc_side_desc">
                                    Wert
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ makeup.lipstickTransparency / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setHeadOverlay(8, makeup.lipstickSelected, makeup.lipstickPrimary, makeup.lipstickSecondary, makeup.lipstickTransparency)" v-model="makeup.lipstickTransparency" type="range" class="morphologie" min="0" max="100">
                                </div>

                            </div>


                            <div class="cc_content_title">Farbe</div>

                            <div class="row">

                                <div class="col-lg-3 cc_side_desc">
                                    Primär
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ makeup.lipstickPrimary / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setHeadOverlay(8, makeup.lipstickSelected, makeup.lipstickPrimary, makeup.lipstickSecondary, makeup.lipstickTransparency)" v-model="makeup.lipstickPrimary" type="range" class="morphologie" min="0" max="63">
                                </div>

                                <div class="col-lg-3 cc_side_desc">
                                    Sekundär
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ makeup.lipstickSecondary / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setHeadOverlay(8, makeup.lipstickSelected, makeup.lipstickPrimary, makeup.lipstickSecondary, makeup.lipstickTransparency)" v-model="makeup.lipstickSecondary" type="range" class="morphologie" min="0" max="63">
                                </div>

                            </div>
                        </div>
                    </div>
                </div>

                <!-- Merkmale auswählen-->
                <div v-if="window == 'marks'" class="col-lg-3 d-flex flex-column" id="sidebarRight" role="navigation">

                    <div class="cc_sidebar sidebar-nav">
                        <div class="cc_title"><span class="cc_title_line">Merkmale</span></div>
                        <div class="cc_content">
                            <div class="cc_content_title">Schönheitsflecken</div>
                            <div class="row cc_selection">
                                <div class="col-lg-3 cc_center">
                                        <button @click="left('blemishes')" class="cc_btn_null cc_side_arrow_r"><</button>
                                </div>
                                <div class="col-lg-6 cc_center cc_side_selection">{{ output.blemishes[marks.blemishesSelected] }}</div>
                                <div class="col-lg-3 cc_center">
                                        <button @click="right('blemishes')" class="cc_btn_null cc_side_arrow_r">></button>
                                </div>
                            </div>

                            <div class="cc_content_title">Transparenz</div>

                            <div class="row">
                                <div class="col-lg-3 cc_side_desc">
                                    Wert
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ marks.blemishesTransparency / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setHeadOverlay(0, marks.blemishesSelected, 0, 0, marks.blemishesTransparency)" v-model="marks.blemishesTransparency" type="range" class="morphologie" min="0" max="100">
                                </div>

                            </div>

                            <div class="cc_content_title">Sommersprossen</div>
                            <div class="row cc_selection">
                                <div class="col-lg-3 cc_center">
                                        <button @click="left('freckles')" class="cc_btn_null cc_side_arrow_r"><</button>
                                </div>
                                <div class="col-lg-6 cc_center cc_side_selection">{{ output.freckles[marks.frecklesSelected] }}</div>
                                <div class="col-lg-3 cc_center">
                                        <button @click="right('freckles')" class="cc_btn_null cc_side_arrow_r">></button>
                                </div>
                            </div>

                            <div class="cc_content_title">Transparenz</div>

                            <div class="row">
                                <div class="col-lg-3 cc_side_desc">
                                    Wert
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ marks.frecklesTransparency / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setHeadOverlay(9, marks.frecklesSelected, 0, 0, marks.frecklesTransparency)" v-model="marks.frecklesTransparency" type="range" class="morphologie" min="0" max="100">
                                </div>

                            </div>

                            <div class="cc_content_title">Sonnenschäden</div>
                            <div class="row cc_selection">
                                <div class="col-lg-3 cc_center">
                                        <button @click="left('sunDamage')" class="cc_btn_null cc_side_arrow_r"><i @click="left('sunDamage')" class="fas fa-chevron-left cc_icon_size_menu"></i></button>
                                </div>
                                <div class="col-lg-6 cc_center cc_side_selection">{{ output.sunDamage[marks.sunDamageSelected] }}</div>
                                <div class="col-lg-3 cc_center">
                                        <button @click="right('sunDamage')" class="cc_btn_null cc_side_arrow_r"><i @click="right('sunDamage')" class="fas fa-chevron-right cc_icon_size_menu"></i></button>
                                </div>
                            </div>

                            <div class="cc_content_title">Transparenz</div>

                            <div class="row">
                                <div class="col-lg-3 cc_side_desc">
                                    Wert
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ marks.sunDamageTransparency / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setHeadOverlay(7, marks.sunDamageSelected, 0, 0, marks.sunDamageTransparency)" v-model="marks.sunDamageTransparency" type="range" class="morphologie" min="0" max="100">

                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Alter/Falten auswählen-->
                <div v-if="window == 'age'" class="col-lg-3 d-flex flex-column" id="sidebarRight" role="navigation">

                    <div class="cc_sidebar sidebar-nav">
                        <div class="cc_title"><span class="cc_title_line">Alter/Falten</span></div>
                        <div class="cc_content">
                            <div class="cc_content_title">Falten</div>
                            <div class="row cc_selection">
                                <div class="col-lg-3 cc_center">
                                        <button @click="left('age')" class="cc_btn_null cc_side_arrow_r"><</button>
                                </div>
                                <div class="col-lg-6 cc_center cc_side_selection">{{ output.wrinkle[age.wrinkleSelected] }}</div>
                                <div class="col-lg-3 cc_center">
                                        <button @click="right('age')" class="cc_btn_null cc_side_arrow_r">></button>
                                </div>
                            </div>

                            <div class="cc_content_title">Transparenz</div>

                            <div class="row">
                                <div class="col-lg-3 cc_side_desc">
                                    Wert
                                </div>
                                <div class="col-lg-2 cc_side_value">
                                    {{ age.transparency / 100 }}
                                </div>
                                <div class="col-lg-7">
                                    <input @click="setHeadOverlay(3, age.wrinkleSelected, age.primaryColor, age.secondaryColor, age.transparency)" v-model="age.transparency" type="range" class="morphologie" min="0" max="100">

                                </div>
                            </div>
                        </div>
                    </div>
                </div>


                <!-- Kleidung auswählen-->
                <div v-if="window == 'cloth'" class="col-lg-3 d-flex flex-column" id="sidebarRight" role="navigation">

                    <div class="cc_sidebar sidebar-nav">
                        <div class="cc_title"><span class="cc_title_line">Kleidung</span></div>
                        <div class="cc_content">
                            <div class="cc_content_title">Oberteil</div>
                            <div class="row cc_selection">
                                <div class="col-lg-3 cc_center">
                                        <button @click="left('tops')" class="cc_btn_null cc_side_arrow_r"><</button>
                                </div>
                                <div class="col-lg-6 cc_center cc_side_selection">{{ output.tops[gender][cloth.topSelected].name }}</div>
                                <div class="col-lg-3 cc_center">
                                        <button @click="right('tops')" class="cc_btn_null cc_side_arrow_r">></button>
                                </div>
                            </div>

                            <div class="cc_content_title">Hose</div>
                            <div class="row cc_selection">
                                <div class="col-lg-3 cc_center">
                                        <button @click="left('legs')" class="cc_btn_null cc_side_arrow_r"><</button>
                                </div>
                                <div class="col-lg-6 cc_center cc_side_selection">
                                    {{ output.legs[gender][cloth.legSelected].name }}</div>
                                <div class="col-lg-3 cc_center">
                                        <button @click="right('legs')" class="cc_btn_null cc_side_arrow_r">></button>
                                </div>
                            </div>

                            <div class="cc_content_title">Schuhe</div>
                            <div class="row cc_selection">
                                <div class="col-lg-3 cc_center">
                                        <button @click="left('shoes')" class="cc_btn_null cc_side_arrow_r"><</button>
                                </div>
                                <div class="col-lg-6 cc_side_selection">
                                    {{ output.shoes[gender][cloth.shoeSelected].name }}</div>
                                <div class="col-lg-3 cc_center">
                                        <button @click="right('shoes')" class="cc_btn_null cc_side_arrow_r">></button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script src="./index.js" type="text/javascript"></script>

<style scoped src="../../style/character.css"></style>
<style scoped src="../../style/theme/gen/character.css"></style>
<style scoped>
    .cc_tools { display: flex; flex-wrap: wrap; gap: 0.5vh; margin: 1vh 0; }
    .cc_tool { flex: 1 1 45%; color: #e8eaed; background: rgba(38, 40, 47, 0.9); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 0.3vh; font-size: 1.15vh; padding: 0.4vh; cursor: pointer; }
    .cc_tool:hover { background: rgba(79, 130, 111, 0.9); }
    .cc_tool:disabled { opacity: 0.4; cursor: default; }
    .cc_tool_on { background: rgba(79, 130, 111, 1); }
    .cc_camrow { display: flex; gap: 0.5vh; margin-top: 0.8vh; }
    .cc_camrow .cc_tool { flex: 1; }
    .cc_dragzone { height: 72vh; cursor: grab; }
    .cc_dragzone:active { cursor: grabbing; }
</style>
<style scoped src="../../style/theme/gen/components/window/CreateChar.css"></style>