use serde::{Deserialize, Serialize};
use std::path::Path;
#[cfg(windows)]
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudSyncCheck {
    pub is_cloud_synced: bool,
    pub provider: Option<String>,
    pub reason: Option<String>,
}

impl CloudSyncCheck {
    fn safe() -> Self {
        Self {
            is_cloud_synced: false,
            provider: None,
            reason: None,
        }
    }

    fn detected(provider: &str, reason: impl Into<String>) -> Self {
        Self {
            is_cloud_synced: true,
            provider: Some(provider.to_string()),
            reason: Some(reason.into()),
        }
    }
}

/// Inspects a candidate data or backup folder path for cloud-synced locations (NFR-L4):
/// 1. OneDrive environment variables (`OneDrive`, `OneDriveCommercial`, `OneDriveConsumer`).
/// 2. Known sync provider folder names (`OneDrive`, `Dropbox`, `Google Drive`, `My Drive`, `iCloudDrive`, etc.).
/// 3. Windows NTFS cloud placeholder attributes & cloud reparse points (`IO_REPARSE_TAG_CLOUD*`).
pub fn check_path(path: &Path) -> CloudSyncCheck {
    let normalized = normalize_for_compare(path);

    // Layer 1: OneDrive environment variables
    let onedrive_vars = [
        ("OneDriveCommercial", "OneDrive for Business"),
        ("OneDriveConsumer", "OneDrive"),
        ("OneDrive", "OneDrive"),
    ];
    for (var, label) in onedrive_vars {
        if let Some(root) = std::env::var_os(var) {
            let root_norm = normalize_for_compare(Path::new(&root));
            if !root_norm.is_empty() && path_is_within(&normalized, &root_norm) {
                return CloudSyncCheck::detected(
                    label,
                    format!("Folder is inside {} (%{}%).", label, var),
                );
            }
        }
    }

    // Layer 2: Known cloud-sync folder segments, macOS CloudStorage/iCloud, & Linux GVFS cloud mounts
    if let Some(hit) = check_macos_cloud_paths(&normalized) {
        return hit;
    }
    if let Some(hit) = check_linux_gvfs_cloud_paths(&normalized) {
        return hit;
    }
    if let Some(hit) = check_known_segments(path) {
        return hit;
    }

    // Layer 3: Windows NTFS cloud attributes / reparse points on path and ancestors
    #[cfg(windows)]
    if let Some(hit) = check_ntfs_cloud_attributes(path) {
        return hit;
    }

    CloudSyncCheck::safe()
}

