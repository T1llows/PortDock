param(
    [switch]$SkipBuild,
    [switch]$AllowPlaceholders,
    [string]$OutputDir = "dist-msix"
)

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$IconsDir = Join-Path $RepoRoot "src-tauri\icons"
$ManifestPath = Join-Path $RepoRoot "msix\Package.appxmanifest"
$ExePath = Join-Path $RepoRoot "src-tauri\target\release\portdock.exe"
$OutputRoot = if ([System.IO.Path]::IsPathRooted($OutputDir)) {
    $OutputDir
} else {
    Join-Path $RepoRoot $OutputDir
}
$StagingDir = Join-Path $OutputRoot "staging"
$AssetsDir = Join-Path $StagingDir "Assets"

function Get-PngDimensions {
    param([string]$FilePath)

    $bytes = [System.IO.File]::ReadAllBytes($FilePath)
    if ($bytes.Length -lt 24) {
        throw "File is too small to be a valid PNG: $FilePath"
    }
    $sig = @(137, 80, 78, 71, 13, 10, 26, 10)
    for ($i = 0; $i -lt 8; $i++) {
        if ($bytes[$i] -ne $sig[$i]) {
            throw "Invalid PNG signature: $FilePath"
        }
    }
    $width = ([int]$bytes[16] -shl 24) -bor ([int]$bytes[17] -shl 16) -bor ([int]$bytes[18] -shl 8) -bor [int]$bytes[19]
    $height = ([int]$bytes[20] -shl 24) -bor ([int]$bytes[21] -shl 16) -bor ([int]$bytes[22] -shl 8) -bor [int]$bytes[23]
    return [PSCustomObject]@{ Width = $width; Height = $height }
}

Write-Host "[1/5] Validating MSIX icon assets in $IconsDir..."
$RequiredIcons = @(
    @{ Name = "StoreLogo.png"; Width = 50; Height = 50 },
    @{ Name = "Square44x44Logo.png"; Width = 44; Height = 44 },
    @{ Name = "Square71x71Logo.png"; Width = 71; Height = 71 },
    @{ Name = "Square150x150Logo.png"; Width = 150; Height = 150 },
    @{ Name = "Square310x310Logo.png"; Width = 310; Height = 310 }
)
$AdditionalIcons = @(
    "Square89x89Logo.png",
    "Square107x107Logo.png",
    "Square142x142Logo.png",
    "Square284x284Logo.png"
)

foreach ($icon in $RequiredIcons) {
    $path = Join-Path $IconsDir $icon.Name
    if (-not (Test-Path $path)) {
        throw "Missing required MSIX icon: $path"
    }
    $dim = Get-PngDimensions -FilePath $path
    if ($dim.Width -ne $icon.Width -or $dim.Height -ne $icon.Height) {
        throw "Icon $($icon.Name) has size $($dim.Width)x$($dim.Height), expected $($icon.Width)x$($icon.Height)."
    }
    Write-Host "  OK $($icon.Name) ($($dim.Width)x$($dim.Height))"
}

foreach ($iconName in $AdditionalIcons) {
    $path = Join-Path $IconsDir $iconName
    if (-not (Test-Path $path)) {
        throw "Missing additional MSIX scale icon: $path"
    }
    $dim = Get-PngDimensions -FilePath $path
    Write-Host "  OK $iconName ($($dim.Width)x$($dim.Height))"
}

Write-Host "[2/5] Validating Package.appxmanifest..."
if (-not (Test-Path $ManifestPath)) {
    throw "Missing manifest template: $ManifestPath"
}
$manifestText = Get-Content -Path $ManifestPath -Raw -Encoding UTF8
$placeholders = @("YOUR_PACKAGE_NAME", "YOUR_PUBLISHER_CN", "YOUR_PUBLISHER_DISPLAY_NAME")
$foundPlaceholders = @($placeholders | Where-Object { $manifestText -like "*$_*" })
if ($foundPlaceholders.Count -gt 0 -and -not $AllowPlaceholders) {
    throw "Unresolved placeholders in msix\Package.appxmanifest: $($foundPlaceholders -join ', '). Replace them with values from Microsoft Partner Center -> Product identity (or pass -AllowPlaceholders for dry-run checks)."
}
if ($foundPlaceholders.Count -gt 0) {
    Write-Warning "Placeholders detected (allowed via -AllowPlaceholders): $($foundPlaceholders -join ', ')"
}

Write-Host "[3/5] Checking winapp CLI..."
$winapp = Get-Command winapp -ErrorAction SilentlyContinue
if (-not $winapp) {
    Write-Error "winapp CLI is not installed. Install it with: winget install microsoft.winappcli"
    exit 1
}
Write-Host "  Found winapp: $($winapp.Source)"

if (-not $SkipBuild) {
    Write-Host "[4/5] Building release executable (portdock.exe)..."
    Push-Location $RepoRoot
    try {
        npm.cmd run tauri build -- --no-bundle
        if ($LASTEXITCODE -ne 0) {
            throw "Tauri build failed with exit code $LASTEXITCODE"
        }
    } finally {
        Pop-Location
    }
} else {
    Write-Host "[4/5] Skipping build (-SkipBuild)."
}

if (-not (Test-Path $ExePath)) {
    throw "Release executable not found: $ExePath"
}

Write-Host "[5/5] Staging files and packing MSIX..."
if (Test-Path $StagingDir) {
    Remove-Item -Path $StagingDir -Recurse -Force
}
New-Item -ItemType Directory -Path $AssetsDir -Force | Out-Null

Copy-Item -Path $ExePath -Destination (Join-Path $StagingDir "portdock.exe") -Force
Copy-Item -Path $ManifestPath -Destination (Join-Path $StagingDir "Package.appxmanifest") -Force

foreach ($icon in $RequiredIcons) {
    Copy-Item -Path (Join-Path $IconsDir $icon.Name) -Destination (Join-Path $AssetsDir $icon.Name) -Force
}
foreach ($iconName in $AdditionalIcons) {
    Copy-Item -Path (Join-Path $IconsDir $iconName) -Destination (Join-Path $AssetsDir $iconName) -Force
}

[xml]$manifestXml = $manifestText
$version = $manifestXml.Package.Identity.Version
$msixOut = Join-Path $OutputRoot "PortDock_${version}_x64.msix"

& $winapp.Source pack $StagingDir --output $msixOut
if ($LASTEXITCODE -ne 0) {
    throw "winapp pack failed with exit code $LASTEXITCODE"
}

Write-Host "MSIX package created: $msixOut"
