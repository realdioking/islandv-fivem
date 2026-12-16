<#
.SYNOPSIS
  Wartet, bis ein gepushter Commit auf dem VPS live ist, und meldet dann „jetzt neu starten“. (DEPLOYWAIT 16.12.2026)

.DESCRIPTION
  Der VPS baut und testet jeden Push per systemd-Timer (alle 2 Minuten, deploy/server/README.md). Erst wenn alles grün
  ist, steht der Commit in ~/fivem/live/.deployed-commit – dann kann der Server in txAdmin neu gestartet werden.
  Das Skript fragt alle 15 Sekunden nach und zeigt die verstrichene Zeit. Ergebnis:
    LIVE       – Commit (oder ein neuerer, der ihn enthält) ist live → jetzt neu starten
    FEHLER     – Commit steht in ~/fivem/.failed-commit (Build/Tests auf dem VPS gescheitert, Live-Stand unverändert)
    ZEITLIMIT  – nach -TimeoutMinutes noch nicht live
  Exitcode 0 nur bei LIVE.

.PARAMETER Commit          Commit-Hash; Standard: aktueller HEAD dieses Repos.
.PARAMETER Server          ubuntu@<VPS-IP>; alternativ $env:ISLANDV_VPS.
.PARAMETER TimeoutMinutes  Standard 15.
#>
param(
    [string]$Commit = '',
    [string]$Server = $env:ISLANDV_VPS,
    [int]$TimeoutMinutes = 15
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent

if (-not $Server) {
    Write-Host "Server fehlt: -Server ubuntu@<VPS-IP> oder `$env:ISLANDV_VPS setzen." -ForegroundColor Red
    exit 2
}
if (-not $Commit) { $Commit = (& git -C $repo rev-parse HEAD).Trim() }
$short = $Commit.Substring(0, [Math]::Min(7, $Commit.Length))
$start = Get-Date
$deadline = $start.AddMinutes($TimeoutMinutes)
Write-Host "Warte, bis $short auf dem Server live ist (Abfrage alle 15 s, höchstens $TimeoutMinutes min) …"

function Test-Contains([string]$deployed) {
    if (-not $deployed) { return $false }
    if ($deployed.StartsWith($Commit) -or $Commit.StartsWith($deployed)) { return $true }
    # neuerer Stand live, der den Commit enthält?
    & git -C $repo merge-base --is-ancestor $Commit $deployed 2>$null
    return ($LASTEXITCODE -eq 0)
}

while ((Get-Date) -lt $deadline) {
    $out = & ssh -o BatchMode=yes -o ConnectTimeout=10 $Server "cat ~/fivem/live/.deployed-commit 2>/dev/null; echo '|'; cat ~/fivem/.failed-commit 2>/dev/null; true"
    $elapsed = (Get-Date) - $start
    $t = '{0:mm\:ss}' -f $elapsed
    if ($LASTEXITCODE -eq 0) {
        $text = ($out -join "`n")
        $parts = $text -split '\|', 2
        $deployed = $parts[0].Trim()
        $failed = if ($parts.Count -gt 1) { $parts[1].Trim() } else { '' }
        if (Test-Contains $deployed) {
            Write-Host "LIVE nach $t – $short ist auf dem Server. Jetzt in txAdmin neu starten." -ForegroundColor Green
            [console]::beep(880, 300); [console]::beep(1175, 400)
            exit 0
        }
        if ($failed -and ($failed.StartsWith($Commit) -or $Commit.StartsWith($failed))) {
            Write-Host "FEHLER nach $t – Build/Tests von $short sind auf dem VPS gescheitert, der Live-Stand ist unverändert. NICHT neu starten." -ForegroundColor Red
            Write-Host "Details: ssh $Server `"sudo journalctl -u fivem-update -n 60 --no-pager`""
            exit 1
        }
        Write-Host "[$t] noch nicht live (live: $($deployed.Substring(0, [Math]::Min(7, $deployed.Length))))"
    } else {
        Write-Host "[$t] Server nicht erreichbar – versuche es weiter …" -ForegroundColor Yellow
    }
    Start-Sleep -Seconds 15
}
Write-Host "ZEITLIMIT – $short ist nach $TimeoutMinutes min noch nicht live. Status: ssh $Server `"systemctl status fivem-update`"" -ForegroundColor Yellow
exit 3
