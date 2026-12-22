use chrono::{Local, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, State, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, FilePath};

use crate::backup::{self, BackupEntry, ManagedBackupEntry, BACKUP_PREFIX};
use crate::backup_config::{self, BackupCadence, BackupConfig, BackupTrigger};
use crate::backup_crypto::{self, BackupInspection, BackupMode};
use crate::cloud_guard::{self, CloudSyncCheck};
use crate::keyring_store::{self, KeyringStatus};
use crate::storage::{self, clean_display_path, LoadStateResponse};
use crate::win_platform;

pub struct AppRuntimeState {
    pub data_dir: PathBuf,
    pub allow_close: AtomicBool,
    pub last_notified_ticket_id: Mutex<Option<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageInfo {
    pub data_dir: String,
    pub data_file: String,
    pub default_backup_dir: String,
    pub active_backup_dir: String,
    pub backup_cloud_check: CloudSyncCheck,
    pub backups: Vec<BackupEntry>,
    pub is_packaged_msix: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChooseFolderResponse {
    pub path: Option<String>,
    pub cloud_check: Option<CloudSyncCheck>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportDialogResponse {
    pub cancelled: bool,
    pub filename: Option<String>,
    pub data: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportDialogResponse {
    pub cancelled: bool,
    pub path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PickRestoreBackupResponse {
    pub cancelled: bool,
    pub path: Option<String>,
    pub filename: Option<String>,
    pub inspection: Option<BackupInspection>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewRestoreBackupResponse {
    pub filename: String,
    pub format_kind: String,
    pub encrypted: bool,
    pub created_at: Option<String>,
    pub customer_count: usize,
    pub ticket_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreBackupFileResponse {
    pub data: Value,
    pub filename: String,
    pub format_kind: String,
    pub encrypted: bool,
    pub pre_restore_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduledBackupStatusResponse {
    pub config: BackupConfig,
    pub keyring_status: KeyringStatus,
    pub cloud_check: Option<CloudSyncCheck>,
    pub managed_backups: Vec<ManagedBackupEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigureScheduledBackupInput {
    pub enabled: bool,
    pub destination_dir: String,
    pub mode: String,
    pub cadence: String,
    pub retention_count: Option<usize>,
    pub clear_stored_secret: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupRunResult {
    pub ran: bool,
    /// "ok" | "skipped" | "failed"
    pub status: String,
    pub entry: Option<ManagedBackupEntry>,
    pub error: Option<String>,
    pub config: BackupConfig,
}

#[tauri::command]
pub fn load_state(runtime: State<'_, AppRuntimeState>) -> LoadStateResponse {
    storage::load_data_file(&runtime.data_dir)
}

#[tauri::command]
pub fn save_state(runtime: State<'_, AppRuntimeState>, state: Value) -> Result<(), String> {
    storage::save_data_file(&runtime.data_dir, &state)
}

#[tauri::command]
pub fn create_shift_backup(
    runtime: State<'_, AppRuntimeState>,
    state: Value,
) -> Result<BackupEntry, String> {
    let backup_dir = storage::resolve_backup_dir_from_state(&runtime.data_dir, &state);
    let bytes = serde_json::to_vec_pretty(&state)
        .map_err(|e| format!("Failed to serialize backup JSON: {}", e))?;
    backup::create_backup(&backup_dir, &bytes, BACKUP_PREFIX)
}

#[tauri::command]
pub fn list_backups(
    runtime: State<'_, AppRuntimeState>,
    backup_folder: Option<String>,
) -> Vec<BackupEntry> {
    let dir = resolve_optional_backup_dir(&runtime.data_dir, backup_folder.as_deref());
    backup::list_backups(&dir)
}

#[tauri::command]
pub fn restore_backup(
    runtime: State<'_, AppRuntimeState>,
    backup_path: String,
) -> Result<Value, String> {
    let path = PathBuf::from(&backup_path);
    let data = backup::read_backup_json(&path)?;
    storage::save_data_file(&runtime.data_dir, &data)?;
    Ok(data)
}

#[tauri::command]
pub fn get_storage_info(
    runtime: State<'_, AppRuntimeState>,
    backup_folder: Option<String>,
) -> StorageInfo {
    let default_bdir = storage::default_backup_dir(&runtime.data_dir);
    let active_bdir = resolve_optional_backup_dir(&runtime.data_dir, backup_folder.as_deref());
    let cloud_check = cloud_guard::check_path(&active_bdir);
    let backups = backup::list_backups(&active_bdir);

    StorageInfo {
        data_dir: clean_display_path(&runtime.data_dir),
        data_file: clean_display_path(&runtime.data_dir.join(storage::DATA_FILE_NAME)),
        default_backup_dir: clean_display_path(&default_bdir),
        active_backup_dir: clean_display_path(&active_bdir),
        backup_cloud_check: cloud_check,
        backups,
        is_packaged_msix: win_platform::is_packaged_msix(),
    }
}

#[tauri::command]
pub fn open_data_folder(runtime: State<'_, AppRuntimeState>) -> Result<(), String> {
    win_platform::open_folder_in_file_manager(&runtime.data_dir)
}

#[tauri::command]
pub fn open_backup_folder(
    runtime: State<'_, AppRuntimeState>,
    backup_folder: Option<String>,
) -> Result<(), String> {
    let dir = resolve_optional_backup_dir(&runtime.data_dir, backup_folder.as_deref());
    win_platform::open_folder_in_file_manager(&dir)
}

#[tauri::command]
pub fn check_cloud_sync_path(path: String) -> CloudSyncCheck {
    cloud_guard::check_path(PathBuf::from(path).as_path())
}

#[tauri::command]
pub async fn choose_backup_folder(
    app: AppHandle,
    current_folder: Option<String>,
) -> Result<ChooseFolderResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut builder = app.dialog().file().set_title("Choose backup folder");
        if let Some(curr) = current_folder {
            let p = PathBuf::from(curr);
            if p.exists() {
                builder = builder.set_directory(p);
            }
        }

        let picked = builder.blocking_pick_folder();
        match picked {
            Some(FilePath::Path(p)) => {
                let check = cloud_guard::check_path(&p);
                Ok(ChooseFolderResponse {
                    path: Some(clean_display_path(&p)),
                    cloud_check: Some(check),
                })
            }
            _ => Ok(ChooseFolderResponse {
                path: None,
                cloud_check: None,
            }),
        }
    })
    .await
    .map_err(|e| format!("Folder dialog task failed: {}", e))?
}

#[tauri::command]
pub async fn export_data_dialog(
    app: AppHandle,
    state: Value,
) -> Result<ExportDialogResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let default_name = format!(
            "shiftline-export-{}.json",
            Local::now().format("%Y-%m-%d")
        );
        let picked = app
            .dialog()
            .file()
            .set_title("Export Shiftline data")
            .set_file_name(&default_name)
            .add_filter("Shiftline JSON", &["json"])
            .blocking_save_file();

        match picked {
            Some(FilePath::Path(dest)) => {
                let bytes = serde_json::to_vec_pretty(&state)
                    .map_err(|e| format!("Failed to serialize export JSON: {}", e))?;
                storage::atomic_write_bytes(&dest, &bytes)?;
                Ok(ExportDialogResponse {
                    cancelled: false,
                    path: Some(clean_display_path(&dest)),
                })
            }
            _ => Ok(ExportDialogResponse {
                cancelled: true,
                path: None,
            }),
        }
    })
    .await
    .map_err(|e| format!("Export dialog task failed: {}", e))?
}

#[tauri::command]
pub async fn import_data_dialog(app: AppHandle) -> Result<ImportDialogResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .set_title("Import Shiftline data")
            .add_filter("Shiftline JSON", &["json"])
            .blocking_pick_file();

        match picked {
            Some(FilePath::Path(src)) => {
                let raw = std::fs::read(&src)
                    .map_err(|e| format!("Could not read file {}: {}", clean_display_path(&src), e))?;
                let parsed: Value = serde_json::from_slice(&raw)
                    .map_err(|e| format!("Selected file is not valid JSON: {}", e))?;

                let has_customers = parsed.get("customers").and_then(|v| v.as_array()).is_some();
                let has_tickets = parsed.get("tickets").and_then(|v| v.as_array()).is_some();
                if !has_customers || !has_tickets {
                    return Err("Selected file is not a valid Shiftline data export.".to_string());
                }

                let filename = src
                    .file_name()
                    .and_then(|n| n.to_str())
                    .map(|s| s.to_string());

                Ok(ImportDialogResponse {
                    cancelled: false,
                    filename,
                    data: Some(parsed),
                })
            }
            _ => Ok(ImportDialogResponse {
                cancelled: true,
                filename: None,
                data: None,
            }),
        }
    })
    .await
    .map_err(|e| format!("Import dialog task failed: {}", e))?
}

#[tauri::command]
pub fn generate_recovery_key() -> String {
    backup_crypto::generate_recovery_key()
}

#[tauri::command]
pub async fn export_backup_dialog(
    app: AppHandle,
    state: Value,
    mode: String,
    secret: Option<String>,
) -> Result<ExportDialogResponse, String> {
    let parsed_mode = BackupMode::from_str_opt(&mode)
        .ok_or_else(|| format!("Unsupported backup mode \"{}\".", mode))?;

    if parsed_mode == BackupMode::Encrypted {
        let s = secret.as_deref().unwrap_or("").trim();
        if s.is_empty() {
            return Err("Passphrase or Recovery Key is required for encrypted backups.".to_string());
        }
    }

    tauri::async_runtime::spawn_blocking(move || {
        let stamp = Local::now().format("%Y-%m-%d_%H%M%S");
        let (default_name, filter_name, filter_ext) = match parsed_mode {
            BackupMode::Encrypted => (
                format!("shiftline-{}.slbak", stamp),
                "Shiftline Encrypted Backup",
                &["slbak"][..],
            ),
            BackupMode::Unencrypted => (
                format!("shiftline-{}.json", stamp),
                "Shiftline Unencrypted Backup (JSON)",
                &["json"][..],
            ),
        };

        let picked = app
            .dialog()
            .file()
            .set_title("Export Shiftline backup")
            .set_file_name(&default_name)
            .add_filter(filter_name, filter_ext)
            .blocking_save_file();

        match picked {
            Some(FilePath::Path(dest)) => {
                let bytes = backup_crypto::seal_backup(&state, parsed_mode, secret.as_deref())?;
                storage::write_file_atomic_resilient(&dest, &bytes)?;
                Ok(ExportDialogResponse {
                    cancelled: false,
                    path: Some(clean_display_path(&dest)),
                })
            }
            _ => Ok(ExportDialogResponse {
                cancelled: true,
                path: None,
            }),
        }
    })
    .await
    .map_err(|e| format!("Export backup dialog task failed: {}", e))?
}

#[tauri::command]
pub async fn pick_restore_backup_dialog(
    app: AppHandle,
) -> Result<PickRestoreBackupResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .set_title("Restore Shiftline backup")
            .add_filter("Shiftline Backups (*.slbak, *.json)", &["slbak", "json"])
            .blocking_pick_file();

