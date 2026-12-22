<#
.SYNOPSIS
    Builds an unsigned Windows 10/11 x64 MSIX package for Shiftline (Microsoft Store ready).

.DESCRIPTION
    Assembles a staged MSIX directory from the compiled Tauri release binary (`shiftline.exe`),
    renders high-DPI PNG visual assets from `src-tauri/icons/icon.png`, compiles `resources.pri`
    with `makepri.exe`, and packs the final `.msix` using `makeappx.exe` from the Windows 10/11 SDK.

    For Microsoft Store submission, upload the resulting unsigned `.msix` directly to Partner Center
    (Microsoft automatically signs the package with its trusted Store certificate upon ingestion).

.PARAMETER Store
    Enforces strict Microsoft Store submission checks: requires non-placeholder Partner Center
    PackageName, Publisher (CN=...), and PublisherDisplayName (via parameters or MSIX_* env vars).

.PARAMETER PackageName
    Exact `Package/Identity/Name` from Microsoft Partner Center (or env:MSIX_PACKAGE_NAME).

.PARAMETER Publisher
    Exact `Package/Identity/Publisher` from Microsoft Partner Center (or env:MSIX_PUBLISHER).

.PARAMETER PublisherDisplayName
    Exact `PublisherDisplayName` from Microsoft Partner Center (or env:MSIX_PUBLISHER_DISPLAY_NAME).

.PARAMETER Version
    Optional 4-part MSIX version (e.g. 0.5.1.0). Defaults to `<tauri.conf.json version>.0`.

.PARAMETER SkipCargoBuild
    Reuses existing `src-tauri/target/release/shiftline.exe` instead of running `cargo build --release`.

.PARAMETER OutputDir
    Directory where the `.msix` package is written. Defaults to `src-tauri/target/msix`.

.EXAMPLE
    # Build a local unsigned test MSIX using existing release binary:
    powershell -ExecutionPolicy Bypass -File scripts\build-msix.ps1 -SkipCargoBuild

