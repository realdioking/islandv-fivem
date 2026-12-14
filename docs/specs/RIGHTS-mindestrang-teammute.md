# RIGHTS – Mindestrang je Recht und Team-Mute im Voice (Welle 4, 14.12.2026)

Zwei Betreiberwünsche, Migration **V085** (`src/server/migrations/v085-rights-min-rank.ts`).

## 1. Rechte-Panel /rechte: Mindestrang statt Häkchen je Rang

Betreiberwunsch: „Ich will nicht bei jedem Rang einen Haken für einzelne Rechte ankreuzen. Wenn ein gewisser Adminrang
es kann, können es automatisch alle höheren Adminränge.“

### Modell

- Je benanntem Recht (ADR-021) gibt es **einen Mindestrang** 1–7. Das Recht gilt für jeden Rang **≥ Mindestrang**
  (Vererbung nach oben). Mindestrang **8 = „niemand“** – nur der Projektleiter (Rang 8 hat weiterhin immer alle Rechte,
  niemand kann sich aussperren).
- Standard = bisherige Schwelle (`minRank` bei `defineRight`). Bei `defaultRanks` zählt deren niedrigster Rang (Bestand
  nutzt nur `[7]` → Mindestrang 7, Verhalten unverändert).
- Tabelle `admin_right_min_rank (right_key PK, min_rank, changed_by, changed_at)` speichert **nur Abweichungen** vom
  Standard. Setzen auf den Standard löscht die Zeile.
- **Zusatzrollen unverändert** (Teamverwaltung, Fraktionsverwaltung, Eventverwaltung, Gamedesign geben ihre Rechte
  unabhängig vom Rang).
- Prüfstellen: alle laufen über `core/rights.ts` (`can`, `rankAllowed`) – damit nutzen automatisch `chat/registry`
  (`canUse`, Ausführung und /befehle), `chat/command-catalog`, `chat/command-help` (Team-Überschrift „ab Rang N“),
  Laptop-Apps und Fahrzeugzugriff das neue Modell. Neu: `minRankOf(key)`, `defaultMinRank(def)`, `setMinRank(q, key,
  rang, account)`, `NOBODY_RANK`. Entfallen: `setRankRight` (Häkchen je Rang – keine Entsprechung mehr).
- Cache: `setMinRank` ändert DB und Speicher zusammen → wirkt sofort (wie bisher).

### Panel (RightsPanel.vue)

- Je Recht ein Rang-Auswahlfeld „ab <Rangname> (N)“ … „Niemand (nur Projektleiter)“, Standard mit „· Standard“
  markiert, Abweichung gelb umrandet; Hinweis „gilt ab diesem Rang aufwärts“. Gruppiert nach Kategorie, Suche/Filter wie
  bisher.
- Zurücksetzen je Recht (Pfeil neben dem Feld) und je Kategorie (Pfeil in der Kategoriezeile). Das frühere „Rang
  zurücksetzen“ (Spalte) entfällt mit den Spalten.
- Events (nur Rang 8, serverseitig geprüft): `rights_setMinRank(key, 1–8)`, `rights_reset(key)`,
  `rights_resetCategory(kategorie)`, `rights_role` (unverändert). `rights_toggle`/`rights_resetRank` entfallen.
- Jede Änderung → Admin-Log „Rechte“ (von/auf, mit Vorher/Nachher) + Webhook.

### Migration der Bestandsdaten (V085)

- Für jedes Recht mit alten Häkchen in `admin_rank_rights`: Zustand je Rang 1–7 (Häkchen, sonst Standard) → Mindestrang =
  **niedrigster Rang, der das Recht heute hat**; hat es kein Rang 1–7 → 8.
- **Folge (gewollt):** Höhere Ränge, denen ein Recht per Häkchen entzogen war, bekommen es dazu; ebenso Ränge zwischen
  einem zusätzlich freigegebenen niedrigen Rang und dem alten Standard. Die Migration schreibt jede solche Erweiterung
  ins Startprotokoll („bekommen neu: Rang …“).
