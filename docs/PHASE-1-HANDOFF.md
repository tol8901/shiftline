# Phase 1 continuation handoff (cross-machine)

Use this document to resume and finish compiling, testing, and verifying the **Phase 1 Windows 11 MVP** on a Windows 11 machine where unsigned Rust build scripts are allowed to run.

---

## 1. Current project status

| Phase | Status | Location |
|---|---|---|
| Phase 0 — HTML POC | **Accepted** | [`poc/index.html`](../poc/index.html) |
| Phase 1 — Windows 11 MVP (Tauri 2) | **Code complete; awaiting compile & verification** | [`src/`](../src/), [`src-tauri/`](../src-tauri/) |

### Why work paused on the previous machine

All Phase 1 source files, icons, capabilities, Rust unit tests, `src-tauri/Cargo.lock` (433 crates locked), and documentation are written and statically audited (81 DOM IDs defined, 65 referenced, 0 missing; zero external URLs).

Compilation was blocked on the previous machine by **Windows Application Control (`os error 4551`)** (Windows 11 Smart App Control or WDAC), which prevented `cargo` from executing freshly compiled unsigned Rust build scripts (`src-tauri\target\debug\build\…\build_script_build.exe`).

---

## 2. Target machine requirements & settings

### Windows 11 policy prerequisite

- **Smart App Control** must be **Off** (or the workspace/target directory must be covered by an IT-approved WDAC developer policy / Dev Drive rule) so `cargo` can execute compiled `build_script_build.exe` binaries and test harnesses.
- **Microsoft Edge WebView2 Runtime** (Evergreen) — pre-installed on Windows 11.

### Required toolchains (no Node.js needed)

Because `src-tauri/tauri.conf.json` sets `"frontendDist": "../src"` and uses native ES modules with `"withGlobalTauri": true`, **Node.js / npm / pnpm are not required**.

Install only:

1. **Rust toolchain (`x86_64-pc-windows-msvc`, `rustc` >= 1.77):**
   ```powershell
   winget install --id Rustlang.Rustup -e --accept-package-agreements --accept-source-agreements
   ```
   *(Lockfile [`src-tauri/Cargo.lock`](../src-tauri/Cargo.lock) was generated with `rustc 1.100.1` / `cargo 1.100.1`.)*
2. **Visual Studio 2022 C++ Build Tools** (Desktop development with C++ workload, MSVC x64 linker `link.exe`, Windows 11 SDK):
   ```powershell
   winget install --id Microsoft.VisualStudio.2022.BuildTools -e --accept-package-agreements --accept-source-agreements --override "--quiet --wait --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
   ```
   *(Tested against BuildTools `17.14.47`, MSVC `14.44.35207`, Windows SDK `10.0.26100.0`.)*
3. **Optional — Tauri 2 CLI** (only needed to produce the NSIS installer bundle; `cargo build --release` produces the standalone `shiftline.exe` without it):
   ```powershell
   cargo install tauri-cli --version "^2" --locked
   ```

### MSVC linker environment fallback

If `cargo` reports `linker 'link.exe' not found` (for example in a non-VS PowerShell session), run commands from **x64 Native Tools Command Prompt for VS 2022** or set the MSVC/SDK paths before running `cargo`:

```powershell
$msvc   = (Get-ChildItem 'C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Tools\MSVC' | Sort-Object Name -Descending | Select-Object -First 1).FullName
$sdk    = 'C:\Program Files (x86)\Windows Kits\10'
$sdkVer = (Get-ChildItem "$sdk\Lib" | Sort-Object Name -Descending | Select-Object -First 1).Name

$env:PATH    = "$env:USERPROFILE\.cargo\bin;$msvc\bin\Hostx64\x64;$sdk\bin\$sdkVer\x64;$env:PATH"
$env:LIB     = "$msvc\lib\x64;$sdk\Lib\$sdkVer\ucrt\x64;$sdk\Lib\$sdkVer\um\x64"
$env:INCLUDE = "$msvc\include;$sdk\Include\$sdkVer\ucrt;$sdk\Include\$sdkVer\um;$sdk\Include\$sdkVer\shared"
```

---

## 3. Committed Phase 1 configuration snapshot

