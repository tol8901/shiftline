# Windows 11 desktop development best practices (Phase 0 → Phase 1)

With the Phase 0 HTML prototype ([`poc/index.html`](../poc/index.html)) accepted, this document defines the Windows 11 desktop engineering best practices, technical standards, and supporting documentation required to build the **Phase 1 Windows 11 MVP** (Tauri 2 + Rust + WebView2) cleanly, securely, and reliably.

Every practice below maps directly to Shiftline's specifications in [REQUIREMENTS.md](REQUIREMENTS.md), [DATA-MODEL.md](DATA-MODEL.md), [UI-SPEC.md](UI-SPEC.md), [ROADMAP.md](ROADMAP.md), and [architecture/OVERVIEW.md](architecture/OVERVIEW.md).

---

## 1. Transitioning from Phase 0 POC to Phase 1 (Tauri 2)

### Recommended project layout

Split the single-file prototype into a minimal, maintainable frontend plus a thin Rust backend:

```text
shiftline/
├── poc/                          # Accepted Phase 0 reference prototype (kept intact or archived)
│   └── index.html
├── src/                          # Frontend (TypeScript or plain ES modules + Vite)
│   ├── main.ts                   # Bootstrap & platform adapter wiring
│   ├── parser/                   # Pure PSA-agnostic parser (ported 1:1 from poc/index.html)
│   ├── domain/                   # Shift logic, filters, stable ordering, handover formatter
│   ├── state/                    # State store + StorageAdapter interface
│   ├── platform/                 # Tauri IPC bridge vs. browser localStorage fallback
│   ├── ui/                       # 3-pane renderers, modals, shortcuts, drag-and-drop, Web Audio
│   └── styles/                   # Fluent light/dark CSS tokens & layout styles
├── src-tauri/                    # Rust desktop shell (Tauri 2)
│   ├── Cargo.toml
│   ├── tauri.conf.json
│   ├── capabilities/
│   │   └── default.json          # Least-privilege Tauri 2 capability definitions
│   └── src/
│       ├── main.rs               # Windows subsystem entry point
│       ├── lib.rs                # App setup, single-instance, power-resume, command registration
│       ├── storage.rs            # Atomic writes, corruption recovery, schema migrations
│       ├── backup.rs             # Shift-start snapshots & last-10 retention
│       ├── cloud_guard.rs        # OneDrive / Dropbox / Drive / iCloud detection (NFR-L4)
│       └── commands.rs           # Narrow typed IPC commands exposed to the webview
└── docs/
```

### Key migration principles

