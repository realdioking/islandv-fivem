<template>
    <div class="sg_app">
        <!-- Navigation -->
        <div class="sg_nav">
            <div class="sg_brand"><img class="sg_logo" :src="laptopIcon('islapic')"> IslaPic</div>
            <template v-if="me.profile">
                <button :class="['sg_nav_btn', { active: view === 'feed' && feedMode === 'following' }]" @click="openFeed('following')"><i class="fas fa-home"></i> Gefolgt</button>
                <button :class="['sg_nav_btn', { active: view === 'feed' && feedMode === 'discover' }]" @click="openFeed('discover')"><i class="fas fa-compass"></i> Entdecken</button>
                <button :class="['sg_nav_btn', { active: view === 'create' }]" :disabled="!!me.banned" @click="view = 'create'"><i class="fas fa-plus-square"></i> Neuer Beitrag</button>
                <button :class="['sg_nav_btn', { active: view === 'activity' }]" @click="openActivity"><i class="fas fa-heart"></i> Aktivität</button>
                <!-- ISLAACC 14.12.2026: Profilsuche -->
                <button :class="['sg_nav_btn', { active: view === 'search' }]" @click="openSearch"><i class="fas fa-search"></i> Suchen</button>
                <button :class="['sg_nav_btn', { active: view === 'profile' && profile && profile.isMe }]" @click="openProfile(me.profile.handle)"><i class="fas fa-user"></i> Mein Profil</button>
            </template>
            <button v-if="me.canModerate" :class="['sg_nav_btn sg_nav_team', { active: view === 'team' }]" @click="openTeam"><i class="fas fa-shield-alt"></i> Team</button>
            <div class="sg_nav_me" v-if="me.profile">
                <span class="sg_avatar sg_avatar_s" :style="avatarStyle(me.profile.avatar, me.profile.avatarPhoto)">{{ avatarEmoji(me.profile.avatar, me.profile.avatarPhoto) }}</span>
                <div class="sg_nav_me_text"><b>{{ me.profile.displayName }}</b><small>@{{ me.profile.handle }}</small></div>
            </div>
            <!-- ISLAACC 14.12.2026: Konto wechseln (Fraktions-/Unternehmenskonten mit Zugriff; der Server prüft jede Aktion) -->
            <div v-if="me.accounts && me.accounts.length > 1" class="sg_accounts">
                <small class="sg_muted">Konto wechseln</small>
                <button v-for="a in me.accounts" :key="a.key" :class="['sg_acc_btn', { active: a.active }]" :disabled="a.active" :title="a.label" @click="switchAccount(a.key)">
                    <i :class="accountIcon(a.key)"></i>
                    <span class="sg_acc_text"><b>{{ a.handle ? '@' + a.handle : 'Profil anlegen' }}</b><small>{{ a.label }}</small></span>
                </button>
            </div>
        </div>

        <!-- Inhalt -->
        <div class="sg_main">
            <div v-if="me.banned" class="sg_banner">{{ me.banned }}</div>
            <div v-if="me.acting" class="sg_banner sg_banner_org"><i class="fas fa-users"></i> Du handelst als @{{ me.acting.handle }} ({{ orgLabel(me.acting.kind) }}) – Beiträge, Kommentare, Likes und Folgen laufen über dieses Konto.</div>

            <!-- Profil anlegen / bearbeiten -->
            <div v-if="!loaded" class="sg_empty">Lade IslaPic …</div>
            <div v-else-if="!me.profile || view === 'edit'" class="sg_scroll">
                <div class="sg_card sg_form">
                    <h3 v-if="!me.profile">Willkommen bei IslaPic!</h3>
                    <h3 v-else>Profil bearbeiten</h3>
                    <p v-if="!me.profile" class="sg_muted">Lege dein Profil an – Name (@) und Anzeigename sehen alle. Du kannst sie später ändern (den @Namen nur ab und zu).</p>
                    <label>Name (@) <small>{{ me.limits.handleMin }}–{{ me.limits.handleMax }} Zeichen: a–z, 0–9, Punkt, Unterstrich</small></label>
                    <div class="sg_handle_row"><span>@</span><input v-model="form.handle" class="sg_input" :maxlength="me.limits.handleMax" placeholder="dein.name"></div>
                    <label>Anzeigename <small>{{ me.limits.nameMin }}–{{ me.limits.nameMax }} Zeichen</small></label>
                    <input v-model="form.displayName" class="sg_input" :maxlength="me.limits.nameMax" placeholder="z. B. Max aus Vinewood">
                    <label>Bio <small>{{ form.bio.length }}/{{ me.limits.bioMax }}</small></label>
                    <textarea v-model="form.bio" class="sg_textarea sg_textarea_s" :maxlength="me.limits.bioMax" placeholder="Ein paar Worte über dich …"></textarea>
                    <label>Profilbild</label>
                    <div class="sg_avatar_pick">
                        <button v-for="a in avatars" :key="a.av" :class="['sg_avatar', { sg_picked: !form.avatarPhoto && form.avatar === a.av }]" :style="{ background: a.bg }" @click="pickAvatar(a.av)">{{ a.emoji }}</button>
                        <!-- UPLOAD 14.12.2026: eigenes Foto als Profilbild -->
                        <span v-if="form.avatarPhoto" class="sg_avatar sg_picked" :style="avatarStyle(form.avatar, form.avatarPhoto)" title="Eigenes Foto"></span>
                    </div>
                    <div v-if="me.upload.enabled" class="sg_upload" tabindex="0" @paste="pastePhoto($event, 'social_avatar')">
                        <button class="sg_btn" :disabled="upload.busy" @click="pickPhoto('social_avatar')"><i class="fas fa-upload"></i> Eigenes Foto vom PC</button>
                        <small class="sg_muted">oder Bild kopieren und hier klicken + Strg+V</small>
                        <span v-if="upload.busy && upload.purpose === 'social_avatar'" class="sg_muted">Wird hochgeladen …</span>
                    </div>
                    <div v-if="upload.error && upload.purpose === 'social_avatar'" class="sg_error">{{ upload.error }}</div>
                    <label class="sg_check"><input type="checkbox" v-model="form.notify"> Benachrichtigungen bei Likes, Kommentaren und neuen Followern</label>
                    <label v-if="!me.acting" class="sg_check"><input type="checkbox" v-model="form.showAchievements"> Erfolge öffentlich zeigen (Anzahl und letzte Erfolge im Profil)</label>
                    <div v-if="formError" class="sg_error">{{ formError }}</div>
                    <div class="sg_row">
                        <button class="sg_btn sg_btn_primary" @click="saveProfile">{{ me.profile ? 'Speichern' : 'Profil anlegen' }}</button>
                        <button v-if="me.profile" class="sg_btn" @click="openProfile(me.profile.handle)">Abbrechen</button>
                    </div>
                </div>
            </div>

            <!-- Feed -->
            <div v-else-if="view === 'feed'" class="sg_scroll" ref="scroll">
                <div class="sg_head">{{ feedMode === 'following' ? 'Von dir und Profilen, denen du folgst' : 'Neueste Beiträge aller Profile' }}</div>
                <div v-if="!posts.length" class="sg_empty">
                    <template v-if="feedMode === 'following'">Noch nichts hier. Schau bei <a class="sg_link" @click="openFeed('discover')">Entdecken</a> vorbei und folge anderen.</template>
                    <template v-else>Noch keine Beiträge – sei die/der Erste!</template>
                </div>
                <div v-for="post in posts" :key="post.id" class="sg_card sg_post">
                    <div class="sg_post_head">
                        <span class="sg_avatar" :style="avatarStyle(post.avatar, post.avatarPhoto)" @click="openProfile(post.handle)">{{ avatarEmoji(post.avatar, post.avatarPhoto) }}</span>
                        <div class="sg_post_who" @click="openProfile(post.handle)"><b>{{ post.displayName }} <span v-if="post.org" class="sg_badge sg_badge_org">{{ orgLabel(post.org) }}</span></b><small>@{{ post.handle }}<span v-if="post.location"> · <i class="fas fa-map-marker-alt"></i> {{ post.location }}</span></small></div>
                        <span class="sg_time">{{ post.createdAt }}</span>
                    </div>
                    <!-- UPLOAD 14.12.2026: eigenes Foto bzw. „Bild entfernt“ -->
                    <div v-if="post.photo" class="sg_image sg_photo">
                        <img v-if="photoSrc(post.photo)" :src="photoSrc(post.photo)" alt="" @error="photoFailed(post.photo)">
                        <span v-else class="sg_muted">Bild nicht verfügbar</span>
                    </div>
                    <div v-else-if="post.photoRemoved" class="sg_image sg_image_none">Bild entfernt</div>
                    <div v-if="post.image" class="sg_image" :style="imgStyle(post.image)"><span class="sg_sticker">{{ sticker(post.image) }}</span></div>
                    <div v-if="post.text" class="sg_text">{{ post.text }}</div>
                    <div class="sg_actions">
                        <button :class="['sg_act', { sg_liked: post.liked }]" :disabled="!!me.banned && !post.liked" @click="like(post)"><i :class="post.liked ? 'fas fa-heart' : 'far fa-heart'"></i> {{ post.likes }}</button>
                        <button class="sg_act" @click="openComments(post)"><i class="far fa-comment"></i> {{ post.comments }}</button>
                        <span class="sg_fill"></span>
                        <template v-if="post.own">
                            <button v-if="confirmId === 'p' + post.id" class="sg_act sg_danger" @click="deletePost(post.id)">Wirklich löschen?</button>
                            <button v-else class="sg_act" title="Löschen" @click="ask('p' + post.id)"><i class="fas fa-trash"></i></button>
                        </template>
                        <template v-else>
                            <button class="sg_act" title="Melden" @click="startReport('post', String(post.id))"><i class="fas fa-flag"></i></button>
                            <button v-if="me.canModerate" class="sg_act sg_danger" title="Team: löschen" @click="startMod('post', post.id)"><i class="fas fa-shield-alt"></i></button>
                        </template>
                        <button v-if="me.canDeletePhotos && post.photo" class="sg_act sg_danger" title="Team: nur das Foto löschen" @click="startPhotoDelete(post.photo)"><i class="fas fa-image"></i></button>
                    </div>
                    <div v-if="post.photo && photoDelete === post.photo" class="sg_inline">
                        <small>Bild-ID {{ post.photo }}</small>
                        <input v-model="reason" class="sg_input" :maxlength="me.limits.reasonMax" placeholder="Grund (Pflicht, Admin-Log)" @keyup.enter="sendPhotoDelete">
                        <button class="sg_btn sg_btn_danger" @click="sendPhotoDelete">Foto löschen</button><button class="sg_btn" @click="photoDelete = ''">Abbrechen</button>
                    </div>
                    <div v-if="reportFor === 'post:' + post.id" class="sg_inline">
                        <input v-model="reason" class="sg_input" :maxlength="me.limits.reasonMax" placeholder="Grund der Meldung" @keyup.enter="sendReport">
                        <button class="sg_btn sg_btn_primary" @click="sendReport">Melden</button><button class="sg_btn" @click="reportFor = ''">Abbrechen</button>
                    </div>
                    <div v-if="modFor === 'post:' + post.id" class="sg_inline">
                        <input v-model="reason" class="sg_input" :maxlength="me.limits.reasonMax" placeholder="Grund (Pflicht, Admin-Log)" @keyup.enter="sendMod">
                        <button class="sg_btn sg_btn_danger" @click="sendMod">Löschen</button><button class="sg_btn" @click="modFor = ''">Abbrechen</button>
                    </div>
                </div>
                <button v-if="morePosts" class="sg_btn sg_more" @click="loadMore">Ältere Beiträge laden</button>
            </div>

            <!-- Profil -->
            <div v-else-if="view === 'profile' && profile" class="sg_scroll">
                <div class="sg_card sg_profile">
                    <span class="sg_avatar sg_avatar_l" :style="avatarStyle(profile.avatar, profile.avatarPhoto)">{{ avatarEmoji(profile.avatar, profile.avatarPhoto) }}</span>
                    <div class="sg_profile_main">
                        <div class="sg_profile_name"><b>{{ profile.displayName }}</b> <small>@{{ profile.handle }}</small> <span v-if="profile.org" class="sg_badge sg_badge_org">{{ orgLabel(profile.org) }}</span> <span v-if="profile.banned" class="sg_badge">gesperrt</span></div>
                        <div class="sg_counts"><span><b>{{ profile.posts }}</b> Beiträge</span><span><b>{{ profile.followers }}</b> Follower</span><span><b>{{ profile.following }}</b> folgt</span></div>
                        <div v-if="profile.bio" class="sg_text">{{ profile.bio }}</div>
                        <!-- ACH-Erweiterung: Erfolge-Abzeichen (Server: character/achievements.ts achievementBadge) -->
                        <div v-if="profile.achievements" class="sg_ach" :title="profile.achievements.recent.length ? 'Zuletzt: ' + profile.achievements.recent.join(', ') : ''">
                            <span class="sg_ach_count"><i class="fas fa-trophy"></i> <b>{{ profile.achievements.unlocked }}</b> / {{ profile.achievements.total }} Erfolge</span>
                            <span v-for="t in profile.achievements.recent" :key="t" class="sg_ach_tag">{{ t }}</span>
                            <small v-if="profile.achievementsHidden" class="sg_muted"> · nur für dich sichtbar</small>
                        </div>
                        <div class="sg_row">
                            <button v-if="profile.isMe" class="sg_btn" @click="editProfile"><i class="fas fa-pen"></i> Profil bearbeiten</button>
                            <template v-else>
                                <button v-if="profile.isFollowing" class="sg_btn" @click="follow(false)">Entfolgen</button>
                                <button v-else class="sg_btn sg_btn_primary" :disabled="!!me.banned || profile.banned" @click="follow(true)">Folgen</button>
                                <button class="sg_btn" title="Profil melden" @click="startReport('profile', profile.handle)"><i class="fas fa-flag"></i></button>
                            </template>
                            <template v-if="me.canBan && !profile.isMe">
                                <button v-if="profile.banned" class="sg_btn" @click="startBan(profile.handle, false)"><i class="fas fa-unlock"></i> Entsperren</button>
                                <button v-else class="sg_btn sg_btn_danger" @click="startBan(profile.handle, true)"><i class="fas fa-ban"></i> Sperren</button>
                            </template>
                        </div>
                        <div v-if="reportFor === 'profile:' + profile.handle" class="sg_inline">
                            <input v-model="reason" class="sg_input" :maxlength="me.limits.reasonMax" placeholder="Grund der Meldung" @keyup.enter="sendReport">
                            <button class="sg_btn sg_btn_primary" @click="sendReport">Melden</button><button class="sg_btn" @click="reportFor = ''">Abbrechen</button>
                        </div>
                        <div v-if="ban.handle === profile.handle" class="sg_inline">
                            <template v-if="ban.ban"><input v-model.number="ban.days" type="number" min="0" :max="me.limits.banMaxDays" class="sg_input sg_input_xs" title="Tage (0 = dauerhaft)"><small>Tage (0 = dauerhaft)</small></template>
                            <input v-model="reason" class="sg_input" :maxlength="me.limits.reasonMax" placeholder="Grund (Pflicht, Admin-Log)" @keyup.enter="sendBan">
                            <button :class="['sg_btn', ban.ban ? 'sg_btn_danger' : 'sg_btn_primary']" @click="sendBan">{{ ban.ban ? 'Sperren' : 'Entsperren' }}</button><button class="sg_btn" @click="ban.handle = ''">Abbrechen</button>
                        </div>
                    </div>
                </div>
                <div v-if="profile.banned" class="sg_empty">Dieses Profil ist gesperrt.</div>
                <div v-else-if="!posts.length" class="sg_empty">Noch keine Beiträge.</div>
                <div class="sg_grid">
                    <div v-for="post in posts" :key="post.id" class="sg_tile" @click="openComments(post)" :title="post.text">
                        <div v-if="post.photo" class="sg_tile_img sg_photo"><img v-if="photoSrc(post.photo)" :src="photoSrc(post.photo)" alt="" @error="photoFailed(post.photo)"></div>
                        <div v-else-if="post.image" class="sg_tile_img" :style="imgStyle(post.image)"><span class="sg_sticker">{{ sticker(post.image) }}</span></div>
                        <div v-else-if="post.photoRemoved" class="sg_tile_text sg_muted">Bild entfernt</div>
                        <div v-else class="sg_tile_text">{{ post.text }}</div>
                        <div class="sg_tile_meta"><span><i class="fas fa-heart"></i> {{ post.likes }}</span><span><i class="fas fa-comment"></i> {{ post.comments }}</span></div>
                    </div>
                </div>
                <button v-if="morePosts" class="sg_btn sg_more" @click="loadMore">Ältere Beiträge laden</button>
            </div>

            <!-- Neuer Beitrag -->
            <div v-else-if="view === 'create'" class="sg_scroll">
                <div class="sg_card sg_form">
                    <h3>Neuer Beitrag</h3>
                    <div class="sg_create">
                        <div class="sg_preview">
                            <div v-if="draft.photo" class="sg_image sg_photo"><img v-if="photoSrc(draft.photo)" :src="photoSrc(draft.photo)" alt="" @error="photoFailed(draft.photo)"></div>
                            <div v-else-if="draft.image" class="sg_image" :style="imgStyle(draft.image)"><span class="sg_sticker">{{ sticker(draft.image) }}</span></div>
                            <div v-else class="sg_image sg_image_none">ohne Bild</div>
                        </div>
                        <div class="sg_create_side">
                            <label>Text <small>{{ draft.text.length }}/{{ me.limits.postMax }}</small></label>
                            <textarea v-model="draft.text" class="sg_textarea" :maxlength="me.limits.postMax" placeholder="Was ist los in Los Santos?"></textarea>
                            <label class="sg_check"><input type="checkbox" v-model="draft.location"> Ort anhängen (aktuelles Gebiet und Straße)</label>
                        </div>
                    </div>
                    <!-- UPLOAD 14.12.2026: eigenes Foto vom PC (Dateidialog oder Strg+V) – zusätzlich zur festen Auswahl -->
                    <label>Eigenes Foto <small>JPEG, PNG oder WebP – wird verkleinert, Ortsdaten (GPS) werden entfernt</small></label>
                    <div v-if="me.upload.enabled" class="sg_upload" tabindex="0" @paste="pastePhoto($event, 'social_post')">
                        <button class="sg_btn" :disabled="upload.busy" @click="pickPhoto('social_post')"><i class="fas fa-upload"></i> Foto vom PC wählen</button>
                        <small class="sg_muted">oder Bild kopieren (z. B. Win+Umschalt+S) und hier klicken + Strg+V</small>
                        <button v-if="draft.photo" class="sg_btn" @click="draft.photo = ''">Foto entfernen</button>
                        <span v-if="upload.busy && upload.purpose === 'social_post'" class="sg_muted">Wird hochgeladen …</span>
                    </div>
                    <div v-else class="sg_muted">{{ me.upload.reason || 'Eigene Fotos sind gerade nicht möglich.' }}</div>
                    <div v-if="upload.error && upload.purpose === 'social_post'" class="sg_error">{{ upload.error }}</div>
                    <label>Bild <small>aus der Auswahl</small></label>
                    <div class="sg_image_pick">
                        <button :class="['sg_pick sg_pick_none', { sg_picked: draft.image === 0 && !draft.photo }]" @click="pickImage(0)">ohne</button>
                        <button v-for="img in images" :key="img.img" :class="['sg_pick', { sg_picked: draft.image === img.img }]" :style="imgStyle(img.img)" :title="img.label" @click="pickImage(img.img)">{{ img.sticker || '' }}</button>
                    </div>
                    <div v-if="formError" class="sg_error">{{ formError }}</div>
                    <div class="sg_row"><button class="sg_btn sg_btn_primary" @click="publish"><i class="fas fa-paper-plane"></i> Veröffentlichen</button></div>
                </div>
            </div>

            <!-- ISLAACC 14.12.2026: Profilsuche (Handle und Anzeigename, mind. 2 Zeichen) -->
            <div v-else-if="view === 'search'" class="sg_scroll">
                <div class="sg_card">
                    <div class="sg_search_row">
                        <input v-model="search.query" class="sg_input" maxlength="32" placeholder="@name oder Anzeigename (mind. 2 Zeichen)" @keyup.enter="runSearch">
                        <button class="sg_btn sg_btn_primary" @click="runSearch"><i class="fas fa-search"></i> Suchen</button>
                    </div>
                    <div v-if="search.error" class="sg_error">{{ search.error }}</div>
                </div>
                <div v-if="search.done && !search.error && !search.results.length" class="sg_empty">Keine Profile gefunden.</div>
                <div v-for="r in search.results" :key="r.handle" class="sg_card sg_activity">
                    <span class="sg_avatar sg_avatar_s" :style="avatarStyle(r.avatar, r.avatarPhoto)" @click="openProfile(r.handle)">{{ avatarEmoji(r.avatar, r.avatarPhoto) }}</span>
                    <div class="sg_post_who" @click="openProfile(r.handle)"><b>{{ r.displayName }} <span v-if="r.org" class="sg_badge sg_badge_org">{{ orgLabel(r.org) }}</span></b><small>@{{ r.handle }}</small></div>
                    <button v-if="!r.isMe" :class="['sg_btn', { sg_btn_primary: !r.isFollowing }]" :disabled="!!me.banned && !r.isFollowing" @click="followFromSearch(r)">{{ r.isFollowing ? 'Entfolgen' : 'Folgen' }}</button>
                </div>
            </div>

            <!-- Aktivität -->
            <div v-else-if="view === 'activity'" class="sg_scroll">
                <div class="sg_head">Aktivität der letzten 14 Tage</div>
                <div v-if="!activity.length" class="sg_empty">Noch keine Aktivität.</div>
                <div v-for="(a, i) in activity" :key="i" class="sg_card sg_activity">
                    <span class="sg_avatar sg_avatar_s" :style="avatarStyle(a.avatar, a.avatarPhoto)" @click="openProfile(a.handle)">{{ avatarEmoji(a.avatar, a.avatarPhoto) }}</span>
                    <div class="sg_fill">
                        <a class="sg_link" @click="openProfile(a.handle)">@{{ a.handle }}</a>
                        <span v-if="a.kind === 'like'"> gefällt dein Beitrag.</span>
                        <span v-else-if="a.kind === 'comment'"> hat kommentiert: „{{ a.text }}“</span>
                        <span v-else> folgt dir jetzt.</span>
                    </div>
                    <span class="sg_time">{{ a.createdAt }}</span>
                </div>
            </div>

            <!-- Team -->
            <div v-else-if="view === 'team'" class="sg_scroll">
                <div class="sg_head">Offene Meldungen <button class="sg_btn sg_btn_xs" @click="openTeam"><i class="fas fa-sync"></i></button></div>
                <div v-if="!reports.length" class="sg_empty">Keine offenen Meldungen.</div>
                <div v-for="g in reports" :key="g.kind + g.targetId" class="sg_card sg_report">
                    <div class="sg_post_head">
                        <span class="sg_badge">{{ kindLabel(g.kind) }} {{ g.kind === 'profile' ? '' : '#' + g.targetId }}</span>
                        <a v-if="g.handle" class="sg_link" @click="openProfile(g.handle)">@{{ g.handle }}</a>
                        <span v-if="g.org" class="sg_badge sg_badge_org">{{ orgLabel(g.org) }}</span>
                        <small v-if="g.actor" class="sg_muted">verfasst von {{ g.actor }}</small>
                        <span class="sg_fill"></span>
                        <span class="sg_time">{{ g.count }}× gemeldet · zuletzt {{ g.lastAt }}</span>
                    </div>
                    <div v-if="g.gone" class="sg_muted">Inhalt wurde bereits gelöscht.</div>
                    <div v-else class="sg_report_body">
                        <div v-if="g.photo" class="sg_tile_img sg_report_img sg_photo"><img v-if="photoSrc(g.photo)" :src="photoSrc(g.photo)" alt="" @error="photoFailed(g.photo)"></div>
                        <div v-if="g.image" class="sg_tile_img sg_report_img" :style="imgStyle(g.image)"><span class="sg_sticker">{{ sticker(g.image) }}</span></div>
                        <div class="sg_text">{{ g.text || '(kein Text)' }}<small v-if="g.photo" class="sg_muted"><br>Bild-ID {{ g.photo }}</small></div>
                    </div>
                    <ul class="sg_reasons"><li v-for="(r, i) in g.reasons" :key="i">{{ r }}</li></ul>
                    <div class="sg_row">
                        <button v-if="g.kind !== 'profile' && !g.gone" class="sg_btn sg_btn_danger" @click="startMod(g.kind, g.targetId)">Löschen</button>
                        <button v-if="me.canBan && g.handle" class="sg_btn sg_btn_danger" @click="startBan(g.handle, true)">@{{ g.handle }} sperren</button>
                        <button v-if="me.canDeletePhotos && g.photo" class="sg_btn sg_btn_danger" @click="startPhotoDelete(g.photo)">Nur Foto löschen</button>
                        <button class="sg_btn" @click="dismiss(g)">Meldungen verwerfen</button>
                    </div>
                    <div v-if="g.photo && photoDelete === g.photo" class="sg_inline">
                        <input v-model="reason" class="sg_input" :maxlength="me.limits.reasonMax" placeholder="Grund (Pflicht, Admin-Log)" @keyup.enter="sendPhotoDelete">
                        <button class="sg_btn sg_btn_danger" @click="sendPhotoDelete">Foto löschen</button><button class="sg_btn" @click="photoDelete = ''">Abbrechen</button>
                    </div>
                    <div v-if="modFor === g.kind + ':' + g.targetId" class="sg_inline">
                        <input v-model="reason" class="sg_input" :maxlength="me.limits.reasonMax" placeholder="Grund (Pflicht, Admin-Log)" @keyup.enter="sendMod">
                        <button class="sg_btn sg_btn_danger" @click="sendMod">Löschen</button><button class="sg_btn" @click="modFor = ''">Abbrechen</button>
                    </div>
                    <div v-if="g.handle && ban.handle === g.handle" class="sg_inline">
                        <input v-model.number="ban.days" type="number" min="0" :max="me.limits.banMaxDays" class="sg_input sg_input_xs" title="Tage (0 = dauerhaft)"><small>Tage (0 = dauerhaft)</small>
                        <input v-model="reason" class="sg_input" :maxlength="me.limits.reasonMax" placeholder="Grund (Pflicht, Admin-Log)" @keyup.enter="sendBan">
                        <button class="sg_btn sg_btn_danger" @click="sendBan">Sperren</button><button class="sg_btn" @click="ban.handle = ''">Abbrechen</button>
                    </div>
                </div>
            </div>
        </div>

        <!-- Kommentare (Seitenleiste) -->
        <div v-if="commentPost" class="sg_side">
            <div class="sg_side_head">
                <b>Kommentare</b>
                <button class="sg_act" @click="commentPost = null"><i class="fas fa-times"></i></button>
            </div>
            <div class="sg_side_post">
                <div v-if="commentPost.photo" class="sg_tile_img sg_photo"><img v-if="photoSrc(commentPost.photo)" :src="photoSrc(commentPost.photo)" alt="" @error="photoFailed(commentPost.photo)"></div>
                <div v-else-if="commentPost.photoRemoved" class="sg_muted">Bild entfernt</div>
                <div v-if="commentPost.image" class="sg_tile_img" :style="imgStyle(commentPost.image)"><span class="sg_sticker">{{ sticker(commentPost.image) }}</span></div>
                <div class="sg_text"><a class="sg_link" @click="openProfile(commentPost.handle)">@{{ commentPost.handle }}</a> {{ commentPost.text }}</div>
                <div class="sg_actions">
                    <button :class="['sg_act', { sg_liked: commentPost.liked }]" :disabled="!!me.banned && !commentPost.liked" @click="like(commentPost)"><i :class="commentPost.liked ? 'fas fa-heart' : 'far fa-heart'"></i> {{ commentPost.likes }}</button>
                    <span class="sg_time" v-if="commentPost.location"><i class="fas fa-map-marker-alt"></i> {{ commentPost.location }}</span>
                    <span class="sg_fill"></span>
                    <span class="sg_time">{{ commentPost.createdAt }}</span>
                </div>
            </div>
            <div class="sg_side_list">
                <div v-if="!comments.length" class="sg_muted sg_pad">Noch keine Kommentare.</div>
                <div v-for="cm in comments" :key="cm.id" class="sg_comment">
                    <span class="sg_avatar sg_avatar_xs" :style="avatarStyle(cm.avatar, cm.avatarPhoto)">{{ avatarEmoji(cm.avatar, cm.avatarPhoto) }}</span>
                    <div class="sg_fill">
                        <a class="sg_link" @click="openProfile(cm.handle)">@{{ cm.handle }}</a> <span class="sg_comment_text">{{ cm.text }}</span>
                        <div class="sg_comment_meta">
                            <span>{{ cm.createdAt }}</span>
                            <template v-if="cm.canDelete">
                                <a v-if="confirmId === 'c' + cm.id" class="sg_link sg_danger" @click="deleteComment(cm.id)">wirklich löschen?</a>
                                <a v-else class="sg_link" @click="ask('c' + cm.id)">löschen</a>
                            </template>
                            <a v-if="!cm.own" class="sg_link" @click="startReport('comment', String(cm.id))">melden</a>
                            <a v-if="me.canModerate && !cm.own" class="sg_link sg_danger" @click="startMod('comment', cm.id)">Team: löschen</a>
                        </div>
                        <div v-if="reportFor === 'comment:' + cm.id" class="sg_inline">
                            <input v-model="reason" class="sg_input" :maxlength="me.limits.reasonMax" placeholder="Grund" @keyup.enter="sendReport">
                            <button class="sg_btn sg_btn_xs" @click="sendReport">Melden</button>
                        </div>
                        <div v-if="modFor === 'comment:' + cm.id" class="sg_inline">
                            <input v-model="reason" class="sg_input" :maxlength="me.limits.reasonMax" placeholder="Grund (Pflicht)" @keyup.enter="sendMod">
                            <button class="sg_btn sg_btn_xs sg_btn_danger" @click="sendMod">Löschen</button>
                        </div>
                    </div>
                </div>
            </div>
            <div class="sg_side_input" v-if="me.profile && !me.banned">
                <input v-model="commentText" class="sg_input" :maxlength="me.limits.commentMax" placeholder="Kommentieren …" @keyup.enter="sendComment">
                <button class="sg_btn sg_btn_primary" @click="sendComment"><i class="fas fa-paper-plane"></i></button>
            </div>
        </div>
    </div>
