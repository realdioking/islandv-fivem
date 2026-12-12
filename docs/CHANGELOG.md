# IslandV – Changelog

Für die Community: was neu ist, was angepasst, behoben oder entfernt wurde. Neueste Einträge oben.
Was ingame noch geprüft werden muss, steht in `docs/TESTCHECKLISTE.md`.

## 12.12.2026 – Umzug auf FiveM abgeschlossen, erste Verbesserungen

### Neu
- IslandV läuft jetzt auf FiveM. Alle Systeme des alten Servers sind übernommen (alle 716 Server-Funktionen, alle 97 Chat-Befehle).
- Laufstil wird gespeichert, deutlich mehr Laufstile zur Auswahl.
- Fraktionslager erscheint im Inventar (in der eigenen Basis bzw. am LSPD-Lager).
- GOV und Army: Häftlingsliste im Laptop, Feldmedic vergeben.
- Automatische Datenbank-Sicherung beim Start und alle 4 Stunden.

### Angepasst
- Payday: Wer verheiratet zur Miete wohnt, zahlt 80 % – und genau dieser Betrag geht jetzt auch an den Vermieter.
- Bei sehr hohem Ping bekommst du jetzt eine Meldung, statt dass Geldautomat, Inventar oder Geld geben einfach nichts tun.
- Passwörter werden nur noch mit einem modernen, sicheren Verfahren gespeichert.
- Shops, die einem Unternehmen gehören, zeigen den Namen des Unternehmens.
- Anrufe enden, wenn du stirbst oder dein Handy nicht mehr dabei hast.

### Behoben
- Hände hoch ging auch tot oder gefesselt.
- Charakter-Erstellung: Frauen bekamen die Kleidungs- und Frisurenlisten der Männer.
- Rathaus: Beim Kündigen lief der Job (Fahrzeug, Checkpoint) weiter.
- Fehlende Kartenteile (Canyon-Fluss, Haus in Vinewood) werden geladen, zwei störende Objekte ausgeblendet.
- Viele Sicherheitslücken des alten Servers (z. B. negative Beträge an Bank/Automat, Preise vom Client, SQL-Injection über den Chat).
- Admin-Befehle: `/reviveall` belebte nur einen Spieler, `/uncuff` entfesselte nicht, `/chief` setzte bei Tippfehlern den Chief ab, Feuerwerk von `/rocket` führte zum Bann.

### Entfernt
- Doppelte „Zusatzzahlung“ für Partner beim Payday (der Partnerbetrag kam doppelt).
- Ein unsichtbarer Börsendaten-Abruf im Laptop-Browser (hatte keine Funktion, enthielt einen Zugangsschlüssel).