        match picked {
            Some(FilePath::Path(src)) => {
                let raw = std::fs::read(&src).map_err(|e| {
                    format!("Could not read file {}: {}", clean_display_path(&src), e)
                })?;
                let inspection = backup_crypto::inspect_backup_bytes(&raw)?;
                let filename = src
                    .file_name()
                    .and_then(|n| n.to_str())
                    .map(|s| s.to_string());

                Ok(PickRestoreBackupResponse {
                    cancelled: false,
                    path: Some(clean_display_path(&src)),
                    filename,
                    inspection: Some(inspection),
                })
            }
            _ => Ok(PickRestoreBackupResponse {
                cancelled: true,
                path: None,
                filename: None,
                inspection: None,
            }),
        }
    })
    .await
    .map_err(|e| format!("Restore dialog task failed: {}", e))?
}

#[tauri::command]
pub async fn preview_restore_backup(
    path: String,
    secret: Option<String>,
) -> Result<PreviewRestoreBackupResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let src = PathBuf::from(&path);
        let raw = std::fs::read(&src)
            .map_err(|e| format!("Could not read backup {}: {}", clean_display_path(&src), e))?;
        let (raw_state, inspection) = backup_crypto::open_any_backup(&raw, secret.as_deref())?;
        let validated = storage::validate_and_migrate_restored_state(raw_state, None)?;

        let customer_count = validated
            .get("customers")
            .and_then(|v| v.as_array())
            .map(|a| a.len())
            .unwrap_or(0);
        let ticket_count = validated
            .get("tickets")
            .and_then(|v| v.as_array())
            .map(|a| a.len())
            .unwrap_or(0);
        let filename = src
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("backup")
            .to_string();

        Ok(PreviewRestoreBackupResponse {
            filename,
            format_kind: inspection.format_kind,
            encrypted: inspection.encrypted,
            created_at: inspection.created_at,
            customer_count,
            ticket_count,
        })
    })
    .await
    .map_err(|e| format!("Preview backup task failed: {}", e))?
}

