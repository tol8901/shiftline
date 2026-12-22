use std::path::Path;
use tauri::{Emitter, Theme, WebviewWindow};

#[cfg(windows)]
use tauri::Manager;
#[cfg(windows)]
use crate::commands::AppRuntimeState;
use crate::storage::clean_display_path;

#[cfg(windows)]
use std::sync::atomic::{AtomicBool, Ordering};

#[cfg(windows)]
static TRAY_ICON_ADDED: AtomicBool = AtomicBool::new(false);

#[cfg(windows)]
const TRAY_ICON_ID: u32 = 0x5348_0001;

#[cfg(windows)]
const WM_SHIFTLINE_NOTIFY: u32 = 0x8000 + 101; // WM_APP + 101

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

#[cfg(windows)]
fn encode_utf16_fixed<const N: usize>(text: &str) -> [u16; N] {
    let mut buf = [0u16; N];
    let max_len = N.saturating_sub(1);
    for (i, unit) in text.encode_utf16().take(max_len).enumerate() {
        buf[i] = unit;
    }
    buf
}

/// Displays a local Windows 11 notification via Shell_NotifyIconW (respects Focus/Quiet Time,
/// works for both portable executables and NSIS installs without requiring network or admin rights).
#[cfg(windows)]
pub fn show_followup_notification(
    window: &WebviewWindow,
    title: &str,
    body: &str,
) -> Result<(), String> {
    use windows_sys::Win32::UI::Shell::{
        Shell_NotifyIconW, NIF_ICON, NIF_INFO, NIF_MESSAGE, NIF_TIP, NIIF_INFO,
        NIIF_RESPECT_QUIET_TIME, NIM_ADD, NIM_MODIFY, NOTIFYICONDATAW,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        LoadIconW, SendMessageW, ICON_BIG, ICON_SMALL, IDI_APPLICATION, WM_GETICON,
    };

    let hwnd = window
        .hwnd()
        .map_err(|e| format!("Could not obtain window handle: {}", e))?;

    let hicon = unsafe {
        let small = SendMessageW(hwnd.0 as _, WM_GETICON, ICON_SMALL as usize, 0);
        if small != 0 {
            small as _
        } else {
            let big = SendMessageW(hwnd.0 as _, WM_GETICON, ICON_BIG as usize, 0);
            if big != 0 {
                big as _
            } else {
                LoadIconW(std::ptr::null_mut(), IDI_APPLICATION)
            }
        }
    };

    let mut nid: NOTIFYICONDATAW = unsafe { std::mem::zeroed() };
    nid.cbSize = std::mem::size_of::<NOTIFYICONDATAW>() as u32;
    nid.hWnd = hwnd.0 as _;
    nid.uID = TRAY_ICON_ID;
    nid.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP | NIF_INFO;
    nid.uCallbackMessage = WM_SHIFTLINE_NOTIFY;
    nid.hIcon = hicon;
    nid.szTip = encode_utf16_fixed::<128>("Shiftline");
    nid.szInfoTitle = encode_utf16_fixed::<64>(title);
    nid.szInfo = encode_utf16_fixed::<256>(body);
    nid.dwInfoFlags = NIIF_INFO | NIIF_RESPECT_QUIET_TIME;

    let already_added = TRAY_ICON_ADDED.load(Ordering::SeqCst);
    let ok = unsafe {
        if already_added {
            if Shell_NotifyIconW(NIM_MODIFY, &nid) != 0 {
                1
            } else {
                // Explorer may have restarted; re-register icon and show notification
                Shell_NotifyIconW(NIM_ADD, &nid)
            }
        } else {
            Shell_NotifyIconW(NIM_ADD, &nid)
        }
    };

    if ok != 0 {
        TRAY_ICON_ADDED.store(true, Ordering::SeqCst);
        Ok(())
    } else {
        Err("Windows notification API returned failure.".to_string())
    }
}

