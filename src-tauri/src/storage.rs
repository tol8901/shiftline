use chrono::Local;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
#[cfg(windows)]
use std::thread;
#[cfg(windows)]
use std::time::Duration;

use crate::backup::{self, BackupEntry};

pub const CURRENT_SCHEMA_VERSION: u64 = 1;
pub const DATA_FILE_NAME: &str = "data.json";
pub const PRE_RESTORE_FILE_NAME: &str = "data.pre-restore.json";
pub const WINDOW_STATE_FILE_NAME: &str = "window-state.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadStateResponse {
    /// "ok" | "fresh" | "corrupted" | "unsupported_version"
    pub status: String,
    pub data: Option<Value>,
    pub data_file: String,
    pub corrupted_file: Option<String>,
    pub backups: Vec<BackupEntry>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowState {
    pub width: u32,
    pub height: u32,
    pub x: i32,
    pub y: i32,
    pub maximized: bool,
}

/// Resolves the canonical local-only Shiftline data directory:
/// - Windows: `%LOCALAPPDATA%\Shiftline` (NFR-L3)
/// - macOS:   `~/Library/Application Support/Shiftline`
/// - Linux:   `$XDG_DATA_HOME/Shiftline` or `~/.local/share/Shiftline`
pub fn default_data_dir() -> PathBuf {
    #[cfg(windows)]
    {
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            return PathBuf::from(local).join("Shiftline");
        }
    }

    #[cfg(target_os = "macos")]
    {
        if let Some(home) = std::env::var_os("HOME") {
            return PathBuf::from(home)
                .join("Library")
                .join("Application Support")
                .join("Shiftline");
        }
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Some(xdg) = std::env::var_os("XDG_DATA_HOME") {
            return PathBuf::from(xdg).join("Shiftline");
        }
        if let Some(home) = std::env::var_os("HOME") {
            return PathBuf::from(home)
                .join(".local")
                .join("share")
                .join("Shiftline");
        }
    }

    std::env::current_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("ShiftlineData")
}

pub fn default_backup_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("backups")
}

/// Strips Windows extended-length `\\?\` prefix for clean display and Explorer invocations.
pub fn clean_display_path(path: &Path) -> String {
    let s = path.to_string_lossy();
    if let Some(stripped) = s.strip_prefix(r"\\?\") {
        stripped.to_string()
    } else {
        s.into_owned()
    }
}

/// Atomic file write safe on Windows / NTFS, macOS / APFS, and Linux / POSIX & FUSE/GVFS:
/// 1. Write to a unique temporary file in the destination directory (same volume/mount).
/// 2. Apply restrictive `0600` permissions on Unix.
/// 3. Flush buffers to disk (`sync_all`, tolerating FUSE/GVFS filesystems that return EINVAL/EOPNOTSUPP).
/// 4. Atomically replace `<target>` via `MoveFileExW` (with transient lock retry on Windows) or `fs::rename` (Unix).
pub fn atomic_write_bytes(target: &Path, bytes: &[u8]) -> Result<(), String> {
    write_file_atomic_resilient(target, bytes)
}

pub fn write_file_atomic_resilient(target: &Path, bytes: &[u8]) -> Result<(), String> {
    if fs::symlink_metadata(target).is_ok_and(|meta| meta.file_type().is_symlink()) {
        return Err(format!(
            "Refusing to overwrite symbolic link at {}",
            clean_display_path(target)
        ));
    }

    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create directory {}: {}", clean_display_path(parent), e))?;
    }

    let suffix: u32 = rand::random();
    let base_name = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("data.json");
    let tmp_name = format!(".shiftline-{}-{}-{:08x}.tmp", base_name, std::process::id(), suffix);
    let tmp_path = target.with_file_name(tmp_name);

    {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)
            .map_err(|e| format!("Failed to create temp file {}: {}", clean_display_path(&tmp_path), e))?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = file.set_permissions(fs::Permissions::from_mode(0o600));
        }

        if let Err(e) = file.write_all(bytes) {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("Failed to write temp file: {}", e));
        }
        if let Err(e) = file.flush() {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("Failed to flush temp file: {}", e));
        }
        if let Err(e) = file.sync_all() {
            let ignorable_fsync = is_ignorable_fsync_error(&e);
            if !ignorable_fsync {
                let _ = fs::remove_file(&tmp_path);
                return Err(format!("Failed to sync temp file to disk: {}", e));
            }
        }
    } // File handle explicitly closed before Windows rename.

    replace_file_atomic(&tmp_path, target)
}

