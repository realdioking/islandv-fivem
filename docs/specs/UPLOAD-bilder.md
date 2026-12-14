# UPLOAD – Bilder vom eigenen PC hochladen (IslaPic)

Stand 14.12.2026 (Betreiberwunsch „mach das man bilder von seinem PC hochladen kann“, Migration V095).
Hebt die frühere Festlegung „Bild nur aus fester Auswahl, keine Uploads“ (SOCIAL-app.md §10) auf. Die feste Auswahl
bleibt zusätzlich erhalten.

Status: **Code implementiert, Syntax geprüft, Tests erfolgreich. Ingame nicht getestet.** Mehrere Punkte hängen von
FXServer/CEF ab und sind ausdrücklich ingame zu prüfen (§12).

## 1. Dateien
| Bereich | Datei |
|---|---|
| Reine Prüflogik (Magic Bytes, Abmessungen, Metadaten entfernen, Tokens, https-Basis) | `src/server/uploads/image-core.ts` |
| Upload, Ablage, Auslieferung, Löschen, Aufräumen, Event, Befehl, Settings, Recht | `src/server/uploads/uploads.ts` |
| HTTP-Endpunkt der Ressource (ein SetHttpHandler, Routen je Präfix) | `src/server/core/http.ts` |
| IslaPic-Anbindung (Zwecke, „verwendet?“, SQL-Bausteine) | `src/server/laptop/social-photos.ts`, Änderungen in `social.ts`, `social-core.ts` |
| Migration | `src/server/migrations/v095-uploaded-image.ts` |
| Client-Brücke (latentes Event) | `src/client/modules/upload.ts` (Aufruf aus `initLaptop`), `laptop.ts` (Foto-Token am Beitrag) |
| Oberfläche | `ui/src/components/window/laptopApps/image-upload.js`, `SOCIAL.vue` |
| Tests | `tests/upload.test.ts`, `tests/social.test.ts` (Block „Eigene Fotos“), `tests/client/upload-client.test.ts` |

