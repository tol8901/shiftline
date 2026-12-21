# Windows 11 build, signing, and release process

This guide explains how to build, test, package, and optionally Authenticode-sign the Phase 1 Windows 11 desktop application (`src/` + `src-tauri/`).

## Prerequisites (Windows 11)

Because the frontend uses native ES modules (`frontendDist: "../src"`) with zero bundler, **Node.js is not required** to compile Shiftline. You only need:

1. **Rust toolchain (`rustup` + `cargo` + `rustc` >= 1.77):**
   ```powershell
   winget install --id Rustlang.Rustup -e
   ```
2. **Visual Studio C++ Build Tools** (Desktop development with C++ workload, Windows 10/11 SDK, MSVC x64 linker):
   ```powershell
   winget install --id Microsoft.VisualStudio.2022.BuildTools -e --override "--quiet --wait --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
   ```
3. **Tauri 2 CLI** (optional; only needed to generate the NSIS installer bundle — `cargo build --release` already compiles the standalone portable `shiftline.exe`):
   ```powershell
   cargo install tauri-cli --version "^2" --locked
   ```
4. **Microsoft Edge WebView2 Runtime:** Pre-installed on Windows 11.

## Running automated tests

Run the Rust unit & integration test suite (atomic writes, corruption preservation, backup retention, cloud-sync path guard, navigation lockdown):

```powershell
cargo test --manifest-path src-tauri/Cargo.toml
```

Run the zero-dependency frontend unit & scale test suite (all 14 `PASTE-PARSING.md` cases, shift/banner logic, handover formatting, and 100-customer / 1,000-ticket / 200-line paste benchmark via headless Microsoft Edge):

```powershell
powershell -ExecutionPolicy Bypass -File tests/run-frontend-tests.ps1
```

## Building the portable executable

```powershell
cargo build --release --manifest-path src-tauri/Cargo.toml
```

Output:
- `src-tauri/target/release/shiftline.exe` — Standalone portable Windows 11 executable (strictly local-only, stores data in `%LOCALAPPDATA%\Shiftline\`).

## Building the per-user NSIS installer (no admin required)

```powershell
cargo tauri build
```

Output:
- `src-tauri/target/release/shiftline.exe`
- `src-tauri/target/release/bundle/nsis/Shiftline_0.1.0_x64-setup.exe` (installs per-user into `%LOCALAPPDATA%\Programs\Shiftline\`, zero UAC prompt, `webviewInstallMode: skip`).

## Code signing (optional, recommended for enterprise IT)

Sign both the main executable and the NSIS installer with SHA-256 Authenticode and an RFC 3161 timestamp:

```powershell
signtool sign /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 /a src-tauri\target\release\shiftline.exe
signtool sign /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 /a src-tauri\target\release\bundle\nsis\Shiftline_0.1.0_x64-setup.exe
signtool verify /pa /v src-tauri\target\release\shiftline.exe
```

Generate checksums for manual distribution:

```powershell
Get-FileHash src-tauri\target\release\shiftline.exe, src-tauri\target\release\bundle\nsis\Shiftline_0.1.0_x64-setup.exe -Algorithm SHA256
```

## Troubleshooting

### `os error 4551: An Application Control policy has blocked this file`

Windows 11 **Smart App Control** or enterprise **WDAC / AppLocker** can block freshly compiled unsigned Rust build scripts (`src-tauri\target\debug\build\…\build_script_build.exe`). Build on a machine where Smart App Control is disabled or covered by an approved WDAC developer/Dev Drive policy (or on a CI `windows-latest` runner), and Authenticode-sign release binaries before running them on locked-down machines.

## Cross-platform CI & releases (Windows, macOS & Linux — GitHub Actions)

Shiftline includes GitHub Actions workflows optimized for free-tier runner usage (`concurrency` cancellation, `paths-ignore` for doc-only changes, and Rust dependency caching):

- **Security & SonarQube Gate (`.github/workflows/security-and-sonar.yml`):**
  - Runs SonarQube Cloud SAST scanning with a blocking Quality Gate (`SonarQube Quality Gate`) on every PR, push to `main`, and `v*` tag.
  - Runs `cargo clippy --all-targets --locked -- -D warnings`, `cargo test --locked`, and RustSec vulnerability auditing (`cargo audit`) on every PR, push to `main`, and `v*` tag.
- **CI (`.github/workflows/ci.yml`):**
  - Runs `cargo test --locked` on Linux (`ubuntu-22.04`) and Windows (`windows-latest`), plus `tests/run-frontend-tests.ps1` (unit + live-DOM E2E suite) on Windows.
  - Runs `test-macos` (`macos-latest`) on pull requests and manual `workflow_dispatch` (conserving 10× macOS runner minutes on routine commits).
- **Release (`.github/workflows/release.yml`):** Triggered by pushing a `v*` tag (e.g. `git tag v0.5.0 && git push origin v0.5.0`) or manually via **Actions → Release → Run workflow**:
  - **Mandatory pre-release gate:** Automatically runs both `sonarqube-gate` (SonarQube Quality Gate) and `rust-security-audit` (`cargo clippy -D warnings`, `cargo test`, `cargo audit`) before any platform build job starts — no `.exe`, `.dmg`, `.deb`, or `.rpm` artifact can be built or published if either check fails.
  - Builds Windows 11 `Shiftline_<ver>_x64-setup.exe` + portable `shiftline.exe` on `windows-latest`.
  - Builds macOS Universal `Shiftline_<ver>_universal.dmg` (`aarch64-apple-darwin` + `x86_64-apple-darwin`) on `macos-latest`.
  - Builds Ubuntu/Debian `Shiftline_<ver>_amd64.deb` on `ubuntu-22.04` (glibc 2.35) and runs a live Xvfb headless smoke test + screenshot.
  - Builds RHEL 10/Rocky 10/Alma 10/Fedora 40+ `Shiftline-<ver>-1.x86_64.rpm` inside a `fedora:40` container (`glibc 2.39`, `webkit2gtk4.1`) and verifies RPM installation.
  - Generates GitHub Artifact Attestations (`actions/attest-build-provenance@v4`) for all built installers/binaries, writes `SHA256SUMS` (plus GPG-signed `SHA256SUMS.asc` when `GPG_PRIVATE_KEY` is configured), and publishes all assets to the GitHub Release automatically.
  - Optional macOS signing & notarization activates automatically if `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, and `APPLE_TEAM_ID` repository secrets are configured.

## Pre-release verification

Before tagging a release (`git tag vX.Y.Z`), run the local pre-release security scan script:

```powershell
# Windows (PowerShell)
powershell -ExecutionPolicy Bypass -File scripts/local-security-scan.ps1
```

```bash
# macOS / Linux (Bash)
./scripts/local-security-scan.sh
```

The script verifies `cargo clippy --all-targets --locked -- -D warnings`, `cargo test --locked`, `cargo audit`, frontend tests (on Windows), and `sonar analyze secrets` (plus optional local Docker SonarQube scanning when `LOCAL_SONAR_TOKEN` is set). Once tagged and pushed, GitHub Actions automatically re-enforces SonarQube Cloud SAST and Rust security checks before publishing release artifacts.

Follow the full Windows 11 QA checklist in [WINDOWS-11-BEST-PRACTICES.md](WINDOWS-11-BEST-PRACTICES.md#windows-11-release-qa-checklist), including the Process Monitor zero-network check.
