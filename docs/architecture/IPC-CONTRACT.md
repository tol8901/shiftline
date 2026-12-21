# Tauri 2 IPC contract (`src/` ↔ `src-tauri/`)

This document defines the narrow, typed IPC surface exposed by the Rust backend ([`src-tauri/src/commands.rs`](../../src-tauri/src/commands.rs)) to the webview ([`src/platform/bridge.js`](../../src/platform/bridge.js)).

By design, the webview holds only Tauri's `core:default` capability and has **no** direct filesystem, shell, HTTP, or updater plugin permissions.

## Commands (`invoke`)

| Command | Arguments | Return payload | Notes |
|---|---|---|---|
| `load_state` | *(none)* | `{ status, data, dataFile, corruptedFile, backups, error }` | `status` is `"ok"`, `"fresh"`, `"corrupted"`, or `"unsupported_version"`. On corruption, renames broken `data.json` to `data.corrupted-YYYY-MM-DDTHHMMSS.json` without overwriting (NFR-R3). |
| `save_state` | `{ state: object }` | `null` or error string | Atomic NTFS write (`data.json.tmp` → `sync_all` → `MoveFileExW` with Defender lock-retry). |
| `create_shift_backup` | `{ state: object }` | `BackupEntry` | Writes `shiftline-backup-YYYY-MM-DDTHHMM.json` to active backup dir and prunes to last 10 (FR-M3). |
| `list_backups` | `{ backupFolder?: string \| null }` | `BackupEntry[]` | Lists `shiftline-backup-*.json` sorted newest first. |
| `restore_backup` | `{ backupPath: string }` | `object` (`state`) | Validates backup JSON, atomically writes it to `data.json`, and returns parsed state. |
| `get_storage_info` | `{ backupFolder?: string \| null }` | `{ dataDir, dataFile, defaultBackupDir, activeBackupDir, backupCloudCheck, backups }` | Populates Settings → Local data & backups (FR-M4). |
| `open_data_folder` | *(none)* | `null` | Opens `%LOCALAPPDATA%\Shiftline` in Windows Explorer (`explorer.exe`). |
| `open_backup_folder` | `{ backupFolder?: string \| null }` | `null` | Opens the active backup folder in Windows Explorer. |
| `choose_backup_folder` | `{ currentFolder?: string \| null }` | `{ path, cloudCheck }` | Native Windows folder picker + 3-layer cloud-sync detection (NFR-L4). Does not persist until frontend confirms. |
| `check_cloud_sync_path` | `{ path: string }` | `{ isCloudSynced, provider, reason }` | Checks OneDrive env vars, known provider folder names, and NTFS cloud placeholder/reparse attributes. |
| `export_data_dialog` | `{ state: object }` | `{ cancelled, path }` | Legacy native Save dialog defaulting to `shiftline-export-YYYY-MM-DD.json` (FR-M1); writes atomically. |
| `import_data_dialog` | *(none)* | `{ cancelled, filename, data }` | Legacy native Open dialog; parses & validates `customers[]` and `tickets[]`. |
| `generate_recovery_key` | *(none)* | `string` | Generates an 80-bit OS-CSPRNG Recovery Key (`SHFT-XXXX-XXXX-XXXX-XXXX`). |
| `export_backup_dialog` | `{ state: object, mode: "encrypted" \| "unencrypted", secret?: string \| null }` | `{ cancelled, path }` | Native Save dialog for `.slbak` (Argon2id + XChaCha20-Poly1305) or `.json` (SHA-256 checksummed) backup; writes atomically with `0600` perms on Unix. |
| `pick_restore_backup_dialog` | *(none)* | `{ cancelled, path, filename, inspection }` | Native Open dialog accepting `.slbak` & `.json`; inspects envelope header to auto-detect encrypted, unencrypted, or legacy JSON without mutating live data. |
| `preview_restore_backup` | `{ path: string, secret?: string \| null }` | `{ filename, formatKind, encrypted, createdAt, customerCount, ticketCount }` | Verifies AEAD tag or SHA-256 checksum and validates schema before mutation. |
| `restore_backup_file` | `{ path: string, secret?: string \| null }` | `{ data, filename, formatKind, encrypted, preRestorePath }` | Decrypts/verifies, validates/migrates schema, saves `data.pre-restore.json`, atomically replaces `data.json`, and preserves local `backupFolder`. |
| `get_scheduled_backup_status` | *(none)* | `{ config, keyringStatus, cloudCheck, managedBackups }` | Reads machine-local `backup-config.json`, checks OS credential store availability, checks cloud-sync status, and lists managed `.slbak`/`.json` snapshots. |
| `configure_scheduled_backup` | `{ input, secret?: string \| null, state: object }` | `ScheduledBackupStatusResponse` | Saves scheduled backup config, caches secret in OS keyring when encrypted, and runs Day-1 round-trip verification before marking backups active. |
| `clear_stored_backup_secret` | *(none)* | `null` | Deletes cached backup secret from the OS credential store. |
| `run_scheduled_backup_now` | `{ state: object }` | `{ ran, status, entry, error, config }` | Immediately creates a managed snapshot (bypassing cadence & hash checks) and prunes to retention limit. |
| `evaluate_scheduled_backup` | `{ state: object, trigger: "startup" \| "periodic" \| "exit" \| "new_shift" }` | `{ ran, status, entry, error, config }` | Change-aware overdue check; writes snapshot only when cadence elapsed AND state hash or mode changed; records passive error in `backup-config.json` without blocking UI. |
| `set_window_theme` | `{ theme: "system" \| "light" \| "dark" }` | `null` | Syncs Tauri theme and Win32 `DWMWA_USE_IMMERSIVE_DARK_MODE` title bar. |
| `show_main_window` | *(none)* | `null` | Reveals the hidden main window after initial render (prevents white flash in Dark mode). |
| `send_followup_notification` | `{ ticketId?: string \| null, title: string, body: string }` | `null` or error string | Shows a local-only Windows 11 notification via `Shell_NotifyIconW` (`NIIF_RESPECT_QUIET_TIME`) and remembers `ticketId` for click-to-focus (`FR-T8`). |
| `confirm_close_window` | `{ state?: object \| null }` | `null` | Flushes final state (if dirty), sets `allow_close = true`, and completes window close. |

## Backend → Frontend events

| Event | Payload | Trigger | Frontend action |
|---|---|---|---|
| `shiftline://power-resume` | `null` | Win32 `WM_POWERBROADCAST` (`PBT_APMRESUMEAUTOMATIC` / `PBT_APMRESUMESUSPEND`) | Resets `ui.bannerDismissed = false`, re-evaluates the "Start a new shift?" banner (FR-SH3), and refreshes follow-up due chips. |
| `shiftline://close-requested` | `null` | `WindowEvent::CloseRequested` or `WM_QUERYENDSESSION` on `main` | Cancels debounce timer, passes dirty state (if any) to `confirm_close_window`. Rust enforces an 800 ms safety fallback so shutdown never hangs. |
| `shiftline://notification-clicked` | `string \| null` (`ticketId`) | Win32 `NIN_BALLOONUSERCLICK` on follow-up notification | Focuses main window, selects the notified ticket, expands its customer group, and scrolls it into view (`FR-T8`). |

## Shared types

```ts
interface BackupEntry {
  filename: string;
  path: string;
  sizeBytes: number;
  modifiedEpochMs: number;
}

interface CloudSyncCheck {
  isCloudSynced: boolean;
  provider: string | null;
  reason: string | null;
}
```