.EXAMPLE
    # Build a Microsoft Store upload-ready MSIX using Partner Center identity values:
    powershell -ExecutionPolicy Bypass -File scripts\build-msix.ps1 -Store `
      -PackageName "12345tol8901.Shiftline" `
      -Publisher "CN=XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX" `
      -PublisherDisplayName "tol8901"
#>

[CmdletBinding()]
param(
    [switch]$Store,
    [string]$PackageName = $env:MSIX_PACKAGE_NAME,
    [string]$Publisher = $env:MSIX_PUBLISHER,
    [string]$PublisherDisplayName = $env:MSIX_PUBLISHER_DISPLAY_NAME,
    [string]$Version = "",
    [switch]$SkipCargoBuild,
    [string]$OutputDir = ""
)

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$TauriDir = Join-Path $RepoRoot "src-tauri"
$TauriConfPath = Join-Path $TauriDir "tauri.conf.json"
$ManifestTemplatePath = Join-Path $RepoRoot "docs\packaging\msix\AppxManifest.template.xml"
$SourceIconPath = Join-Path $TauriDir "icons\icon.png"
$ReleaseExePath = Join-Path $TauriDir "target\release\shiftline.exe"

if ([string]::IsNullOrWhiteSpace($OutputDir)) {
    $OutputDir = Join-Path $TauriDir "target\msix"
}

function Find-WindowsSdkTool {
    param([Parameter(Mandatory)][string]$ToolName)

    $fromPath = Get-Command $ToolName -ErrorAction SilentlyContinue
    if ($fromPath) {
        return $fromPath.Source
    }

    $sdkRoot = "C:\Program Files (x86)\Windows Kits\10\bin"
    if (Test-Path $sdkRoot) {
        $candidates = Get-ChildItem -Path $sdkRoot -Directory |
            Sort-Object Name -Descending |
            ForEach-Object { Join-Path $_.FullName "x64\$ToolName" } |
            Where-Object { Test-Path $_ }
        if ($candidates) {
            return ($candidates | Select-Object -First 1)
        }
    }

    throw "Could not locate '$ToolName'. Install the Windows 10/11 SDK (e.g. via Visual Studio Installer or winget install Microsoft.WindowsSDK.10.0.26100)."
}

function Escape-XmlAttribute {
    param([Parameter(Mandatory)][string]$Value)
    return [System.Security.SecurityElement]::Escape($Value)
}

function New-ResizedIconPng {
    param(
        [Parameter(Mandatory)][System.Drawing.Image]$SourceImage,
        [Parameter(Mandatory)][string]$DestinationPath,
        [Parameter(Mandatory)][int]$Width,
        [Parameter(Mandatory)][int]$Height,
        [double]$PaddingRatio = 0.0
    )

    $bmp = New-Object System.Drawing.Bitmap($Width, $Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    try {
        $gfx = [System.Drawing.Graphics]::FromImage($bmp)
        try {
            $gfx.Clear([System.Drawing.Color]::Transparent)
            $gfx.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceOver
            $gfx.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
            $gfx.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $gfx.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
            $gfx.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

            $padX = [int][Math]::Round($Width * $PaddingRatio)
            $padY = [int][Math]::Round($Height * $PaddingRatio)
            $availW = [Math]::Max(1, $Width - (2 * $padX))
            $availH = [Math]::Max(1, $Height - (2 * $padY))
            $side = [Math]::Min($availW, $availH)
            $offsetX = [int][Math]::Floor(($Width - $side) / 2.0)
            $offsetY = [int][Math]::Floor(($Height - $side) / 2.0)

            $destRect = New-Object System.Drawing.Rectangle($offsetX, $offsetY, $side, $side)
            $gfx.DrawImage($SourceImage, $destRect)
        } finally {
            $gfx.Dispose()
        }
        $bmp.Save($DestinationPath, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
        $bmp.Dispose()
    }
}

# 1. Resolve version from tauri.conf.json
$tauriConf = Get-Content -Path $TauriConfPath -Raw | ConvertFrom-Json
if ([string]::IsNullOrWhiteSpace($Version)) {
    $baseVer = [string]$tauriConf.version
    if ($baseVer -match '^\d+\.\d+\.\d+$') {
        $Version = "$baseVer.0"
    } elseif ($baseVer -match '^\d+\.\d+\.\d+\.\d+$') {
        $Version = $baseVer
    } else {
        throw "Unsupported version '$baseVer' in $TauriConfPath. Pass -Version X.Y.Z.0 explicitly."
    }
}

if ($Version -notmatch '^\d+\.\d+\.\d+\.\d+$') {
    throw "MSIX Version must be 4 numeric parts (X.Y.Z.0), got '$Version'."
}
if ($Store -and -not $Version.EndsWith(".0")) {
    throw "Microsoft Store requires the 4th MSIX version segment to be 0 (e.g. 0.5.1.0), got '$Version'."
}

# 2. Resolve identity metadata
if ($Store) {
    if ([string]::IsNullOrWhiteSpace($PackageName) -or
        [string]::IsNullOrWhiteSpace($Publisher) -or
        [string]::IsNullOrWhiteSpace($PublisherDisplayName)) {
        throw "Store build requires -PackageName, -Publisher, and -PublisherDisplayName (or MSIX_PACKAGE_NAME, MSIX_PUBLISHER, MSIX_PUBLISHER_DISPLAY_NAME env vars) copied verbatim from Microsoft Partner Center > Product identity."
    }
    if ($Publisher -notmatch '^CN=') {
        throw "Partner Center Publisher must start with 'CN=' (e.g. 'CN=XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX')."
    }
} else {
    if ([string]::IsNullOrWhiteSpace($PackageName)) { $PackageName = "tol8901.Shiftline.Dev" }
    if ([string]::IsNullOrWhiteSpace($Publisher)) { $Publisher = "CN=tol8901" }
    if ([string]::IsNullOrWhiteSpace($PublisherDisplayName)) { $PublisherDisplayName = "tol8901" }
}

# 3. Locate Windows SDK tools
$makeAppx = Find-WindowsSdkTool -ToolName "makeappx.exe"
$makePri = Find-WindowsSdkTool -ToolName "makepri.exe"
Write-Host "Using makeappx: $makeAppx" -ForegroundColor Cyan
Write-Host "Using makepri : $makePri" -ForegroundColor Cyan

# 4. Build release binary unless skipped
if (-not $SkipCargoBuild) {
    Write-Host "`nBuilding Shiftline release binary..." -ForegroundColor Cyan
    Push-Location $TauriDir
    try {
        cargo build --release
        if ($LASTEXITCODE -ne 0) {
            throw "cargo build --release failed with exit code $LASTEXITCODE"
        }
    } finally {
        Pop-Location
    }
}

if (-not (Test-Path $ReleaseExePath)) {
    throw "Release binary not found at '$ReleaseExePath'. Run without -SkipCargoBuild first."
}
if (-not (Test-Path $SourceIconPath)) {
    throw "Source icon not found at '$SourceIconPath'."
}
if (-not (Test-Path $ManifestTemplatePath)) {
    throw "AppxManifest template not found at '$ManifestTemplatePath'."
}

