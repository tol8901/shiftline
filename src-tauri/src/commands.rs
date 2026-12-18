use chrono::Local;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, State, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, FilePath};

use crate::backup::{self, BackupEntry, BACKUP_PREFIX};
use crate::cloud_guard::{self, CloudSyncCheck};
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

fn resolve_optional_backup_dir(data_dir: &PathBuf, custom: Option<&str>) -> PathBuf {
    if let Some(c) = custom {
        let trimmed = c.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    storage::default_backup_dir(data_dir)
}