fn normalize_for_compare(path: &Path) -> String {
    let raw = path.to_string_lossy();
    let stripped = raw.strip_prefix(r"\\?\").unwrap_or(&raw);
    stripped
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_ascii_lowercase()
}

fn path_is_within(candidate: &str, root: &str) -> bool {
    if candidate == root {
        return true;
    }
    candidate.starts_with(root) && candidate.as_bytes().get(root.len()) == Some(&b'\\')
}

fn check_macos_cloud_paths(normalized_lower: &str) -> Option<CloudSyncCheck> {
    // `normalized_lower` uses backslashes on all platforms for uniform boundary matching
    if normalized_lower.contains(r"\library\mobile documents") {
        return Some(CloudSyncCheck::detected(
            "iCloud Drive",
            "Folder is inside macOS iCloud Drive (Library/Mobile Documents).",
        ));
    }

    if let Some(pos) = normalized_lower.find(r"\library\cloudstorage\") {
        let rest = &normalized_lower[pos + r"\library\cloudstorage\".len()..];
        let provider_dir = rest.split('\\').next().unwrap_or("");
        let provider = if provider_dir.starts_with("onedrive") {
            "OneDrive"
        } else if provider_dir.starts_with("googledrive") || provider_dir.starts_with("google drive") {
            "Google Drive"
        } else if provider_dir.starts_with("dropbox") {
            "Dropbox"
        } else if provider_dir.starts_with("box") {
            "Box"
        } else if provider_dir.starts_with("pcloud") {
            "pCloud"
        } else if provider_dir.starts_with("nextcloud") {
            "Nextcloud"
        } else {
            "macOS Cloud Storage"
        };
        return Some(CloudSyncCheck::detected(
            provider,
            format!(
                "Folder is inside macOS CloudStorage (Library/CloudStorage/{}).",
                provider_dir
            ),
        ));
    }

    None
}

fn check_linux_gvfs_cloud_paths(normalized_lower: &str) -> Option<CloudSyncCheck> {
    // GNOME Online Accounts mounts Google Drive / OneDrive under /run/user/<uid>/gvfs/<provider>:host=...
    if normalized_lower.contains(r"\gvfs\google-drive:") {
        return Some(CloudSyncCheck::detected(
            "Google Drive",
            "Folder is inside a Linux GNOME Online Accounts Google Drive GVFS mount.",
        ));
    }
    if normalized_lower.contains(r"\gvfs\onedrive:") {
        return Some(CloudSyncCheck::detected(
            "OneDrive",
            "Folder is inside a Linux GNOME Online Accounts OneDrive GVFS mount.",
        ));
    }
    None
}

fn check_known_segments(path: &Path) -> Option<CloudSyncCheck> {
    let known: &[(&str, &str)] = &[
        ("onedrive", "OneDrive"),
        ("dropbox", "Dropbox"),
        ("google drive", "Google Drive"),
        ("googledrive", "Google Drive"),
        ("my drive", "Google Drive"),
        ("iclouddrive", "iCloud Drive"),
        ("icloud drive", "iCloud Drive"),
        ("box sync", "Box"),
        ("nextcloud", "Nextcloud"),
        ("owncloud", "ownCloud"),
        ("pcloud", "pCloud"),
        ("pclouddrive", "pCloud"),
    ];

    let raw = path.to_string_lossy();
    for raw_seg in raw.split(['\\', '/']) {
        if raw_seg.is_empty() {
            continue;
        }
        let seg = raw_seg.to_ascii_lowercase();
        for (needle, provider) in known {
            if seg == *needle || seg.starts_with(&format!("{} - ", needle)) {
                return Some(CloudSyncCheck::detected(
                    provider,
                    format!(
                        "Folder path contains a {} sync directory (\"{}\").",
                        provider, raw_seg
                    ),
                ));
            }
        }
    }
    None
}

#[cfg(windows)]
fn check_ntfs_cloud_attributes(path: &Path) -> Option<CloudSyncCheck> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::INVALID_HANDLE_VALUE;
    use windows_sys::Win32::Storage::FileSystem::{
        FindClose, FindFirstFileW, GetFileAttributesW, FILE_ATTRIBUTE_REPARSE_POINT,
        INVALID_FILE_ATTRIBUTES, WIN32_FIND_DATAW,
    };

    // Windows cloud-files placeholder attributes
    const FILE_ATTRIBUTE_PINNED: u32 = 0x0008_0000;
    const FILE_ATTRIBUTE_UNPINNED: u32 = 0x0010_0000;
    const FILE_ATTRIBUTE_RECALL_ON_OPEN: u32 = 0x0004_0000;
    const FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS: u32 = 0x0040_0000;
    const CLOUD_ATTR_MASK: u32 = FILE_ATTRIBUTE_PINNED
        | FILE_ATTRIBUTE_UNPINNED
        | FILE_ATTRIBUTE_RECALL_ON_OPEN
        | FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS;

    let mut current: Option<PathBuf> = Some(path.to_path_buf());
    while let Some(p) = current {
        let trimmed = p.to_string_lossy().trim_end_matches(['\\', '/']).to_string();
        if trimmed.len() <= 2 {
            break; // Drive root like C:
        }
        let wide: Vec<u16> = Path::new(&trimmed).as_os_str().encode_wide().chain(Some(0)).collect();
        let attrs = unsafe { GetFileAttributesW(wide.as_ptr()) };
        if attrs != INVALID_FILE_ATTRIBUTES {
            if (attrs & CLOUD_ATTR_MASK) != 0 {
                return Some(CloudSyncCheck::detected(
                    "Cloud Sync (Windows Cloud Files)",
                    format!("Windows NTFS cloud-sync attributes detected on \"{}\".", trimmed),
                ));
            }
            if (attrs & FILE_ATTRIBUTE_REPARSE_POINT) != 0 {
                let mut find_data: WIN32_FIND_DATAW = unsafe { std::mem::zeroed() };
                let handle = unsafe { FindFirstFileW(wide.as_ptr(), &mut find_data) };
                if handle != INVALID_HANDLE_VALUE {
                    unsafe { FindClose(handle) };
                    let tag = find_data.dwReserved0;
                    // IO_REPARSE_TAG_CLOUD (0x9000001A) .. IO_REPARSE_TAG_CLOUD_F (0x9000F01A)
                    if (tag & 0xFFFF_0000) == 0x9000_0000 {
                        return Some(CloudSyncCheck::detected(
                            "Cloud Sync (Windows Cloud Files)",
                            format!("Windows cloud-sync reparse point detected on \"{}\".", trimmed),
                        ));
                    }
                }
            }
        }
        current = p.parent().map(Path::to_path_buf);
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_known_cloud_providers_by_segment() {
        assert!(check_known_segments(Path::new(r"C:\Users\alice\OneDrive - Contoso\Shiftline")).is_some());
        assert!(check_known_segments(Path::new(r"C:\Users\alice\Dropbox\Backups")).is_some());
        assert!(check_known_segments(Path::new(r"C:\Users\alice\Google Drive\Shiftline")).is_some());
        assert!(check_known_segments(Path::new(r"C:\Users\alice\iCloudDrive\Shiftline")).is_some());
    }

    #[test]
    fn local_appdata_shiftline_is_not_flagged_by_segments() {
        assert!(check_known_segments(Path::new(r"C:\Users\alice\AppData\Local\Shiftline\backups")).is_none());
    }

    #[test]
    fn prefix_boundary_check_prevents_false_matches() {
        assert!(path_is_within(r"c:\users\alice\onedrive\docs", r"c:\users\alice\onedrive"));
        assert!(!path_is_within(r"c:\users\alice\onedrive2\docs", r"c:\users\alice\onedrive"));
    }

    #[test]
    fn detects_macos_cloud_storage_and_icloud_paths() {
        let icloud = check_path(Path::new("/Users/alice/Library/Mobile Documents/com~apple~CloudDocs/Shiftline"));
        assert!(icloud.is_cloud_synced);
        assert_eq!(icloud.provider.as_deref(), Some("iCloud Drive"));

        let od = check_path(Path::new("/Users/alice/Library/CloudStorage/OneDrive-Contoso/Backups"));
        assert!(od.is_cloud_synced);
        assert_eq!(od.provider.as_deref(), Some("OneDrive"));

        let gd = check_path(Path::new("/Users/alice/Library/CloudStorage/GoogleDrive-alice@example.com/My Drive"));
        assert!(gd.is_cloud_synced);
        assert_eq!(gd.provider.as_deref(), Some("Google Drive"));
    }

    #[test]
    fn macos_application_support_shiftline_is_not_flagged() {
        let local = check_path(Path::new("/Users/alice/Library/Application Support/Shiftline/backups"));
        assert!(!local.is_cloud_synced);
    }

    #[test]
    fn detects_linux_gvfs_and_sync_paths_but_allows_xdg_data_home() {
        let gvfs_gd = check_path(Path::new("/run/user/1000/gvfs/google-drive:host=example.com,user=alice/Shiftline"));
        assert!(gvfs_gd.is_cloud_synced);
        assert_eq!(gvfs_gd.provider.as_deref(), Some("Google Drive"));

        let gvfs_od = check_path(Path::new("/run/user/1000/gvfs/onedrive:host=contoso.com/Backups"));
        assert!(gvfs_od.is_cloud_synced);
        assert_eq!(gvfs_od.provider.as_deref(), Some("OneDrive"));

        let pcloud = check_path(Path::new("/home/alice/pCloudDrive/Shiftline"));
        assert!(pcloud.is_cloud_synced);

        let local = check_path(Path::new("/home/alice/.local/share/Shiftline/backups"));
        assert!(!local.is_cloud_synced);
    }
}
