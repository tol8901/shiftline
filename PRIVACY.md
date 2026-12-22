# Privacy Policy — Shiftline

*Last updated: 2026-12-22*

## Summary

**Shiftline operates 100% locally on your device.** It makes **zero outbound network requests** and does **not** collect, store, track, or transmit any telemetry, analytics, crash reports, or personal user data.

## Data Storage & Locality

- **Local-only application data:** All ticket notes, customer groups, shift state, and settings are stored exclusively in your operating system's local application data folder:
  - **Windows:** `%LOCALAPPDATA%\Shiftline\`
  - **macOS:** `~/Library/Application Support/Shiftline/`
  - **Linux:** `$XDG_DATA_HOME/Shiftline/` (typically `~/.local/share/Shiftline/`)
- **Zero network footprint:** Shiftline contains no cloud SDKs, no remote fonts or CDNs, no analytics or crash-reporting libraries, and no auto-updater. Outbound network connections from the application webview are blocked via a strict Content Security Policy (`connect-src 'none'`), a Rust navigation guard, and minimal least-privilege capabilities (`core:default`). Clicking the optional manual **Check for updates ↗** button in Settings simply opens the public GitHub Releases page in your external system web browser — Shiftline itself never makes network requests.

## Optional Local Backup & Restore

- Backup and restore features are **opt-in** and disabled by default.
- When you choose to export or schedule backups, Shiftline writes backup files (`.slbak` encrypted with `Argon2id` + `XChaCha20-Poly1305`, or opt-in `.json`) strictly to the local filesystem path you select. Shiftline never communicates with any cloud provider or external service.
- If you enable scheduled encrypted backups, your chosen encryption passphrase or Recovery Key is cached locally in your operating system's native credential store (Windows Credential Manager, macOS Keychain, or Linux Secret Service) and is never transmitted off your device.

## Third-Party Sharing

Because Shiftline collects no data and makes no network requests, no user data is ever shared with the developer or any third party.

## Contact

If you have questions about this Privacy Policy or Shiftline's security architecture (see also [docs/IT-SECURITY-SHEET.md](docs/IT-SECURITY-SHEET.md)), please open an issue at:
https://github.com/tol8901/shiftline/issues
