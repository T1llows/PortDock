param(
    [switch]$Debug,
    [switch]$SkipSign,
    [string]$Target = "aarch64",
    [string]$OutputDir = "dist-android"
)

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$TauriConfigPath = Join-Path $RepoRoot "src-tauri\tauri.conf.json"
$OutputRoot = if ([System.IO.Path]::IsPathRooted($OutputDir)) {
    $OutputDir
} else {
    Join-Path $RepoRoot $OutputDir
}

function Resolve-EnvDir {
    param(
        [string]$EnvName,
        [string[]]$Candidates
    )
    $current = [Environment]::GetEnvironmentVariable($EnvName)
    if ($current -and (Test-Path $current)) {
        return $current
    }
    foreach ($candidate in $Candidates) {
        if ($candidate -and (Test-Path $candidate)) {
            return $candidate
        }
    }
    return $null
}

Write-Host "[1/5] Validating Android build environment..."

$JavaCandidates = @()
if (Test-Path "C:\Program Files\Microsoft") {
    $JavaCandidates += Get-ChildItem "C:\Program Files\Microsoft" -Directory -Filter "jdk-17*" -ErrorAction SilentlyContinue | Select-Object -ExpandProperty FullName
    $JavaCandidates += Get-ChildItem "C:\Program Files\Microsoft" -Directory -Filter "jdk-*" -ErrorAction SilentlyContinue | Select-Object -ExpandProperty FullName
}
$JavaCandidates += @(
    "C:\Program Files\Android\Android Studio\jbr",
    "C:\Program Files\Eclipse Adoptium\jdk-17"
)
$JavaHome = Resolve-EnvDir -EnvName "JAVA_HOME" -Candidates $JavaCandidates
if (-not $JavaHome) {
    throw "JAVA_HOME is not set and no JDK installation was found. Install JDK 17 and set JAVA_HOME."
}
$env:JAVA_HOME = $JavaHome
Write-Host "  OK JAVA_HOME = $env:JAVA_HOME"

$AndroidCandidates = @(
    $env:ANDROID_SDK_ROOT,
    (Join-Path $env:LOCALAPPDATA "Android\Sdk"),
    "C:\Android\Sdk"
)
$AndroidHome = Resolve-EnvDir -EnvName "ANDROID_HOME" -Candidates $AndroidCandidates
if (-not $AndroidHome) {
    throw "ANDROID_HOME is not set and no Android SDK was found at %LOCALAPPDATA%\Android\Sdk."
}
$env:ANDROID_HOME = $AndroidHome
$env:ANDROID_SDK_ROOT = $AndroidHome
Write-Host "  OK ANDROID_HOME = $env:ANDROID_HOME"

$NdkRoot = Join-Path $env:ANDROID_HOME "ndk"
$NdkCandidates = @()
if (Test-Path $NdkRoot) {
    $NdkCandidates += Get-ChildItem $NdkRoot -Directory -ErrorAction SilentlyContinue |
        Sort-Object Name -Descending |
        Select-Object -ExpandProperty FullName
}
$NdkHome = Resolve-EnvDir -EnvName "NDK_HOME" -Candidates $NdkCandidates
if (-not $NdkHome) {
    throw "NDK_HOME is not set and no Android NDK was found under $NdkRoot."
}
$env:NDK_HOME = $NdkHome
Write-Host "  OK NDK_HOME = $env:NDK_HOME"

# Ensure JDK bin and platform-tools are visible on PATH for this session.
$env:PATH = "$(Join-Path $env:JAVA_HOME 'bin');$(Join-Path $env:ANDROID_HOME 'platform-tools');$env:PATH"

