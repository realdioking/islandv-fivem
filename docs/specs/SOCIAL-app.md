# SOCIAL – Tablet-App „IslaPic“ (Foto-/Social-App)

Stand 13.12.2026 (Betreiberwunsch „im Tablet wäre so ein Instagram-Abklatsch lustig“, Migration V074).
Code: `src/server/laptop/social.ts` (DB, Events, Team), `src/server/laptop/social-core.ts` (reine Prüflogik, Drossel),
Registrierung in `laptop/core.ts`. Client: `src/client/modules/laptop.ts` (Weiterleitungen, Ort-Tag über
`locationNames()` aus `ops.ts`). UI: `ui/src/components/window/laptopApps/SOCIAL.vue`, Auswahllisten
`laptopApps/social-media.js`, Icon `ui/public/icons/laptop/islapic.svg`. Tests: `tests/social.test.ts`.

Status: Code implementiert, Syntax geprüft, Tests erfolgreich. **Ingame nicht getestet.**

## 1. Name und Abgrenzung
„IslaPic“ – eigener Name (Isla + Pic), eigenes einfaches SVG-Icon (Insel/Palme/Sonne im Rahmen), kein fremder
Markenname und kein fremdes Logo. Lifeinvader (Werbeanzeigen), Weazel News und der Marktplatz bleiben unverändert.

## 2. Vorhandene Bausteine
| Vorhanden | Nutzung |
|---|---|
| Laptop-App-Muster (Marktplatz `laptop/market.ts`, Justiz) | App-Eintrag, `withTablet`, `laptop_<app>_setData` |
| Tablet-Item (`hasTablet`, Item 3) | App nur mit Tablet; Team-Aktionen auch ohne |
| Gebiet/Straße wie Support-Kontext (`ops.ts locationNames`) | optionaler Ort-Tag am Beitrag |
| Handy-Hintergründe (`smartphoneApps/wallpapers.js`) | Bilder 1–6 der festen Auswahl |
| Rechte-Register, Einstellungen, `logAdmin`, `notify`, Event-Ratenlimit | siehe §6–§8 |
| `cleanText` (shared/validation) | Bereinigung aller Texte |

Geprüft und **nicht vorhanden**: Kamera-/Foto-Funktion am Handy, `screenshot-basic` oder ähnliche Ressource, Bilder bei
Lifeinvader (nur Text), Wortfilter. Deshalb keine echten Fotos und kein Wortfilter (nichts erfunden), siehe §10.

## 3. Daten (Migration V074, rein additiv)
- `social_profiles` (PK `character_id`): `account_id`, `handle` (UNIQUE, Kollation general_ci → Groß/Klein egal),
  `display_name`, `bio`, `avatar`, `notify`, `handle_changed_at`, Sperre `banned_until`/`ban_reason`/`banned_by`.
- `social_posts`: Text (≤ 500, Einstellung kleiner), `image` (Index), `location` (≤ 100), Soft Delete
  (`deleted_at`, `deleted_by`, `delete_reason`).
- `social_comments`: Text (≤ 300), Soft Delete.
- `social_likes` (PK Beitrag+Charakter), `social_follows` (PK Follower+Gefolgter): Zuordnungen; Unlike/Entfolgen
  entfernt die Zuordnung (Spieleraktion, keine Inhaltsdaten).
- `social_reports`: Art (`post`/`comment`/`profile`), Ziel, Melder (Charakter + Account), Grund, Status
  `open`/`done`/`dismissed`, UNIQUE je Melder und Ziel.
Inhalte werden nie hart gelöscht.