1. **Preserve the `StorageAdapter` boundary:** Keep all parser, domain, shift, and UI logic independent of Tauri APIs by injecting a small async adapter (`loadState`, `saveState`, `createBackup`, `exportData`, `importData`, `openDataFolder`, `checkCloudSyncPath`). This lets frontend tests run fast without launching a desktop window and keeps macOS/Android portability intact.
2. **Keep the frontend lean:** Plain TypeScript + Vite (or zero-framework ES modules) matches the maintainability goal in [ROADMAP.md](ROADMAP.md#technology) and preserves the `< 2 s` startup budget (NFR-P2).
3. **Carry over POC data seamlessly:** The JSON schema (`schemaVersion: 1`) in [DATA-MODEL.md](DATA-MODEL.md) is identical between POC and MVP; users can export `shiftline-export-YYYY-MM-DD.json` from `poc/index.html` and import it directly into the Windows 11 app on day one.

---

## 2. Strict local-only security and sandboxing (NFR-L1, NFR-L2, NFR-L5)

Zero network connectivity is a hard product invariant. Enforce it in depth at every layer:

### Narrow Rust IPC commands instead of broad FS plugins

- **Do not** expose unrestricted `tauri-plugin-fs` write permissions to the webview.
- Instead, expose a small, strongly typed set of Rust `#[tauri::command]` endpoints:
  - `load_state() -> Result<LoadResult, AppError>`
  - `save_state(payload: AppState) -> Result<(), AppError>`
  - `create_shift_backup() -> Result<String, AppError>`
  - `export_json(dest_path: PathBuf) -> Result<(), AppError>` (path obtained exclusively from a native Save dialog)
  - `import_json(src_path: PathBuf) -> Result<AppState, AppError>` (path obtained exclusively from a native Open dialog)
  - `open_data_folder() -> Result<(), AppError>` (opens only the resolved Shiftline data/backup folder in Explorer)
  - `check_cloud_sync_path(path: PathBuf) -> CloudSyncCheck`
- **No network-capable plugins:** Do not include `tauri-plugin-http`, `tauri-plugin-updater`, telemetry SDKs, or crash-reporting crates in `Cargo.toml`.

### Tauri 2 capabilities & WebView2 lockdown

- Define minimal permissions in `src-tauri/capabilities/default.json` scoped strictly to the `main` window.
- Set a strict Content Security Policy in `tauri.conf.json`:

  ```text
  default-src 'self'; connect-src 'none'; img-src 'self' data:; font-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'
  ```

- Block external navigation inside WebView2 (`on_navigation` handler returning `false` for any non-local origin) so pasted text containing links or accidental drops can never navigate the app to a remote site.
- Disable WebView2 DevTools and browser context menus (except standard Cut/Copy/Paste inside editable text inputs) in release builds.
- Keep `escapeHtml()` / `textContent` discipline everywhere in the UI; treat all PSA-pasted ticket headers and notes as untrusted plain text.

### Pre-release locality verification

Before every release, verify NFR-L1 empirically on Windows 11 using **Sysinternals Process Monitor (ProcMon)** or **Resource Monitor**:
- Filter by `Process Name is shiftline.exe` and `msedgewebview2.exe` (child processes).
- Confirm **zero** `TCP Connect`, `UDP Send`, or DNS resolution events during launch, paste, edit, shift start, export, import, and exit.

---

## 3. Windows 11 filesystem, atomic persistence, and backups

### Correct Windows storage location (NFR-L3)

- Always resolve the default data directory through the Windows Known Folders API (`FOLDERID_LocalAppData`, e.g. `app.path().app_local_data_dir()` in Tauri 2), yielding `%LOCALAPPDATA%\Shiftline\`.
- **Never** default to `%APPDATA%` (Roaming), `Documents`, or `Desktop` — on corporate Windows 11 laptops these are commonly redirected to **OneDrive for Business** or roaming profiles, which would violate NFR-L1 by uploading customer ticket data off the machine.

### Atomic writes on Windows / NTFS (NFR-R1, NFR-R2)

Naively calling `fs::write("data.json", ...)` truncates the file before writing and can leave a 0-byte or half-written JSON file on power loss or crash. On Windows, follow this exact sequence in Rust:

1. Serialize `data.json` to UTF-8 bytes in memory first (so serialization errors never touch disk).
2. Create/write `data.json.tmp` **in the exact same directory** as `data.json` (same NTFS volume guarantees an atomic metadata rename).
3. Call `file.sync_all()` (`FlushFileBuffers`) and drop/close the file handle **before** renaming (Windows cannot replace or rename an open file handle without special sharing flags).
4. Atomically replace `data.json` with `data.json.tmp` via Win32 `MoveFileExW(tmp, target, MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)` (or `tempfile::NamedTempFile::persist` on Windows).
5. **Retry on transient Windows locks:** Windows Defender real-time scanning or Search Indexer can briefly hold a read lock on a freshly written file (`ERROR_ACCESS_DENIED` / `ERROR_SHARING_VIOLATION`). Implement a short retry loop (e.g., up to 5 attempts with 20–100 ms backoff) around the replace step.

### Corruption handling and schema migrations (NFR-R3, NFR-R4)

- **On unreadable or invalid `data.json`:**
  1. Never overwrite or truncate `data.json`.
  2. Rename it to `data.corrupted-YYYY-MM-DDTHHMMSS.json` in the same folder for user inspection.
  3. Inspect `backups\shiftline-backup-*.json` and prompt the user to restore the most recent valid backup (or start fresh).
- **On `schemaVersion` upgrade:**
  1. Reject files whose `schemaVersion` is *newer* than the app supports (with a clear message — never silently downgrade or discard unknown fields).
  2. Before migrating an *older* `schemaVersion`, write an explicit pre-migration backup (`backups\shiftline-backup-pre-v2-….json`), run pure deterministic migration functions (`v1 → v2 → …`), and save atomically.

### Automatic backups (FR-M3)

- Trigger one backup write inside `%LOCALAPPDATA%\Shiftline\backups\shiftline-backup-YYYY-MM-DDTHHMM.json` each time the user clicks **Start shift** (and before schema migrations).
- After writing a new backup, enumerate `shiftline-backup-*.json`, sort chronologically, and delete any files beyond the newest **10**.
- Never let a backup I/O warning block starting the shift — surface a non-blocking toast if writing the backup failed.

### Cloud-synced folder detection (NFR-L4)

When the user selects a custom backup or data folder, check **all three** signals in `cloud_guard.rs` and require explicit confirmation if any match:

1. **Environment variables:** Check if the canonicalized target path is inside `%OneDrive%`, `%OneDriveCommercial%`, or `%OneDriveConsumer%`.
2. **Known sync path segments:** Check for common provider roots under the user profile (`OneDrive`, `Dropbox`, `Google Drive`, `My Drive`, `iCloudDrive`, `Box`, `Nextcloud`, `pCloud`).
3. **NTFS cloud-sync attributes & reparse points:** Inspect Windows file attributes via `GetFileAttributesW` / `FindFirstFileW` for cloud placeholder flags (`FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS`, `FILE_ATTRIBUTE_RECALL_ON_OPEN`, `FILE_ATTRIBUTE_PINNED`, `FILE_ATTRIBUTE_UNPINNED`) and cloud reparse tags (`IO_REPARSE_TAG_CLOUD*`), which reliably catch enterprise-renamed OneDrive/SharePoint folders.

### Windows path hygiene

- Use Rust `PathBuf` / `OsString` (UTF-16 wide APIs on Windows) everywhere; never assume ASCII-only usernames or paths.
- Handle UNC / extended-length paths (`\\?\`) cleanly when canonicalizing paths (strip `\\?\` when displaying read-only paths in Settings or passing paths to `explorer.exe`).
- Sanitize any generated filenames against Windows reserved names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`) and illegal characters (`< > : " / \ | ? *`).