#[cfg(unix)]
fn is_ignorable_fsync_error(err: &std::io::Error) -> bool {
    matches!(
        err.kind(),
        std::io::ErrorKind::Unsupported | std::io::ErrorKind::InvalidInput
    ) || matches!(err.raw_os_error(), Some(22) | Some(45) | Some(95))
}

#[cfg(not(unix))]
fn is_ignorable_fsync_error(_err: &std::io::Error) -> bool {
    false
}

#[cfg(windows)]
fn replace_file_atomic(tmp_path: &Path, target: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::{GetLastError, ERROR_ACCESS_DENIED, ERROR_SHARING_VIOLATION};
    use windows_sys::Win32::Storage::FileSystem::{
        MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
    };

    let src_wide: Vec<u16> = tmp_path.as_os_str().encode_wide().chain(Some(0)).collect();
    let dst_wide: Vec<u16> = target.as_os_str().encode_wide().chain(Some(0)).collect();

    let backoffs_ms = [25u64, 50, 100, 150, 250];
    for (attempt, delay) in backoffs_ms.iter().enumerate() {
        let ok = unsafe {
            MoveFileExW(
                src_wide.as_ptr(),
                dst_wide.as_ptr(),
                MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
            )
        };
        if ok != 0 {
            return Ok(());
        }
        let err_code = unsafe { GetLastError() };
        let retryable = err_code == ERROR_ACCESS_DENIED || err_code == ERROR_SHARING_VIOLATION;
        if retryable && attempt + 1 < backoffs_ms.len() {
            thread::sleep(Duration::from_millis(*delay));
            continue;
        }
        let _ = fs::remove_file(tmp_path);
        return Err(format!(
            "Atomic replace failed for {} (Win32 error {})",
            clean_display_path(target),
            err_code
        ));
    }

    Err("Atomic replace exhausted retries".to_string())
}

#[cfg(not(windows))]
fn replace_file_atomic(tmp_path: &Path, target: &Path) -> Result<(), String> {
    fs::rename(tmp_path, target).map_err(|e| {
        let _ = fs::remove_file(tmp_path);
        format!("Failed to rename temp file to {}: {}", clean_display_path(target), e)
    })
}

/// Loads `data.json` from `data_dir` with non-destructive corruption recovery (NFR-R3)
/// and `schemaVersion` validation / pre-migration backup (NFR-R4).
pub fn load_data_file(data_dir: &Path) -> LoadStateResponse {
    let data_path = data_dir.join(DATA_FILE_NAME);
    let backup_dir = default_backup_dir(data_dir);
    let data_file_str = clean_display_path(&data_path);

    if !data_path.exists() {
        return LoadStateResponse {
            status: "fresh".to_string(),
            data: None,
            data_file: data_file_str,
            corrupted_file: None,
            backups: backup::list_backups(&backup_dir),
            error: None,
        };
    }

    let raw_bytes = match fs::read(&data_path) {
        Ok(b) => b,
        Err(e) => {
            return LoadStateResponse {
                status: "corrupted".to_string(),
                data: None,
                data_file: data_file_str,
                corrupted_file: None,
                backups: backup::list_backups(&backup_dir),
                error: Some(format!("Could not read data.json: {}", e)),
            };
        }
    };

    let parsed: Value = match serde_json::from_slice::<Value>(&raw_bytes) {
        Ok(v) if v.is_object() => v,
        Ok(_) => {
            let renamed = preserve_corrupted_file(&data_path);
            return LoadStateResponse {
                status: "corrupted".to_string(),
                data: None,
                data_file: data_file_str,
                corrupted_file: renamed,
                backups: backup::list_backups(&backup_dir),
                error: Some("data.json root must be a JSON object.".to_string()),
            };
        }
        Err(e) => {
            let renamed = preserve_corrupted_file(&data_path);
            return LoadStateResponse {
                status: "corrupted".to_string(),
                data: None,
                data_file: data_file_str,
                corrupted_file: renamed,
                backups: backup::list_backups(&backup_dir),
                error: Some(format!("Invalid JSON in data.json: {}", e)),
            };
        }
    };

    // Resolve custom backup dir if present in settings for listing
    let effective_backup_dir = resolve_backup_dir_from_state(data_dir, &parsed);

    // Schema version check (NFR-R4)
    let version = parsed
        .get("schemaVersion")
        .and_then(|v| v.as_u64())
        .unwrap_or(1);

    if version > CURRENT_SCHEMA_VERSION {
        return LoadStateResponse {
            status: "unsupported_version".to_string(),
            data: None,
            data_file: data_file_str,
            corrupted_file: None,
            backups: backup::list_backups(&effective_backup_dir),
            error: Some(format!(
                "data.json uses schemaVersion {}, which is newer than this version of Shiftline (supports up to v{}). Update Shiftline before opening this file.",
                version, CURRENT_SCHEMA_VERSION
            )),
        };
    }

    let mut state_val = parsed;
    if version < CURRENT_SCHEMA_VERSION {
        let _ = backup::create_backup(
            &effective_backup_dir,
            &raw_bytes,
            &format!("shiftline-backup-pre-v{}", CURRENT_SCHEMA_VERSION),
        );
        if let Some(obj) = state_val.as_object_mut() {
            obj.insert("schemaVersion".to_string(), Value::from(CURRENT_SCHEMA_VERSION));
        }
        let _ = save_data_file(data_dir, &state_val);
    }

    LoadStateResponse {
        status: "ok".to_string(),
        data: Some(state_val),
        data_file: data_file_str,
        corrupted_file: None,
        backups: backup::list_backups(&effective_backup_dir),
        error: None,
    }
}

