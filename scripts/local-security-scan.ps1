<#
.SYNOPSIS
  Local pre-release security, lint, test, and secret scan for Shiftline (Windows).
.DESCRIPTION
  Runs Cargo Clippy (-D warnings), Cargo unit/integration tests, cargo-audit (if installed),
  frontend unit & E2E tests, sonar-secrets scanning (if sonarqube-cli is installed), and
  optional local sonar-scanner against http://localhost:9000 when LOCAL_SONAR_TOKEN is set.
#>

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location $repoRoot

try {
  Write-Host '=== 1. Rust Clippy (all targets, -D warnings) ===' -ForegroundColor Cyan
  cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --locked -- -D warnings
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  Write-Host "`n=== 2. Rust Unit & Integration Tests ===" -ForegroundColor Cyan
  cargo test --manifest-path src-tauri/Cargo.toml --locked
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  Write-Host "`n=== 3. RustSec Dependency Audit (cargo-audit) ===" -ForegroundColor Cyan
  $hasAudit = (cargo --list | Select-String -Pattern '^\s+audit\b')
  if ($hasAudit) {
    cargo audit --file src-tauri/Cargo.lock
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  } else {
    Write-Warning 'cargo-audit is not installed. Install with: cargo install cargo-audit --locked'
  }

  Write-Host "`n=== 4. Frontend Unit, Scale & E2E Tests ===" -ForegroundColor Cyan
  powershell -ExecutionPolicy Bypass -File tests/run-frontend-tests.ps1
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  Write-Host "`n=== 5. Secret Scan (sonarqube-cli) ===" -ForegroundColor Cyan
  $sonarCmd = Get-Command sonar.exe -ErrorAction SilentlyContinue
  if (-not $sonarCmd) {
    $fallbackSonar = Join-Path $env:LOCALAPPDATA 'sonarqube-cli\bin\sonar.exe'
    if (Test-Path $fallbackSonar) { $sonarCmd = $fallbackSonar }
  }
  if ($sonarCmd) {
    & $sonarCmd analyze secrets src src-tauri/src .github docs scripts
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  } else {
    Write-Warning 'sonarqube-cli (sonar.exe) not found. Install via https://github.com/SonarSource/sonarqube-cli'
  }

  if (-not [string]::IsNullOrWhiteSpace($env:LOCAL_SONAR_TOKEN)) {
    Write-Host "`n=== 6. Local SonarQube Scan (http://localhost:9000) ===" -ForegroundColor Cyan
    $scanner = Get-Command sonar-scanner -ErrorAction SilentlyContinue
    if ($scanner) {
      & $scanner.Source `
        "-Dsonar.host.url=http://localhost:9000" `
        "-Dsonar.token=$($env:LOCAL_SONAR_TOKEN)"
      if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } else {
      Write-Warning 'LOCAL_SONAR_TOKEN is set, but sonar-scanner is not on PATH.'
    }
  } else {
    Write-Host "`nTip: Set LOCAL_SONAR_TOKEN to also run sonar-scanner against a local Docker sonarqube:community server (http://localhost:9000)." -ForegroundColor DarkGray
  }

  Write-Host "`nALL LOCAL SECURITY CHECKS PASSED." -ForegroundColor Green
} finally {
  Pop-Location
}