</template>

<script>
    import { laptopIcon } from "./laptop-icon.js" // ICONS-v2 15.12.2026: neue Tablet-Symbole (icons/v2/laptop)
    import Windows from "../../windows.js"
    import { IMAGES, AVATARS, imageStyle, imageSticker, avatarOf } from "./social-media.js"
    import { photoUrl, pickImageFile, imageFromPaste, prepareImage } from "./image-upload.js"

    /** UPLOAD 14.12.2026: laufende Nummer der Upload-Anfragen (Antwort-Zuordnung) */
    let uploadSeq = 0

    /**
     * IVDESIGN 18.12.2026 (Betreiber: „mach IslaPic auch im islandv design“): Farben wie Forum/Spiel-UI und Dienst-Apps
     * (Kopfleiste #4f6c82, Flächen #1e272e/#263038/#2b363f, Akzent #8cc3e3) statt Rosa-Verlauf; Aufbau unverändert.
     * IslaPic (13.12.2026, server/laptop/social.ts, docs/specs/SOCIAL-app.md): Profil, Feed (Gefolgt/Entdecken), Beiträge
     * mit Bild aus fester Auswahl und Ort-Tag, Likes, Kommentare, Folgen, Aktivität, Melden; Team: Meldungen, Löschen,
     * Sperren. Alle Texte nur per Interpolation (kein HTML-Einsetzen). Die Oberfläche prüft Eingaben nur zur Anzeige – Längen,
     * Abstände, Limits, Rechte und Sperren prüft der Server.
     */
    export default Windows.register({
        name: 'SOCIAL',
        props: {
            data: String
        },
        data() {
            return {
                loaded: false,
                me: { profile: null, banned: '', limits: { postMax: 280, commentMax: 200, bioMax: 160, nameMin: 2, nameMax: 32, handleMin: 3, handleMax: 20, reasonMax: 255, banMaxDays: 365 }, canModerate: false, canBan: false, upload: { enabled: false, reason: '', maxKb: 1024, maxEdge: 1280, base: '' }, canDeletePhotos: false, accounts: [], acting: null },
                view: 'feed',
                // ISLAACC 14.12.2026: Profilsuche
                search: { query: '', results: [], error: '', done: false },
                feedMode: 'following',
                posts: [],
                pageSize: 20,
                morePosts: false,
                profile: null,
                activity: [],
                reports: [],
                commentPost: null,
                comments: [],
                commentText: '',
                form: { handle: '', displayName: '', bio: '', avatar: 0, avatarPhoto: '', notify: true, showAchievements: true },
                draft: { text: '', image: 0, photo: '', location: false },
                // UPLOAD 14.12.2026: eigener Foto-Upload (ein Upload gleichzeitig), nicht ladbare Fotos, Team-Löschung
                upload: { busy: false, purpose: '', requestId: 0, error: '' },
                broken: {},
                photoDelete: '',
                formError: '',
                confirmId: '',
                reportFor: '',
                modFor: '',
                reason: '',
                ban: { handle: '', ban: true, days: 7 },
            }
        },
        computed: {
            images() {
                return IMAGES.filter(Boolean)
            },
            avatars() {
                return AVATARS
            },
        },
        methods: {
            laptopIcon,
            avatar: function (i) {
                return avatarOf(i)
            },
            imgStyle: function (i) {
                return imageStyle(i) || {}
            },
            sticker: function (i) {
                return imageSticker(i)
            },
            /* ---------- UPLOAD 14.12.2026: eigene Fotos ---------- */
            photoSrc: function (token) {
                if (!token || this.broken[token]) return ''
                return photoUrl(this.me.upload && this.me.upload.base, token)
            },
            photoFailed: function (token) {
                // neues Objekt statt $set (bleibt mit Vue 3 kompatibel)
                this.broken = Object.assign({}, this.broken, { [token]: true })
            },
            avatarStyle: function (av, photo) {
                const url = this.photoSrc(photo)
                if (url) return { backgroundImage: 'url("' + url + '")', backgroundSize: 'cover', backgroundPosition: 'center', backgroundColor: '#2a2b33' }
                return { background: this.avatar(av).bg }
            },
            avatarEmoji: function (av, photo) {
                return this.photoSrc(photo) ? '' : this.avatar(av).emoji
            },
            pickAvatar: function (av) {
                this.form.avatar = av
                this.form.avatarPhoto = ''
            },
            pickImage: function (i) {
                this.draft.image = i
                this.draft.photo = ''
            },
            pickPhoto: function (purpose) {
                if (this.upload.busy) return
                pickImageFile().then((file) => { if (file) this.uploadFile(file, purpose) })
            },
            pastePhoto: function (event, purpose) {
                const file = imageFromPaste(event)
                if (!file) return
                event.preventDefault()
                this.uploadFile(file, purpose)
            },
            uploadFile: function (file, purpose) {
                if (this.upload.busy) return
                const id = ++uploadSeq
                this.upload = { busy: true, purpose: purpose, requestId: id, error: '' }
                prepareImage(file, this.me.upload)
                    .then((img) => {
                        if (this.upload.requestId !== id) return
                        mp.trigger('upload_image', 'SOCIAL', purpose, id, img.dataUrl)
                    })
                    .catch((e) => {
                        if (this.upload.requestId !== id) return
                        this.upload = { busy: false, purpose: purpose, requestId: 0, error: (e && e.message) || 'Das Bild konnte nicht gelesen werden.' }
                    })
            },
            /** Antwort des Servers (über client/modules/upload.ts) */
            uploadResult: function (requestId, json) {
                if (requestId !== this.upload.requestId) return
                let d = {}
                try {
                    d = JSON.parse(json)
                } catch (e) {
                    d = {}
                }
                const purpose = this.upload.purpose
                if (!d.ok) {
                    this.upload = { busy: false, purpose: purpose, requestId: 0, error: d.error || 'Der Upload ist fehlgeschlagen.' }
                    return
                }
                this.upload = { busy: false, purpose: purpose, requestId: 0, error: '' }
                if (purpose === 'social_post') {
                    this.draft.photo = d.token
                    this.draft.image = 0
                } else if (purpose === 'social_avatar') {
                    this.form.avatarPhoto = d.token
                }
            },
            /** Team hat ein Foto gelöscht: überall als entfernt anzeigen */
            imageDeleted: function (token) {
                if (!token) return
                for (const p of this.allPosts()) {
                    if (p.photo === token) {
                        p.photo = ''
                        p.photoRemoved = true
                    }
                    if (p.avatarPhoto === token) p.avatarPhoto = ''
                }
                for (const c of this.comments) if (c.avatarPhoto === token) c.avatarPhoto = ''
                for (const g of this.reports) if (g.photo === token) g.photo = ''
                if (this.profile && this.profile.avatarPhoto === token) this.profile.avatarPhoto = ''
                if (this.photoDelete === token) this.photoDelete = ''
            },
            startPhotoDelete: function (token) {
                this.resetInline()
                this.photoDelete = token
            },
            sendPhotoDelete: function () {
                const reason = this.reason.trim()
                if (reason.length < 3 || !this.photoDelete) return
                mp.trigger('upload_image_delete', this.photoDelete, reason)
                this.resetInline()
            },
            /* ---------- ISLAACC 14.12.2026: Suche und Kontowechsel ---------- */
            orgLabel: function (k) {
                return { faction: 'Fraktion', business: 'Unternehmen' }[k] || ''
            },
            accountIcon: function (k) {
                return { own: 'fas fa-user', faction: 'fas fa-shield-alt', business: 'fas fa-briefcase' }[k] || 'fas fa-user'
            },
            openSearch: function () {
                this.resetInline()
                this.commentPost = null
                this.view = 'search'
            },
            runSearch: function () {
                const q = String(this.search.query || '').trim()
                if (q.replace(/^@+/, '').length < 2) {
                    this.search = { query: this.search.query, results: [], error: 'Bitte mindestens 2 Zeichen eingeben.', done: false }
                    return
                }
                mp.trigger('laptop_social_search', q)
            },
            followFromSearch: function (r) {
                mp.trigger('laptop_social_follow', r.handle, !r.isFollowing)
            },
            switchAccount: function (key) {
                this.resetInline()
                this.commentPost = null
                this.search = { query: '', results: [], error: '', done: false }
                mp.trigger('laptop_social_switchAccount', key)
            },
            kindLabel: function (k) {
                return { post: 'Beitrag', comment: 'Kommentar', profile: 'Profil' }[k] || k
            },
            setData: function (window, val) {
                let d
                try {
                    d = JSON.parse(val)
                } catch (e) {
                    return
                }
                if (window === 'me') {
                    const hadProfile = !!this.me.profile
                    const wasLoaded = this.loaded
                    this.me = d
                    this.loaded = true
                    if (d.profile) {
                        this.form = { handle: d.profile.handle, displayName: d.profile.displayName, bio: d.profile.bio, avatar: d.profile.avatar, avatarPhoto: d.profile.avatarPhoto || '', notify: d.profile.notify, showAchievements: d.profile.showAchievements !== false }
                        // Profil gerade angelegt → „Entdecken“ (noch niemandem gefolgt); nach dem Bearbeiten zurück zum Feed.
                        // Beim Öffnen schickt der Server den Feed „Gefolgt“ selbst hinterher.
                        if (wasLoaded && !hadProfile) this.openFeed('discover')
                        else if (this.view === 'edit') this.openFeed(this.feedMode)
                    }
                } else if (window === 'feed') {
                    this.view = 'feed'
                    this.feedMode = d.mode
                    this.applyPosts(d)
                } else if (window === 'profile') {
                    this.view = 'profile'
                    this.profile = d.profile
                    this.applyPosts(d)
                } else if (window === 'comments') {
                    if (this.commentPost && this.commentPost.id === d.postId) {
                        this.comments = d.comments
                        this.commentPost.comments = d.comments.length
                    }
                } else if (window === 'like') {
                    for (const p of this.allPosts()) {
                        if (p.id === d.postId) {
                            p.likes = d.likes
                            p.liked = d.liked
                        }
                    }
                } else if (window === 'removed') {
                    if (d.postId) {
                        this.posts = this.posts.filter(p => p.id !== d.postId)
                        if (this.commentPost && this.commentPost.id === d.postId) this.commentPost = null
                    }
                    if (d.commentId) this.comments = this.comments.filter(c => c.id !== d.commentId)
                } else if (window === 'activity') {
                    this.view = 'activity'
                    this.activity = d.items
                } else if (window === 'search') {
                    this.view = 'search'
                    this.search = { query: this.search.query, results: d.results || [], error: d.error || '', done: true }
                } else if (window === 'reports') {
                    this.view = 'team'
                    this.reports = d.groups
                }
            },
            applyPosts: function (d) {
                this.pageSize = d.pageSize || 20
                this.posts = d.append ? this.posts.concat(d.posts) : d.posts
                this.morePosts = d.posts.length >= this.pageSize
                if (!d.append && this.$refs.scroll) this.$refs.scroll.scrollTop = 0
            },
            allPosts: function () {
                return this.commentPost ? this.posts.concat([this.commentPost]) : this.posts
            },
            resetInline: function () {
                this.reportFor = ''
                this.modFor = ''
                this.reason = ''
                this.ban.handle = ''
                this.photoDelete = ''
                this.formError = ''
            },
            openFeed: function (mode) {
                this.resetInline()
                this.feedMode = mode
                mp.trigger('laptop_social_feed', mode, 0)
            },
            loadMore: function () {
                const last = this.posts[this.posts.length - 1]
                if (!last) return
                if (this.view === 'profile' && this.profile) mp.trigger('laptop_social_profile', this.profile.handle, last.id)
                else mp.trigger('laptop_social_feed', this.feedMode, last.id)
            },
            openProfile: function (handle) {
                if (!handle) return
                this.resetInline()
                this.commentPost = null
                mp.trigger('laptop_social_profile', handle, 0)
            },
            editProfile: function () {
                const p = this.me.profile
                this.form = { handle: p.handle, displayName: p.displayName, bio: p.bio, avatar: p.avatar, avatarPhoto: p.avatarPhoto || '', notify: p.notify, showAchievements: p.showAchievements !== false }
                this.formError = ''
                this.view = 'edit'
            },
            saveProfile: function () {
                const l = this.me.limits
                const handle = this.form.handle.trim().replace(/^@+/, '').toLowerCase()
                const name = this.form.displayName.trim()
                this.formError = ''
                if (handle.length < l.handleMin || handle.length > l.handleMax || !/^[a-z0-9_.]+$/.test(handle)) this.formError = 'Name (@): ' + l.handleMin + '–' + l.handleMax + ' Zeichen, nur a–z, 0–9, Punkt und Unterstrich.'
                else if (name.length < l.nameMin) this.formError = 'Der Anzeigename ist zu kurz.'
                if (this.formError) return
                mp.trigger('laptop_social_saveProfile', handle, name, this.form.bio.trim(), this.form.avatar, this.form.notify === true, this.form.showAchievements !== false, this.form.avatarPhoto || '')
            },
            publish: function () {
                const text = this.draft.text.trim()
                this.formError = ''
                if (!text && !this.draft.image && !this.draft.photo) this.formError = 'Schreib etwas oder wähle ein Bild.'
                else if (text.length > this.me.limits.postMax) this.formError = 'Der Text ist zu lang.'
                if (this.formError) return
                mp.trigger('laptop_social_post', text, this.draft.image, this.draft.location === true, this.draft.photo || '')
                this.draft = { text: '', image: 0, photo: '', location: false }
            },
            like: function (post) {
                mp.trigger('laptop_social_like', post.id, !post.liked)
            },
            openComments: function (post) {
                this.resetInline()
                this.commentPost = Object.assign({}, post)
                this.comments = []
                this.commentText = ''
                mp.trigger('laptop_social_comments', post.id)
            },
            sendComment: function () {
                const text = this.commentText.trim()
                if (!text || !this.commentPost) return
                mp.trigger('laptop_social_comment', this.commentPost.id, text)
                this.commentText = ''
            },
            /** zweiter Klick innerhalb von 4 s bestätigt (NUI hat keine Browser-Dialoge) */
            ask: function (id) {
                this.confirmId = id
                setTimeout(() => { if (this.confirmId === id) this.confirmId = '' }, 4000)
            },
            deletePost: function (id) {
                this.confirmId = ''
                mp.trigger('laptop_social_deletePost', id)
            },
            deleteComment: function (id) {
                this.confirmId = ''
                mp.trigger('laptop_social_deleteComment', id)
            },
            follow: function (on) {
                if (this.profile) mp.trigger('laptop_social_follow', this.profile.handle, on)
            },
            openActivity: function () {
                this.resetInline()
                mp.trigger('laptop_social_activity')
            },
            startReport: function (kind, target) {
                this.resetInline()
                this.reportFor = kind + ':' + target
            },
            sendReport: function () {
                const reason = this.reason.trim()
                if (reason.length < 3 || !this.reportFor) return
                const i = this.reportFor.indexOf(':')
                mp.trigger('laptop_social_report', this.reportFor.slice(0, i), this.reportFor.slice(i + 1), reason)
                this.resetInline()
            },
            // Team
            openTeam: function () {
                this.resetInline()
                mp.trigger('laptop_social_modReports')
            },
            startMod: function (kind, id) {
                this.resetInline()
                this.modFor = kind + ':' + id
            },
            sendMod: function () {
                const reason = this.reason.trim()
                if (reason.length < 3 || !this.modFor) return
                const i = this.modFor.indexOf(':')
                mp.trigger('laptop_social_modDelete', this.modFor.slice(0, i), Number(this.modFor.slice(i + 1)), reason)
                this.resetInline()
            },
            startBan: function (handle, ban) {
                this.resetInline()
                this.ban = { handle: handle, ban: ban, days: 7 }
            },
            sendBan: function () {
                const reason = this.reason.trim()
                const days = Math.floor(Number(this.ban.days) || 0)
                if (reason.length < 3 || !this.ban.handle) return
                mp.trigger('laptop_social_modBan', this.ban.handle, this.ban.ban, this.ban.ban ? Math.max(0, days) : 0, reason)
                this.resetInline()
            },
            dismiss: function (g) {
                mp.trigger('laptop_social_modDismiss', g.kind, g.targetId)
            },
        },
        mounted: function () {
            mp.trigger('laptop_social_open')
        }
    })
