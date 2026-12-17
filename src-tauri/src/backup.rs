use chrono::Local;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::Path;

use crate::storage::{atomic_write_bytes, clean_display_path};

pub const MAX_BACKUPS: usize = 10;
pub const BACKUP_PREFIX: &str = "shiftline-backup-";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupEntry {
    pub filename: String,
    pub path: String,
    pub size_bytes: u64,
    pub modified_epoch_ms: u64,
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
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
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
}