# Import MSVC environment (link.exe) for Rust host build scripts / proc-macros if missing.
if (-not (Get-Command link.exe -ErrorAction SilentlyContinue)) {
    $vcvars = $null
    $vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
    if (Test-Path $vswhere) {
        $vsInstall = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath 2>$null
        if ($vsInstall) {
            $candidate = Join-Path $vsInstall "VC\Auxiliary\Build\vcvars64.bat"
            if (Test-Path $candidate) { $vcvars = $candidate }
        }
    }
    if (-not $vcvars) {
        foreach ($fallback in @(
            "C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\VC\Auxiliary\Build\vcvars64.bat",
            "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat",
            "C:\Program Files\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat"
        )) {
            if (Test-Path $fallback) { $vcvars = $fallback; break }
        }
    }
    if ($vcvars) {
        Write-Host "  Loading MSVC tools from $vcvars..."
        $envDump = cmd.exe /s /c "`"$vcvars`" >nul 2>&1 && set"
        foreach ($line in $envDump) {
            $eq = $line.IndexOf('=')
            if ($eq -gt 0) {
                $name = $line.Substring(0, $eq)
                $val = $line.Substring($eq + 1)
                if ($name -in @("PATH", "Path", "INCLUDE", "LIB", "LIBPATH", "VCToolsInstallDir", "WindowsSdkDir", "WindowsSDKVersion")) {
                    [Environment]::SetEnvironmentVariable($name, $val, "Process")
                }
            }
        }
    } else {
        Write-Warning "MSVC link.exe not found; host build scripts may fail if Visual Studio Build Tools are not in PATH."
    }
}

$RustTarget = switch ($Target) {
    "aarch64" { "aarch64-linux-android" }
    "armv7"   { "armv7-linux-androideabi" }
    "i686"    { "i686-linux-android" }
    "x86_64"  { "x86_64-linux-android" }
    default   { $Target }
}

Write-Host "[2/5] Checking Rust target '$RustTarget'..."
$installedTargets = rustup target list --installed
if ($LASTEXITCODE -ne 0) {
    throw "Failed to run 'rustup target list --installed'."
}
if (-not ($installedTargets -contains $RustTarget)) {
    throw "Rust target '$RustTarget' is not installed. Run: rustup target add $RustTarget"
}
Write-Host "  OK $RustTarget installed"

$tauriConfig = Get-Content -Path $TauriConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
$appVersion = $tauriConfig.version
Write-Host "[3/5] Building PortDock v$appVersion APK ($Target)..."

$buildArgs = @("run", "tauri", "android", "build", "--", "--apk", "--target", $Target)
if ($Debug) {
    $buildArgs += "--debug"
}

Push-Location $RepoRoot
try {
    & npm.cmd @buildArgs
    if ($LASTEXITCODE -ne 0) {
        throw "Tauri Android build failed with exit code $LASTEXITCODE"
    }
} finally {
    Pop-Location
}

Write-Host "[4/5] Locating generated APK..."
$apkRoot = Join-Path $RepoRoot "src-tauri\gen\android\app\build\outputs\apk"
if (-not (Test-Path $apkRoot)) {
    throw "APK output directory not found: $apkRoot"
}

$apkPattern = if ($Debug) { "*debug*.apk" } else { "*release*.apk" }
$apkFiles = Get-ChildItem -Path $apkRoot -Recurse -Filter $apkPattern |
    Sort-Object LastWriteTime -Descending
if ($apkFiles.Count -eq 0) {
    $apkFiles = Get-ChildItem -Path $apkRoot -Recurse -Filter "*.apk" |
        Sort-Object LastWriteTime -Descending
}
if ($apkFiles.Count -eq 0) {
    throw "No APK file was generated under $apkRoot"
}

$sourceApk = $apkFiles[0].FullName
Write-Host "  Found: $sourceApk"

if (-not (Test-Path $OutputRoot)) {
    New-Item -ItemType Directory -Path $OutputRoot -Force | Out-Null
}

$archLabel = if ($Target -eq "aarch64") { "arm64" } else { $Target }
$modeLabel = if ($Debug) { "-debug" } else { "" }
$finalApk = Join-Path $OutputRoot "PortDock_${appVersion}_${archLabel}${modeLabel}.apk"

$isUnsigned = $sourceApk -match "unsigned\.apk$"
if ($isUnsigned -and -not $SkipSign) {
    Write-Host "[5/5] Signing unsigned APK with local keystore (outside repo)..."
    $buildToolsRoot = Join-Path $env:ANDROID_HOME "build-tools"
    $apksigner = Get-ChildItem -Path $buildToolsRoot -Recurse -Filter "apksigner.bat" -ErrorAction SilentlyContinue |
        Sort-Object FullName -Descending |
        Select-Object -First 1 -ExpandProperty FullName
    if (-not $apksigner) {
        throw "apksigner.bat not found under $buildToolsRoot"
    }

    $keytool = Join-Path $env:JAVA_HOME "bin\keytool.exe"
    if (-not (Test-Path $keytool)) {
        throw "keytool.exe not found at $keytool"
    }

    $keyDir = Join-Path $env:USERPROFILE ".portdock-keys"
    $keystorePath = Join-Path $keyDir "portdock-release.keystore"
    $keyAlias = "portdock"
    $storePass = if ($env:PORTDOCK_KEYSTORE_PASS) { $env:PORTDOCK_KEYSTORE_PASS } else { "portdock-local-dev" }

    if (-not (Test-Path $keystorePath)) {
        New-Item -ItemType Directory -Path $keyDir -Force | Out-Null
        Write-Host "  Creating local signing keystore at $keystorePath..."
        & $keytool -genkeypair -v `
            -keystore $keystorePath `
            -alias $keyAlias `
            -keyalg RSA `
            -keysize 2048 `
            -validity 10000 `
            -storepass $storePass `
            -keypass $storePass `
            -dname "CN=PortDock, O=PortDock, C=US"
        if ($LASTEXITCODE -ne 0) {
            throw "keytool failed with exit code $LASTEXITCODE"
        }
    }

    & $apksigner sign `
        --ks $keystorePath `
        --ks-key-alias $keyAlias `
        --ks-pass "pass:$storePass" `
        --key-pass "pass:$storePass" `
        --out $finalApk `
        $sourceApk
    if ($LASTEXITCODE -ne 0) {
        throw "apksigner failed with exit code $LASTEXITCODE"
    }

    & $apksigner verify --print-certs $finalApk | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "APK signature verification failed for $finalApk"
    }
    Write-Host "  OK Signature verified with apksigner"
} else {
    Write-Host "[5/5] Copying APK to output folder..."
    Copy-Item -Path $sourceApk -Destination $finalApk -Force
}

$sizeMb = [Math]::Round(((Get-Item $finalApk).Length / 1MB), 2)
Write-Host ""
Write-Host "Build complete! APK ready ($sizeMb MB):"
Write-Host "  $finalApk"
