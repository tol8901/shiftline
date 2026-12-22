mod backup;
mod backup_config;
mod backup_crypto;
mod cloud_guard;
mod commands;
mod keyring_store;
mod storage;
mod win_platform;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{Emitter, Manager, PhysicalPosition, PhysicalSize, WindowEvent};

use crate::commands::AppRuntimeState;
use crate::storage::{load_window_state, save_window_state, WindowState};

fn restore_window_geometry(window: &tauri::WebviewWindow, data_dir: &std::path::Path) {
    let Some(saved) = load_window_state(data_dir) else {
        return;
    };

    let width = saved.width.clamp(860, 4096);
    let height = saved.height.clamp(560, 2160);
    let _ = window.set_size(PhysicalSize::new(width, height));

    // Clamp saved position to currently connected monitors so an undocked laptop
    // never traps the window off-screen.
    let mut position_visible = false;
    if let Ok(monitors) = window.available_monitors() {
        for m in monitors {
            let pos = m.position();
            let size = m.size();
            let right = pos.x + size.width as i32;
            let bottom = pos.y + size.height as i32;
            // Ensure at least the top-left title bar area is inside a monitor
            if saved.x >= pos.x - 100
                && saved.x < right - 120
                && saved.y >= pos.y
                && saved.y < bottom - 80
            {
                position_visible = true;
                break;
            }
        }
    }

    if position_visible {
        let _ = window.set_position(PhysicalPosition::new(saved.x, saved.y));
    } else {
        let _ = window.center();
    }

    if saved.maximized {
        let _ = window.maximize();
    }
}

fn capture_window_geometry(window: &tauri::WebviewWindow, data_dir: &std::path::Path) {
    let maximized = window.is_maximized().unwrap_or(false);
    if maximized {
        // Keep previous non-maximized size/position if available, only flip maximized flag.
        let mut prev = load_window_state(data_dir).unwrap_or(WindowState {
            width: 1240,
            height: 820,
            x: 100,
            y: 100,
            maximized: true,
        });
        prev.maximized = true;
        let _ = save_window_state(data_dir, &prev);
        return;
    }

    if let (Ok(size), Ok(pos)) = (window.inner_size(), window.outer_position()) {
        if size.width >= 600 && size.height >= 400 {
            let ws = WindowState {
                width: size.width,
                height: size.height,
                x: pos.x,
                y: pos.y,
                maximized: false,
            };
            let _ = save_window_state(data_dir, &ws);
        }
    }
}

fn is_allowed_local_navigation(url: &tauri::Url) -> bool {
    match url.scheme() {
        "tauri" => true,
        "about" => url.as_str() == "about:blank",
        "http" | "https" => matches!(url.host_str(), Some("tauri.localhost")),
        _ => false,
    }
}

fn navigation_guard_plugin<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("shiftline-nav-guard")
        .on_navigation(|_webview, url| is_allowed_local_navigation(url))
        .build()
}

