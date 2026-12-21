use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

const KEYRING_SERVICE: &str = "local.shiftline.desktop";
const KEYRING_ACCOUNT: &str = "backup-encryption-secret";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyringStatus {
    pub available: bool,
    pub has_stored_secret: bool,
    pub provider_label: String,
    pub unavailable_reason: Option<String>,
}

pub fn provider_label() -> &'static str {
    #[cfg(windows)]
    {
        "Windows Credential Manager"
    }
    #[cfg(target_os = "macos")]
    {
        "macOS Keychain"
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        "Linux Secret Service"
    }
}

fn entry_for(account: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, account)
        .map_err(|e| format!("Could not initialize {} entry: {}", provider_label(), e))
}

fn friendly_unavailable_reason(err: &keyring::Error) -> String {
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        return format!(
            "Linux Secret Service (GNOME Keyring / KWallet) is unavailable ({}). You can still use manual encrypted export/restore or opt into scheduled unencrypted backups.",
            err
        );
    }
    #[cfg(target_os = "macos")]
    {
        return format!(
            "macOS Keychain access was unavailable or denied ({}). You can still use manual encrypted export/restore or opt into scheduled unencrypted backups.",
            err
        );
    }
    #[cfg(windows)]
    {
        format!(
            "Windows Credential Manager is unavailable ({}). You can still use manual encrypted export/restore or opt into scheduled unencrypted backups.",
            err
        )
    }
}

/// Checks whether the OS credential store is accessible and whether a backup secret is currently cached.
pub fn check_status() -> KeyringStatus {
    check_status_for(KEYRING_ACCOUNT)
}

fn check_status_for(account: &str) -> KeyringStatus {
    let provider = provider_label().to_string();
    let entry = match keyring::Entry::new(KEYRING_SERVICE, account) {
        Ok(e) => e,
        Err(err) => {
            return KeyringStatus {
                available: false,
                has_stored_secret: false,
                provider_label: provider,
                unavailable_reason: Some(friendly_unavailable_reason(&err)),
            };
        }
    };

    match entry.get_password() {
        Ok(secret) => {
            let has_secret = !secret.trim().is_empty();
            drop(Zeroizing::new(secret));
            KeyringStatus {
                available: true,
                has_stored_secret: has_secret,
                provider_label: provider,
                unavailable_reason: None,
            }
        }
        Err(keyring::Error::NoEntry) => KeyringStatus {
            available: true,
            has_stored_secret: false,
            provider_label: provider,
            unavailable_reason: None,
        },
        Err(err) => KeyringStatus {
            available: false,
            has_stored_secret: false,
            provider_label: provider,
            unavailable_reason: Some(friendly_unavailable_reason(&err)),
        },
    }
}

pub fn store_secret(secret: &str) -> Result<(), String> {
    store_secret_for(KEYRING_ACCOUNT, secret)
}

fn store_secret_for(account: &str, secret: &str) -> Result<(), String> {
    let trimmed = secret.trim();
    if trimmed.is_empty() {
        return Err("Backup encryption secret cannot be empty.".to_string());
    }
    let entry = entry_for(account)?;
    entry
        .set_password(trimmed)
        .map_err(|e| friendly_unavailable_reason(&e))
}

pub fn load_secret() -> Result<Option<Zeroizing<String>>, String> {
    load_secret_for(KEYRING_ACCOUNT)
}

fn load_secret_for(account: &str) -> Result<Option<Zeroizing<String>>, String> {
    let entry = entry_for(account)?;
    match entry.get_password() {
        Ok(secret) => {
            if secret.trim().is_empty() {
                Ok(None)
            } else {
                Ok(Some(Zeroizing::new(secret)))
            }
        }
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(err) => Err(friendly_unavailable_reason(&err)),
    }
}

pub fn clear_secret() -> Result<(), String> {
    clear_secret_for(KEYRING_ACCOUNT)
}

fn clear_secret_for(account: &str) -> Result<(), String> {
    let entry = entry_for(account)?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(err) => Err(friendly_unavailable_reason(&err)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keyring_status_never_panics_and_round_trips_when_available() {
        let test_account = format!("shiftline-test-secret-{}", std::process::id());
        let status = check_status_for(&test_account);
        assert!(!status.provider_label.is_empty());

        if status.available {
            store_secret_for(&test_account, "SHFT-TEST-2345-6789-ABCD").unwrap();
            let loaded = load_secret_for(&test_account).unwrap();
            assert_eq!(loaded.as_deref().map(|s| s.as_str()), Some("SHFT-TEST-2345-6789-ABCD"));
            clear_secret_for(&test_account).unwrap();
            assert!(load_secret_for(&test_account).unwrap().is_none());
        } else {
            // Headless Linux / CI container without Secret Service daemon: must surface clean reason
            assert!(status.unavailable_reason.is_some());
        }
    }
}
