# Linux-Server (OVH-VPS, Ubuntu 26.04)

## Aufbau
| Pfad | Inhalt |
|---|---|
| `~/fivem/server` | FXServer-Artefakte (Linux) |
| `~/fivem/repo` | Git-Arbeitskopie dieses Repos (Deploy-Key, nur lesend) + Build |
| `~/fivem/live/[islandv]` | gebaute Ressourcen, die der Server verwendet |
| `~/fivem/data` | Server-Daten: `server.cfg`, `secrets.cfg` (nicht im Repo), `resources/` |
| `~/fivem/data/resources/[islandv]` | Symlink auf `~/fivem/live/[islandv]` |
| `~/fivem/txData` | txAdmin-Daten |
| `~/fivem/backups` | Datenbank-Backups (`islandv_backup_dir`) |

Dienste: `fivem.service` (FXServer + txAdmin), `fivem-update.timer` → `fivem-update.service`.

## Update-Ablauf
1. Push auf `main`.
2. Spätestens nach ~2 Minuten holt der Timer den Stand, baut ihn in `~/fivem/repo`
   (`npm ci`, `npm run build:ui`) und kopiert ihn **nur bei Erfolg** nach `~/fivem/live`.
3. Der laufende Server wird nicht angefasst. Aktiv wird der neue Stand nach **Neustart in txAdmin**.

`ui/public/icons` und `ui/public/sounds` liegen nur auf dem Server (aus RageMP kopiert, nicht im Repo)
und bleiben bei Updates erhalten.

## Befehle
```
sudo journalctl -u fivem-update -n 30 --no-pager    # letztes Update ansehen
sudo systemctl start fivem-update                    # sofort prüfen statt auf den Timer zu warten
bash ~/fivem/repo/deploy/server/update.sh --force    # aktuellen Stand neu bauen
cat ~/fivem/live/.deployed-commit                    # welcher Commit ist live
```

## Einrichtung (einmalig)
```
sudo apt install -y rsync
sudo cp ~/fivem/repo/deploy/server/fivem-update.service ~/fivem/repo/deploy/server/fivem-update.timer /etc/systemd/system/
sudo systemctl daemon-reload
bash ~/fivem/repo/deploy/server/update.sh --force
rm ~/fivem/data/resources/\[islandv\] && ln -s ~/fivem/live/\[islandv\] ~/fivem/data/resources/\[islandv\]
sudo systemctl enable --now fivem-update.timer
```
