# ISLAACC – IslaPic: Profilsuche und Organisationskonten (Fraktionen, Unternehmen)

Stand 14.12.2026 · Migration V096 · Status: **Code implementiert, Syntax geprüft, Tests erfolgreich – NICHT ingame getestet.**

## Betreiberwunsch

> Bei IslaPic muss eine Suche rein, um Profile zu suchen, und eine Funktion, um in andere IslaPic-Accounts einzuloggen, falls man Fraktionsaccounts erstellt oder Fraktionen automatisch einen Account haben. R12 soll immer Zugriff haben und anderen Fraktionsmitgliedern via Verwaltung Zugriff geben; für Business das Gleiche. Die Profile löschen sich, wenn die Fraktion oder das Business nicht mehr existiert.

## Umfang

1. **Profilsuche** (Navigation „Suchen“): Handle und Anzeigename, Groß/Klein egal, führendes `@` wird ignoriert, mind. 2 / max. 32 Zeichen, höchstens 20 Treffer. Stufe 1 Präfix (Handle oder Anzeigename, Index `idx_social_profiles_name` bzw. eindeutiger Handle-Index), nur wenn weniger als 20 Treffer: Stufe 2 Wortanfang im Anzeigenamen (`% x%`) und Handle-Teil nach `.`/`_`. Ranking: exakter Handle, Handle-Präfix, Namens-Präfix, Rest. Gesperrte und aufgelöste Profile werden ausgeblendet. LIKE-Platzhalter im Suchbegriff werden maskiert. Treffer zeigen Avatar, Organisations-Abzeichen und einen Folgen-Knopf.
2. **Organisationskonten**: eine Zeile in `social_profiles` mit **negativer `character_id`** (alle IslaPic-Tabellen führen `character_id` als signed INT), `owner_type` `faction|business`, `owner_id`, `org_key` (`faction:2`, eindeutig, nach Auflösung NULL). Dadurch funktionieren Beiträge, Likes, Kommentare, Folgen, Meldungen und Moderation ohne Umbau der bestehenden Abfragen. Handle aus dem Namen (klein, Umlaute ausgeschrieben, Wörter mit `_`, über 20 Zeichen → Anfangsbuchstaben, bei Kollision `_2` … , Ersatz `fraktion_<id>` / `firma_<id>`). Anlage idempotent (In-Process-Sperre je Konto, `INSERT IGNORE`, eindeutiger `org_key`).
   - Automatisch: Abgleich beim ersten 5-Minuten-Takt nach dem Start und nächtlich (`social.orgSyncHour`, Standard 5 Uhr) gegen die Tabellen `fraction` und `business`; zusätzlich bei Bedarf beim Öffnen von IslaPic durch Berechtigte und bei Gründung eines Unternehmens (Besitzer eingetragen → `onBusinessMemberChanged`).
   - Abschaltbar je Typ: `social.orgFactions` (Fraktionen ID < 11), `social.orgGangs` (ID ≥ 11), `social.orgBusinesses`. Abgeschaltete Typen behalten bestehende Konten (keine Löschung durch Einstellung), es werden nur keine neuen angelegt und kein Wechsel erlaubt.
3. **Kontowechsel**: Unter dem Kurzprofil „Konto wechseln“ (eigenes Profil, Fraktionskonto, Unternehmenskonto). Das aktive Konto liegt serverseitig je Charakter im Speicher (Sitzung, endet bei Verbindungsende). **Vor jeder IslaPic-Aktion** prüft `withTablet` → `verifyActing` den Zugriff neu; fehlt er, wird das Konto beendet, der Spieler informiert und die Aktion **nicht** ausgeführt. Im Namen des aktiven Kontos laufen: Profil bearbeiten, Beitrag, Beitrag löschen, Like, Kommentar, Kommentar löschen, Folgen, Feed-/Profil-/Aktivitätsansicht. Meldungen laufen immer als Person (Missbrauchsschutz). Der Beitrags-Cooldown gilt je echtem Charakter, das Tageslimit je Konto. Erfolge zählen nur für eigene Profile. Benachrichtigungen an ein Organisationskonto gehen an alle Online-Charaktere, die gerade als dieses Konto handeln.
4. **Zugriff**:
   - Fraktion: Mitgliedschaft Pflicht; ab Rang `social.orgFactionRank` (Standard 12) immer; darunter nur mit Vergabe. Suspendierte haben keinen Zugriff. Vergabe/Entzug im „Verwalten“-Fenster der Fraktions-Apps (`IslapicAccessButton.vue`), nur durch Berechtigte ab dem Rang, mit den Regeln von `manageBlockError` (u. a. im Dienst), Protokoll im Dienstprotokoll (`member_islapic`).
   - Unternehmen: Besitzer immer; Manager (`coOwner`) nur mit `social.orgBusinessManagers` (Standard aus); andere mit Vergabe in der Unternehmens-App (COMPANY.vue, Verwalten-Modal).
   - Austritt/Entlassung: Zugriff verfällt sofort, weil die Mitgliedschaft bei jeder Aktion geprüft wird; Vergaben werden beim Austritt aus dem Unternehmen (`onBusinessMemberChanged` → null) gelöscht und nächtlich für Fraktion/Unternehmen bereinigt (`purgeStaleGrants`). Entzug beendet eine laufende Sitzung des Ziels sofort.
