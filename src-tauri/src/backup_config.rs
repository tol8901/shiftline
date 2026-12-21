use chrono::{DateTime, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

use crate::backup_crypto::BackupMode;
use crate::storage::write_file_atomic_resilient;

pub const BACKUP_CONFIG_FILE_NAME: &str = "backup-config.json";
pub const DEFAULT_RETENTION_COUNT: usize = 15;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BackupCadence {
    Off,
    Daily,
    Weekly,
    Monthly,
    OnNewShift,
}

impl BackupCadence {
    pub fn from_str_opt(s: &str) -> Option<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "off" => Some(Self::Off),
            "daily" => Some(Self::Daily),
            "weekly" => Some(Self::Weekly),
            "monthly" => Some(Self::Monthly),
            "on_new_shift" | "onnewshift" => Some(Self::OnNewShift),
            _ => None,
        }
    }

    pub fn interval_seconds(&self) -> Option<i64> {
        match self {
            Self::Daily => Some(24 * 3600),
            Self::Weekly => Some(7 * 24 * 3600),
            Self::Monthly => Some(30 * 24 * 3600),
            Self::Off | Self::OnNewShift => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BackupTrigger {
    Startup,
    Periodic,
    Exit,
    NewShift,
}

impl BackupTrigger {
    pub fn from_str_opt(s: &str) -> Option<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "startup" => Some(Self::Startup),
            "periodic" => Some(Self::Periodic),
            "exit" => Some(Self::Exit),
            "new_shift" | "newshift" => Some(Self::NewShift),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupConfig {
    pub enabled: bool,
    pub destination_dir: String,
    pub mode: BackupMode,
    pub cadence: BackupCadence,
    pub retention_count: usize,
    pub last_backup_at: Option<String>,
    pub last_backup_hash: Option<String>,
    pub last_backup_mode: Option<BackupMode>,
    pub last_backup_file: Option<String>,
    pub last_error: Option<String>,
    pub last_error_at: Option<String>,
}

impl Default for BackupConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            destination_dir: String::new(),
            mode: BackupMode::Encrypted,
            cadence: BackupCadence::Off,
            retention_count: DEFAULT_RETENTION_COUNT,
            last_backup_at: None,
            last_backup_hash: None,
            last_backup_mode: None,
            last_backup_file: None,
            last_error: None,
            last_error_at: None,
        }
    }
}

pub fn now_utc_iso() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true)
}

/// Loads machine-local `backup-config.json` from `data_dir`. Defaults to disabled/opt-in if missing.
pub fn load_backup_config(data_dir: &Path) -> BackupConfig {
    let path = data_dir.join(BACKUP_CONFIG_FILE_NAME);
    let Ok(raw) = fs::read(path) else {
        return BackupConfig::default();
    };
    let mut cfg: BackupConfig = serde_json::from_slice(&raw).unwrap_or_default();
    if cfg.retention_count == 0 {
        cfg.retention_count = DEFAULT_RETENTION_COUNT;
    }
    cfg
}

/// Atomically persists machine-local `backup-config.json` with restrictive Unix `0600` permissions.
pub fn save_backup_config(data_dir: &Path, config: &BackupConfig) -> Result<(), String> {
    let path = data_dir.join(BACKUP_CONFIG_FILE_NAME);
    let bytes = serde_json::to_vec_pretty(config)
        .map_err(|e| format!("Failed to serialize backup config: {}", e))?;
    write_file_atomic_resilient(&path, &bytes)
}

