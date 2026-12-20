param(
  [Parameter(Mandatory = $true)]
  [string]$TargetDir
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

function Get-NodeArch {
  $archValues = @($env:PROCESSOR_ARCHITECTURE, $env:PROCESSOR_ARCHITEW6432) | Where-Object { $_ }
  foreach ($val in $archValues) {
    if ($val.ToUpperInvariant() -eq 'ARM64') {
      return 'arm64'
    }
  }
  if (-not [Environment]::Is64BitOperatingSystem) {
    return 'x86'
  }
  return 'x64'
}

$targetFull = [System.IO.Path]::GetFullPath($TargetDir).TrimEnd('\', '/')
$parentDir = Split-Path -Parent $targetFull
if (-not (Test-Path -LiteralPath $parentDir)) {
  New-Item -ItemType Directory -Path $parentDir -Force | Out-Null
}

$arch = Get-NodeArch
$zipFileKey = "win-$arch-zip"
Write-Host "[Install] Erkannte Windows-Architektur: $arch"
Write-Host "[Install] Suche aktuelle Node.js LTS-Version (https://nodejs.org/dist/index.json)..."

$index = Invoke-RestMethod -Uri 'https://nodejs.org/dist/index.json' -TimeoutSec 30
$release = $index | Where-Object {
  $_.lts -and ($_.lts -ne $false) -and ($_.files -contains $zipFileKey)
} | Select-Object -First 1

if (-not $release) {
  throw "Keine passende Node.js LTS-Version fuer Architektur '$arch' gefunden."
}

$version = $release.version
$ltsName = $release.lts
$folderName = "node-$version-win-$arch"
$zipName = "$folderName.zip"
$baseUrl = "https://nodejs.org/dist/$version"
$zipUrl = "$baseUrl/$zipName"
$shaUrl = "$baseUrl/SHASUMS256.txt"

$tempRoot = Join-Path $parentDir ('.node-tmp-' + [Guid]::NewGuid().ToString('N'))
$zipPath = Join-Path $tempRoot $zipName
$extractDir = Join-Path $tempRoot 'extracted'

try {
  New-Item -ItemType Directory -Path $tempRoot -Force | Out-Null

  Write-Host "[Install] Lade Node.js $version (LTS: $ltsName) herunter..."
  Invoke-WebRequest -Uri $zipUrl -OutFile $zipPath -UseBasicParsing -TimeoutSec 180

  Write-Host "[Install] Lade Pruefsumme (SHASUMS256.txt) herunter..."
  $shaResponse = Invoke-WebRequest -Uri $shaUrl -UseBasicParsing -TimeoutSec 30
  $shaContent = if ($shaResponse.Content -is [byte[]]) {
    [System.Text.Encoding]::UTF8.GetString($shaResponse.Content)
  } else {
    [string]$shaResponse.Content
  }

  $expectedHash = $null
  foreach ($line in ($shaContent -split "`r?`n")) {
    $trimmed = $line.Trim()
    if (-not $trimmed) { continue }
    $parts = $trimmed -split '\s+', 2
    if ($parts.Length -eq 2 -and $parts[1].Trim() -eq $zipName) {
      $expectedHash = $parts[0].Trim().ToUpperInvariant()
      break
    }
  }

  if (-not $expectedHash) {
    throw "SHA-256-Pruefsumme fuer '$zipName' wurde in SHASUMS256.txt nicht gefunden."
  }

  $actualHash = (Get-FileHash -Path $zipPath -Algorithm SHA256).Hash.ToUpperInvariant()
  if ($actualHash -ne $expectedHash) {
    throw "SHA-256-Pruefsumme stimmt nicht ueberein! Erwartet: $expectedHash, Erhalten: $actualHash"
  }
  Write-Host "[Install] SHA-256-Pruefsumme erfolgreich verifiziert."

  Write-Host "[Install] Entpacke Node.js nach '$targetFull'..."
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [System.IO.Compression.ZipFile]::ExtractToDirectory($zipPath, $extractDir)

  $extractedFolder = Join-Path $extractDir $folderName
  $extractedNodeExe = Join-Path $extractedFolder 'node.exe'
  if (-not (Test-Path -LiteralPath $extractedNodeExe)) {
    throw "Entpacktes Archiv enthaelt kein node.exe unter: $extractedNodeExe"
  }

  if (Test-Path -LiteralPath $targetFull) {
    Remove-Item -LiteralPath $targetFull -Recurse -Force
  }

  try {
    Move-Item -LiteralPath $extractedFolder -Destination $targetFull -Force
  } catch {
    New-Item -ItemType Directory -Path $targetFull -Force | Out-Null
    Copy-Item -Path (Join-Path $extractedFolder '*') -Destination $targetFull -Recurse -Force
  }

  $finalNodeExe = Join-Path $targetFull 'node.exe'
  if (-not (Test-Path -LiteralPath $finalNodeExe)) {
    throw "Installation unvollstaendig: node.exe nicht gefunden unter $finalNodeExe"
  }

  Write-Host "[Install] Portables Node.js $version erfolgreich eingerichtet."
} finally {
  if (Test-Path -LiteralPath $tempRoot) {
    Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
}