</script>

<style scoped>
.sg_app { position: relative; display: flex; width: 100%; height: 62vh; color: rgba(255, 255, 255, 0.9); font-size: 1.25vh; background: #1e272e; overflow: hidden; }
.sg_nav { width: 19vh; flex-shrink: 0; display: flex; flex-direction: column; gap: 0.4vh; padding: 1.4vh 1vh; background: #263038; border-right: 1px solid rgba(79, 108, 130, 0.4); }
.sg_brand { display: flex; align-items: center; gap: 0.8vh; margin: -1.4vh -1vh 1.2vh; padding: 1vh 1.2vh; font-size: 1.6vh; font-weight: 700; text-transform: uppercase; letter-spacing: 0.1vh; color: #afc2d0; text-shadow: 0 0.1vh 0.2vh rgba(0, 0, 0, 0.6); background: rgba(79, 108, 130, 0.7) linear-gradient(180deg, transparent 0%, rgba(255, 255, 255, 0.1) 110%); }
.sg_logo { width: 3.2vh; height: 3.2vh; border-radius: 0.8vh; }
.sg_nav_btn { display: flex; align-items: center; gap: 1vh; text-align: left; background: none; border: none; color: rgba(255, 255, 255, 0.75); padding: 0.8vh 1vh; border-radius: 0.3vh; font-size: 1.3vh; cursor: pointer; }
.sg_nav_btn i { width: 1.8vh; text-align: center; color: #afc2d0; }
.sg_nav_btn:hover { background: rgba(255, 255, 255, 0.06); color: #fff; }
.sg_nav_btn.active { background: rgba(0, 0, 0, 0.35); color: #fff; font-weight: 600; box-shadow: inset 0.3vh 0 0 #a2c1d8; }
.sg_nav_btn:disabled { opacity: 0.4; cursor: default; }
.sg_nav_team { margin-top: 1vh; color: #fec627; }
.sg_nav_me { margin-top: auto; display: flex; align-items: center; gap: 0.8vh; padding-top: 1vh; border-top: 1px solid rgba(255, 255, 255, 0.06); min-width: 0; }
.sg_nav_me_text { display: flex; flex-direction: column; min-width: 0; }
.sg_nav_me_text b, .sg_nav_me_text small { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sg_nav_me_text small { opacity: 0.6; }
.sg_main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.sg_scroll { flex: 1; overflow-y: auto; overflow-x: hidden; padding: 1.2vh 2vh 2vh; }
.sg_banner { background: rgba(229, 57, 53, 0.18); color: #ff9a9a; padding: 0.8vh 2vh; font-size: 1.2vh; }
.sg_head { display: flex; align-items: center; gap: 1vh; font-size: 1.2vh; opacity: 0.65; margin-bottom: 1vh; }
.sg_empty { text-align: center; opacity: 0.6; padding: 4vh 2vh; }
.sg_muted { opacity: 0.6; }
.sg_pad { padding: 1vh; }
.sg_link { color: #8cc3e3; cursor: pointer; text-decoration: none; }
.sg_link:hover { text-decoration: underline; }
.sg_card { background: #2b363f; border: 1px solid rgba(79, 108, 130, 0.35); border-radius: 0.4vh; padding: 1.2vh 1.4vh; margin: 0 auto 1.2vh; max-width: 62vh; }
.sg_post_head { display: flex; align-items: center; gap: 1vh; margin-bottom: 0.8vh; }
.sg_post_who { display: flex; flex-direction: column; min-width: 0; flex: 1; cursor: pointer; }
.sg_post_who small { opacity: 0.6; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sg_time { font-size: 1vh; opacity: 0.5; white-space: nowrap; }
.sg_avatar { width: 3.6vh; height: 3.6vh; min-width: 3.6vh; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-size: 1.9vh; cursor: pointer; border: none; padding: 0; box-shadow: 0 0 0 0.2vh rgba(255, 255, 255, 0.08); }
.sg_avatar_s { width: 3vh; height: 3vh; min-width: 3vh; font-size: 1.5vh; }
.sg_avatar_xs { width: 2.4vh; height: 2.4vh; min-width: 2.4vh; font-size: 1.2vh; }
.sg_avatar_l { width: 9vh; height: 9vh; min-width: 9vh; font-size: 4.6vh; cursor: default; }
.sg_image { position: relative; width: 100%; aspect-ratio: 4 / 3; border-radius: 0.8vh; margin-bottom: 0.8vh; display: flex; align-items: center; justify-content: center; overflow: hidden; }
.sg_image_none { background: rgba(255, 255, 255, 0.04); border: 1px dashed rgba(255, 255, 255, 0.15); opacity: 0.6; }
.sg_sticker { font-size: 8vh; filter: drop-shadow(0 0.6vh 1vh rgba(0, 0, 0, 0.35)); }
.sg_text { white-space: pre-wrap; word-break: break-word; line-height: 1.45; }
.sg_actions { display: flex; align-items: center; gap: 0.6vh; margin-top: 0.8vh; }
.sg_act { background: none; border: none; color: rgba(255, 255, 255, 0.75); font-size: 1.3vh; padding: 0.3vh 0.8vh; border-radius: 0.6vh; cursor: pointer; }
.sg_act:hover { background: rgba(255, 255, 255, 0.07); color: #fff; }
.sg_act:disabled { opacity: 0.4; cursor: default; }
.sg_liked { color: #e57368; }
.sg_danger { color: #ff8a80 !important; }
.sg_fill { flex: 1; min-width: 0; }
.sg_inline { display: flex; align-items: center; gap: 0.6vh; margin-top: 0.8vh; flex-wrap: wrap; }
.sg_inline small { opacity: 0.6; }
.sg_input { flex: 1; min-width: 10vh; height: 3vh; background: #1a2228; color: #fff; border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 0.6vh; padding: 0 0.9vh; font-size: 1.2vh; }
.sg_input:focus, .sg_textarea:focus { outline: none; border-color: #4f99c3; }
.sg_input_xs { flex: 0 0 7vh; min-width: 7vh; }
.sg_textarea { width: 100%; height: 12vh; resize: none; background: #1a2228; color: #fff; border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 0.6vh; padding: 0.7vh 0.9vh; font-size: 1.2vh; }
.sg_textarea_s { height: 7vh; }
.sg_btn { background: rgba(255, 255, 255, 0.08); color: #fff; border: none; border-radius: 0.7vh; padding: 0.6vh 1.4vh; font-size: 1.2vh; cursor: pointer; white-space: nowrap; }
.sg_btn:hover { background: rgba(255, 255, 255, 0.14); }
.sg_btn:disabled { opacity: 0.4; cursor: default; }
.sg_btn_primary { background: rgba(79, 108, 130, 0.9) linear-gradient(180deg, transparent 0%, rgba(255, 255, 255, 0.12) 110%); }
.sg_btn_primary:hover { background: rgba(79, 108, 130, 1) linear-gradient(180deg, transparent 0%, rgba(255, 255, 255, 0.18) 110%); }
.sg_btn_danger { background: rgba(229, 57, 53, 0.75); }
.sg_btn_danger:hover { background: rgba(229, 57, 53, 0.95); }
.sg_btn_xs { padding: 0.3vh 0.8vh; font-size: 1.05vh; }
.sg_more { display: block; margin: 0 auto; }
.sg_row { display: flex; gap: 0.8vh; flex-wrap: wrap; margin-top: 1vh; }
.sg_form h3 { font-size: 1.8vh; margin: 0 0 1vh; }
.sg_form label { display: block; margin: 1.1vh 0 0.4vh; opacity: 0.85; }
.sg_form label small { opacity: 0.6; margin-left: 0.6vh; }
.sg_check { display: flex !important; align-items: center; gap: 0.7vh; cursor: pointer; }
.sg_handle_row { display: flex; align-items: center; gap: 0.5vh; }
.sg_avatar_pick, .sg_image_pick { display: flex; flex-wrap: wrap; gap: 0.7vh; }
.sg_picked { box-shadow: 0 0 0 0.3vh #8cc3e3 !important; }
.sg_pick { width: 6vh; height: 4.5vh; border-radius: 0.6vh; border: none; font-size: 2vh; cursor: pointer; box-shadow: 0 0 0 0.1vh rgba(255, 255, 255, 0.15); }
.sg_pick_none { background: rgba(255, 255, 255, 0.06); color: rgba(255, 255, 255, 0.7); font-size: 1.1vh; }
.sg_error { color: #ff8a80; margin-top: 1vh; }
.sg_create { display: flex; gap: 1.6vh; }
.sg_preview { width: 22vh; flex-shrink: 0; }
.sg_create_side { flex: 1; min-width: 0; }
.sg_create_side label:first-child { margin-top: 0; }
.sg_profile { display: flex; gap: 2vh; align-items: flex-start; }
.sg_profile_main { flex: 1; min-width: 0; }
.sg_profile_name { font-size: 1.8vh; }
.sg_profile_name small { font-size: 1.2vh; opacity: 0.6; }
.sg_ach { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6vh; margin-top: 0.8vh; font-size: 1.2vh; }
.sg_ach_count { margin-right: 0.4vh; }
.sg_ach_count i { color: #d4af37; }
.sg_ach_tag { padding: 0.2vh 0.8vh; border-radius: 1vh; background: rgba(212, 175, 55, 0.18); font-size: 1.1vh; }
.sg_counts { display: flex; gap: 2vh; margin: 0.8vh 0; opacity: 0.85; }
.sg_badge { font-size: 1vh; padding: 0.2vh 0.8vh; border-radius: 0.3vh; background: rgba(79, 153, 195, 0.2); color: #8cc3e3; white-space: nowrap; }
.sg_grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.6vh; max-width: 62vh; margin: 0 auto 1.2vh; }
.sg_tile { position: relative; aspect-ratio: 1 / 1; border-radius: 0.3vh; overflow: hidden; background: #2b363f; cursor: pointer; }
.sg_tile_img { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; border-radius: 0.6vh; }
.sg_tile_img .sg_sticker { font-size: 4.5vh; }
.sg_tile_text { padding: 1vh; font-size: 1.1vh; overflow: hidden; height: 100%; word-break: break-word; opacity: 0.85; }
.sg_tile_meta { position: absolute; left: 0; right: 0; bottom: 0; display: flex; gap: 1vh; padding: 0.4vh 0.8vh; font-size: 1vh; background: linear-gradient(0deg, rgba(0, 0, 0, 0.6), transparent); }
.sg_activity { display: flex; align-items: center; gap: 1vh; }
.sg_report_body { display: flex; gap: 1vh; align-items: flex-start; margin: 0.4vh 0; }
.sg_report_img { width: 8vh; height: 6vh; flex-shrink: 0; }
.sg_report_img .sg_sticker { font-size: 3vh; }
/* UPLOAD 14.12.2026: eigene Fotos (Beitrag: ganzes Bild sichtbar; Kacheln: zugeschnitten) */
.sg_photo { background: #151b20; overflow: hidden; }
.sg_photo img { width: 100%; height: 100%; object-fit: contain; display: block; }
.sg_tile_img.sg_photo img { object-fit: cover; }
.sg_upload { display: flex; align-items: center; flex-wrap: wrap; gap: 0.8vh; margin-top: 0.8vh; padding: 0.8vh; border: 1px dashed rgba(255, 255, 255, 0.15); border-radius: 0.8vh; outline: none; }
.sg_upload:focus { border-color: #4f99c3; }
/* ISLAACC 14.12.2026: Kontowechsel, Organisations-Abzeichen, Suche */
.sg_accounts { display: flex; flex-direction: column; gap: 0.3vh; padding-top: 0.8vh; }
.sg_acc_btn { display: flex; align-items: center; gap: 0.8vh; text-align: left; background: none; border: none; color: rgba(255, 255, 255, 0.75); padding: 0.5vh 0.8vh; border-radius: 0.7vh; font-size: 1.1vh; cursor: pointer; min-width: 0; }
.sg_acc_btn:hover { background: rgba(255, 255, 255, 0.06); color: #fff; }
.sg_acc_btn.active { background: rgba(0, 0, 0, 0.35); color: #fff; cursor: default; box-shadow: inset 0.3vh 0 0 #a2c1d8; }
.sg_acc_text { display: flex; flex-direction: column; min-width: 0; }
.sg_acc_text b, .sg_acc_text small { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sg_acc_text small { opacity: 0.6; }
.sg_banner_org { background: rgba(79, 130, 111, 0.25); color: #8cc5b0; }
.sg_badge_org { background: rgba(79, 130, 111, 0.3); color: #8cc5b0; font-weight: 400; }
.sg_search_row { display: flex; gap: 0.8vh; align-items: center; }
.sg_reasons { margin: 0.6vh 0 0; padding-left: 2vh; opacity: 0.75; font-size: 1.1vh; }
.sg_side { width: 34vh; flex-shrink: 0; display: flex; flex-direction: column; background: #263038; border-left: 1px solid rgba(79, 108, 130, 0.4); }
.sg_side_head { display: flex; align-items: center; justify-content: space-between; padding: 1vh 1.2vh; color: #afc2d0; text-transform: uppercase; letter-spacing: 0.08vh; text-shadow: 0 0.1vh 0.2vh rgba(0, 0, 0, 0.6); background: rgba(79, 108, 130, 0.7) linear-gradient(180deg, transparent 0%, rgba(255, 255, 255, 0.1) 110%); }
.sg_side_post { padding: 1vh 1.2vh; border-bottom: 1px solid rgba(255, 255, 255, 0.06); }
.sg_side_post .sg_tile_img { height: 14vh; margin-bottom: 0.8vh; }
.sg_side_list { flex: 1; overflow-y: auto; padding: 0.6vh 1.2vh; }
.sg_comment { display: flex; gap: 0.8vh; padding: 0.6vh 0; }
.sg_comment_text { word-break: break-word; white-space: pre-wrap; }
.sg_comment_meta { display: flex; gap: 1vh; font-size: 1vh; opacity: 0.65; margin-top: 0.2vh; }
.sg_side_input { display: flex; gap: 0.6vh; padding: 1vh 1.2vh; border-top: 1px solid rgba(255, 255, 255, 0.06); }
/* Design „Neu“: weichere Flächen passend zum Tablet-Gehäuse; „Alt“ bleibt kantiger */
body.theme-new-tablet .sg_app { background: rgba(10, 12, 20, 0.92); border-radius: 1.6vh 1.6vh 0 0; }
body.theme-new-tablet .sg_nav, body.theme-new-tablet .sg_side { background: rgba(255, 255, 255, 0.035); }
body.theme-new-tablet .sg_card { border-radius: 1.4vh; background: rgba(255, 255, 255, 0.05); border-color: rgba(255, 255, 255, 0.06); }
body.theme-new-tablet .sg_brand { margin: 0 0 1.4vh; padding: 0; background: none; text-transform: none; letter-spacing: 0; font-size: 2vh; color: rgb(var(--iv-text-rgb)); text-shadow: none; }
body.theme-new-tablet .sg_nav_btn { border-radius: 0.8vh; }
body.theme-new-tablet .sg_nav_btn.active, body.theme-new-tablet .sg_acc_btn.active { background: rgba(var(--iv-accent-rgb), 0.3); box-shadow: none; }
body.theme-new-tablet .sg_nav_btn i { color: inherit; }
body.theme-new-tablet .sg_btn_primary { background: rgb(var(--iv-accent-rgb)); }
body.theme-new-tablet .sg_btn_primary:hover { background: rgba(var(--iv-accent-rgb), 0.85); }
body.theme-new-tablet .sg_link { color: rgb(var(--iv-text-rgb)); }
body.theme-new-tablet .sg_side_head { background: none; color: rgb(var(--iv-text-rgb)); text-transform: none; letter-spacing: 0; text-shadow: none; border-bottom: 1px solid rgba(255, 255, 255, 0.06); }
</style>
<style scoped src="../../../style/scrollbar_laptop.css"></style>