#[tauri::command]
pub async fn restore_backup_file(
    runtime: State<'_, AppRuntimeState>,
    path: String,
    secret: Option<String>,
) -> Result<RestoreBackupFileResponse, String> {
    let data_dir = runtime.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let src = PathBuf::from(&path);
        let raw = std::fs::read(&src)
            .map_err(|e| format!("Could not read backup {}: {}", clean_display_path(&src), e))?;
        let (raw_state, inspection) = backup_crypto::open_any_backup(&raw, secret.as_deref())?;

        let local_backup_folder = storage::read_existing_backup_folder(&data_dir);
        let validated = storage::validate_and_migrate_restored_state(
            raw_state,
            local_backup_folder.as_deref(),
        )?;

        let pre_restore_path = storage::write_pre_restore_safety_copy(&data_dir)?;
        storage::save_data_file(&data_dir, &validated)?;

        let filename = src
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("backup")
            .to_string();

        Ok(RestoreBackupFileResponse {
            data: validated,
            filename,
            format_kind: inspection.format_kind,
            encrypted: inspection.encrypted,
            pre_restore_path,
        })
    })
    .await
    .map_err(|e| format!("Restore backup task failed: {}", e))?
}

fn build_scheduled_backup_status(data_dir: &Path) -> ScheduledBackupStatusResponse {
    let config = backup_config::load_backup_config(data_dir);
    let keyring_status = keyring_store::check_status();
    let dest = config.destination_dir.trim();
    let (cloud_check, managed_backups) = if dest.is_empty() {
        (None, Vec::new())
    } else {
        let p = PathBuf::from(dest);
        (
            Some(cloud_guard::check_path(&p)),
            backup::list_managed_backups(&p),
        )
    };

    ScheduledBackupStatusResponse {
        config,
        keyring_status,
        cloud_check,
        managed_backups,
    }
}