## 2. Technische Entscheidung (Begründung)
| Frage | Entscheidung | Warum |
|---|---|---|
| Quelle des Bildes | `<input type="file">` **und** Einfügen per Strg+V | Der Dateidialog öffnet im FiveM-NUI laut bekanntem Fehler nur **einmal je Spielsitzung** (citizenfx/fivem Issue #3091; Behebung PR #4123 Stand 14.12.2026 offen; Cfx sagt, Dateiauswahl sei „nicht vorgesehen“). Strg+V (Bild aus der Zwischenablage, z. B. Win+Umschalt+S oder „Bild kopieren“) braucht keinen Dialog. |
| Verkleinern/Neukodieren | Im Browser per Canvas, JPEG Qualität 0,85 (bei Bedarf weniger), längste Kante ≤ 1280 | Kein Server-Bildverarbeitungspaket nötig (keine neue Abhängigkeit). Neukodierung entfernt EXIF/GPS. |
| Metadaten serverseitig | Verlustfreies Entfernen auf Segment-/Chunk-Ebene (JPEG APP1–15/COM, PNG Text/eXIf/tIME/iCCP/Animation, WebP EXIF/XMP/ICCP) und Abschneiden hinter Bildende | Ein veränderter Client könnte ein Originalfoto mit GPS-Daten schicken. Keine Abhängigkeit. |
| Transport | NUI-Callback → Client → `TriggerLatentServerEvent` mit 200 000 B/s | Normale Events sind nicht für MB-Daten gedacht und blockieren den Kanal. |
| Formate | nur JPEG/PNG/WebP nach Magic Bytes; kein SVG, kein GIF, keine Animation | SVG kann Skript enthalten; Format nie aus Client-Angaben. |
| Ablage | Datei mit zufälligem Namen `<token>.<endung>` + Metadaten in `uploaded_image` | Wie gefordert; DB bleibt klein, Backups (mysqldump) nicht aufgebläht. |
| Auslieferung | `SetHttpHandler` der Ressource: `https://<server>/islandv/img/<token>.jpg` | Kein externer Dienst, keine Fremd-URLs → keine IP-Leaks an Dritte. |

## 3. Ablauf
1. App: Bild wählen/einfügen → `prepareImage` (Typ, ≤ 25 MB roh, Canvas, JPEG) → `mp.trigger('upload_image', 'SOCIAL', Zweck, Anfrage-ID, dataURL)`.
2. Client (`upload.ts`): nur erlaubte Komponente, gültiger Zweck, Länge ≤ Obergrenze, **ein** Upload gleichzeitig,
   90 s Zeitlimit → `TriggerLatentServerEvent('upload_image', 200000, Zweck, ID, Daten)`.
3. Server (`saveUpload`): Upload an? Ablage ok? https-Basis bekannt? → Zweck bekannt → Rohgröße → Abstand
   (vor dem ersten `await` reserviert, bei Ablehnung zurückgesetzt) → Base64 streng → `validateImage` (Magic Bytes,
   Struktur, Abmessungen ≤ `upload.maxEdge`, Größe nach Bereinigung ≤ `upload.maxKb`) → Zweck erlaubt? (IslaPic:
   Tablet, Profil, nicht gesperrt) → Tageskontingent, Gesamtspeicher → Datei schreiben (`wx`) → DB-Zeile; scheitert
   das INSERT, wird die Datei wieder gelöscht.
4. Antwort `upload_image_result(ID, {ok, token, url} | {ok:false, error})` → App merkt sich den Token.
5. Beitrag/Profil speichern mit Token → Server prüft: **eigenes**, nicht gelöschtes Bild des **passenden Zwecks**
   (`resolveOwnImage`), sonst „Das Bild wurde nicht gefunden – bitte erneut hochladen.“

## 4. Daten (Migration V095, rein additiv, wiederholbar)
- `uploaded_image`: `id`, `token` (CHAR 32, **ascii_bin**, UNIQUE), `character_id`, `account_id`, `purpose`,
  `format` (jpeg/png/webp – zusätzlich zur Vorgabe, bestimmt den Content-Type), `bytes`, `width`, `height`,
  `created_at`, `deleted_at`, `deleted_by` (Account; 0 = automatisches Aufräumen). Indizes Charakter+Zeit, Aufräumen.
- `social_posts.upload_id`, `social_profiles.avatar_upload_id` (INT NULL, je mit Index).
- Löschen ist weich (Zeile bleibt als Nachweis), nur die Datei wird entfernt.

## 5. Ablage und FXServer-Sandbox (server.cfg)
Die FXServer-Sandbox (BUG-148, docs.fivem.net/docs/developers/sandbox) erlaubt Schreiben nur im **eigenen**
Ressourcenordner oder per `add_filesystem_permission <quelle> write <ziel>` in einem **anderen Ressourcenordner**.
Außerhalb von Ressourcen (z. B. „neben den Backups“) ist es grundsätzlich gesperrt (anders als mysqldump, das als
eigener Prozess schreibt). Der Ordner von `islandv` selbst wird bei jedem Update ersetzt (VPS: Symlink-Umschaltung
in `deploy/server/update.sh`) – dort gespeicherte Bilder gingen verloren.

**Lösung:** eigene, reine Daten-Ressource `islandv_uploads` (ohne Skripte) außerhalb von `[islandv]`; Bilder liegen in
deren Unterordner `img`. Einrichtung (einmalig, durch den Betreiber):

```
# Ordner, z. B. VPS: ~/fivem/data/resources/[islandv-daten]/islandv_uploads/   (KEIN Symlink – die Sandbox folgt keinen Symlinks)
# Datei fxmanifest.lua darin:
#   fx_version 'cerulean'
#   game 'gta5'
#   author 'Leon Rothe'            -- gleicher Autor wie islandv (laut Cfx-Hinweisen für Schreibrechte relevant – ingame prüfen)
#   description 'IslandV – Ablage hochgeladener Bilder (keine Skripte)'

# server.cfg (vor „ensure islandv“):
ensure islandv_uploads
add_filesystem_permission islandv write islandv_uploads
```
Optional: `set islandv_upload_dir "<absoluter Pfad>"` – nur sinnvoll, wenn der Pfad in einer Ressource liegt, für die
islandv Schreibrecht hat. Standard ohne Convar: `<Pfad von islandv_uploads>/img`.
Beim Start prüft der Server den Ordner (Testdatei schreiben/löschen). Scheitert das, bleibt der Upload aus und das Log
nennt die nötige server.cfg-Zeile. Die Bilder gehören **nicht** ins Git und nicht in die DB-Backups – Sicherung des
Ordners in die Datei-Sicherung aufnehmen (Notfallplan).

## 6. Auslieferung und Mixed Content
- NUI-Origin ist `https://cfx-nui-islandv` → Bilder über `http://IP:30120/…` würden als Mixed Content blockiert bzw.
  auf https umgeschrieben und scheitern.
- Server-Antwort an die App enthält die **https-Basis**: Convar `islandv_upload_public_url` (eigene Domain mit TLS,
  z. B. `https://bilder.example.de/islandv/img/` hinter nginx → `http://127.0.0.1:30120/islandv/img/`), sonst
  `https://<web_baseUrl>/islandv/img/` (`web_baseUrl` setzt FXServer bei der Registrierung bei Cfx.re selbst, z. B.
  `name-abc123.users.cfx.re`; der Cfx-Proxy reicht Ressourcen-HTTP weiter – **ingame prüfen**).
- Ohne https-Basis ist der Upload aus („keine https-Adresse“), damit niemand Bilder hochlädt, die keiner sieht.
- Handler: nur GET/HEAD, nur `/img/<32-Zeichen-Token>[.jpg|.jpeg|.png|.webp]`, nur nicht gelöschte Tokens
  (DB, Kollation ascii_bin), Content-Type aus dem gespeicherten Format, `X-Content-Type-Options: nosniff`,
  `Content-Security-Policy: default-src 'none'; sandbox`, `Referrer-Policy: no-referrer`,
  `Cache-Control: private, max-age=86400`. Unbekannt → 404. Ungültiges Token-Format → 404 ohne DB-Abfrage; höchstens
  50 DB-Abfragen für unbekannte Tokens je Sekunde (darüber 503). Gültige Tokens werden im Speicher gehalten (≤ 2000).
- Die App setzt Bildadressen nur aus der server-gelieferten https-Basis und einem geprüften Token zusammen.

## 7. IslaPic
- Neuer Beitrag: „Foto vom PC wählen“ oder Strg+V im markierten Feld; Vorschau; „Foto entfernen“. Eigenes Foto und
  Bild aus der Auswahl schließen sich aus (Server prüft). Beitrag nur mit Foto (ohne Text) ist erlaubt.
- Profil bearbeiten: eigenes Foto als Profilbild; Emoji-Avatar wählen entfernt das Foto. Profilfoto überall sichtbar
  (Navigation, Beiträge, Kommentare, Aktivität, Profil). Gesperrte Profile: Profilfoto ausgeblendet (wie die Bio).
- Vom Team gelöschte Fotos: „Bild entfernt“. Nicht ladbare Fotos: „Bild nicht verfügbar“.
- Events: `laptop_social_post` 6. Argument Foto-Token; `laptop_social_saveProfile` 7. Argument Profilfoto-Token
  ('' = keins, fehlt = unverändert). `me` enthält `upload` (enabled, reason, maxKb, maxEdge, base) und `canDeletePhotos`;
  Beiträge `photo`, `photoRemoved`, `avatarPhoto`; Profile/Kommentare/Aktivität `avatarPhoto`; Meldungen `photo`.
- Aufbewahrung: Fotos gelöschter Beiträge bleiben `social.photoKeepDays` (30) Tage (Nachweis für Meldungen), danach
  räumt das Upload-System sie ab. Nie verwendete Uploads nach `upload.unusedHours` (24 h).

## 8. Moderation
- Recht `bilder.delete` („Bilder“, Standard Rang 3, Rechte-Panel).
- `/bildloeschen <Bild-ID> <Grund>` (Gruppe Team, in /befehle) oder in IslaPic: Feed (Team-Knopf am Foto) bzw.
  Team › Meldungen („Nur Foto löschen“, Bild-ID wird angezeigt). Grund Pflicht (≥ 3 Zeichen).
- Wirkung: `deleted_at/deleted_by`, Datei gelöscht, nicht mehr ausgeliefert, Admin-Log Typ „Bild“ (Ziel-Account,
  Vorher = Token), Inhaber wird benachrichtigt, App zeigt sofort „Bild entfernt“.
- Beitrag/Kommentar löschen und Profilsperre wie bisher (SOCIAL-app.md §5).
- Support-Laptop: noch keine eigene Bild-Ansicht (siehe §11).

## 9. Einstellungen (/settings)
Kategorie „Bilder-Upload“: `upload.enabled` (an), `upload.maxKb` (1024; 100–3072), `upload.maxEdge` (2048; 256–4096,
die App verkleinert auf ≤ 1280), `upload.cooldownSeconds` (20), `upload.perDay` (20, gelöschte zählen mit),
`upload.totalMb` (5120), `upload.unusedHours` (24), `upload.cleanupHour` (4 Uhr).
Kategorie „IslaPic“: `social.photoKeepDays` (30).
Convars: `islandv_upload_dir`, `islandv_upload_public_url` (beide optional).

## 10. Aufräumen (nächtlich, `upload.cleanupHour`)
1. Unbenutzte Bilder: älter als `upload.unusedHours` und vom Zweck als nicht verwendet gemeldet → weich gelöscht
   (deleted_by 0), Datei entfernt. Unbekannte Zwecke werden nie gelöscht.
2. Verwaiste Dateien: Dateien im Ordner ohne gültigen Eintrag (Absturz zwischen Datei und DB, Löschfehler), älter als
   1 h → entfernt. Andere Dateien im Ordner werden nicht angefasst.

## 11. Weitere Stellen mit Bildauswahl (mögliche spätere Anbindung – NICHT angebunden)
| Stelle | Heute | Hinweis |
|---|---|---|
| Handy-Hintergrund (`phone/apps.ts` WALLPAPER_COUNT, `smartphoneApps/settings.vue`, `wallpapers.js`) | feste Auswahl 0–6 | Zweck `phone_wallpaper` möglich |
| Tablet-/Laptop-Hintergrund (`hud/LaptopApps/Settings.vue` selectBG 1–4) | feste Auswahl | Zweck `laptop_wallpaper` möglich |
| Lifeinvader-Anzeigen (`world/lifeinvader.ts`) | nur Text | Bild an Anzeige möglich (Moderation beachten) |
| Weazel News (`business/weazel-news.ts`, `weazelNews.vue`) | ausdrücklich „nur Text, keine Bilder“ | Artikelbild möglich |
| Marktplatz (`laptop/market.ts`, `MARKET.vue`) | Kleinanzeigen ohne Bild | Produktfoto möglich |
| Polizei-Akte (`laptop/akte.ts`, `character_crime`) | keine Fotos | Fahndungs-/Beweisfoto möglich (Rechte!) |
| Support-Laptop | keine Bildmoderation | Liste neuer Uploads mit Löschen |
Neue Zwecke: `registerUploadPurpose(key, { canUpload, usedIds })` + UI-Komponente in `UPLOAD_COMPONENTS` (client).

## 12. Ingame prüfen
1. Dateidialog öffnet (erstes Mal) und Strg+V-Einfügen funktioniert im Tablet (Fokus im markierten Feld).
2. Große NUI-Callback-Nutzlast (≈ 1,4 MB data:-URL) kommt im Client an.
3. Latentes Event kommt am Server an (Dauer bei 200 000 B/s ≈ 7 s für 1 MB).
4. `add_filesystem_permission islandv write islandv_uploads` erlaubt das Schreiben (Startlog „Bild-Upload: Ablage …“).
5. `GetResourcePath('islandv_uploads')` liefert den Ordner; Ressource ist gestartet.
6. `res.send(Buffer)` im SetHttpHandler liefert Binärdaten unverfälscht (Bild öffnet im Browser).
7. `web_baseUrl` ist gesetzt und der Cfx-Proxy liefert `https://…users.cfx.re/islandv/img/<token>.jpg` aus; sonst
   eigene Domain + `islandv_upload_public_url`.
8. Bilder erscheinen in Feed, Profil, Kommentaren; „Bild entfernt“ nach /bildloeschen.

## 13. Eigene Festlegungen (zur Bestätigung durch den Betreiber)
1. Daten-Ressource `islandv_uploads` statt „Ordner neben den Backups“ (Sandbox lässt das nicht zu).
2. Standardwerte §9 (1 MB, 20 s Abstand, 20/Tag, 5 GB gesamt, 24 h unbenutzt, 30 Tage Nachweis).
3. Rang 3 für das Löschen von Bildern (wie IslaPic-Moderation).
4. Keine Freigabe-Warteschlange: Fotos sind sofort sichtbar, Moderation danach (wie Texte).
5. Bei Profilsperre ist das Profilfoto ausgeblendet.
6. Uploads ohne https-Basis abgeschaltet.