fn preserve_corrupted_file(data_path: &Path) -> Option<String> {
    let stamp = Local::now().format("%Y-%m-%dT%H%M%S");
    let corrupted_path = data_path.with_file_name(format!("data.corrupted-{}.json", stamp));
    match fs::rename(data_path, &corrupted_path) {
        Ok(()) => Some(clean_display_path(&corrupted_path)),
        Err(_) => None,
    }
}

pub fn save_data_file(data_dir: &Path, state: &Value) -> Result<(), String> {
    let data_path = data_dir.join(DATA_FILE_NAME);
    let bytes = serde_json::to_vec_pretty(state)
        .map_err(|e| format!("Failed to serialize state JSON: {}", e))?;
    atomic_write_bytes(&data_path, &bytes)
}

/// Saves a local safety copy (`data.pre-restore.json`) inside `data_dir` before overwriting an existing non-empty `data.json`.
pub fn write_pre_restore_safety_copy(data_dir: &Path) -> Result<Option<String>, String> {
    let data_path = data_dir.join(DATA_FILE_NAME);
    if !data_path.exists() {
        return Ok(None);
    }
    let existing = fs::read(&data_path)
        .map_err(|e| format!("Could not read current data.json before restore: {}", e))?;
    if existing.is_empty() {
        return Ok(None);
    }
    let safety_path = data_dir.join(PRE_RESTORE_FILE_NAME);
    write_file_atomic_resilient(&safety_path, &existing)?;
    Ok(Some(clean_display_path(&safety_path)))
}

/// Validates restored state JSON against the Shiftline schema, runs version migration if older,
/// and preserves the current machine's local `backupFolder` (never adopting foreign OS paths).
pub fn validate_and_migrate_restored_state(
    mut state: Value,
    preserve_local_backup_folder: Option<&str>,
) -> Result<Value, String> {
    let Some(obj) = state.as_object_mut() else {
        return Err("Restored backup state must be a JSON object.".to_string());
    };

    let has_customers = obj.get("customers").and_then(|v| v.as_array()).is_some();
    let has_tickets = obj.get("tickets").and_then(|v| v.as_array()).is_some();
    if !has_customers || !has_tickets {
        return Err("Backup data is missing required Shiftline customers/tickets fields.".to_string());
    }

    let version = obj
        .get("schemaVersion")
        .and_then(|v| v.as_u64())
        .unwrap_or(1);

    if version > CURRENT_SCHEMA_VERSION {
        return Err(format!(
            "Backup uses schemaVersion {}, which is newer than this version of Shiftline (supports up to v{}). Update Shiftline before restoring.",
            version, CURRENT_SCHEMA_VERSION
        ));
    }

    if version < CURRENT_SCHEMA_VERSION {
        obj.insert(
            "schemaVersion".to_string(),
            Value::from(CURRENT_SCHEMA_VERSION),
        );
    }

    if let Some(settings) = obj.get_mut("settings").and_then(|v| v.as_object_mut()) {
        match preserve_local_backup_folder {
            Some(local_dir) if !local_dir.trim().is_empty() => {
                settings.insert(
                    "backupFolder".to_string(),
                    Value::String(local_dir.trim().to_string()),
                );
            }
            _ => {
                settings.remove("backupFolder");
            }
        }
    }

    Ok(state)
}