#[tauri::command]
pub async fn get_scheduled_backup_status(
    runtime: State<'_, AppRuntimeState>,
) -> Result<ScheduledBackupStatusResponse, String> {
    let data_dir = runtime.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || build_scheduled_backup_status(&data_dir))
        .await
        .map_err(|e| format!("Backup status task failed: {}", e))
}

#[tauri::command]
pub async fn configure_scheduled_backup(
    runtime: State<'_, AppRuntimeState>,
    input: ConfigureScheduledBackupInput,
    secret: Option<String>,
    state: Value,
) -> Result<ScheduledBackupStatusResponse, String> {
    let data_dir = runtime.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mode = BackupMode::from_str_opt(&input.mode)
            .ok_or_else(|| format!("Unsupported backup format \"{}\".", input.mode))?;
        let cadence = BackupCadence::from_str_opt(&input.cadence)
            .ok_or_else(|| format!("Unsupported backup cadence \"{}\".", input.cadence))?;

        let mut cfg = backup_config::load_backup_config(&data_dir);
        let dest = input.destination_dir.trim().to_string();
        let effective_enabled = input.enabled && cadence != BackupCadence::Off;

        if input.clear_stored_secret.unwrap_or(false) {
            let _ = keyring_store::clear_secret();
        }

        cfg.destination_dir = dest.clone();
        cfg.mode = mode;
        cfg.cadence = cadence;
        cfg.enabled = effective_enabled;
        if let Some(rc) = input.retention_count {
            if rc > 0 {
                cfg.retention_count = rc.clamp(1, 100);
            }
        }

        if !effective_enabled {
            cfg.last_error = None;
            cfg.last_error_at = None;
            backup_config::save_backup_config(&data_dir, &cfg)?;
            return Ok(build_scheduled_backup_status(&data_dir));
        }

        if dest.is_empty() {
            return Err("Please select a backup destination folder first.".to_string());
        }

        let effective_secret = match mode {
            BackupMode::Encrypted => {
                if let Some(new_sec) = secret.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    keyring_store::store_secret(new_sec)?;
                    Some(zeroize::Zeroizing::new(new_sec.to_string()))
                } else {
                    match keyring_store::load_secret()? {
                        Some(cached) => Some(cached),
                        None => {
                            return Err(
                                "Please enter a passphrase or generate a Recovery Key to enable encrypted scheduled backups."
                                    .to_string(),
                            );
                        }
                    }
                }
            }
            BackupMode::Unencrypted => None,
        };

        // Day-1 Round-Trip Verification (Spec Section 7): write, read back, and verify before activating
        let dest_path = PathBuf::from(&dest);
        let entry = backup::write_managed_backup(
            &dest_path,
            &state,
            mode,
            effective_secret.as_deref().map(|s| s.as_str()),
            cfg.retention_count,
            true,
        )?;

        let state_hash = backup_crypto::compute_state_sha256(&state)?;
        cfg.last_backup_at = Some(backup_config::now_utc_iso());
        cfg.last_backup_hash = Some(state_hash);
        cfg.last_backup_mode = Some(mode);
        cfg.last_backup_file = Some(entry.filename);
        cfg.last_error = None;
        cfg.last_error_at = None;
        backup_config::save_backup_config(&data_dir, &cfg)?;

        Ok(build_scheduled_backup_status(&data_dir))
    })
    .await
    .map_err(|e| format!("Configure scheduled backup task failed: {}", e))?
}

