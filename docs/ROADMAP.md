# Roadmap and technical approach

## Phases

### Phase 0: Proof of concept (HTML) — *Accepted*

**Goal:** test the workflow during real shifts before investing in a desktop app.

- One self-contained `index.html` (HTML + CSS + JavaScript, no external resources, no build step), opened locally in Edge or Chrome.
- Data in browser `localStorage`; Export/Import JSON in the final file format.
- Scope: all **Must** requirements marked *POC* in [REQUIREMENTS.md](REQUIREMENTS.md).
- Out of scope: tray icon, notifications, automatic backups, new-shift banner (the Start shift button is enough).

**Exit criteria:** used for at least 5 real shifts; parsing works on real Autotask copies; status/checked model confirmed or adjusted.

### Phase 1: Windows 11 MVP — *Implemented*

**Goal:** an installable, reliable Windows app.

- Reuse the POC UI inside a desktop shell (see technology below).
- Data file in `%LOCALAPPDATA%`, atomic writes, automatic backups, schema version.
- New-shift banner, follow-up "due" markers, Settings screen, cloud-folder warning.
- Per-user installer or portable executable; code signing if available.
- Scope: all **Must** and **Should** requirements.
- Engineering standards & release checklist: see [WINDOWS-11-BEST-PRACTICES.md](WINDOWS-11-BEST-PRACTICES.md).

### Phase 2: Polish — *Implemented (`v0.2.0`)*

Local Windows 11 notifications for follow-ups (`FR-T8`, click-to-focus/select ticket), auto-remove completed tickets (`FR-D8`), manual drag ordering of tickets and customers (`FR-C6`), per-line customer override in the paste preview (`FR-P5`), "Mark all checked" per customer (`FR-S6`), and tab-separated header column selector remembered per column count.

### Phase 3: macOS — *Implemented (`v0.3.0`)*

Same codebase built as a Universal macOS `.dmg` (Apple Silicon + Intel) via GitHub Actions (`macos-latest`). Data in `~/Library/Application Support/Shiftline/`, native macOS menu bar (`Edit` clipboard support + Dock reopen), `⌘` shortcut labels & bindings, macOS `Library/CloudStorage` & iCloud Drive cloud-sync guard, wake-from-sleep detection, and local macOS follow-up notifications.

### Phase 4: Linux (Ubuntu & RHEL-based) — *Implemented (`v0.4.0`)*

Same codebase packaged natively for Linux workstations:
- **Ubuntu / Debian (`.deb`)** built on Ubuntu 22.04 LTS (`glibc 2.35`, WebKitGTK 4.1) for Ubuntu 22.04/24.04 LTS and Debian 12+.
- **RHEL-based (`.rpm`)** built in Fedora 40 (`glibc 2.39`, `webkit2gtk4.1`) for RHEL 10, Rocky Linux 10, AlmaLinux 10, and Fedora 40+.
- Data in `$XDG_DATA_HOME/Shiftline/` (`~/.local/share/Shiftline/`), atomic POSIX rename, `xdg-open` folder opener, `notify-send` local follow-up notifications, suspend/resume wake detector, and GNOME Online Accounts GVFS cloud-sync guard.

### Phase 5: Local Backup & Restore (Encrypted & Unencrypted) — *Implemented (`v0.5.0`)*

Strictly zero-network, opt-in portable backup and restore across Windows 11, macOS, and Linux:
- Choice of **Encrypted (`.slbak`, recommended default)** using `Argon2id` + `XChaCha20-Poly1305` AEAD + gzip compression (with passphrase or OS-CSPRNG Recovery Key `SHFT-XXXX-XXXX-XXXX-XXXX`) or **Unencrypted (`.json`)** with `SHA-256` integrity checksum and explicit plaintext warning.
- Cross-platform OS credential store caching (Windows Credential Manager, macOS Keychain, Linux Secret Service via pure-Rust D-Bus with graceful headless fallback), change-aware overdue scheduler (`Off / Daily / Weekly / Monthly / On New Shift`), Day-1 round-trip verification, rolling 15-snapshot retention, `data.pre-restore.json` safety copy, first-run restore entry point, and passive failure reporting.

*(Mobile platforms are intentionally out of scope — Shiftline is a workstation-only desktop app so customer ticket data never needs to leave the work computer.)*

## Technology

### Recommended: Tauri 2

| Why | |
|---|---|
| Reuses the POC | The UI is HTML/CSS/JS, so the POC code carries over |
| Small | Uses WebView2, which is built into Windows 11; installers are usually a few MB |
| Cross-platform | Windows 11, macOS, and Linux (Ubuntu & RHEL-based) from one codebase |
| Local-only is enforceable | No network access unless explicitly enabled; strict CSP; only the file-system plugin with access scoped to the app data folder |

Front end: plain TypeScript or a light framework (e.g. Svelte or Preact). It should stay simple enough to be maintained without framework expertise.

### Alternatives considered

| Option | Why not first choice |
|---|---|
| WinUI 3 / WPF (.NET) | Best native Windows feel, but Windows-only: macOS and Linux would need a rewrite |
| .NET MAUI | Weak Linux support and the POC can't be reused |
| Electron | Mature, but 100 MB+ for a notepad, and it bundles a full browser engine that is harder to lock down |
| Flutter | Heavy runtime and the POC can't be reused |

## Risks

| Risk | Mitigation |
|---|---|
| Company IT blocks unsigned or unknown apps | Code signing; portable build; ask IT early; the POC runs in the existing browser |
| Data loss (crash, disk, accidental delete) | Atomic writes, automatic local backups, Export, Undo on complete |
| Data silently ends up in OneDrive (Desktop/Documents redirection) | Default to `%LOCALAPPDATA%`; detect synced folders and warn (NFR-L4) |
| Parsing errors with real PSA copies | Paste preview before import; `rawLine` kept; custom patterns; edit in the detail pane |
| Customer data in the POC's browser storage | Stays on the PC; clearing browser data deletes it, so export regularly. Use dummy data for demos |

## Open questions

1. **Usual shift start time** for the new-shift banner. Placeholder: 16:00.
2. **Tab-separated grid rows:** which column is the header? See [PASTE-PARSING.md](PASTE-PARSING.md#open-question). Test with real Autotask copies.
3. **Completed tickets:** keep until cleared manually, or auto-remove after N days by default?
4. **Completion sound:** synthesise in code, or create or license a sound file? *(Web Audio synthesis accepted through v0.4.0.)*