/// Reads the current machine's legacy `settings.backupFolder` from `data.json` if present.
pub fn read_existing_backup_folder(data_dir: &Path) -> Option<String> {
    let data_path = data_dir.join(DATA_FILE_NAME);
    let raw = fs::read(data_path).ok()?;
    let val: Value = serde_json::from_slice(&raw).ok()?;
    val.get("settings")
        .and_then(|s| s.get("backupFolder"))
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

pub fn resolve_backup_dir_from_state(data_dir: &Path, state: &Value) -> PathBuf {
    if let Some(custom) = state
        .get("settings")
        .and_then(|s| s.get("backupFolder"))
        .and_then(|v| v.as_str())
    {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    default_backup_dir(data_dir)
}

pub fn load_window_state(data_dir: &Path) -> Option<WindowState> {
    let path = data_dir.join(WINDOW_STATE_FILE_NAME);
    let raw = fs::read(path).ok()?;
    serde_json::from_slice(&raw).ok()
}

pub fn save_window_state(data_dir: &Path, ws: &WindowState) -> Result<(), String> {
    let path = data_dir.join(WINDOW_STATE_FILE_NAME);
    let bytes = serde_json::to_vec_pretty(ws)
        .map_err(|e| format!("Failed to serialize window state: {}", e))?;
    atomic_write_bytes(&path, &bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tempfile::TempDir;

    #[test]
    fn atomic_write_round_trip_leaves_no_tmp() {
        let dir = TempDir::new().unwrap();
        let state = json!({
            "schemaVersion": 1,
            "shift": { "startedAt": "2026-12-17T16:00:00+01:00" },
            "settings": { "usualShiftStart": "16:00" },
            "customers": [],
            "tickets": []
        });

        save_data_file(dir.path(), &state).unwrap();
        assert!(dir.path().join("data.json").exists());
        assert!(!dir.path().join("data.json.tmp").exists());

        let loaded = load_data_file(dir.path());
        assert_eq!(loaded.status, "ok");
        assert_eq!(loaded.data.unwrap()["shift"]["startedAt"], "2026-12-17T16:00:00+01:00");
    }

    #[test]
    fn fresh_directory_returns_fresh_status() {
        let dir = TempDir::new().unwrap();
        let loaded = load_data_file(dir.path());
        assert_eq!(loaded.status, "fresh");
        assert!(loaded.data.is_none());
    }

    #[test]
    fn corrupted_json_is_preserved_and_not_overwritten() {
        let dir = TempDir::new().unwrap();
        let data_path = dir.path().join("data.json");
        fs::write(&data_path, b"{ not valid json !!!").unwrap();

        let loaded = load_data_file(dir.path());
        assert_eq!(loaded.status, "corrupted");
        assert!(loaded.corrupted_file.is_some());

        let corrupted_path = PathBuf::from(loaded.corrupted_file.unwrap());
        assert!(corrupted_path.exists());
        assert_eq!(fs::read_to_string(&corrupted_path).unwrap(), "{ not valid json !!!");
    }

    #[test]
    fn newer_schema_version_is_rejected_without_modification() {
        let dir = TempDir::new().unwrap();
        let future = json!({ "schemaVersion": 99, "tickets": [] });
        fs::write(dir.path().join("data.json"), serde_json::to_vec(&future).unwrap()).unwrap();

        let loaded = load_data_file(dir.path());
        assert_eq!(loaded.status, "unsupported_version");
        assert!(loaded.data.is_none());
        // Original file stays untouched
        assert!(dir.path().join("data.json").exists());
    }

    #[test]
    fn pre_restore_safety_copy_preserves_existing_data_json() {
        let dir = TempDir::new().unwrap();
        assert!(write_pre_restore_safety_copy(dir.path()).unwrap().is_none());

        let original = json!({ "schemaVersion": 1, "customers": [], "tickets": [{ "number": "INC-1" }] });
        save_data_file(dir.path(), &original).unwrap();

        let copied = write_pre_restore_safety_copy(dir.path()).unwrap().unwrap();
        let copied_path = PathBuf::from(copied);
        assert!(copied_path.exists());
        let parsed: Value = serde_json::from_slice(&fs::read(copied_path).unwrap()).unwrap();
        assert_eq!(parsed["tickets"][0]["number"], "INC-1");
    }

    #[test]
    fn validate_restored_state_migrates_old_and_preserves_local_backup_folder() {
        let restored_from_mac = json!({
            "schemaVersion": 0,
            "settings": { "theme": "dark", "backupFolder": "/Users/bob/iCloud/Backups" },
            "customers": [],
            "tickets": []
        });
        let migrated = validate_and_migrate_restored_state(
            restored_from_mac,
            Some(r"C:\Users\alice\Backups"),
        )
        .unwrap();
        assert_eq!(migrated["schemaVersion"], CURRENT_SCHEMA_VERSION);
        assert_eq!(migrated["settings"]["backupFolder"], r"C:\Users\alice\Backups");

        let future = json!({ "schemaVersion": 99, "customers": [], "tickets": [] });
        assert!(validate_and_migrate_restored_state(future, None).is_err());
    }
}