### Application & Tauri 2 settings ([`src-tauri/tauri.conf.json`](../src-tauri/tauri.conf.json))

| Setting | Value | Rationale |
|---|---|---|
| `productName` / `version` | `Shiftline` / `0.1.0` | Phase 1 Windows 11 MVP |
| `identifier` | `local.shiftline.desktop` | Local-only app identifier |
| `build.frontendDist` | `"../src"` | Zero-build ES modules frontend |
| `app.withGlobalTauri` | `true` | Exposes `window.__TAURI__.core.invoke` & `event.listen` to `src/platform/bridge.js` |
| `app.windows[0].visible` | `false` | Revealed via `show_main_window` after `renderAll()` to avoid dark-mode white flash |
| `app.windows[0].decorations` | `true` | Native Win11 title bar (Snap Layouts, rounded corners, DWM dark sync) |
| `app.security.csp` | `default-src 'self'; connect-src 'none'; img-src 'self' data:; font-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'` | Strict local-only enforcement (NFR-L1, NFR-L2) |
| `bundle.targets` | `["nsis"]` | Per-user Windows installer without admin rights (NFR-I1) |
| `bundle.windows.nsis.installMode` | `"currentUser"` | Installs into `%LOCALAPPDATA%\Programs\Shiftline\` |
| `bundle.windows.webviewInstallMode` | `{ "type": "skip" }` | Zero network download; uses built-in Windows 11 WebView2 (NFR-L1/L5) |

### Capabilities ([`src-tauri/capabilities/default.json`](../src-tauri/capabilities/default.json))

- Scoped to `windows: ["main"]` with **`permissions: ["core:default"]` only**.
- No `tauri-plugin-fs`, `tauri-plugin-http`, `tauri-plugin-shell`, or `tauri-plugin-updater`. All file I/O, dialogs, Explorer launching, and cloud checks go through narrow typed Rust IPC commands documented in [architecture/IPC-CONTRACT.md](architecture/IPC-CONTRACT.md).

### Rust dependencies & release profile ([`src-tauri/Cargo.toml`](../src-tauri/Cargo.toml))

- **Crates:** `tauri 2`, `tauri-plugin-dialog 2`, `tauri-plugin-single-instance 2`, `serde 1`, `serde_json 1`, `chrono 0.4`, `windows-sys 0.59` (Windows-only, features: `Win32_Foundation`, `Win32_Graphics_Dwm`, `Win32_Storage_FileSystem`, `Win32_System_Power`, `Win32_UI_Shell`, `Win32_UI_WindowsAndMessaging`), dev-dep `tempfile 3`.
- **Release profile:** `panic = "abort"`, `codegen-units = 1`, `lto = true`, `opt-level = "s"`, `strip = true` (targets `< 20 MB` installer, NFR-I2).

### Local data paths (Windows)

- Data file: `%LOCALAPPDATA%\Shiftline\data.json` (`data.json.tmp` during atomic write)
- Window geometry: `%LOCALAPPDATA%\Shiftline\window-state.json` (monitor-clamped on restore)
- Corrupted file backup: `%LOCALAPPDATA%\Shiftline\data.corrupted-YYYY-MM-DDTHHMMSS.json`
- Default backups: `%LOCALAPPDATA%\Shiftline\backups\shiftline-backup-YYYY-MM-DDTHHMM.json` (last 10 kept)

---

## 4. Step-by-step completion checklist for the next session

Run these steps in order on the new Windows 11 machine:

### Step 1 — Verify toolchains

```powershell
rustc --version
cargo --version
```

### Step 2 — Run Rust unit tests & fix any compile issues

```powershell
cargo test --manifest-path src-tauri/Cargo.toml
```

**Expected tests (in `storage.rs`, `backup.rs`, `cloud_guard.rs`):**
- `storage::tests::atomic_write_round_trip_leaves_no_tmp`
- `storage::tests::fresh_directory_returns_fresh_status`
- `storage::tests::corrupted_json_is_preserved_and_not_overwritten`
- `storage::tests::newer_schema_version_is_rejected_without_modification`
- `backup::tests::backup_retention_keeps_last_ten_newest`
- `backup::tests::create_backup_writes_valid_json_entry`
- `cloud_guard::tests::detects_known_cloud_providers_by_segment`
- `cloud_guard::tests::local_appdata_shiftline_is_not_flagged_by_segments`
- `cloud_guard::tests::prefix_boundary_check_prevents_false_matches`

**Compile watchpoints to inspect first if `cargo test` reports errors:**
1. **`src-tauri/src/win_platform.rs`:** Verify `SetWindowSubclass` / `DefSubclassProc` / `RemoveWindowSubclass` link cleanly (`windows-sys 0.59` `Win32_UI_Shell` / `comctl32`) and confirm `DWMWA_USE_IMMERSIVE_DARK_MODE` cast & `window.hwnd()` type against the locked `tauri 2` version.
2. **`src-tauri/src/commands.rs`:** Verify `tauri_plugin_dialog` 2.9.0 `FilePath::Path(p)` pattern match and `blocking_pick_folder` / `blocking_save_file` / `blocking_pick_file` signatures inside `async` commands (or switch to non-async / `tauri::async_runtime::spawn_blocking` if Tauri warns about blocking the async runtime).
3. **`src-tauri/src/lib.rs`:** Verify `window.state::<AppRuntimeState>()` and `capture_window_geometry` compiles cleanly with zero warnings, and optionally verify external navigation lockdown (`on_navigation` blocking non-`tauri://` / non-`http://tauri.localhost` origins).