/// Change-aware overdue check (Spec Section 4):
/// Executes only if enabled, destination is set, cadence condition is met, AND
/// either the state SHA-256 hash changed or the backup mode changed since the last backup.
pub fn is_backup_due(
    config: &BackupConfig,
    current_state_hash: &str,
    now_utc: DateTime<Utc>,
    trigger: BackupTrigger,
) -> bool {
    if !config.enabled
        || config.destination_dir.trim().is_empty()
        || config.cadence == BackupCadence::Off
    {
        return false;
    }

    let state_or_mode_changed = config.last_backup_hash.as_deref() != Some(current_state_hash)
        || config.last_backup_mode != Some(config.mode)
        || config.last_backup_at.is_none();

    if !state_or_mode_changed {
        return false;
    }

    match config.cadence {
        BackupCadence::Off => false,
        BackupCadence::OnNewShift => trigger == BackupTrigger::NewShift,
        BackupCadence::Daily | BackupCadence::Weekly | BackupCadence::Monthly => {
            if trigger == BackupTrigger::NewShift {
                return false;
            }
            let Some(interval_secs) = config.cadence.interval_seconds() else {
                return false;
            };
            let Some(last_str) = config.last_backup_at.as_deref() else {
                return true;
            };
            let Ok(last_dt) = DateTime::parse_from_rfc3339(last_str) else {
                return true;
            };
            let elapsed = now_utc.signed_duration_since(last_dt.with_timezone(&Utc));
            elapsed.num_seconds() >= interval_secs
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Duration;
    use tempfile::TempDir;

    #[test]
    fn default_config_is_opt_in_disabled_and_encrypted() {
        let cfg = BackupConfig::default();
        assert!(!cfg.enabled);
        assert_eq!(cfg.cadence, BackupCadence::Off);
        assert_eq!(cfg.mode, BackupMode::Encrypted);
        assert_eq!(cfg.retention_count, 15);
    }

    #[test]
    fn config_round_trips_on_disk() {
        let dir = TempDir::new().unwrap();
        let cfg = BackupConfig {
            enabled: true,
            destination_dir: dir.path().to_string_lossy().to_string(),
            cadence: BackupCadence::Daily,
            mode: BackupMode::Unencrypted,
            ..Default::default()
        };
        save_backup_config(dir.path(), &cfg).unwrap();

        let loaded = load_backup_config(dir.path());
        assert!(loaded.enabled);
        assert_eq!(loaded.cadence, BackupCadence::Daily);
        assert_eq!(loaded.mode, BackupMode::Unencrypted);
    }

    #[test]
    fn overdue_check_skips_when_hash_and_mode_unchanged() {
        let now = Utc::now();
        let cfg = BackupConfig {
            enabled: true,
            destination_dir: "/tmp/backups".to_string(),
            mode: BackupMode::Encrypted,
            cadence: BackupCadence::Daily,
            retention_count: 15,
            last_backup_at: Some((now - Duration::hours(48)).to_rfc3339()),
            last_backup_hash: Some("abc123".to_string()),
            last_backup_mode: Some(BackupMode::Encrypted),
            last_backup_file: None,
            last_error: None,
            last_error_at: None,
        };

        // Unchanged hash & mode -> never creates duplicate backup
        assert!(!is_backup_due(&cfg, "abc123", now, BackupTrigger::Startup));

        // Changed hash after 48h -> due
        assert!(is_backup_due(&cfg, "def456", now, BackupTrigger::Startup));

        // Changed hash after only 12h -> not yet due for Daily
        let recent_cfg = BackupConfig {
            last_backup_at: Some((now - Duration::hours(12)).to_rfc3339()),
            ..cfg.clone()
        };
        assert!(!is_backup_due(&recent_cfg, "def456", now, BackupTrigger::Periodic));

        // Mode switched after 48h with same hash -> due
        let switched_mode_cfg = BackupConfig {
            mode: BackupMode::Unencrypted,
            ..cfg.clone()
        };
        assert!(is_backup_due(&switched_mode_cfg, "abc123", now, BackupTrigger::Exit));
    }

    #[test]
    fn on_new_shift_cadence_only_fires_on_new_shift_trigger() {
        let now = Utc::now();
        let cfg = BackupConfig {
            enabled: true,
            destination_dir: "/tmp/backups".to_string(),
            mode: BackupMode::Encrypted,
            cadence: BackupCadence::OnNewShift,
            retention_count: 15,
            last_backup_at: Some((now - Duration::minutes(10)).to_rfc3339()),
            last_backup_hash: Some("old".to_string()),
            last_backup_mode: Some(BackupMode::Encrypted),
            last_backup_file: None,
            last_error: None,
            last_error_at: None,
        };
        assert!(!is_backup_due(&cfg, "new", now, BackupTrigger::Startup));
        assert!(!is_backup_due(&cfg, "new", now, BackupTrigger::Periodic));
        assert!(is_backup_due(&cfg, "new", now, BackupTrigger::NewShift));
        assert!(!is_backup_due(&cfg, "old", now, BackupTrigger::NewShift));
    }
}
