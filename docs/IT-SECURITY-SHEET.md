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
| **Cloud-sync protection (NFR-L4)** | Defaults strictly to non-roaming `%LOCALAPPDATA%`. If a user selects a backup folder inside OneDrive, Dropbox, Google Drive, iCloud, or any NTFS cloud-placeholder directory, an explicit warning and confirmation are required. |
| **Updates** | Manual only — the app never downloads or self-updates. |

## Filesystem, Registry & Privilege Footprint (NFR-L3, NFR-I1)

- **Admin privileges required:** **None.** The NSIS installer (`installMode: "currentUser"`) installs per-user with zero UAC prompt. A standalone portable `shiftline.exe` is also supported.
- **Program installation path:** `%LOCALAPPDATA%\Programs\Shiftline\`
- **User data path (local-only, non-roaming):**
  - `%LOCALAPPDATA%\Shiftline\data.json` (atomic NTFS writes via `data.json.tmp` + `MoveFileExW`)
  - `%LOCALAPPDATA%\Shiftline\window-state.json` (window size/position only)
  - `%LOCALAPPDATA%\Shiftline\backups\shiftline-backup-YYYY-MM-DDTHHMM.json` (auto-pruned to last 10)
- **Windows services / drivers / scheduled tasks:** None.
- **Registry footprint:** Standard per-user uninstall entry under `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\` only (no `HKLM` writes).
- **Uninstall behavior:** Removes program binaries and shortcuts only; preserves `%LOCALAPPDATA%\Shiftline\data.json`.

## Verification Guidance for IT

1. Verify SHA-256 checksums against the release `SHA256SUMS.txt` (and Authenticode signature via `signtool verify /pa`, when signed).
2. Optional empirical zero-network check: run **Sysinternals Process Monitor** filtered to `shiftline.exe` and child `msedgewebview2.exe` processes and confirm zero `TCP Connect`, `UDP Send`, or DNS resolution events across launch, paste, edit, shift start, export/import, and exit.