5. **Löschen bei Wegfall**: `business/close.ts` → `deleteOrgProfileRecords` in derselben Transaktion vor `DELETE FROM business`. Fraktionen werden zur Laufzeit nirgends gelöscht (nur in der DB) – daher Abgleich nächtlich/beim Start; eine leere Liste aus der DB löst **nichts** auf (Schutz bei Lesefehler). Auflösen = Beiträge/Kommentare weich gelöscht (Grund „Organisation existiert nicht mehr“), Likes/Follows/Zugriffe gelöscht, Profil bleibt als Nachweis mit `deleted_at`, gesperrt, Handle `~<id>` (alter Handle frei).
6. **Protokoll**: `social_account_log` (Profil, echter Charakter, Account, Aktion, Ziel) für Wechsel, Vergaben und alle Aktionen als Organisationskonto; Beiträge/Kommentare zusätzlich mit `actor_character_id`. Team-Meldungsansicht zeigt bei Organisationskonten den echten Verfasser.

## Datenbank (V096, additiv)

- `social_profiles`: `owner_type` ENUM (`character` Standard), `owner_id`, `org_key` (UNIQUE), `deleted_at`; Indizes `idx_social_profiles_owner`, `idx_social_profiles_name`.
- `social_posts`/`social_comments`: `actor_character_id` INT NULL.
- `social_reports.target_id` → BIGINT (negative Profil-IDs).
- Neu: `social_account_access` (PK profile_id+character_id), `social_account_log`.

## Events

| Event | Richtung | Argumente |
|---|---|---|
| `laptop_social_search` | UI → Server | Suchbegriff (≤ 64) → `laptop_social_setData('search', {query, results, error})` |
| `laptop_social_switchAccount` | UI → Server | `own` / `faction` / `business` |
| `laptop_islapicAccess_open` | UI → Server | Art (`faction`/`business`), Account-ID des Mitglieds |
| `laptop_islapicAccess_set` | UI → Server | Art, Account-ID, erteilen (bool) |
| `laptop_islapicAccess_setData` | Server → UI | JSON; Client verteilt an ref `islapicAccess` der Fraktions-Apps und COMPANY |

`laptop_social_modDismiss` akzeptiert jetzt negative Ziel-IDs.

## Dateien

Neu: `src/server/migrations/v096-islapic-accounts.ts`, `src/server/laptop/social-accounts-core.ts`, `src/server/laptop/social-org.ts`, `src/server/laptop/social-accounts.ts`, `ui/src/components/window/laptopApps/IslapicAccessButton.vue` (+ generierte Theme-CSS), `tests/islapic-accounts.test.ts`.
Geändert: `src/server/laptop/social.ts`, `src/server/laptop/social-photos.ts`, `src/server/business/close.ts`, `src/server/fraction/service-log.ts`, `src/client/modules/laptop.ts`, `ui/.../COMPANY.vue`, `ui/.../SOCIAL.vue`.

## Offene Betreiberentscheidungen

- Aufbewahrungsfrist für `social_account_log` (derzeit unbegrenzt).
- Umbenennung des Organisationskontos bei Namensänderung von Firma/Fraktion (derzeit nicht automatisch).
- Fraktionsvergabe nur im Dienst (Regel aus `manageBlockError` übernommen).

## Tests

`tests/islapic-accounts.test.ts` (18 Fälle): Handle-Regeln, Zugriffsregeln R11/R12/suspendiert/Unternehmen, Suchbegriff, Migration, Idempotenz (auch parallel), Abgleich inkl. Schutz bei leerer Liste, Auflösung, Unternehmensschließung, Vergabe/Entzug mit Dienstprotokoll, Beitrag als Konto mit Audit, Verfall nach Entlassung/Rangverlust/Austritt, Gangs-Schalter, Suche inkl. Ranking/Ausblendung/Maskierung. Gegenprobe: ohne Neuprüfung in `withTablet` schlagen 3 Tests fehl. **Ingame nicht getestet.**
