# Shiftline — Security & IT Review Fact Sheet

This one-page summary supports company IT and security approval for installing **Shiftline** on managed Windows 11 endpoints.

## Overview

- **Purpose:** Personal, local-only shift notepad for MSP engineers to track open tickets pasted as plain text.
- **Architecture:** Tauri 2 desktop shell (Rust backend + Windows 11 built-in Microsoft Edge WebView2 UI).
- **PSA integration:** None. Shiftline has no API connections, credential stores, email readers, or scrapers.

## Network & Privacy Guarantees (NFR-L1, NFR-L2, NFR-L5)

| Control | Implementation |
|---|---|
| **Outbound network traffic** | **Zero.** No sync, no telemetry, no analytics, no crash reporting, no automatic update checks, no remote fonts or CDNs. |
| **Content Security Policy** | `default-src 'self'; connect-src 'none'; img-src 'self' data:; font-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'` |
| **WebView navigation lock** | Native Rust `on_navigation` guard rejects any navigation outside local Tauri origins (`http://tauri.localhost`, `tauri://`, `about:blank`). |
| **Plugin surface** | Only `core:default` capability on `main` window + native OS file/folder dialogs (`tauri-plugin-dialog`) and single-instance mutex (`tauri-plugin-single-instance`). No `tauri-plugin-http`, `tauri-plugin-fs`, `tauri-plugin-shell`, or `tauri-plugin-updater`. |
| **Opt-in Local Backup & Restore** | Disabled (`Off`) by default. Users may manually export or enable scheduled backups to a chosen directory in either **Encrypted (`.slbak`, recommended default)** using pure-Rust `Argon2id` + `XChaCha20-Poly1305` (with zero hardcoded keys and zero plaintext customer/ticket metadata leaks) or **Unencrypted (`.json`)** with a `SHA-256` integrity checksum and explicit plaintext warning. All writes use symlink-hardened atomic temp-file creation (`create_new`) and rename; directory scans/pruning never follow symlinks. Shiftline performs write-only local filesystem exports and never makes cloud API or network calls. |
| **OS Credential Store (Optional)** | Used **only** when the user explicitly enables scheduled **encrypted** backups: caches the user's passphrase or Recovery Key locally via Windows Credential Manager, macOS Keychain, or Linux Secret Service (`org.freedesktop.secrets` over local Unix D-Bus socket — zero network sockets). Gracefully falls back when unavailable on minimal Linux desktops. |
| **Cloud-sync protection (NFR-L4)** | Live state (`data.json`) defaults strictly to non-roaming local app data (`%LOCALAPPDATA%` / `~/Library/Application Support` / `~/.local/share`). Selecting a cloud-synced folder (OneDrive, Dropbox, Google Drive, iCloud, Linux GVFS) displays encrypted reassurance in `.slbak` mode or requires explicit warning confirmation in unencrypted `.json` mode. |
| **Unix file permissions** | On macOS and Linux, Shiftline writes `data.json`, `backup-config.json`, `data.pre-restore.json`, and backup files with `0600` (`rw-------`) owner-only permissions. |
| **Updates** | Manual only — the app never downloads, checks in the background, or self-updates. Clicking the optional **Check for updates ↗** button in Settings hands off a hardcoded GitHub Releases URL (`https://github.com/tol8901/shiftline/releases/latest`) to the user's external OS browser; `shiftline.exe` itself compiles zero HTTP clients and makes zero network requests. |

## Filesystem, Registry & Privilege Footprint (NFR-L3, NFR-I1)

- **Admin privileges required:** **None** on Windows (per-user NSIS installer) or macOS (drag `Shiftline.app` to `~/Applications` or `/Applications`). On Linux, standard package managers (`apt` / `dnf`) install the `.deb` / `.rpm` system-wide into `/usr/bin/shiftline`.
- **Program installation path:**
  - Windows 11: `%LOCALAPPDATA%\Programs\Shiftline\`
  - macOS: `/Applications/Shiftline.app` (or `~/Applications/Shiftline.app`)
  - Linux (Ubuntu/Debian & RHEL/Rocky/Alma/Fedora): `/usr/bin/shiftline`
- **User data path (local-only, non-roaming):**
  - Windows 11: `%LOCALAPPDATA%\Shiftline\data.json` (atomic NTFS writes via `data.json.tmp` + `MoveFileExW`), `window-state.json`, and `backups\shiftline-backup-YYYY-MM-DDTHHMM.json` (last 10 kept)
  - macOS: `~/Library/Application Support/Shiftline/data.json` (atomic APFS rename), `window-state.json`, and `backups/shiftline-backup-YYYY-MM-DDTHHMM.json` (last 10 kept)
  - Linux: `$XDG_DATA_HOME/Shiftline/data.json` (`~/.local/share/Shiftline/data.json`, atomic POSIX rename), `window-state.json`, and `backups/shiftline-backup-YYYY-MM-DDTHHMM.json` (last 10 kept)
- **Windows services / drivers / scheduled tasks:** None.
- **Registry footprint:** Standard per-user uninstall entry under `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\` only (no `HKLM` writes).
- **Uninstall behavior:** Removes program binaries and shortcuts only; preserves `%LOCALAPPDATA%\Shiftline\data.json`.

## Continuous Security Assurance & Pre-Release Quality Gate

Shiftline enforces automated security and code-quality checks strictly at dev/CI time (never in the runtime application):

- **Continuous SAST (SonarQube Cloud):** Every pull request, commit to `main`, and release tag is scanned by SonarQube Cloud with a blocking Quality Gate (`Security Rating A`, zero open vulnerabilities or bugs). Public live dashboard: https://sonarcloud.io/summary/new_code?id=tol8901_shiftline
- **Rust Dependency & Static Safety Audits:** Every PR and release tag runs `cargo clippy --all-targets --locked -- -D warnings`, the full cross-platform test suite, and RustSec vulnerability auditing (`cargo audit`), backed by weekly Dependabot security update PRs for Rust crates and GitHub Actions.
- **Automated Pre-Release Gating:** `.github/workflows/release.yml` requires both the SonarQube Quality Gate and Rust Security Audit jobs to pass before any Windows (`.exe`), macOS (`.dmg`), or Linux (`.deb`/`.rpm`) release artifact can be built or published.

## Verification Guidance for IT

1. Verify GitHub build provenance via `gh attestation verify <file> --repo tol8901/shiftline`, verify the GPG signature (`gpg --verify SHA256SUMS.asc SHA256SUMS`), and verify SHA-256 checksums against `SHA256SUMS` (plus Authenticode signature via `signtool verify /pa`, when signed).
2. Optional empirical zero-network check: run **Sysinternals Process Monitor** filtered to `shiftline.exe` and child `msedgewebview2.exe` processes and confirm zero `TCP Connect`, `UDP Send`, or DNS resolution events across launch, paste, edit, shift start, export/import, and exit.