---

## 4. Windows 11 UX, Fluent design, and accessibility (NFR-U1–U5)

### Native Windows 11 window chrome and ergonomics

- **Prefer the native Windows 11 title bar for MVP:** It gives free Windows 11 rounded corners, native Snap Layouts (hovering Maximize), shadow/border rendering, reliable Alt+Space system menu, and zero custom drag-region quirks.
- **Sync the title bar with the active theme:** Apply Win32 `DwmSetWindowAttribute` with `DWMWA_USE_IMMERSIVE_DARK_MODE` whenever the theme resolves to Dark (including when the user toggles Light/Dark/System in Settings or changes the Windows OS theme live).
- **Safe window state persistence:** Store window width, height, maximized flag, and `(x, y)` position in a separate small UI-state file (e.g. `window-state.json`, not mixed into `data.json` exports). On launch, **clamp restored coordinates against currently connected monitors** so undocking a laptop never opens Shiftline off-screen.

### Fluent styling, high-DPI, and accessibility

- **DPI awareness:** Keep `PerMonitorV2` DPI awareness enabled (Tauri 2 / WebView2 default). Verify crisp layout, truncation, and click targets at `100%`, `125%`, `150%`, and `200%` scaling, including dragging the window between monitors with different scale factors.
- **Windows High Contrast (`forced-colors: active`):** Ensure status indicators, focus rings, selected rows, and checkboxes remain clearly visible when Windows Contrast Themes are enabled (use `border` outlines and distinct icons `● ⏸ ⏰ 👁 ✓`, never background-color-only indicators).
- **Reduced motion (`prefers-reduced-motion: reduce`):** When Windows "Animation effects" are disabled, collapse completed ticket rows instantaneously (or with a minimal opacity fade) instead of running the 430 ms multi-stage animation.
- **Regional formatting (NFR-U4):** Continue using `Intl.DateTimeFormat(undefined, …)` so dates (`15.12.2026` vs `12/15/2026`) and 24-hour vs. 12-hour times follow the user's Windows regional settings automatically.
- **Keyboard & screen-reader support (NFR-U1):** Keep all shortcuts from [UI-SPEC.md](UI-SPEC.md#keyboard-shortcuts) working identically between POC and MVP, maintain logical focus order, trap focus cleanly inside open modals, and test with Windows Narrator.

---

## 5. Windows lifecycle, power events, single-instance, and performance

### Single-instance enforcement

Because Shiftline uses a single local `data.json` file, running two simultaneous instances would risk overwriting each other's changes:

- Enable `tauri-plugin-single-instance`.
- When a second launch occurs (e.g., Start menu or desktop shortcut click), focus, unminimize, and bring the existing main window to the foreground instead of spawning a second process.

### Sleep / hibernate wake detection (FR-SH3)

On Windows laptops, engineers frequently close the lid after a late shift and wake the machine the next afternoon:

- Browser `visibilitychange` alone may not fire when a desktop window stays visible across sleep/wake.
- In Rust, register a Win32 window subclass / message hook listening for `WM_POWERBROADCAST` (`PBT_APMRESUMEAUTOMATIC` and `PBT_APMRESUMESUSPEND`) and emit a `shiftline://power-resume` Tauri event to the frontend.
- When `shiftline://power-resume` arrives, reset `ui.bannerDismissed = false`, re-evaluate `shouldShowNewShiftBanner()` (FR-SH3), and immediately refresh follow-up due markers (FR-T7).

### Graceful exit and data-loss prevention (NFR-R1)

- Keep the 200 ms debounce during continuous typing in the Detail Pane, but intercept Tauri's `WindowEvent::CloseRequested`:
  1. Prompt the frontend to flush any dirty/debounced edits synchronously through `save_state`.
  2. Allow the window to close once the atomic write returns (with a tight timeout guard so closing never hangs).
- Handle Windows logoff / shutdown (`WM_QUERYENDSESSION` / `WM_ENDSESSION`) cleanly so pending writes complete before the OS terminates the process.

### Startup & runtime performance targets (NFR-P1–P3)

- **WebView2 runtime:** Windows 11 includes Evergreen WebView2 out of the box. Configure Tauri to use the system Evergreen WebView2 (`embedBootstrapper` only if Windows 10 compatibility is ever added; never bundle Fixed Version unless offline older OS support is needed).
- **Avoid white flash on dark-theme startup:** Create the window with `visible: false` in `tauri.conf.json`, set the initial window background color matching the resolved Light/Dark theme, and call `window.show()` once the initial `renderAll()` completes (typically `< 300 ms`).
- **Scale benchmark:** Keep an automated fixture with **100 customers and 1,000 tickets** and a **200-line paste** to verify smooth scrolling, instant search, and `< 1 s` parse/preview time.

### Local Windows notifications (Phase 2, FR-T8)

When adding optional local follow-up notifications in Phase 2:

- Register a stable **Application User Model ID (AUMID)** (e.g., `Shiftline.Desktop`) via the per-user NSIS/MSI installer shortcut so Windows 11 Action Center displays the app name/icon properly and respects Windows Focus / Do Not Disturb settings.
- Clicking a follow-up toast should focus the Shiftline window and select that ticket.

---

## 6. Packaging, installation, code signing, and enterprise IT approval (NFR-I1–I3)

MSP engineers typically run on locked-down company Windows 11 laptops without local administrator rights and with strict endpoint security (Defender, SmartScreen, AppLocker/WDAC).

### Per-user installer and portable build (NFR-I1)

- **Primary package — Per-user NSIS installer (`installMode: "currentUser"`):**
  - Installs to `%LOCALAPPDATA%\Programs\Shiftline\` with **zero UAC / admin prompts**.
  - Creates Start Menu shortcut (with AUMID) and clean entry in Windows **Installed apps** (`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\`).
  - Uninstalling removes only program binaries and shortcuts — **never** silently deletes `%LOCALAPPDATA%\Shiftline\data.json` (offer an unchecked-by-default option if deletion is ever added).
- **Secondary package — Portable executable (`.exe`):**
  - Single standalone binary for restricted environments or quick evaluation.
  - Still defaults to `%LOCALAPPDATA%\Shiftline\` so running from `Downloads` or OneDrive-synced `Desktop` does not accidentally sync customer data; optionally support a `shiftline.portable` marker file next to the `.exe` if an engineer explicitly wants USB-portable storage (with cloud-sync check applied).

### Installer size budget (NFR-I2: under 20 MB)

Configure `src-tauri/Cargo.toml` release profile to keep the binary and NSIS installer well under 10 MB:

```toml
[profile.release]
panic = "abort"
codegen-units = 1
lto = true
opt-level = "s"
strip = true
```

- Ship zero bundled fonts, zero bundled audio files (keep Web Audio synthesis), and zero heavy JS frameworks.

### Code signing and SmartScreen (NFR-I3)

- Sign **both** `shiftline.exe` and the NSIS setup executable (`Shiftline_x.y.z_x64-setup.exe`) with Windows Authenticode (`signtool.exe` SHA-256).
- **Recommended signing path:** **Azure Trusted Signing** (short-lived certificates backed by verified identity, immediate SmartScreen reputation improvement, affordable for small/indie tools) or an **EV Code Signing Certificate**.
- **Always attach an RFC 3161 timestamp** (`/tr http://timestamp.digicert.com /td sha256`) during CI/build signing so signatures stay valid after the certificate expires.
- Publish a `SHA256SUMS.txt` alongside release artifacts for manual IT verification.

### Enterprise IT review readiness

Provide a concise one-page **Security & IT Fact Sheet** with releases documenting:
- Zero network endpoints / zero telemetry / strict CSP (`connect-src 'none'`).
- Exact filesystem footprint (`%LOCALAPPDATA%\Programs\Shiftline\` for binaries, `%LOCALAPPDATA%\Shiftline\` for data).
- No Windows services, no kernel drivers, no registry writes outside `HKCU`, no admin privileges required.
- Manual update process only (NFR-L5).

---

## 7. Testing and Windows 11 verification strategy

### Automated test layers

| Layer | Runner | Required coverage |
|---|---|---|
| Paste parser & domain logic | Frontend unit tests (Vitest / Node test runner) | All 14 [PASTE-PARSING.md](PASTE-PARSING.md#test-cases) cases, custom regexes, midnight-crossing shift logic (FR-SH2), new-shift banner edge cases (FR-SH3), stable `sortOrder` (FR-S5), handover formatting |
| Rust storage & Windows guards | `cargo test` | Atomic write & crash-safety temp cleanup, transient lock retry, corrupted JSON rename without overwrite (NFR-R3), `schemaVersion` migration + pre-migration backup, backup retention capped at 10, cloud-sync path detection (`OneDrive`, Dropbox, NTFS cloud flags) |
| End-to-end desktop flows | WebDriver / Tauri WebDriver or scripted Windows QA | Paste preview import, per-line customer override, drag-to-customer, complete + Undo, export/import round-trip, single-instance focus handoff |

### Windows 11 release QA checklist

Run on a clean, **non-admin** Windows 11 account before tagging any Phase 1 release:

- [ ] Per-user NSIS install succeeds with no UAC prompt; uninstall preserves `%LOCALAPPDATA%\Shiftline\data.json`.
- [ ] Cold launch to interactive UI completes in under 2 seconds with no white flash in Dark mode.
- [ ] Process Monitor confirms **0 network connections** during a full session.
- [ ] Scale test: 100 customers / 1,000 tickets scrolls smoothly; 200-line paste previews in `< 1 s`.
- [ ] DPI & multi-monitor check at `100%`, `125%`, `150%`, and unplugging secondary display restores window on-screen.
- [ ] Light, Dark, System theme switching updates both app surfaces and native Win11 title bar; Windows High Contrast and Reduced Motion behave gracefully.
- [ ] Sleep/resume test across shift start time triggers the "Start a new shift?" banner without auto-starting.
- [ ] Force-killing `shiftline.exe` via Task Manager never corrupts `data.json`; manually corrupting `data.json` triggers backup restore without overwriting the broken file.
- [ ] Choosing a folder inside OneDrive shows the NFR-L4 warning and requires explicit confirmation.
- [ ] Launching a second instance focuses the existing window.
- [ ] Both `shiftline.exe` and the installer pass `signtool verify /pa` (when signed) and installer size is under 20 MB.

---

## 8. Documentation suite to maintain for Phase 1

Keep the following focused Markdown documents up to date alongside the code as Phase 1 progresses:

| Document | Location | Purpose |
|---|---|---|
| **Windows 11 Best Practices** | [docs/WINDOWS-11-BEST-PRACTICES.md](WINDOWS-11-BEST-PRACTICES.md) *(this file)* | Engineering standards, security, NTFS persistence, Win11 UX, packaging, and QA gates |
| **IPC & Storage Contract** | `docs/architecture/IPC-CONTRACT.md` *(create at Phase 1 kickoff)* | Exact Rust `#[tauri::command]` signatures, error codes, and Tauri events (`power-resume`, close-flush) |
| **Build, Signing & Release Runbook** | `docs/RELEASE-PROCESS.md` *(create before first MVP build)* | Rust/Node toolchains, `tauri build` commands, Authenticode signing + timestamping, SHA-256 checksums, NSIS + portable output |
| **Security & IT Fact Sheet** | `docs/IT-SECURITY-SHEET.md` *(create before company IT review)* | One-page summary of zero-network guarantees, `%LOCALAPPDATA%` footprint, permissions, and manual updates for IT approval |
| **Schema Changelog** | `docs/DATA-MODEL.md` *(extend when `schemaVersion > 1`)* | Versioned migration notes whenever persisted JSON fields change |
| **Architecture Docs** | [docs/architecture/](architecture/OVERVIEW.md) | Living technical docs updated as POC modules move into `src/` and `src-tauri/` |