## 4. Regeln
- **Profil** je Charakter, Pflicht vor jeder schreibenden Aktion (Lesen geht ohne). Handle 3–20 Zeichen `a–z 0–9 . _`,
  kein Punkt am Anfang/Ende, keine zwei Punkte, nicht nur Ziffern, reservierte Namen (admin, team, support, islandv, …)
  gesperrt. Anzeigename 2–32, Bio ≤ 160, Profilbild aus 16 festen Emoji-Avataren. Handle-Änderung höchstens alle
  `social.handleChangeDays` Tage; eindeutig über UNIQUE-Schlüssel (INSERT/UPDATE IGNORE → „schon vergeben“).
- **Beitrag**: Text (≤ `social.postMaxLength`) und/oder Bild aus der festen Auswahl (0 = ohne, 1–18). Zu lange Texte
  werden abgelehnt, nicht stillschweigend gekürzt. Ort-Tag nur, wenn angehakt („Straße, Gebiet“, vom Client gemeldet,
  bereinigt und gekürzt – reine Anzeige).
- **Missbrauchsschutz**: Abstand zwischen Beiträgen (`social.postCooldownSeconds`) und Kommentaren
  (`social.commentCooldownSeconds`) je Charakter – synchron vor dem ersten `await` reserviert, bei Ablehnung/Fehler
  zurückgesetzt; Tageslimit Beiträge (`social.postsPerDay`, gelöschte zählen mit); Meldelimit
  (`social.reportsPer10Min`); Event-Ratenlimit (`cost`); Events je Spieler nacheinander (Serialisierung).
- **Feed** „Gefolgt“ (eigene + gefolgte Profile) und „Entdecken“ (alle), neueste zuerst, Seiten zu `social.pageSize`
  („Ältere laden“ über `beforeId`). Profilseite mit Zählern und Kachelraster.
- **Likes** einmal je Charakter; **Kommentare** (letzte 100); eigene Kommentare und Kommentare unter eigenen Beiträgen
  löschbar; eigene Beiträge löschbar (Bestätigung per zweitem Klick).
- **Benachrichtigung** bei Like/Kommentar/neuem Follower an den Empfänger, wenn online, mit Tablet und nicht
  abgeschaltet (Profil-Einstellung). Gedrosselt je Empfänger (`social.notifyCooldownSeconds`); was in der Zwischenzeit
  passiert, wird als „+N weitere Aktivitäten“ in der nächsten Meldung genannt. Eigene Aktionen lösen nichts aus.
  Reiter „Aktivität“: Likes, Kommentare, Follows der letzten 14 Tage (max. 30).
- **Melden** von Beiträgen, Kommentaren, Profilen (nicht eigene, je Ziel einmal) mit Grund; Teammitglieder mit
  `social.moderate` und eingeschaltetem Teamchat bekommen eine Meldung.
- **Sperre**: gesperrte Profile können nichts veröffentlichen, liken, kommentieren, folgen oder ihr Profil ändern
  (Entliken/Entfolgen/Löschen eigener Inhalte bleibt möglich). Ihre Beiträge und Kommentare sowie ihre Bio sind
  während der Sperre ausgeblendet; nach Ablauf/Entsperren wieder sichtbar.
- Ausgabe in der UI ausschließlich per Vue-Interpolation (automatisches Escaping), keine Bild-URLs aus Daten.

## 5. Team (Tablet › IslaPic › Team)
- Liste offener Meldungen, gruppiert je Ziel (meiste zuerst), mit Inhalt, Autor und Gründen.
- Beitrag/Kommentar löschen (Grund Pflicht) → Meldungen „erledigt“, Autor wird informiert, Admin-Log Typ „IslaPic“ mit
  Vorher-Text und Ziel-Account.
- Profil sperren (Tage, 0 = dauerhaft, max. `social.banMaxDays`) oder entsperren (Grund Pflicht) → Admin-Log, Inhaber
  wird informiert. Aus der Meldeliste und auf jeder Profilseite.
- Meldungen verwerfen → Admin-Log.