#[tauri::command]
pub async fn clear_stored_backup_secret() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(keyring_store::clear_secret)
        .await
        .map_err(|e| format!("Clear secret task failed: {}", e))?
}

fn execute_managed_backup_into_config(
    data_dir: &Path,
    cfg: &mut BackupConfig,
    state: &Value,
) -> BackupRunResult {
    let dest = cfg.destination_dir.trim();
    if dest.is_empty() {
        let err = "Backup destination folder is not configured.".to_string();
        cfg.last_error = Some(err.clone());
        cfg.last_error_at = Some(backup_config::now_utc_iso());
        let _ = backup_config::save_backup_config(data_dir, cfg);
        return BackupRunResult {
            ran: false,
            status: "failed".to_string(),
            entry: None,
            error: Some(err),
            config: cfg.clone(),
        };
    }

    let secret = match cfg.mode {
        BackupMode::Encrypted => match keyring_store::load_secret() {
            Ok(Some(s)) => Some(s),
            Ok(None) => {
                let err = format!(
                    "No cached encryption secret found in {}. Open Backup settings to re-enter your passphrase or Recovery Key.",
                    keyring_store::provider_label()
                );
                cfg.last_error = Some(err.clone());
                cfg.last_error_at = Some(backup_config::now_utc_iso());
                let _ = backup_config::save_backup_config(data_dir, cfg);
                return BackupRunResult {
                    ran: false,
                    status: "failed".to_string(),
                    entry: None,
                    error: Some(err),
                    config: cfg.clone(),
                };
            }
            Err(err) => {
                cfg.last_error = Some(err.clone());
                cfg.last_error_at = Some(backup_config::now_utc_iso());
                let _ = backup_config::save_backup_config(data_dir, cfg);
                return BackupRunResult {
                    ran: false,
                    status: "failed".to_string(),
                    entry: None,
                    error: Some(err),
                    config: cfg.clone(),
                };
            }
        },
        BackupMode::Unencrypted => None,
    };

    let dest_path = PathBuf::from(dest);
    match backup::write_managed_backup(
        &dest_path,
        state,
        cfg.mode,
        secret.as_deref().map(|s| s.as_str()),
        cfg.retention_count,
        false,
    ) {
        Ok(entry) => {
            let state_hash = backup_crypto::compute_state_sha256(state).ok();
            cfg.last_backup_at = Some(backup_config::now_utc_iso());
            if let Some(h) = state_hash {
                cfg.last_backup_hash = Some(h);
            }
            cfg.last_backup_mode = Some(cfg.mode);
            cfg.last_backup_file = Some(entry.filename.clone());
            cfg.last_error = None;
            cfg.last_error_at = None;
            let _ = backup_config::save_backup_config(data_dir, cfg);
            BackupRunResult {
                ran: true,
                status: "ok".to_string(),
                entry: Some(entry),
                error: None,
                config: cfg.clone(),
            }
        }
        Err(err) => {
            cfg.last_error = Some(err.clone());
            cfg.last_error_at = Some(backup_config::now_utc_iso());
            let _ = backup_config::save_backup_config(data_dir, cfg);
            BackupRunResult {
                ran: false,
                status: "failed".to_string(),
                entry: None,
                error: Some(err),
                config: cfg.clone(),
            }
        }
    }
}