# 5. Prepare clean staging folder
$StagingDir = Join-Path $OutputDir "staging"
$AssetsDir = Join-Path $StagingDir "Assets"
if (Test-Path $StagingDir) {
    Remove-Item -Path $StagingDir -Recurse -Force
}
New-Item -ItemType Directory -Path $AssetsDir -Force | Out-Null
New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null

# Copy executable
Copy-Item -Path $ReleaseExePath -Destination (Join-Path $StagingDir "shiftline.exe") -Force

# Render AppxManifest.xml
$manifestXml = Get-Content -Path $ManifestTemplatePath -Raw
$manifestXml = $manifestXml.Replace("__PACKAGE_NAME__", (Escape-XmlAttribute $PackageName))
$manifestXml = $manifestXml.Replace("__PACKAGE_PUBLISHER__", (Escape-XmlAttribute $Publisher))
$manifestXml = $manifestXml.Replace("__PACKAGE_VERSION__", (Escape-XmlAttribute $Version))
$manifestXml = $manifestXml.Replace("__PUBLISHER_DISPLAY_NAME__", (Escape-XmlAttribute $PublisherDisplayName))
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText((Join-Path $StagingDir "AppxManifest.xml"), $manifestXml, $utf8NoBom)

# 6. Generate crisp MSIX visual assets from icon.png (512x512)
Write-Host "Generating MSIX visual assets from $SourceIconPath..." -ForegroundColor Cyan
Add-Type -AssemblyName System.Drawing
$sourceImage = [System.Drawing.Image]::FromFile($SourceIconPath)
try {
    $assetSpecs = @(
        # StoreLogo (App Installer / Store metadata)
        @{ Name = "StoreLogo.scale-100.png"; W = 50; H = 50; Pad = 0.04 },
        @{ Name = "StoreLogo.scale-125.png"; W = 63; H = 63; Pad = 0.04 },
        @{ Name = "StoreLogo.scale-150.png"; W = 75; H = 75; Pad = 0.04 },
        @{ Name = "StoreLogo.scale-200.png"; W = 100; H = 100; Pad = 0.04 },
        @{ Name = "StoreLogo.scale-400.png"; W = 200; H = 200; Pad = 0.04 },

        # Square44x44Logo (Taskbar, Start All Apps, Search) + unplated targetsize variants
        @{ Name = "Square44x44Logo.scale-100.png"; W = 44; H = 44; Pad = 0.04 },
        @{ Name = "Square44x44Logo.scale-125.png"; W = 55; H = 55; Pad = 0.04 },
        @{ Name = "Square44x44Logo.scale-150.png"; W = 66; H = 66; Pad = 0.04 },
        @{ Name = "Square44x44Logo.scale-200.png"; W = 88; H = 88; Pad = 0.04 },
        @{ Name = "Square44x44Logo.scale-400.png"; W = 176; H = 176; Pad = 0.04 },
        @{ Name = "Square44x44Logo.targetsize-16.png"; W = 16; H = 16; Pad = 0.0 },
        @{ Name = "Square44x44Logo.targetsize-24.png"; W = 24; H = 24; Pad = 0.0 },
        @{ Name = "Square44x44Logo.targetsize-32.png"; W = 32; H = 32; Pad = 0.0 },
        @{ Name = "Square44x44Logo.targetsize-48.png"; W = 48; H = 48; Pad = 0.0 },
        @{ Name = "Square44x44Logo.targetsize-256.png"; W = 256; H = 256; Pad = 0.0 },
        @{ Name = "Square44x44Logo.targetsize-16_altform-unplated.png"; W = 16; H = 16; Pad = 0.0 },
        @{ Name = "Square44x44Logo.targetsize-24_altform-unplated.png"; W = 24; H = 24; Pad = 0.0 },
        @{ Name = "Square44x44Logo.targetsize-32_altform-unplated.png"; W = 32; H = 32; Pad = 0.0 },
        @{ Name = "Square44x44Logo.targetsize-48_altform-unplated.png"; W = 48; H = 48; Pad = 0.0 },
        @{ Name = "Square44x44Logo.targetsize-256_altform-unplated.png"; W = 256; H = 256; Pad = 0.0 },

        # Square150x150Logo (Medium Tile & Primary Storefront Listing Icon)
        @{ Name = "Square150x150Logo.scale-100.png"; W = 150; H = 150; Pad = 0.14 },
        @{ Name = "Square150x150Logo.scale-125.png"; W = 188; H = 188; Pad = 0.14 },
        @{ Name = "Square150x150Logo.scale-150.png"; W = 225; H = 225; Pad = 0.14 },
        @{ Name = "Square150x150Logo.scale-200.png"; W = 300; H = 300; Pad = 0.14 },
        @{ Name = "Square150x150Logo.scale-400.png"; W = 600; H = 600; Pad = 0.14 },

        # SmallTile (Square71x71Logo)
        @{ Name = "SmallTile.scale-100.png"; W = 71; H = 71; Pad = 0.14 },
        @{ Name = "SmallTile.scale-125.png"; W = 89; H = 89; Pad = 0.14 },
        @{ Name = "SmallTile.scale-150.png"; W = 107; H = 107; Pad = 0.14 },
        @{ Name = "SmallTile.scale-200.png"; W = 142; H = 142; Pad = 0.14 },
        @{ Name = "SmallTile.scale-400.png"; W = 284; H = 284; Pad = 0.14 },

        # Wide310x150Logo
        @{ Name = "Wide310x150Logo.scale-100.png"; W = 310; H = 150; Pad = 0.14 },
        @{ Name = "Wide310x150Logo.scale-125.png"; W = 388; H = 188; Pad = 0.14 },
        @{ Name = "Wide310x150Logo.scale-150.png"; W = 465; H = 225; Pad = 0.14 },
        @{ Name = "Wide310x150Logo.scale-200.png"; W = 620; H = 300; Pad = 0.14 },
        @{ Name = "Wide310x150Logo.scale-400.png"; W = 1240; H = 600; Pad = 0.14 }
    )

    foreach ($spec in $assetSpecs) {
        $dest = Join-Path $AssetsDir $spec.Name
        New-ResizedIconPng -SourceImage $sourceImage -DestinationPath $dest -Width $spec.W -Height $spec.H -PaddingRatio $spec.Pad
    }
} finally {
    $sourceImage.Dispose()
}

