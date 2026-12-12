<template>
    <div v-if="$theme.current !== 'new'" class="cc_bg container-fluid">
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
    <!-- Phase 4 – neue Creator-Oberfläche (nur Design „Neu“), gleiche Daten und Setter wie oben (index.js) -->
    <div v-else class="ccn">
        <aside class="ccn-side">
            <div class="ccn-brand">
                <div class="ccn-brand-title">{{ beautifyCharakter ? 'Schönheitsklinik' : (recreate ? 'Charakter anpassen' : 'Charaktererstellung') }}</div>
                <div class="ccn-progress"><div class="ccn-progress-bar" :style="{ width: progress + '%' }"></div></div>
                <div class="ccn-progress-text">{{ progress }} % angesehen</div>
            </div>
            <nav class="ccn-nav">
                <button v-for="s in sections" :key="s.key" type="button" :class="{ active: window == s.key, done: visited.includes(s.key) }" @click="open(s.key)">
                    <i class="fas" :class="s.icon"></i><span>{{ s.label }}</span><i v-if="visited.includes(s.key)" class="fas fa-check ccn-done"></i>
                </button>
            </nav>
            <div class="ccn-tools">
                <button type="button" @click="randomArea(false)" title="Aktuellen Bereich zufällig"><i class="fas fa-dice"></i></button>
                <button type="button" @click="randomArea(true)" title="Alles zufällig"><i class="fas fa-dice-five"></i></button>
                <button type="button" @click="resetArea()" title="Bereich zurücksetzen"><i class="fas fa-redo"></i></button>
                <button type="button" :disabled="undoStack.length == 0" @click="undo()" title="Rückgängig"><i class="fas fa-undo"></i></button>
            </div>
            <div v-if="confirmFinish" class="ccn-confirm">
                Noch nicht angesehen: <b>{{ missing.map((m) => m.label).join(', ') }}</b>. Trotzdem fortfahren?
            </div>
            <button type="button" class="ccn-finish" @click="finish()">
                {{ beautifyCharakter ? 'Zur Operation' : (recreate ? 'Fertig' : 'Einreisen') }}{{ confirmFinish ? ' – bestätigen' : '' }}
            </button>
            <button v-if="beautifyCharakter" type="button" class="ccn-cancel" @click="exit()">Abbrechen</button>
        </aside>

        <div class="ccn-stage">
            <div class="ccn-cam">
                <button type="button" @click="turn('left')"><i class="fas fa-undo-alt"></i></button>
                <button v-for="c in [['face','Gesicht'],['upper','Oberkörper'],['body','Ganzkörper'],['feet','Schuhe']]" :key="c[0]" type="button" :class="{ on: camArea == c[0] }" @click="cam(c[0])">{{ c[1] }}</button>
                <button type="button" @click="turn('right')"><i class="fas fa-redo-alt"></i></button>
            </div>
            <div class="ccn-drag" @mousedown="dragStart" @mousemove="dragMove" @wheel.prevent="wheel"></div>
            <div class="ccn-hint">Ziehen zum Drehen · Mausrad zum Zoomen</div>
        </div>

        <section class="ccn-panel">
            <div class="ccn-panel-head">{{ sectionLabel }}</div>
            <div class="ccn-panel-body">

                <template v-if="window == 'parents'">
                    <div class="ccn-label">Mutter <span>{{ output.motherNames[selected.selectedMother] }}</span></div>
                    <div class="ccn-portraits">
                        <button v-for="(name, i) in output.motherNames" :key="'m' + i" type="button" :class="{ on: selected.selectedMother == i }" :title="name" @click="choose('mother', i)">
                            <img v-if="!portraitFailed[output.mothers[i]]" :src="portrait(output.mothers[i])" @error="$set(portraitFailed, output.mothers[i], true)">
                            <span v-else>{{ name.charAt(0) }}</span>
                        </button>
                    </div>
                    <div class="ccn-label">Vater <span>{{ output.fatherNames[selected.selectedFather] }}</span></div>
                    <div class="ccn-portraits">
                        <button v-for="(name, i) in output.fatherNames" :key="'f' + i" type="button" :class="{ on: selected.selectedFather == i }" :title="name" @click="choose('father', i)">
                            <img v-if="!portraitFailed[output.fathers[i]]" :src="portrait(output.fathers[i])" @error="$set(portraitFailed, output.fathers[i], true)">
                            <span v-else>{{ name.charAt(0) }}</span>
                        </button>
                    </div>
                    <div class="ccn-slider">
                        <div class="ccn-slider-head"><span>Ähnlichkeit</span><span class="ccn-ends">Mutter · Vater</span><b>{{ parents.resemblace }} %</b></div>
                        <input type="range" min="0" max="100" :value="parents.resemblace" @input="setParentsLive('resemblace', $event.target.value, false)" @change="setParentsLive('resemblace', $event.target.value, true)">
                    </div>
                    <div class="ccn-slider">
                        <div class="ccn-slider-head"><span>Hautton</span><span class="ccn-ends">Mutter · Vater</span><b>{{ parents.skinTone }} %</b></div>
                        <input type="range" min="0" max="100" :value="parents.skinTone" @input="setParentsLive('skinTone', $event.target.value, false)" @change="setParentsLive('skinTone', $event.target.value, true)">
                    </div>
                </template>

                <template v-else-if="window == 'appearance'">
                    <div class="ccn-label">Augenfarbe <span>{{ output.eyeColor[appearance.eyeColorSelected] }}</span></div>
                    <div class="ccn-chips">
                        <button v-for="(c, i) in output.eyeColor" :key="'e' + i" type="button" :class="{ on: appearance.eyeColorSelected == i }" @click="choose('eyeColor', i)">{{ c }}</button>
                    </div>
                    <template v-if="!beautifyCharakter">
                        <div class="ccn-label">Frisur <span>{{ (output.hairList[gender][appearance.hairListSelected] || {}).Name }}</span></div>
                        <input v-model="hairSearch" class="ccn-search" type="text" placeholder="Frisur suchen …">
                        <div class="ccn-list">
                            <button v-for="h in hairOptions" :key="'h' + h.i" type="button" :class="{ on: appearance.hairListSelected == h.i }" @click="choose('hair', h.i)">{{ h.name }}</button>
                        </div>
                    </template>
                    <div class="ccn-label">Haarfarbe</div>
                    <div class="ccn-palette">
                        <button v-for="i in 64" :key="'hp' + i" type="button" :class="{ on: appearance.primaryColor == i - 1 }" :style="{ background: swatch('hair', i - 1) }" :title="'Farbe ' + (i - 1)" @click="setHairColorIndex('primaryColor', i - 1)"></button>
                    </div>
                    <div class="ccn-label">Strähnen</div>
                    <div class="ccn-palette">
                        <button v-for="i in 64" :key="'hs' + i" type="button" :class="{ on: appearance.secondaryColor == i - 1 }" :style="{ background: swatch('hair', i - 1) }" :title="'Farbe ' + (i - 1)" @click="setHairColorIndex('secondaryColor', i - 1)"></button>
                    </div>
                </template>

                <template v-else-if="window == 'face'">
                    <div v-for="g in faceGroups" :key="g.name" class="ccn-group">
                        <div class="ccn-group-title">{{ g.name }}</div>
                        <div v-for="s in g.sliders" :key="s.key" class="ccn-slider">
                            <div class="ccn-slider-head"><span>{{ s.label }}</span><b>{{ face[s.key] > 0 ? '+' : '' }}{{ face[s.key] }}</b></div>
                            <input type="range" min="-100" max="100" :value="face[s.key]" @input="setFaceLive(s, $event.target.value, false)" @change="setFaceLive(s, $event.target.value, true)" @dblclick="setFaceLive(s, 0, true)">
                        </div>
                    </div>
                    <div class="ccn-note">Doppelklick auf einen Regler setzt ihn auf 0.</div>
                </template>

                <template v-else-if="window == 'cloth'">
                    <div v-for="c in [['tops', 'Oberteil', 'topSelected'], ['legs', 'Hose', 'legSelected'], ['shoes', 'Schuhe', 'shoeSelected']]" :key="c[0]" class="ccn-group">
                        <div class="ccn-label">{{ c[1] }} <span>{{ output[c[0]][gender][cloth[c[2]]].name }}</span></div>
                        <div class="ccn-list ccn-list-short">
                            <button v-for="(o, i) in output[c[0]][gender]" :key="c[0] + i" type="button" :class="{ on: cloth[c[2]] == i }" @click="choose(c[0], i)">{{ o.name }}</button>
                        </div>
                    </div>
                </template>

                <template v-else>
                    <div v-for="o in sectionOverlays" :key="o.key" class="ccn-group">
                        <div class="ccn-label">{{ o.label }} <span>{{ output[o.list][$data[o.group][o.sel]] }}</span></div>
                        <div class="ccn-chips">
                            <button v-for="(name, i) in output[o.list]" :key="o.key + i" type="button" :class="{ on: $data[o.group][o.sel] == i }" @click="chooseOverlay(o, i)">{{ name }}</button>
                        </div>
                        <div class="ccn-slider">
                            <div class="ccn-slider-head"><span>Deckkraft</span><b>{{ $data[o.group][o.opacity] }} %</b></div>
                            <input type="range" min="0" max="100" :value="$data[o.group][o.opacity]" @input="setOverlayValue(o, o.opacity, $event.target.value, false)" @change="setOverlayValue(o, o.opacity, $event.target.value, true)">
                        </div>
                        <template v-if="o.palette">
                            <div class="ccn-sublabel">Farbe</div>
                            <div class="ccn-palette">
                                <button v-for="i in 64" :key="o.key + 'p' + i" type="button" :class="{ on: $data[o.group][o.primary] == i - 1 }" :style="{ background: swatch(o.palette, i - 1) }" @click="setOverlayColor(o, 'primary', i - 1)"></button>
                            </div>
                            <div class="ccn-sublabel">Zweitfarbe</div>
                            <div class="ccn-palette">
                                <button v-for="i in 64" :key="o.key + 's' + i" type="button" :class="{ on: $data[o.group][o.secondary] == i - 1 }" :style="{ background: swatch(o.palette, i - 1) }" @click="setOverlayColor(o, 'secondary', i - 1)"></button>
                            </div>
                        </template>
                    </div>
                </template>
            </div>
        </section>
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
<style scoped>
/* Phase 4 – neue Creator-Oberfläche (nur im Design „Neu“ gerendert) */
.ccn { position: absolute; inset: 0; display: flex; justify-content: space-between; font-family: var(--iv-font); color: var(--iv-text); pointer-events: none; }
.ccn > * { pointer-events: auto; }
.ccn-side { width: 250px; margin: 2.5vh 0 2.5vh 2.5vh; display: flex; flex-direction: column; gap: 12px; padding: 18px; background: var(--iv-bg); border: 1px solid var(--iv-border); border-radius: var(--iv-radius-l); box-shadow: var(--iv-shadow); backdrop-filter: var(--iv-blur); }
.ccn-brand-title { font-size: 18px; font-weight: 700; }
.ccn-progress { height: 6px; background: var(--iv-surface-2); border-radius: 3px; margin-top: 10px; overflow: hidden; }
.ccn-progress-bar { height: 100%; background: linear-gradient(90deg, var(--iv-accent), #8ab4ff); transition: width 0.3s ease; }
.ccn-progress-text { font-size: 11px; color: var(--iv-muted); margin-top: 5px; }
.ccn-nav { display: flex; flex-direction: column; gap: 3px; flex: 1; overflow: auto; }
.ccn-nav button { display: flex; align-items: center; gap: 12px; background: none; border: 0; color: var(--iv-muted); padding: 10px 12px; border-radius: var(--iv-radius); text-align: left; font-size: 14px; cursor: pointer; transition: background 0.12s, color 0.12s; }
.ccn-nav button i:first-child { width: 18px; text-align: center; }
.ccn-nav button span { flex: 1; }
.ccn-nav button:hover { background: var(--iv-surface-2); color: var(--iv-text); }
.ccn-nav button.active { background: var(--iv-accent-soft); color: var(--iv-text); box-shadow: inset 3px 0 0 var(--iv-accent); }
.ccn-done { color: var(--iv-success); font-size: 11px; }
.ccn-tools { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.ccn-tools button { background: var(--iv-surface-2); border: 1px solid var(--iv-border); color: var(--iv-text); border-radius: var(--iv-radius-s); padding: 8px 0; cursor: pointer; }
.ccn-tools button:hover:not(:disabled) { border-color: var(--iv-accent); }
.ccn-tools button:disabled { opacity: 0.35; cursor: default; }
.ccn-confirm { font-size: 12px; line-height: 1.45; background: var(--iv-warn-soft); border: 1px solid rgba(var(--iv-warn-rgb), 0.5); border-radius: var(--iv-radius-s); padding: 8px 10px; }
.ccn-finish { background: var(--iv-confirm); color: #fff; border: 0; border-radius: var(--iv-radius); padding: 12px; font-weight: 700; font-size: 15px; cursor: pointer; }
.ccn-finish:hover { background: var(--iv-confirm-hover); }
.ccn-cancel { background: none; border: 1px solid var(--iv-border-strong); color: var(--iv-muted); border-radius: var(--iv-radius); padding: 9px; cursor: pointer; }
.ccn-stage { flex: 1; display: flex; flex-direction: column; align-items: center; pointer-events: none; }
.ccn-stage > * { pointer-events: auto; }
.ccn-cam { display: flex; gap: 6px; margin-top: 2.5vh; background: var(--iv-bg); border: 1px solid var(--iv-border); border-radius: 999px; padding: 5px; }
.ccn-cam button { background: none; border: 0; color: var(--iv-muted); border-radius: 999px; padding: 6px 14px; font-size: 13px; cursor: pointer; }
.ccn-cam button.on, .ccn-cam button:hover { background: var(--iv-accent); color: #fff; }
.ccn-drag { flex: 1; width: 100%; cursor: grab; }
.ccn-drag:active { cursor: grabbing; }
.ccn-hint { margin-bottom: 2.5vh; font-size: 12px; color: rgba(255, 255, 255, 0.75); text-shadow: 0 1px 3px rgba(0, 0, 0, 0.8); }
.ccn-panel { width: 400px; margin: 2.5vh 2.5vh 2.5vh 0; display: flex; flex-direction: column; background: var(--iv-bg); border: 1px solid var(--iv-border); border-radius: var(--iv-radius-l); box-shadow: var(--iv-shadow); backdrop-filter: var(--iv-blur); overflow: hidden; }
.ccn-panel-head { padding: 16px 20px; font-size: 17px; font-weight: 700; border-bottom: 1px solid var(--iv-border); }
.ccn-panel-body { flex: 1; overflow: auto; padding: 14px 20px 20px; }
.ccn-label { display: flex; justify-content: space-between; align-items: baseline; font-weight: 600; font-size: 13px; margin: 14px 0 8px; }
.ccn-label span { font-weight: 400; color: var(--iv-muted); font-size: 12px; }
.ccn-sublabel { font-size: 12px; color: var(--iv-muted); margin: 10px 0 6px; }
.ccn-group { padding-bottom: 6px; border-bottom: 1px solid var(--iv-border); margin-bottom: 6px; }
.ccn-group:last-child { border-bottom: 0; }
.ccn-group-title { font-size: 12px; text-transform: uppercase; letter-spacing: 1px; color: var(--iv-accent); margin: 14px 0 4px; font-weight: 700; }
.ccn-portraits { display: grid; grid-template-columns: repeat(6, 1fr); gap: 6px; }
.ccn-portraits button { aspect-ratio: 1; padding: 0; background: var(--iv-surface-2); border: 2px solid transparent; border-radius: var(--iv-radius); overflow: hidden; cursor: pointer; color: var(--iv-muted); font-weight: 700; }
.ccn-portraits button img { width: 100%; height: 100%; object-fit: cover; }
.ccn-portraits button.on { border-color: var(--iv-accent); box-shadow: 0 0 0 2px var(--iv-accent-soft); color: var(--iv-text); }
.ccn-slider { margin: 10px 0 4px; }
.ccn-slider-head { display: flex; align-items: baseline; gap: 8px; font-size: 13px; margin-bottom: 4px; }
.ccn-slider-head span:first-child { flex: 1; }
.ccn-slider-head b { min-width: 46px; text-align: right; font-variant-numeric: tabular-nums; color: var(--iv-accent); }
.ccn-ends { font-size: 11px; color: var(--iv-muted); }
/* .ccn davor: schlägt die Reglerregeln aus character.css (gelten für jedes input[type=range] der Komponente) */
.ccn .ccn-slider input[type='range'] { -webkit-appearance: none; width: 100%; height: 18px; margin: 0; padding: 0; border: 0; border-radius: 0; background: transparent; outline: none; }
.ccn .ccn-slider input[type='range']::-webkit-slider-runnable-track { height: 6px; border: 0; border-radius: 3px; background: var(--iv-surface-3); }
.ccn .ccn-slider input[type='range']:focus::-webkit-slider-runnable-track { background: var(--iv-surface-3); }
.ccn .ccn-slider input[type='range']::-webkit-slider-thumb { -webkit-appearance: none; width: 18px; height: 18px; margin-top: -6px; border-radius: 50%; background: #fff; border: 3px solid var(--iv-accent); cursor: pointer; box-shadow: 0 2px 6px rgba(0, 0, 0, 0.4); }
.ccn-chips { display: flex; flex-wrap: wrap; gap: 5px; max-height: 150px; overflow: auto; }
.ccn-chips button, .ccn-list button { background: var(--iv-surface-2); border: 1px solid var(--iv-border); color: var(--iv-text); border-radius: 999px; padding: 4px 11px; font-size: 12px; cursor: pointer; }
.ccn-chips button.on, .ccn-list button.on { background: var(--iv-accent); border-color: var(--iv-accent); color: #fff; }
.ccn-chips button:hover:not(.on), .ccn-list button:hover:not(.on) { border-color: var(--iv-accent); }
.ccn-search { width: 100%; padding: 7px 10px; margin-bottom: 8px; }
.ccn-list { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; max-height: 210px; overflow: auto; }
.ccn-list button { border-radius: var(--iv-radius-s); text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 7px 10px; }
.ccn-list-short { max-height: 130px; }
.ccn-palette { display: grid; grid-template-columns: repeat(16, 1fr); gap: 3px; }
.ccn-palette button { aspect-ratio: 1; padding: 0; border: 1px solid rgba(0, 0, 0, 0.35); border-radius: 4px; cursor: pointer; }
.ccn-palette button.on { outline: 2px solid #fff; outline-offset: 1px; transform: scale(1.15); }
.ccn-note { font-size: 11px; color: var(--iv-muted); margin-top: 10px; }
</style>