- `admin_rank_rights` bleibt **unverändert als Sicherung** stehen (nichts gelöscht, nichts überschrieben) und wird nicht
  mehr gelesen. INSERT IGNORE – wiederholbar.
- Der Rechtekatalog entsteht beim Laden der Module; `main.ts` lädt das Modul-Manifest vor `runMigrations`, daher sind die
  Standards in der Migration bekannt. Nicht mehr angemeldete Schlüssel werden übergangen (waren schon wirkungslos).

## 2. Team-Mute im Voice: /vmute, /vunmute, /vmutes

- Recht `voice.teammute` (Kategorie „Voice“), Standard-Mindestrang **1 (Supporter)**, im Panel einstellbar.
- `/vmute <Spieler-ID | Accountname | Vorname Nachname> <Minuten 1–10080> <Grund ≤ 200 Zeichen>`
  - Ziel online per ID/Name oder offline per Account-/RP-Name (wie /warn).
  - Nicht gegen gleich- oder höherrangige Teammitglieder (Bestandsmuster `admin/target canTarget` wie /kick, /warn,
    /tban), nicht gegen sich selbst (außer Testserver-Freigabe wie bei den übrigen Befehlen).
  - Bereits aktiver Team-Mute → Ablehnung („erst /vunmute“).
  - Ratenlimit: 6 /vmute bzw. /vunmute je Minute und Admin.
- `/vunmute <Spieler-ID | Accountname | Vorname Nachname>` – aufheben darf nur, wer mindestens den Rang des
  Stummschaltenden hat (Rang 8 immer).
- `/vmutes` – aktive Team-Mutes (bis 20, nach Ablauf sortiert) mit Restzeit, Admin und Grund.
- **Persistenz je Account** (`voice_team_mute`, V085): Ein Charakterwechsel hebt den Mute nicht auf; er überdauert
  Relog/Reconnect bis zum Ablauf. Ablauf und Restzeit rechnet die DB (`DATE_ADD(NOW() …)`, `TIMESTAMPDIFF`), damit keine
  Zeitzonenabweichung zwischen Node und DB entsteht. Verlauf bleibt erhalten (`lifted_at/lifted_by`).
- **Durchsetzung** in `voice/mute.ts`: zusätzlicher Grund „team“ in `desiredMute` → Mumble-Mute (Nähe, Funk, Telefon).
  F1 und /mute heben ihn nicht auf (Hinweis mit Restzeit und Grund).
- **Ende automatisch** per Zeitgeber je stummgeschaltetem Online-Spieler (kein Dauer-Tick); Meldung an den Spieler.
- **HUD** (beide Designs, `Stats.vue`): `stats_voiceMuted(stumm, Team-Restsekunden)` – das zweite Argument nur bei aktivem
  Team-Mute (sonst Payload wie bisher). Anzeige „Vom Team stummgeschaltet (noch X min)“: Design „Neu“ im
  Mikrofonfeld, Design „Alt“ als Schild unter dem Mikrofonfeld (Feld trägt „Team“). Zählt clientseitig im
  Sekundentakt der Uhr herunter; das Ende meldet der Server.
- Benachrichtigungen: Spieler bei Mute (Dauer + Grund), beim Login (Restzeit + Grund), bei Ablauf, bei Aufhebung.
- Admin-Log Typ „Voice-Mute“ mit Ziel-Account und Vorher/Nachher (+ Webhook `admin`).

## Grenzen / offen

- Beim ersten Login nach einem Reconnect gilt der Team-Mute ab dem Laden des Charakters (eine DB-Abfrage); in der
  Charakterauswahl davor ist der Spieler noch nicht im Spiel. Beim Charakterwechsel bleibt der Mute im Speicher bestehen.
- Höchstdauer 7 Tage (länger: /tban).
- Nicht ingame getestet.