## 6. Rechte (Rechte-Register, Kategorie „IslaPic“)
- `islapic.moderate` – Meldungen bearbeiten, Beiträge/Kommentare löschen (Standard Rang 3, wie Marktplatz-Moderation).
- `islapic.ban` – Profile sperren/entsperren (Standard Rang 4).
(im Code `SOCIAL_RIGHTS.moderate` / `SOCIAL_RIGHTS.ban`)

## 7. Einstellungen (/settings, Kategorie „IslaPic“)
`social.postMaxLength` (280, 20–500), `social.commentMaxLength` (200, 10–300), `social.postsPerDay` (20),
`social.pageSize` (20), `social.handleChangeDays` (7, 0 = jederzeit), `social.reportsPer10Min` (5),
`social.banMaxDays` (365), `social.postCooldownSeconds` (60), `social.commentCooldownSeconds` (10),
`social.notifyCooldownSeconds` (60). Schnellmodus nicht nötig (alle Zeiten kurz bzw. per Einstellung auf 0 setzbar).

## 8. Events (Client → Server, Argumentprüfung, Ratenlimit, Tablet nötig; Team-Events auch ohne Tablet)
`laptop_social_open`, `_feed(mode, beforeId)`, `_profile(handle, beforeId)`, `_saveProfile(handle, name, bio, avatar,
notify)`, `_post(text, image, withLocation[, zone, street])` (Zone/Straße hängt der Client an), `_deletePost(id)`,
`_like(id, bool)`, `_comments(id)`, `_comment(id, text)`, `_deleteComment(id)`, `_follow(handle, bool)`, `_activity`,
`_report(kind, idOderHandle, reason)`, `_modReports`, `_modDelete(kind, id, reason)`, `_modBan(handle, bool, days,
reason)`, `_modDismiss(kind, targetId)`.
Server → Client: `laptop_social_setData(window, json)` mit `me`, `feed`, `profile`, `comments`, `like`, `removed`,
`activity`, `reports`.

## 9. Befehle
Keine.

## 10. Offene Entscheidung: echte Fotos per Screenshot
Derzeit bewusst **nicht** gebaut (Datenschutz, IP-Leaks, unangemessene Inhalte; keine externen Hoster, keine URLs).
Was für echte Ingame-Fotos nötig wäre:
1. Eine Screenshot-Ressource (z. B. `screenshot-basic`) – neue externe Abhängigkeit, muss der Betreiber freigeben und
   installieren.
2. Speicherort: Upload an den eigenen Server (HTTP-Endpunkt in FXServer) statt an Fremdhoster; Ablage als Datei oder
   BLOB, Größen-/Formatprüfung (nur JPEG/WebP, max. z. B. 300 KB, Neukodierung serverseitig), Speicherkontingent je
   Charakter, Aufbewahrungsfrist.
3. Auslieferung an die NUI nur von der eigenen Ressource (keine Fremd-URLs → keine IP-Leaks).
4. Moderation vor oder nach Veröffentlichung (Bilder sind schwerer zu prüfen als Text), ggf. Freigabe-Warteschlange.
5. Optional Handy-Kamera-Modus (Kamera-Ansicht, Auslöser) als Quelle.
Bis dahin: feste Auswahl (6 vorhandene Hintergrundbilder + 12 Farbverläufe mit Sticker); die DB-Spalte `image` lässt sich
später um eine Foto-Referenz ergänzen.

## 11. Eigene Festlegungen (zur Bestätigung)
1. Name „IslaPic“ und Icon.
2. App für alle mit Tablet, kostenlos.
3. Standardwerte §7 (280 Zeichen, 60 s Abstand, 20 Beiträge/24 h, Benachrichtigung höchstens 1/min je Empfänger).
4. Rang 3 Moderation, Rang 4 Sperren.
5. Gesperrte Profile: Inhalte während der Sperre ausgeblendet.
6. Erneutes Melden desselben Ziels durch denselben Charakter ist auch nach Bearbeitung nicht möglich.
7. Kein Wortfilter (im Projekt keiner vorhanden).
