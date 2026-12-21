use chrono::Local;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::Path;

use crate::backup_crypto::{self, BackupMode};
use crate::storage::{
    atomic_write_bytes, clean_display_path, validate_and_migrate_restored_state,
    write_file_atomic_resilient,
};

pub const MAX_BACKUPS: usize = 10;
pub const BACKUP_PREFIX: &str = "shiftline-backup-";
pub const MANAGED_BACKUP_PREFIX: &str = "shiftline-";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupEntry {
    pub filename: String,
    pub path: String,
    pub size_bytes: u64,
    pub modified_epoch_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagedBackupEntry {
    pub filename: String,
    pub path: String,
    pub size_bytes: u64,
    pub modified_epoch_ms: u64,
    pub encrypted: bool,
}

/// Writes a timestamped backup JSON file into `backup_dir` and prunes old shiftline backups
/// to keep at most `MAX_BACKUPS` (FR-M3).
pub fn create_backup(backup_dir: &Path, json_bytes: &[u8], prefix: &str) -> Result<BackupEntry, String> {
    fs::create_dir_all(backup_dir).map_err(|e| {
        format!(
            "Failed to create backup folder {}: {}",
            clean_display_path(backup_dir),
            e
        )
    })?;

    let now = Local::now();
    let mut filename = format!("{}{}.json", prefix, now.format("%Y-%m-%dT%H%M"));
    let mut target = backup_dir.join(&filename);
    if target.exists() {
        filename = format!("{}{}.json", prefix, now.format("%Y-%m-%dT%H%M%S"));
        target = backup_dir.join(&filename);
    }

    atomic_write_bytes(&target, json_bytes)?;

    if prefix == BACKUP_PREFIX {
        prune_old_backups(backup_dir, MAX_BACKUPS);
    }

    let meta = fs::metadata(&target).ok();
    let modified_epoch_ms = meta
        .as_ref()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    Ok(BackupEntry {
        filename,
        path: clean_display_path(&target),
        size_bytes: json_bytes.len() as u64,
        modified_epoch_ms,
    })
}

/// Lists all `shiftline-backup-*.json` files in `backup_dir`, newest first.
pub fn list_backups(backup_dir: &Path) -> Vec<BackupEntry> {
    let entries = match fs::read_dir(backup_dir) {
        Ok(e) => e,
        Err(_) => return Vec::new(),
    };

    let mut list = Vec::new();
    for entry in entries.flatten() {
        let is_regular_file = entry.file_type().map(|ft| ft.is_file()).unwrap_or(false);
        if !is_regular_file {
            continue;
        }
        let path = entry.path();
        let filename = match path.file_name().and_then(|n| n.to_str()) {
            Some(name) if name.starts_with(BACKUP_PREFIX) && name.ends_with(".json") => {
                name.to_string()
            }
            _ => continue,
        };
        let meta = entry.metadata().ok();
        let size_bytes = meta.as_ref().map(|m| m.len()).unwrap_or(0);
        let modified_epoch_ms = meta
            .as_ref()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);

        list.push(BackupEntry {
            filename,
            path: clean_display_path(&path),
            size_bytes,
            modified_epoch_ms,
        });
    }

    // Newest first (lexicographic descending on ISO-formatted timestamp filename, tie-break by mtime)
    list.sort_by(|a, b| {
        b.filename
            .cmp(&a.filename)
            .then_with(|| b.modified_epoch_ms.cmp(&a.modified_epoch_ms))
    });
    list
}

/// Keeps the newest `max_keep` `shiftline-backup-*.json` files and removes older ones.
pub fn prune_old_backups(backup_dir: &Path, max_keep: usize) {
    let list = list_backups(backup_dir);
    if list.len() <= max_keep {
        return;
    }
    for old in &list[max_keep..] {
        let _ = fs::remove_file(&old.path);
    }
}

pub fn read_backup_json(backup_path: &Path) -> Result<Value, String> {
    let raw = fs::read(backup_path)
        .map_err(|e| format!("Could not read backup {}: {}", clean_display_path(backup_path), e))?;
    let val: Value = serde_json::from_slice(&raw)
        .map_err(|e| format!("Backup file is not valid JSON: {}", e))?;
    if !val.is_object() {
        return Err("Backup file root is not a JSON object.".to_string());
    }
    Ok(val)
}