### Step 3 — Build release executable & check size

```powershell
cargo build --release --manifest-path src-tauri/Cargo.toml
Get-Item src-tauri\target\release\shiftline.exe | Select-Object Name, Length
```

### Step 4 — Build per-user NSIS installer (optional but recommended for Phase 1 exit)

```powershell
cargo install tauri-cli --version "^2" --locked
cargo tauri build
Get-Item src-tauri\target\release\bundle\nsis\*.exe | Select-Object Name, Length
```

Confirm installer size is well under **20 MB** (NFR-I2).

### Step 5 — Run Windows 11 functional & locality QA

Verify against the checklist in [WINDOWS-11-BEST-PRACTICES.md](WINDOWS-11-BEST-PRACTICES.md#windows-11-release-qa-checklist):
- Launch `src-tauri\target\release\shiftline.exe` (no white flash in Dark mode; title bar matches Light/Dark/System theme).
- Load demo data, test paste preview (`Ctrl+V`) + per-line customer override, keyboard shortcuts (`↑/↓/←/→/Space/1-4/Enter/Ctrl+Enter/H/N/C/M/Delete/Esc`), drag-to-customer, and Undo toast + completion sound.
- Click **Start shift** → verify `%LOCALAPPDATA%\Shiftline\backups\shiftline-backup-*.json` is created.
- Open **Settings** → verify read-only `data.json` path + `[Open folder]`, test choosing a OneDrive folder to verify the **NFR-L4 cloud-sync warning** dialog, and test native Export/Import JSON dialogs.
- Launch `shiftline.exe` a second time → verify single-instance brings the existing window to focus.
- Close and reopen → verify window position/size and all ticket/shift state persist cleanly in `%LOCALAPPDATA%\Shiftline\data.json`.
- Corrupt `data.json` manually (after backing it up) → reopen and verify `data.corrupted-….json` is preserved and **Restore latest backup** recovers cleanly.
- Verify **0 network connections** using Windows Resource Monitor or Sysinternals Process Monitor.

### Step 6 — Finalize docs

Once verified:
- Update [README.md](../README.md) (`Target platforms` row 1: `Planned` → `Implemented`) and [docs/ROADMAP.md](ROADMAP.md) (Phase 1 status).
- Commit `Cargo.lock` and any compile fixes, and optionally remove this handoff file.

---

## 5. Starter prompt for the next session

Copy and paste this into a new session on the target Windows 11 machine:

> Please read `docs/PHASE-1-HANDOFF.md` and `docs/architecture/IPC-CONTRACT.md`, then finish Phase 1 on this machine: verify Rust & MSVC Build Tools, run `cargo test --manifest-path src-tauri/Cargo.toml` (fixing any compiler/API issues), build the release `shiftline.exe` (and NSIS installer via `cargo tauri build`), and walk through the Phase 1 verification checklist.