# 7. Compile a single merged resources.pri for multi-scale assets (single .msix, no split resource packages)
Write-Host "Generating resources.pri..." -ForegroundColor Cyan
$PriConfigPath = Join-Path $OutputDir "priconfig.xml"
$PriOutputPath = Join-Path $OutputDir "resources.pri"
if (Test-Path $PriOutputPath) {
    Remove-Item -Path $PriOutputPath -Force
}
& $makePri createconfig /cf $PriConfigPath /dq en-US /pv 10.0.0 /o
if ($LASTEXITCODE -ne 0) {
    throw "makepri createconfig failed with exit code $LASTEXITCODE"
}

# Remove <packaging> auto-split block so all scale qualifiers merge into a single resources.pri
[xml]$priXml = Get-Content -Path $PriConfigPath -Raw
$packagingNode = $priXml.SelectSingleNode("//packaging")
if ($packagingNode -and $packagingNode.ParentNode) {
    [void]$packagingNode.ParentNode.RemoveChild($packagingNode)
    $priXml.Save($PriConfigPath)
}

& $makePri new /pr $StagingDir /cf $PriConfigPath /mn (Join-Path $StagingDir "AppxManifest.xml") /of $PriOutputPath /o
if ($LASTEXITCODE -ne 0) {
    throw "makepri new failed with exit code $LASTEXITCODE"
}
Copy-Item -Path $PriOutputPath -Destination (Join-Path $StagingDir "resources.pri") -Force

# 8. Pack unsigned MSIX
$modeSuffix = if ($Store) { "store" } else { "dev" }
$MsixPath = Join-Path $OutputDir "Shiftline_${Version}_x64_${modeSuffix}.msix"
Write-Host "Packing MSIX -> $MsixPath" -ForegroundColor Cyan
& $makeAppx pack /o /v /d $StagingDir /p $MsixPath
if ($LASTEXITCODE -ne 0) {
    throw "makeappx pack failed with exit code $LASTEXITCODE"
}

$item = Get-Item $MsixPath
$hash = (Get-FileHash -Path $MsixPath -Algorithm SHA256).Hash
$sizeMb = [Math]::Round($item.Length / 1MB, 2)

Write-Host "`n=============================================" -ForegroundColor Green
Write-Host "MSIX package built successfully!" -ForegroundColor Green
Write-Host "  File     : $($item.FullName)"
Write-Host "  Size     : $sizeMb MB ($($item.Length) bytes)"
Write-Host "  SHA-256  : $hash"
Write-Host "  Identity : $PackageName | $Publisher | v$Version"
if ($Store) {
    Write-Host "  Mode     : Microsoft Store (upload this UNSIGNED .msix directly to Partner Center)" -ForegroundColor Yellow
} else {
    Write-Host "  Mode     : Local dev test (re-run with -Store and Partner Center identity values before uploading)" -ForegroundColor Yellow
}
Write-Host "=============================================" -ForegroundColor Green
