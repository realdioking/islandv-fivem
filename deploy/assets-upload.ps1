<#
.SYNOPSIS
  Lädt Asset-Packs (Fahrzeuge, Maps, Kleidung) schnell auf den VPS. (ASSETSYNC 16.12.2026)

.DESCRIPTION
  Statt tausender Einzeldateien per scp: alle gewählten Pack-Ordner werden lokal zu EINEM Archiv gepackt, in einem
  Stück hochgeladen und auf dem Server nach ~/fivem/data/resources entpackt (gleiche Ordnerstruktur wie lokal unter
  deploy/assets-template/[assets]).

  Standard: nur Packs, die auf dem Server noch fehlen (Ordner mit fxmanifest.lua). Bereits vorhandene bleiben
  unberührt. Auf dem Server wird nie etwas gelöscht.
  Danach den Server in txAdmin neu starten.

.PARAMETER Server   ubuntu@<VPS-IP>. Alternativ einmalig: $env:ISLANDV_VPS = 'ubuntu@<VPS-IP>'
.PARAMETER Pack     Nur diese Packs (Ordnername), auch wenn sie schon auf dem Server sind – z. B. nach einer Änderung.
.PARAMETER All      Alle lokalen Packs hochladen.
.PARAMETER List     Nur anzeigen, was lokal und auf dem Server liegt; nichts hochladen.

.EXAMPLE
  .\deploy\assets-upload.ps1 -Server ubuntu@1.2.3.4
.EXAMPLE
  .\deploy\assets-upload.ps1 -Pack onx-evp-c-pack2
#>
param(
    [string]$Server = $env:ISLANDV_VPS,
    [string[]]$Pack = @(),
    [switch]$All,
    [switch]$List
)
$ErrorActionPreference = 'Stop'
# -File übergibt eine Komma-Liste als einen Text – aufteilen
$Pack = @($Pack | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })

$root = Join-Path $PSScriptRoot 'assets-template'
$assets = Join-Path $root '[assets]'
$remoteBase = '~/fivem/data/resources'
$remoteTmp = '~/islandv-assets-upload.tar'

if (-not $Server) {
    Write-Host "Server fehlt: -Server ubuntu@<VPS-IP> angeben oder einmalig `$env:ISLANDV_VPS = 'ubuntu@<VPS-IP>' setzen." -ForegroundColor Red
    exit 1
}
if (-not (Test-Path -LiteralPath $assets)) {
    Write-Host "Ordner fehlt: $assets" -ForegroundColor Red
    exit 1
}

# Lokale Packs: Ordner mit fxmanifest.lua, als Pfad relativ zu assets-template mit / (z. B. [assets]/[cars]/islandv_cars)
function Get-LocalPacks {
    Get-ChildItem -LiteralPath $assets -Recurse -File -Filter 'fxmanifest.lua' |
        ForEach-Object { $_.Directory.FullName.Substring($root.Length + 1).Replace('\', '/') } |
        Sort-Object -Unique
}

# Packs auf dem Server (gleiche Schreibweise)
function Get-RemotePacks {
    $out = & ssh $Server "cd $remoteBase 2>/dev/null && find '[assets]' -name fxmanifest.lua -printf '%h\n' 2>/dev/null; true"
    if ($LASTEXITCODE -ne 0) { throw "Verbindung zu $Server fehlgeschlagen (ssh Exitcode $LASTEXITCODE)." }
    @($out | Where-Object { $_ } | ForEach-Object { $_.Trim() })
}

function Get-Leaf([string]$p) { ($p -split '/')[-1] }

$local = @(Get-LocalPacks)
Write-Host "Prüfe Server $Server …"
$remote = @(Get-RemotePacks)

if ($List) {
    foreach ($p in $local) {
        $state = if ($remote -contains $p) { 'auf dem Server' } else { 'FEHLT auf dem Server' }
        Write-Host ("{0,-70} {1}" -f $p, $state)
    }
    foreach ($p in $remote | Where-Object { $local -notcontains $_ }) { Write-Host ("{0,-70} nur auf dem Server" -f $p) }
    exit 0
}

if ($All) {
    $selected = $local
} elseif ($Pack.Count -gt 0) {
    $selected = @($local | Where-Object { $Pack -contains (Get-Leaf $_) })
    $unknown = @($Pack | Where-Object { $n = $_; -not ($local | Where-Object { (Get-Leaf $_) -eq $n }) })
    if ($unknown.Count) { Write-Host "Nicht gefunden (lokal): $($unknown -join ', ')" -ForegroundColor Yellow }
} else {
    $selected = @($local | Where-Object { $remote -notcontains $_ })
}

if ($selected.Count -eq 0) {
    Write-Host 'Nichts hochzuladen – alle Packs sind schon auf dem Server.' -ForegroundColor Green
    exit 0
}

Write-Host "Hochladen ($($selected.Count)):"
$selected | ForEach-Object { Write-Host "  $_" }

$tmp = Join-Path $env:TEMP ("islandv-assets-{0}.tar" -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
try {
    # Ohne Komprimierung: Modelle/Texturen sind schon komprimiert, gzip kostet nur Zeit
    & tar.exe -cf $tmp --exclude 'desktop.ini' --exclude 'Thumbs.db' -C $root @selected
    if ($LASTEXITCODE -ne 0) { throw "Archiv konnte nicht erstellt werden (tar Exitcode $LASTEXITCODE)." }
    $mb = [math]::Round((Get-Item -LiteralPath $tmp).Length / 1MB, 1)
    Write-Host "Archiv: $mb MB – lade hoch …"

    & scp $tmp "${Server}:$remoteTmp"
    if ($LASTEXITCODE -ne 0) { throw "Hochladen fehlgeschlagen (scp Exitcode $LASTEXITCODE)." }

    Write-Host 'Entpacke auf dem Server …'
    & ssh $Server "mkdir -p $remoteBase && tar -xf $remoteTmp -C $remoteBase && rm -f $remoteTmp"
    if ($LASTEXITCODE -ne 0) { throw "Entpacken auf dem Server fehlgeschlagen (ssh Exitcode $LASTEXITCODE). Archiv liegt noch unter $remoteTmp." }

    Write-Host "Fertig: $($selected.Count) Pack(s) hochgeladen. Jetzt den Server in txAdmin neu starten." -ForegroundColor Green
} finally {
    if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force }
}