/// Identifies app-managed portable snapshots (`shiftline-YYYY-MM-DD_HHMMSS*.slbak` or `.json`),
/// deliberately excluding legacy `shiftline-backup-*.json` and `shiftline-export-*.json` files.
pub fn classify_managed_backup_filename(name: &str) -> Option<bool> {
    if !name.starts_with(MANAGED_BACKUP_PREFIX)
        || name.starts_with(BACKUP_PREFIX)
        || name.starts_with("shiftline-export-")
        || name.starts_with("shiftline-corrupted-")
    {
        return None;
    }
    if name.ends_with(".slbak") {
        Some(true)
    } else if name.ends_with(".json") {
        Some(false)
    } else {
        None
    }
}

/// Lists all app-managed `shiftline-*.slbak` and `shiftline-*.json` snapshots in `backup_dir`, newest first.
pub fn list_managed_backups(backup_dir: &Path) -> Vec<ManagedBackupEntry> {
    let entries = match fs::read_dir(backup_dir) {
        Ok(e) => e,
        Err(_) => return Vec::new(),
    };

    let mut list = Vec::new();
    for entry in entries.flatten() {
        let is_regular_file = entry.file_type().map(|ft| ft.is_file()).unwrap_or(false);
        if !is_regular_file {
            continue;
        }
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        let Some(encrypted) = classify_managed_backup_filename(name) else {
            continue;
        };
        let meta = entry.metadata().ok();
        let size_bytes = meta.as_ref().map(|m| m.len()).unwrap_or(0);
        let modified_epoch_ms = meta
            .as_ref()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);

        list.push(ManagedBackupEntry {
            filename: name.to_string(),
            path: clean_display_path(&path),
            size_bytes,
            modified_epoch_ms,
            encrypted,
        });
    }

    list.sort_by(|a, b| {
        b.filename
            .cmp(&a.filename)
            .then_with(|| b.modified_epoch_ms.cmp(&a.modified_epoch_ms))
    });
    list
}

/// Keeps the newest `max_keep` app-managed `.slbak` / `.json` backups and removes older ones.
pub fn prune_managed_backups(backup_dir: &Path, max_keep: usize) {
    if max_keep == 0 {
        return;
    }
    let list = list_managed_backups(backup_dir);
    if list.len() <= max_keep {
        return;
    }
    for old in &list[max_keep..] {
        let _ = fs::remove_file(&old.path);
    }
}