#[cfg(target_os = "macos")]
pub fn show_followup_notification(
    _window: &WebviewWindow,
    title: &str,
    body: &str,
) -> Result<(), String> {
    // Pass title & body as argv items (never string-interpolated) so arbitrary ticket text is safe,
    // works in unsigned/ad-hoc .app bundles without Apple Push/entitlements, and makes zero network calls.
    std::process::Command::new("/usr/bin/osascript")
        .arg("-e")
        .arg("on run argv\ndisplay notification (item 2 of argv) with title (item 1 of argv)\nend run")
        .arg(title)
        .arg(body)
        .spawn()
        .map_err(|e| format!("Failed to display macOS notification: {}", e))?;
    Ok(())
}

#[cfg(all(unix, not(target_os = "macos")))]
pub fn show_followup_notification(
    _window: &WebviewWindow,
    title: &str,
    body: &str,
) -> Result<(), String> {
    // Uses standard desktop `notify-send` (libnotify on Ubuntu/Debian & RHEL/Fedora/Rocky/Alma).
    // Arguments are passed directly via argv after `--` (zero shell interpolation, zero network).
    std::process::Command::new("notify-send")
        .arg("--app-name=Shiftline")
        .arg("--")
        .arg(title)
        .arg(body)
        .spawn()
        .map_err(|e| format!("Failed to display Linux notification (is libnotify/notify-send installed?): {}", e))?;
    Ok(())
}

#[cfg(windows)]
unsafe fn remove_notify_icon(hwnd: windows_sys::Win32::Foundation::HWND) {
    use windows_sys::Win32::UI::Shell::{Shell_NotifyIconW, NIM_DELETE, NOTIFYICONDATAW};

    if TRAY_ICON_ADDED.swap(false, Ordering::SeqCst) {
        let mut nid: NOTIFYICONDATAW = std::mem::zeroed();
        nid.cbSize = std::mem::size_of::<NOTIFYICONDATAW>() as u32;
        nid.hWnd = hwnd;
        nid.uID = TRAY_ICON_ID;
        let _ = Shell_NotifyIconW(NIM_DELETE, &nid);
    }
}

/// Installs a Win32 window subclass hook on the main window for:
/// - `WM_POWERBROADCAST` wake-from-sleep events (`shiftline://power-resume`, FR-SH3)
/// - `WM_SHIFTLINE_NOTIFY` notification clicks (`shiftline://notification-clicked`, FR-T8)
/// - `WM_QUERYENDSESSION` clean flush before Windows logoff/shutdown
/// - `WM_NCDESTROY` cleanup of subclass and tray notification icon
#[cfg(windows)]
pub fn install_power_resume_hook(window: &WebviewWindow) {
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::UI::Shell::{
        DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass, NIN_BALLOONUSERCLICK,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        PBT_APMRESUMEAUTOMATIC, PBT_APMRESUMESUSPEND, WM_LBUTTONDBLCLK, WM_NCDESTROY,
        WM_POWERBROADCAST, WM_QUERYENDSESSION,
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
            if (event == PBT_APMRESUMEAUTOMATIC || event == PBT_APMRESUMESUSPEND)
                && dw_ref_data != 0
            {
                let win = &*(dw_ref_data as *const WebviewWindow);
                let _ = win.emit("shiftline://power-resume", ());
            }
        } else if msg == WM_SHIFTLINE_NOTIFY {
            let notif_event = (lparam as u32) & 0xFFFF;
            if (notif_event == NIN_BALLOONUSERCLICK || notif_event == WM_LBUTTONDBLCLK)
                && dw_ref_data != 0
            {
                let win = &*(dw_ref_data as *const WebviewWindow);
                let _ = win.unminimize();
                let _ = win.show();
                let _ = win.set_focus();
                let ticket_id = win
                    .state::<AppRuntimeState>()
                    .last_notified_ticket_id
                    .lock()
                    .ok()
                    .and_then(|g| g.clone());
                let _ = win.emit("shiftline://notification-clicked", ticket_id);
            }
        } else if msg == WM_QUERYENDSESSION {
            if dw_ref_data != 0 {
                let win = &*(dw_ref_data as *const WebviewWindow);
                let _ = win.emit("shiftline://close-requested", ());
            }
        } else if msg == WM_NCDESTROY {
            remove_notify_icon(hwnd);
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
            unsafe {
                let _ = Box::from_raw(ptr as *mut WebviewWindow);
            }
        }
    }
}

