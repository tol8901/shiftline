use std::path::Path;
use tauri::{Emitter, Theme, WebviewWindow};

use crate::storage::clean_display_path;

/// Synchronizes the native Windows 11 title bar with the active theme ("light" | "dark" | "system").
pub fn apply_titlebar_theme(window: &WebviewWindow, theme: &str) {
    let tauri_theme = match theme {
        "dark" => Some(Theme::Dark),
        "light" => Some(Theme::Light),
        _ => None, // System default
    };
    let _ = window.set_theme(tauri_theme);

    #[cfg(windows)]
    {
        let resolved_dark = match theme {
            "dark" => true,
            "light" => false,
            _ => matches!(window.theme(), Ok(Theme::Dark)),
        };
        apply_win32_dark_titlebar(window, resolved_dark);
    }
}

#[cfg(windows)]
fn apply_win32_dark_titlebar(window: &WebviewWindow, dark: bool) {
    use windows_sys::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_USE_IMMERSIVE_DARK_MODE};

    if let Ok(hwnd) = window.hwnd() {
        let value: i32 = if dark { 1 } else { 0 };
        unsafe {
            let _ = DwmSetWindowAttribute(
                hwnd.0 as _,
                DWMWA_USE_IMMERSIVE_DARK_MODE as u32,
                &value as *const i32 as *const _,
                std::mem::size_of::<i32>() as u32,
            );
        }
    }
}

/// Installs a Win32 `WM_POWERBROADCAST` subclass hook on the main window so waking from
/// sleep/hibernate emits `shiftline://power-resume` to the webview (FR-SH3).
#[cfg(windows)]
pub fn install_power_resume_hook(window: &WebviewWindow) {
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        PBT_APMRESUMEAUTOMATIC, PBT_APMRESUMESUSPEND, WM_NCDESTROY, WM_POWERBROADCAST,
    };

    const SUBCLASS_ID: usize = 0x5348_4C4E; // "SHLN"

    unsafe extern "system" fn power_subclass_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        uid_subclass: usize,
        dw_ref_data: usize,
    ) -> LRESULT {
        if msg == WM_POWERBROADCAST {
            let event = wparam as u32;
            if event == PBT_APMRESUMEAUTOMATIC || event == PBT_APMRESUMESUSPEND {
                if dw_ref_data != 0 {
                    let win = &*(dw_ref_data as *const WebviewWindow);
                    let _ = win.emit("shiftline://power-resume", ());
                }
            }
        } else if msg == WM_NCDESTROY {
            RemoveWindowSubclass(hwnd, Some(power_subclass_proc), uid_subclass);
            if dw_ref_data != 0 {
                let _ = Box::from_raw(dw_ref_data as *mut WebviewWindow);
            }
        }
        DefSubclassProc(hwnd, msg, wparam, lparam)
    }

    if let Ok(hwnd) = window.hwnd() {
        let boxed = Box::new(window.clone());
        let ptr = Box::into_raw(boxed) as usize;
        let ok = unsafe {
            SetWindowSubclass(hwnd.0 as _, Some(power_subclass_proc), SUBCLASS_ID, ptr)
        };
        if ok == 0 {
            // Reclaim memory if subclassing failed
            unsafe {
                let _ = Box::from_raw(ptr as *mut WebviewWindow);
            }
        }
    }
}

#[cfg(not(windows))]
pub fn install_power_resume_hook(_window: &WebviewWindow) {}

/// Opens a validated Shiftline directory in the OS file manager (FR-M4).
pub fn open_folder_in_file_manager(dir: &Path) -> Result<(), String> {
    std::fs::create_dir_all(dir)
        .map_err(|e| format!("Could not ensure folder exists: {}", e))?;
    let clean = clean_display_path(dir);

    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg(&clean)
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {}", e))?;
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&clean)
            .spawn()
            .map_err(|e| format!("Failed to open Finder: {}", e))?;
        return Ok(());
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&clean)
            .spawn()
            .map_err(|e| format!("Failed to open file manager: {}", e))?;
        return Ok(());
    }
}