/// Writes an immutable timestamped managed backup (`shiftline-YYYY-MM-DD_HHMMSS.slbak` or `.json`),
/// optionally runs Day-1 round-trip verification (read back + decrypt/verify + schema check),
/// and prunes older snapshots only after the new snapshot succeeds.
pub fn write_managed_backup(
    backup_dir: &Path,
    state: &Value,
    mode: BackupMode,
    secret: Option<&str>,
    retention_count: usize,
    verify_round_trip: bool,
) -> Result<ManagedBackupEntry, String> {
    fs::create_dir_all(backup_dir).map_err(|e| {
        format!(
            "Destination folder unavailable ({}): {}",
            clean_display_path(backup_dir),
            e
        )
    })?;

    let sealed_bytes = backup_crypto::seal_backup(state, mode, secret)?;
    let ext = mode.extension();
    let stamp = Local::now().format("%Y-%m-%d_%H%M%S");

    let mut filename = format!("{}{}.{}", MANAGED_BACKUP_PREFIX, stamp, ext);
    let mut target = backup_dir.join(&filename);
    let mut seq = 1u32;
    while target.exists() && seq < 1000 {
        filename = format!("{}{}-{:02}.{}", MANAGED_BACKUP_PREFIX, stamp, seq, ext);
        target = backup_dir.join(&filename);
        seq += 1;
    }

    write_file_atomic_resilient(&target, &sealed_bytes)?;

    if verify_round_trip {
        let verify_result = (|| -> Result<(), String> {
            let read_back = fs::read(&target)
                .map_err(|e| format!("Day-1 verification could not read back backup: {}", e))?;
            let (restored_state, insp) = backup_crypto::open_any_backup(&read_back, secret)?;
            let expected_encrypted = mode == BackupMode::Encrypted;
            if insp.encrypted != expected_encrypted {
                return Err("Day-1 verification detected unexpected backup encryption mode.".to_string());
            }
            let _ = validate_and_migrate_restored_state(restored_state, None)?;
            Ok(())
        })();

        if let Err(err) = verify_result {
            let _ = fs::remove_file(&target);
            return Err(err);
        }
    }

    // Prune older snapshots ONLY after the new backup is confirmed on disk
    prune_managed_backups(backup_dir, retention_count);

    let meta = fs::metadata(&target).ok();
    let modified_epoch_ms = meta
        .as_ref()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    Ok(ManagedBackupEntry {
        filename,
        path: clean_display_path(&target),
        size_bytes: sealed_bytes.len() as u64,
        modified_epoch_ms,
        encrypted: mode == BackupMode::Encrypted,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn backup_retention_keeps_last_ten_newest() {
        let dir = TempDir::new().unwrap();
        for i in 1..=14 {
            let name = format!("shiftline-backup-2026-12-{:02}T1600.json", i);
            fs::write(dir.path().join(name), br#"{"schemaVersion":1}"#).unwrap();
        }

        prune_old_backups(dir.path(), MAX_BACKUPS);
        let remaining = list_backups(dir.path());
        assert_eq!(remaining.len(), 10);
        assert_eq!(remaining[0].filename, "shiftline-backup-2026-12-14T1600.json");
        assert_eq!(remaining[9].filename, "shiftline-backup-2026-12-05T1600.json");
    }

    #[test]
    fn create_backup_writes_valid_json_entry() {
        let dir = TempDir::new().unwrap();
        let entry = create_backup(dir.path(), br#"{"schemaVersion":1,"tickets":[]}"#, BACKUP_PREFIX).unwrap();
        assert!(entry.filename.starts_with(BACKUP_PREFIX));
        let parsed = read_backup_json(Path::new(&entry.path)).unwrap();
        assert_eq!(parsed["schemaVersion"], 1);
    }

    #[test]
    fn managed_backup_retention_keeps_fifteen_and_ignores_unrelated_files() {
        let dir = TempDir::new().unwrap();
        for i in 1..=18 {
            let ext = if i % 2 == 0 { "slbak" } else { "json" };
            let name = format!("shiftline-2026-12-{:02}_120000.{}", i, ext);
            fs::write(dir.path().join(name), b"{}").unwrap();
        }
        // Unrelated & legacy files must never be pruned
        fs::write(dir.path().join("notes.txt"), b"keep").unwrap();
        fs::write(dir.path().join("shiftline-backup-2026-12-01T1600.json"), b"{}").unwrap();

        prune_managed_backups(dir.path(), 15);
        let remaining = list_managed_backups(dir.path());
        assert_eq!(remaining.len(), 15);
        assert_eq!(remaining[0].filename, "shiftline-2026-12-18_120000.slbak");
        assert!(remaining[0].encrypted);
        assert!(dir.path().join("notes.txt").exists());
        assert!(dir.path().join("shiftline-backup-2026-12-01T1600.json").exists());
    }

    #[test]
    fn managed_backup_day1_round_trip_succeeds_for_both_modes() {
        let dir = TempDir::new().unwrap();
        let state = serde_json::json!({
            "schemaVersion": 1,
            "shift": { "startedAt": "2026-12-20T16:00:00Z" },
            "settings": { "theme": "dark" },
            "customers": [],
            "tickets": []
        });

        let unenc = write_managed_backup(
            dir.path(),
            &state,
            BackupMode::Unencrypted,
            None,
            15,
            true,
        )
        .unwrap();
        assert!(unenc.filename.ends_with(".json"));
        assert!(!unenc.encrypted);

        let enc = write_managed_backup(
            dir.path(),
            &state,
            BackupMode::Encrypted,
            Some("SHFT-2345-6789-ABCD-EFGH"),
            15,
            true,
        )
        .unwrap();
        assert!(enc.filename.ends_with(".slbak"));
        assert!(enc.encrypted);
    }
}