/// On macOS and Linux, detects wake-from-sleep by comparing wall-clock (`SystemTime`) progress against
/// monotonic (`Instant`, which pauses during OS suspend/sleep) on a low-overhead background ticker.
#[cfg(unix)]
pub fn install_power_resume_hook(window: &WebviewWindow) {
    let win = window.clone();
    std::thread::spawn(move || {
        use std::time::{Duration, Instant, SystemTime};
        let mut last_wall = SystemTime::now();
        let mut last_mono = Instant::now();
        loop {
            std::thread::sleep(Duration::from_secs(15));
            let now_wall = SystemTime::now();
            let now_mono = Instant::now();
            let mono_secs = now_mono.saturating_duration_since(last_mono).as_secs();
            let wall_secs = now_wall
                .duration_since(last_wall)
                .map(|d| d.as_secs())
                .unwrap_or(0);
            if wall_secs > mono_secs.saturating_add(30) || wall_secs >= 60 {
                let _ = win.emit("shiftline://power-resume", ());
            }
            last_wall = now_wall;
            last_mono = now_mono;
        }
    });
}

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
        Ok(())
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&clean)
            .spawn()
            .map_err(|e| format!("Failed to open Finder: {}", e))?;
        Ok(())
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&clean)
            .spawn()
            .map_err(|e| format!("Failed to open file manager: {}", e))?;
        Ok(())
    }
}

/// Public GitHub Releases URL opened strictly in the user's external system browser
/// on explicit manual user click (Shiftline itself never makes outbound network requests).
pub const RELEASES_PAGE_URL: &str = "https://github.com/tol8901/shiftline/releases/latest";

/// Hands off the hardcoded Shiftline GitHub Releases URL to the operating system's
/// default web browser so users can manually check for updates without Shiftline
/// compiling any HTTP client or making any network connections.
pub fn open_releases_page() -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        let verb: Vec<u16> = OsStr::new("open").encode_wide().chain(Some(0)).collect();
        let target: Vec<u16> = OsStr::new(RELEASES_PAGE_URL)
            .encode_wide()
            .chain(Some(0))
            .collect();

        // SAFETY: `verb` and `target` are NUL-terminated UTF-16 buffers that outlive the call;
        // null pointers are valid for hwnd, parameters, and working directory per Win32 ShellExecuteW docs.
        let result = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                verb.as_ptr(),
                target.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            )
        };
        if (result as usize) <= 32 {
            return Err(format!(
                "Failed to open releases page in default browser (ShellExecuteW code {}).",
                result as usize
            ));
        }
        Ok(())
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("/usr/bin/open")
            .arg(RELEASES_PAGE_URL)
            .spawn()
            .map_err(|e| format!("Failed to open releases page in default browser: {}", e))?;
        Ok(())
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(RELEASES_PAGE_URL)
            .spawn()
            .map_err(|e| format!("Failed to open releases page in default browser: {}", e))?;
        Ok(())
    }
}

#[cfg(test)]
mod releases_url_tests {
    use super::RELEASES_PAGE_URL;

    #[test]
    fn releases_page_url_is_strictly_hardcoded_github_https() {
        assert_eq!(
            RELEASES_PAGE_URL,
            "https://github.com/tol8901/shiftline/releases/latest"
        );
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::encode_utf16_fixed;

    #[test]
    fn utf16_fixed_truncates_and_null_terminates() {
        let buf = encode_utf16_fixed::<8>("Shiftline-Long-Title");
        assert_eq!(buf[7], 0);
        let decoded = String::from_utf16_lossy(&buf[..7]);
        assert_eq!(decoded, "Shiftli");
    }
}