#[tauri::command]
pub async fn run_scheduled_backup_now(
    runtime: State<'_, AppRuntimeState>,
    state: Value,
) -> Result<BackupRunResult, String> {
    let data_dir = runtime.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut cfg = backup_config::load_backup_config(&data_dir);
        let result = execute_managed_backup_into_config(&data_dir, &mut cfg, &state);
        if result.status == "failed" {
            Err(result
                .error
                .unwrap_or_else(|| "Scheduled backup failed.".to_string()))
        } else {
            Ok(result)
        }
    })
    .await
    .map_err(|e| format!("Run backup task failed: {}", e))?
}

#[tauri::command]
pub async fn evaluate_scheduled_backup(
    runtime: State<'_, AppRuntimeState>,
    state: Value,
    trigger: String,
) -> Result<BackupRunResult, String> {
    let parsed_trigger = BackupTrigger::from_str_opt(&trigger)
        .ok_or_else(|| format!("Unsupported backup trigger \"{}\".", trigger))?;
    let data_dir = runtime.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut cfg = backup_config::load_backup_config(&data_dir);
        if !cfg.enabled || cfg.cadence == BackupCadence::Off {
            return BackupRunResult {
                ran: false,
                status: "skipped".to_string(),
                entry: None,
                error: None,
                config: cfg,
            };
        }
        let Ok(current_hash) = backup_crypto::compute_state_sha256(&state) else {
            return BackupRunResult {
                ran: false,
                status: "skipped".to_string(),
                entry: None,
                error: None,
                config: cfg,
            };
        };
        if !backup_config::is_backup_due(&cfg, &current_hash, Utc::now(), parsed_trigger) {
            return BackupRunResult {
                ran: false,
                status: "skipped".to_string(),
                entry: None,
                error: None,
                config: cfg,
            };
        }
        execute_managed_backup_into_config(&data_dir, &mut cfg, &state)
    })
    .await
    .map_err(|e| format!("Evaluate scheduled backup task failed: {}", e))
}

#[tauri::command]
pub fn set_window_theme(window: WebviewWindow, theme: String) {
    win_platform::apply_titlebar_theme(&window, &theme);
}

#[tauri::command]
pub fn show_main_window(window: WebviewWindow) {
    let _ = window.show();
    let _ = window.set_focus();
}

#[tauri::command]
pub fn send_followup_notification(
    runtime: State<'_, AppRuntimeState>,
    window: WebviewWindow,
    ticket_id: Option<String>,
    title: String,
    body: String,
) -> Result<(), String> {
    if let Ok(mut guard) = runtime.last_notified_ticket_id.lock() {
        *guard = ticket_id;
    }
    win_platform::show_followup_notification(&window, &title, &body)
}

#[tauri::command]
pub fn open_releases_page() -> Result<(), String> {
    win_platform::open_releases_page()
}

#[tauri::command]
pub fn confirm_close_window(
    runtime: State<'_, AppRuntimeState>,
    window: WebviewWindow,
    state: Option<Value>,
) {
    if let Some(s) = state {
        let _ = storage::save_data_file(&runtime.data_dir, &s);
    }
    runtime.allow_close.store(true, Ordering::SeqCst);
    let _ = window.close();
}

fn resolve_optional_backup_dir(data_dir: &Path, custom: Option<&str>) -> PathBuf {
    if let Some(c) = custom {
        let trimmed = c.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    storage::default_backup_dir(data_dir)
}