#[cfg(target_os = "macos")]
fn install_macos_menu(app: &tauri::App) -> tauri::Result<()> {
    use tauri::menu::{MenuBuilder, PredefinedMenuItem, SubmenuBuilder};

    let app_menu = SubmenuBuilder::new(app, "Shiftline")
        .item(&PredefinedMenuItem::about(app, None, None)?)
        .separator()
        .item(&PredefinedMenuItem::services(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::hide(app, None)?)
        .item(&PredefinedMenuItem::hide_others(app, None)?)
        .item(&PredefinedMenuItem::show_all(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::quit(app, None)?)
        .build()?;

    let edit_menu = SubmenuBuilder::new(app, "Edit")
        .item(&PredefinedMenuItem::undo(app, None)?)
        .item(&PredefinedMenuItem::redo(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::cut(app, None)?)
        .item(&PredefinedMenuItem::copy(app, None)?)
        .item(&PredefinedMenuItem::paste(app, None)?)
        .item(&PredefinedMenuItem::select_all(app, None)?)
        .build()?;

    let window_menu = SubmenuBuilder::new(app, "Window")
        .item(&PredefinedMenuItem::minimize(app, None)?)
        .item(&PredefinedMenuItem::maximize(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::close_window(app, None)?)
        .build()?;

    let menu = MenuBuilder::new(app)
        .items(&[&app_menu, &edit_menu, &window_menu])
        .build()?;

    app.set_menu(menu)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let data_dir = storage::default_data_dir();
    let _ = std::fs::create_dir_all(&data_dir);

    tauri::Builder::default()
        .manage(AppRuntimeState {
            data_dir: data_dir.clone(),
            allow_close: AtomicBool::new(false),
            last_notified_ticket_id: Mutex::new(None),
        })
        .plugin(navigation_guard_plugin())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            {
                let _ = install_macos_menu(app);
            }
            if let Some(window) = app.get_webview_window("main") {
                restore_window_geometry(&window, &data_dir);
                win_platform::apply_titlebar_theme(&window, "system");
                win_platform::install_power_resume_hook(&window);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                let runtime = window.state::<AppRuntimeState>();
                if let Some(webview_win) = window.app_handle().get_webview_window("main") {
                    capture_window_geometry(&webview_win, &runtime.data_dir);
                }
                if !runtime.allow_close.load(Ordering::SeqCst) {
                    api.prevent_close();
                    // Ask frontend to flush any pending debounced edits and confirm close.
                    let _ = window.emit("shiftline://close-requested", ());
                    // Safety fallback: never hang shutdown if webview doesn't respond within 2.5 s
                    // (allows flushing edits + an overdue exit backup to complete cleanly).
                    let win_clone = window.clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(std::time::Duration::from_millis(2500));
                        let rt = win_clone.state::<AppRuntimeState>();
                        if !rt.allow_close.swap(true, Ordering::SeqCst) {
                            let _ = win_clone.close();
                        }
                    });
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::load_state,
            commands::save_state,
            commands::create_shift_backup,
            commands::list_backups,
            commands::restore_backup,
            commands::get_storage_info,
            commands::open_data_folder,
            commands::open_backup_folder,
            commands::check_cloud_sync_path,
            commands::choose_backup_folder,
            commands::export_data_dialog,
            commands::import_data_dialog,
            commands::generate_recovery_key,
            commands::export_backup_dialog,
            commands::pick_restore_backup_dialog,
            commands::preview_restore_backup,
            commands::restore_backup_file,
            commands::get_scheduled_backup_status,
            commands::configure_scheduled_backup,
            commands::clear_stored_backup_secret,
            commands::run_scheduled_backup_now,
            commands::evaluate_scheduled_backup,
            commands::set_window_theme,
            commands::show_main_window,
            commands::send_followup_notification,
            commands::open_releases_page,
            commands::confirm_close_window,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Shiftline")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen {
                has_visible_windows: false,
                ..
            } = _event
            {
                if let Some(window) = _app.get_webview_window("main") {
                    let _ = window.unminimize();
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }
        });
}

#[cfg(test)]
mod tests {
    use super::is_allowed_local_navigation;
    use tauri::Url;

    #[test]
    fn navigation_guard_allows_only_local_tauri_origins() {
        assert!(is_allowed_local_navigation(&Url::parse("http://tauri.localhost/").unwrap()));
        assert!(is_allowed_local_navigation(&Url::parse("http://tauri.localhost/index.html").unwrap()));
        assert!(is_allowed_local_navigation(&Url::parse("https://tauri.localhost/").unwrap()));
        assert!(is_allowed_local_navigation(&Url::parse("tauri://localhost/index.html").unwrap()));
        assert!(is_allowed_local_navigation(&Url::parse("about:blank").unwrap()));

        assert!(!is_allowed_local_navigation(&Url::parse("https://example.com/").unwrap()));
        assert!(!is_allowed_local_navigation(&Url::parse("http://127.0.0.1:8080/").unwrap()));
        assert!(!is_allowed_local_navigation(&Url::parse("http://tauri.localhost.evil.com/").unwrap()));
        assert!(!is_allowed_local_navigation(&Url::parse("file:///C:/Windows/win.ini").unwrap()));
        assert!(!is_allowed_local_navigation(&Url::parse("javascript:alert(1)").unwrap()));
    }
}
