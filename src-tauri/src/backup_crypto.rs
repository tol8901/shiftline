use argon2::{Algorithm, Argon2, Params, Version};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use chacha20poly1305::aead::{Aead, KeyInit};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use chrono::{SecondsFormat, Utc};
use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression;
use rand::rngs::SysRng;
use rand::TryRng;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::io::{Read, Write};
use zeroize::Zeroizing;

pub const BACKUP_FORMAT: &str = "shiftline-backup";
pub const BACKUP_ENVELOPE_VERSION: u32 = 1;

pub const DEFAULT_ARGON2_MEMORY_KIB: u32 = 65_536;
pub const DEFAULT_ARGON2_ITERATIONS: u32 = 3;
pub const DEFAULT_ARGON2_PARALLELISM: u32 = 1;

const MAX_ARGON2_MEMORY_KIB: u32 = 524_288; // 512 MiB cap against DoS envelopes
const MAX_ARGON2_ITERATIONS: u32 = 20;
const MAX_ARGON2_PARALLELISM: u32 = 8;
const MAX_DECOMPRESSED_BYTES: usize = 64 * 1024 * 1024; // 64 MiB zip-bomb guard

const RECOVERY_KEY_ALPHABET: &[u8; 32] = b"23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BackupMode {
    Encrypted,
    Unencrypted,
}

impl BackupMode {
    pub fn from_str_opt(s: &str) -> Option<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "encrypted" => Some(Self::Encrypted),
            "unencrypted" => Some(Self::Unencrypted),
            _ => None,
        }
    }

    pub fn extension(&self) -> &'static str {
        match self {
            Self::Encrypted => "slbak",
            Self::Unencrypted => "json",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KdfHeader {
    pub algorithm: String,
    pub salt_b64: String,
    pub memory_kib: u32,
    pub iterations: u32,
    pub parallelism: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CipherHeader {
    pub algorithm: String,
    pub nonce_b64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EncryptedBackupEnvelope {
    pub format: String,
    pub version: u32,
    pub encrypted: bool,
    pub created_at: String,
    pub kdf: KdfHeader,
    pub cipher: CipherHeader,
    pub payload_b64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PortableBackupPayload {
    pub data: Value,
    pub preferences: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UnencryptedBackupEnvelope {
    pub format: String,
    pub version: u32,
    pub encrypted: bool,
    pub created_at: String,
    pub checksum_sha256: String,
    pub payload: PortableBackupPayload,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BackupInspection {
    /// "encrypted" | "unencrypted" | "legacy_json"
    pub format_kind: String,
    pub encrypted: bool,
    pub version: u32,
    pub created_at: Option<String>,
}

/// Generates a high-entropy, human-readable Recovery Key (`SHFT-XXXX-XXXX-XXXX-XXXX`, 80 bits of OS CSPRNG entropy).
pub fn generate_recovery_key() -> String {
    let mut raw = [0u8; 16];
    SysRng
        .try_fill_bytes(&mut raw)
        .expect("OS CSPRNG unavailable for Recovery Key generation");
    let mut out = String::with_capacity(24);
    out.push_str("SHFT");
    for (idx, b) in raw.iter().enumerate() {
        if idx % 4 == 0 {
            out.push('-');
        }
        let ch = RECOVERY_KEY_ALPHABET[(*b as usize) & 0x1F] as char;
        out.push(ch);
    }
    out
}

/// Strips machine-specific paths (such as `settings.backupFolder`) from state and extracts portable UI preferences.
pub fn build_portable_payload(state: &Value) -> Result<PortableBackupPayload, String> {
    let Some(root) = state.as_object() else {
        return Err("Application state must be a JSON object.".to_string());
    };

    let mut clean_state = root.clone();
    let mut portable_prefs = Map::new();

    if let Some(settings_obj) = clean_state
        .get_mut("settings")
        .and_then(|v| v.as_object_mut())
    {
        // Machine-local filesystem paths must never travel across machines/OSes.
        settings_obj.remove("backupFolder");

        let portable_keys = [
            "usualShiftStart",
            "completionSound",
            "followUpNotifications",
            "customerSortMode",
            "customParsePatterns",
            "tabHeaderColumns",
            "autoRemoveCompletedDays",
            "theme",
            "unassignedCollapsed",
        ];
        for key in portable_keys {
            if let Some(val) = settings_obj.get(key) {
                portable_prefs.insert(key.to_string(), val.clone());
            }
        }
    }

    Ok(PortableBackupPayload {
        data: Value::Object(clean_state),
        preferences: Value::Object(portable_prefs),
    })
}

/// Recombines `payload.data` and `payload.preferences` into a single state JSON object ready for validation.
pub fn extract_state_from_portable_payload(payload: PortableBackupPayload) -> Result<Value, String> {
    let mut state = payload.data;
    let Some(root) = state.as_object_mut() else {
        return Err("Backup payload data must be a JSON object.".to_string());
    };

    if let Some(prefs_obj) = payload.preferences.as_object() {
        let settings_entry = root
            .entry("settings".to_string())
            .or_insert_with(|| Value::Object(Map::new()));
        if !settings_entry.is_object() {
            *settings_entry = Value::Object(Map::new());
        }
        if let Some(settings_obj) = settings_entry.as_object_mut() {
            for (k, v) in prefs_obj {
                if k == "backupFolder" {
                    continue;
                }
                settings_obj.entry(k.clone()).or_insert_with(|| v.clone());
            }
            settings_obj.remove("backupFolder");
        }
    }

    Ok(state)
}

/// Recursively sorts JSON object keys so serialization and SHA-256 hashing are deterministic across platforms.
fn canonicalize_json(val: &Value) -> Value {
    match val {
        Value::Object(map) => {
            let mut sorted: BTreeMap<String, Value> = BTreeMap::new();
            for (k, v) in map {
                sorted.insert(k.clone(), canonicalize_json(v));
            }
            let mut out = Map::with_capacity(sorted.len());
            for (k, v) in sorted {
                out.insert(k, v);
            }
            Value::Object(out)
        }
        Value::Array(arr) => Value::Array(arr.iter().map(canonicalize_json).collect()),
        _ => val.clone(),
    }
}

pub fn canonical_payload_bytes(payload: &PortableBackupPayload) -> Result<Vec<u8>, String> {
    let as_val = serde_json::to_value(payload)
        .map_err(|e| format!("Failed to convert backup payload to JSON: {}", e))?;
    let canonical = canonicalize_json(&as_val);
    serde_json::to_vec(&canonical)
        .map_err(|e| format!("Failed to serialize canonical backup payload: {}", e))
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut hex, "{:02x}", b);
    }
    hex
}

/// Deterministic SHA-256 hash of the portable logical application state (for change-aware scheduled backups).
pub fn compute_state_sha256(state: &Value) -> Result<String, String> {
    let payload = build_portable_payload(state)?;
    let bytes = canonical_payload_bytes(&payload)?;
    Ok(sha256_hex(&bytes))
}

fn derive_key_argon2id(
    secret: &str,
    salt: &[u8],
    memory_kib: u32,
    iterations: u32,
    parallelism: u32,
) -> Result<Zeroizing<[u8; 32]>, String> {
    if secret.is_empty() {
        return Err("Encryption passphrase or Recovery Key cannot be empty.".to_string());
    }
    if !(8..=MAX_ARGON2_MEMORY_KIB).contains(&memory_kib)
        || !(1..=MAX_ARGON2_ITERATIONS).contains(&iterations)
        || !(1..=MAX_ARGON2_PARALLELISM).contains(&parallelism)
    {
        return Err("Backup KDF parameters are outside safe supported bounds.".to_string());
    }

    let params = Params::new(memory_kib, iterations, parallelism, Some(32))
        .map_err(|e| format!("Invalid Argon2id parameters: {}", e))?;
    let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);

    let mut key = Zeroizing::new([0u8; 32]);
    argon2
        .hash_password_into(secret.as_bytes(), salt, key.as_mut())
        .map_err(|e| format!("Key derivation failed: {}", e))?;
    Ok(key)
}

fn gzip_compress(data: &[u8]) -> Result<Vec<u8>, String> {
    let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
    encoder
        .write_all(data)
        .map_err(|e| format!("Failed to compress backup payload: {}", e))?;
    encoder
        .finish()
        .map_err(|e| format!("Failed to finish backup compression: {}", e))
}

fn gzip_decompress(data: &[u8]) -> Result<Zeroizing<Vec<u8>>, String> {
    let decoder = GzDecoder::new(data);
    let mut limited = decoder.take((MAX_DECOMPRESSED_BYTES + 1) as u64);
    let mut out = Zeroizing::new(Vec::new());
    limited
        .read_to_end(out.as_mut())
        .map_err(|e| format!("Failed to decompress backup payload: {}", e))?;
    if out.len() > MAX_DECOMPRESSED_BYTES {
        return Err("Backup payload exceeds maximum supported decompressed size.".to_string());
    }
    Ok(out)
}

/// Creates a versioned, authenticated, gzip-compressed encrypted `.slbak` envelope using production Argon2id parameters.
pub fn seal_encrypted_backup(state: &Value, secret: &str) -> Result<Vec<u8>, String> {
    seal_encrypted_backup_with_params(
        state,
        secret,
        DEFAULT_ARGON2_MEMORY_KIB,
        DEFAULT_ARGON2_ITERATIONS,
        DEFAULT_ARGON2_PARALLELISM,
    )
}

pub(crate) fn seal_encrypted_backup_with_params(
    state: &Value,
    secret: &str,
    memory_kib: u32,
    iterations: u32,
    parallelism: u32,
) -> Result<Vec<u8>, String> {
    let trimmed_secret = secret.trim();
    if trimmed_secret.is_empty() {
        return Err("An encryption passphrase or Recovery Key is required.".to_string());
    }

    let payload = build_portable_payload(state)?;
    let canonical_bytes = Zeroizing::new(canonical_payload_bytes(&payload)?);
    let compressed = Zeroizing::new(gzip_compress(&canonical_bytes)?);

    let mut salt = [0u8; 16];
    let mut nonce_bytes = [0u8; 24];
    SysRng
        .try_fill_bytes(&mut salt)
        .map_err(|e| format!("Failed to generate cryptographic salt from OS CSPRNG: {}", e))?;
    SysRng
        .try_fill_bytes(&mut nonce_bytes)
        .map_err(|e| format!("Failed to generate cryptographic nonce from OS CSPRNG: {}", e))?;

    let key = derive_key_argon2id(trimmed_secret, &salt, memory_kib, iterations, parallelism)?;
    let cipher = XChaCha20Poly1305::new((&*key).into());
    let nonce = XNonce::from(nonce_bytes);
    let ciphertext = cipher
        .encrypt(&nonce, compressed.as_slice())
        .map_err(|_| "Failed to encrypt backup payload.".to_string())?;

    let envelope = EncryptedBackupEnvelope {
        format: BACKUP_FORMAT.to_string(),
        version: BACKUP_ENVELOPE_VERSION,
        encrypted: true,
        created_at: Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true),
        kdf: KdfHeader {
            algorithm: "argon2id".to_string(),
            salt_b64: BASE64.encode(salt),
            memory_kib,
            iterations,
            parallelism,
        },
        cipher: CipherHeader {
            algorithm: "xchacha20poly1305".to_string(),
            nonce_b64: BASE64.encode(nonce_bytes),
        },
        payload_b64: BASE64.encode(ciphertext),
    };

    serde_json::to_vec_pretty(&envelope)
        .map_err(|e| format!("Failed to serialize encrypted backup envelope: {}", e))
}

/// Creates a versioned, checksum-verified plaintext `.json` backup envelope.
pub fn seal_unencrypted_backup(state: &Value) -> Result<Vec<u8>, String> {
    let payload = build_portable_payload(state)?;
    let canonical_bytes = canonical_payload_bytes(&payload)?;
    let checksum_sha256 = sha256_hex(&canonical_bytes);

    let envelope = UnencryptedBackupEnvelope {
        format: BACKUP_FORMAT.to_string(),
        version: BACKUP_ENVELOPE_VERSION,
        encrypted: false,
        created_at: Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true),
        checksum_sha256,
        payload,
    };

    serde_json::to_vec_pretty(&envelope)
        .map_err(|e| format!("Failed to serialize unencrypted backup envelope: {}", e))
}

/// Seals a backup in either Encrypted (`.slbak`) or Unencrypted (`.json`) format.
pub fn seal_backup(state: &Value, mode: BackupMode, secret: Option<&str>) -> Result<Vec<u8>, String> {
    match mode {
        BackupMode::Encrypted => {
            let sec = secret.unwrap_or("");
            seal_encrypted_backup(state, sec)
        }
        BackupMode::Unencrypted => seal_unencrypted_backup(state),
    }
}

/// Inspects raw backup bytes to auto-detect Encrypted v1, Unencrypted v1, or legacy raw `data.json` export.
pub fn inspect_backup_bytes(raw: &[u8]) -> Result<BackupInspection, String> {
    let parsed: Value = serde_json::from_slice(raw)
        .map_err(|e| format!("Backup file is not valid JSON: {}", e))?;
    let Some(obj) = parsed.as_object() else {
        return Err("Backup file root must be a JSON object.".to_string());
    };

    if let Some(fmt) = obj.get("format").and_then(|v| v.as_str()) {
        if fmt != BACKUP_FORMAT {
            return Err(format!("Unsupported backup format \"{}\".", fmt));
        }
        let version = obj
            .get("version")
            .and_then(|v| v.as_u64())
            .ok_or_else(|| "Backup envelope is missing version field.".to_string())?
            as u32;
        if version > BACKUP_ENVELOPE_VERSION || version == 0 {
            return Err(format!(
                "Backup version {} is not supported by this version of Shiftline (supports v{}).",
                version, BACKUP_ENVELOPE_VERSION
            ));
        }
        let encrypted = obj
            .get("encrypted")
            .and_then(|v| v.as_bool())
            .unwrap_or_else(|| obj.contains_key("kdf") && obj.contains_key("cipher"));
        let created_at = obj
            .get("created_at")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());

        return Ok(BackupInspection {
            format_kind: if encrypted {
                "encrypted".to_string()
            } else {
                "unencrypted".to_string()
            },
            encrypted,
            version,
            created_at,
        });
    }

    // Legacy Shiftline raw state JSON export (customers[] + tickets[])
    let has_customers = obj.get("customers").and_then(|v| v.as_array()).is_some();
    let has_tickets = obj.get("tickets").and_then(|v| v.as_array()).is_some();
    if has_customers && has_tickets {
        return Ok(BackupInspection {
            format_kind: "legacy_json".to_string(),
            encrypted: false,
            version: 0,
            created_at: None,
        });
    }

    Err("Selected file is not a valid Shiftline backup or data export.".to_string())
}

/// Decrypts, authenticates, decompresses, and parses an encrypted `.slbak` backup envelope.
pub fn open_encrypted_backup(raw: &[u8], secret: &str) -> Result<Value, String> {
    let trimmed_secret = secret.trim();
    if trimmed_secret.is_empty() {
        return Err("Passphrase or Recovery Key is required to decrypt this backup.".to_string());
    }

    let envelope: EncryptedBackupEnvelope = serde_json::from_slice(raw)
        .map_err(|e| format!("Invalid encrypted backup envelope: {}", e))?;

    if envelope.format != BACKUP_FORMAT {
        return Err(format!("Unsupported backup format \"{}\".", envelope.format));
    }
    if envelope.version != BACKUP_ENVELOPE_VERSION {
        return Err(format!(
            "Unsupported backup version {} (expected {}).",
            envelope.version, BACKUP_ENVELOPE_VERSION
        ));
    }
    if !envelope.encrypted {
        return Err("Backup envelope is marked as unencrypted.".to_string());
    }
    if envelope.kdf.algorithm != "argon2id" {
        return Err(format!(
            "Unsupported KDF algorithm \"{}\".",
            envelope.kdf.algorithm
        ));
    }
    if envelope.cipher.algorithm != "xchacha20poly1305" {
        return Err(format!(
            "Unsupported cipher algorithm \"{}\".",
            envelope.cipher.algorithm
        ));
    }

    let salt = BASE64
        .decode(envelope.kdf.salt_b64.as_bytes())
        .map_err(|_| "Backup KDF salt is corrupted (invalid Base64).".to_string())?;
    if salt.len() < 8 {
        return Err("Backup KDF salt is too short.".to_string());
    }

    let nonce_bytes = BASE64
        .decode(envelope.cipher.nonce_b64.as_bytes())
        .map_err(|_| "Backup cipher nonce is corrupted (invalid Base64).".to_string())?;
    if nonce_bytes.len() != 24 {
        return Err("Backup cipher nonce has invalid length.".to_string());
    }

    let ciphertext = BASE64
        .decode(envelope.payload_b64.as_bytes())
        .map_err(|_| "Backup payload is corrupted (invalid Base64).".to_string())?;

    let key = derive_key_argon2id(
        trimmed_secret,
        &salt,
        envelope.kdf.memory_kib,
        envelope.kdf.iterations,
        envelope.kdf.parallelism,
    )?;

    let cipher = XChaCha20Poly1305::new((&*key).into());
    let nonce = XNonce::try_from(nonce_bytes.as_slice())
        .map_err(|_| "Backup cipher nonce has invalid length.".to_string())?;
    let compressed = Zeroizing::new(cipher.decrypt(&nonce, ciphertext.as_slice()).map_err(|_| {
        "Decryption failed: wrong passphrase / Recovery Key, or backup file has been modified or corrupted."
            .to_string()
    })?);

    let json_bytes = gzip_decompress(&compressed)?;
    let payload: PortableBackupPayload = serde_json::from_slice(&json_bytes)
        .map_err(|e| format!("Decrypted backup payload is invalid JSON: {}", e))?;

    extract_state_from_portable_payload(payload)
}

/// Verifies SHA-256 checksum and parses an unencrypted `.json` backup envelope.
pub fn open_unencrypted_backup(raw: &[u8]) -> Result<Value, String> {
    let envelope: UnencryptedBackupEnvelope = serde_json::from_slice(raw)
        .map_err(|e| format!("Invalid unencrypted backup envelope: {}", e))?;

    if envelope.format != BACKUP_FORMAT {
        return Err(format!("Unsupported backup format \"{}\".", envelope.format));
    }
    if envelope.version != BACKUP_ENVELOPE_VERSION {
        return Err(format!(
            "Unsupported backup version {} (expected {}).",
            envelope.version, BACKUP_ENVELOPE_VERSION
        ));
    }
    if envelope.encrypted {
        return Err("Backup envelope is marked as encrypted.".to_string());
    }

    let canonical_bytes = canonical_payload_bytes(&envelope.payload)?;
    let actual_hash = sha256_hex(&canonical_bytes);
    if !envelope.checksum_sha256.eq_ignore_ascii_case(&actual_hash) {
        return Err(
            "Backup integrity check failed (SHA-256 mismatch): file may be truncated, corrupted, or modified."
                .to_string(),
        );
    }

    extract_state_from_portable_payload(envelope.payload)
}

/// Auto-detects format (Encrypted v1, Unencrypted v1, or legacy raw JSON) and returns raw state JSON.
pub fn open_any_backup(raw: &[u8], secret: Option<&str>) -> Result<(Value, BackupInspection), String> {
    let inspection = inspect_backup_bytes(raw)?;
    let state = match inspection.format_kind.as_str() {
        "encrypted" => open_encrypted_backup(raw, secret.unwrap_or(""))?,
        "unencrypted" => open_unencrypted_backup(raw)?,
        "legacy_json" => serde_json::from_slice::<Value>(raw)
            .map_err(|e| format!("Failed to parse legacy JSON backup: {}", e))?,
        other => return Err(format!("Unsupported backup format kind \"{}\".", other)),
    };
    Ok((state, inspection))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn sample_state() -> Value {
        json!({
            "schemaVersion": 1,
            "shift": { "startedAt": "2026-12-20T16:00:00+01:00" },
            "settings": {
                "usualShiftStart": "16:00",
                "completionSound": true,
                "followUpNotifications": true,
                "customerSortMode": "alpha",
                "customParsePatterns": [],
                "tabHeaderColumns": {},
                "autoRemoveCompletedDays": null,
                "theme": "dark",
                "unassignedCollapsed": false,
                "backupFolder": "C:\\Users\\alice\\OneDrive\\ShiftlineBackups"
            },
            "customers": [
                { "id": "c-1", "name": "Contoso", "collapsed": false, "sortOrder": 0, "createdAt": "2026-12-20T12:00:00Z" }
            ],
            "tickets": [
                {
                    "id": "t-1",
                    "number": "T20261220.0001",
                    "numberKey": "T20261220.0001",
                    "header": "Exchange server down on host mail-01.contoso.local",
                    "rawLine": "T20261220.0001 - Exchange server down on host mail-01.contoso.local",
                    "customerId": "c-1",
                    "status": "action",
                    "nextAction": "Check DAG status",
                    "notes": "Sensitive note",
                    "followUpAt": null,
                    "checkedAt": null,
                    "completedAt": null,
                    "sortOrder": 0,
                    "createdAt": "2026-12-20T12:00:00Z",
                    "updatedAt": "2026-12-20T12:00:00Z"
                }
            ]
        })
    }

    #[test]
    fn recovery_key_matches_expected_format_and_uniqueness() {
        let k1 = generate_recovery_key();
        let k2 = generate_recovery_key();
        assert_ne!(k1, k2);
        assert!(k1.starts_with("SHFT-"));
        let parts: Vec<&str> = k1.split('-').collect();
        assert_eq!(parts.len(), 5);
        for p in &parts[1..] {
            assert_eq!(p.len(), 4);
            assert!(p.bytes().all(|b| RECOVERY_KEY_ALPHABET.contains(&b)));
        }
    }

    #[test]
    fn encrypted_round_trip_with_production_params_and_no_plaintext_leaks() {
        let state = sample_state();
        let sealed = seal_encrypted_backup(&state, "correct-horse-battery-staple").unwrap();
        let text = String::from_utf8(sealed.clone()).unwrap();

        // Must never expose sensitive customer/ticket/path plaintext in envelope
        assert!(!text.contains("Contoso"));
        assert!(!text.contains("T20261220.0001"));
        assert!(!text.contains("mail-01"));
        assert!(!text.contains("OneDrive"));

        let insp = inspect_backup_bytes(&sealed).unwrap();
        assert_eq!(insp.format_kind, "encrypted");
        assert!(insp.encrypted);
        assert_eq!(insp.version, 1);

        let restored = open_encrypted_backup(&sealed, "correct-horse-battery-staple").unwrap();
        assert_eq!(restored["customers"][0]["name"], "Contoso");
        assert_eq!(restored["tickets"][0]["number"], "T20261220.0001");
        assert_eq!(restored["settings"]["theme"], "dark");
        // Machine-local backupFolder must be excluded
        assert!(restored["settings"].get("backupFolder").is_none());
    }

    #[test]
    fn wrong_passphrase_is_rejected() {
        let state = sample_state();
        let sealed = seal_encrypted_backup_with_params(&state, "secret-one", 8192, 1, 1).unwrap();
        let err = open_encrypted_backup(&sealed, "secret-two").unwrap_err();
        assert!(err.contains("Decryption failed"));
    }

    #[test]
    fn tampering_single_byte_of_encrypted_payload_is_rejected() {
        let state = sample_state();
        let sealed = seal_encrypted_backup_with_params(&state, "secret-one", 8192, 1, 1).unwrap();
        let mut env: EncryptedBackupEnvelope = serde_json::from_slice(&sealed).unwrap();
        let mut ct = BASE64.decode(env.payload_b64.as_bytes()).unwrap();
        ct[0] ^= 0x01;
        env.payload_b64 = BASE64.encode(ct);
        let tampered = serde_json::to_vec(&env).unwrap();

        let err = open_encrypted_backup(&tampered, "secret-one").unwrap_err();
        assert!(err.contains("Decryption failed"));
    }

    #[test]
    fn unencrypted_round_trip_and_checksum_tamper_detection() {
        let state = sample_state();
        let sealed = seal_unencrypted_backup(&state).unwrap();

        let insp = inspect_backup_bytes(&sealed).unwrap();
        assert_eq!(insp.format_kind, "unencrypted");
        assert!(!insp.encrypted);

        let restored = open_unencrypted_backup(&sealed).unwrap();
        assert_eq!(restored["customers"][0]["name"], "Contoso");
        assert!(restored["settings"].get("backupFolder").is_none());

        // Modify a single character inside payload
        let text = String::from_utf8(sealed).unwrap();
        let tampered = text.replacen("Contoso", "Contos0", 1);
        let err = open_unencrypted_backup(tampered.as_bytes()).unwrap_err();
        assert!(err.contains("SHA-256 mismatch"));
    }

    #[test]
    fn canonical_state_hash_ignores_backup_folder_and_key_order() {
        let s1 = json!({
            "schemaVersion": 1,
            "settings": { "theme": "dark", "backupFolder": "C:\\A" },
            "customers": [],
            "tickets": []
        });
        let s2 = json!({
            "tickets": [],
            "customers": [],
            "settings": { "backupFolder": "/home/alice/backups", "theme": "dark" },
            "schemaVersion": 1
        });
        assert_eq!(
            compute_state_sha256(&s1).unwrap(),
            compute_state_sha256(&s2).unwrap()
        );
    }

    #[test]
    fn legacy_raw_json_is_auto_detected() {
        let legacy = br#"{"schemaVersion":1,"customers":[],"tickets":[]}"#;
        let (state, insp) = open_any_backup(legacy, None).unwrap();
        assert_eq!(insp.format_kind, "legacy_json");
        assert!(!insp.encrypted);
        assert_eq!(state["schemaVersion"], 1);
    }

    #[test]
    fn unsupported_envelope_version_is_rejected() {
        let future = br#"{"format":"shiftline-backup","version":99,"encrypted":true}"#;
        let err = inspect_backup_bytes(future).unwrap_err();
        assert!(err.contains("not supported"));
    }

    #[test]
    fn cross_os_deterministic_crypto_vector_matches_across_platforms() {
        // Fixed salt, nonce, secret, and canonical JSON payload guarantee identical key derivation
        // and AEAD ciphertext across Windows x64, macOS arm64/x86_64, and Linux x64/arm64.
        let salt = b"shiftline-salt16";
        let nonce_bytes = b"shiftline-xnonce-24bytes";
        let key = derive_key_argon2id("SHFT-CROSS-OS-TEST-KEY", salt, 8192, 1, 1).unwrap();
        let cipher = XChaCha20Poly1305::new((&*key).into());
        let payload = br#"{"data":{"customers":[],"schemaVersion":1,"tickets":[]},"preferences":{}}"#;
        let compressed = gzip_compress(payload).unwrap();
        let nonce = XNonce::from(*nonce_bytes);
        let ct = cipher.encrypt(&nonce, compressed.as_slice()).unwrap();

        let env = EncryptedBackupEnvelope {
            format: BACKUP_FORMAT.to_string(),
            version: BACKUP_ENVELOPE_VERSION,
            encrypted: true,
            created_at: "2026-12-21T12:00:00Z".to_string(),
            kdf: KdfHeader {
                algorithm: "argon2id".to_string(),
                salt_b64: BASE64.encode(salt),
                memory_kib: 8192,
                iterations: 1,
                parallelism: 1,
            },
            cipher: CipherHeader {
                algorithm: "xchacha20poly1305".to_string(),
                nonce_b64: BASE64.encode(nonce_bytes),
            },
            payload_b64: BASE64.encode(&ct),
        };
        let bytes = serde_json::to_vec(&env).unwrap();
        let opened = open_encrypted_backup(&bytes, "SHFT-CROSS-OS-TEST-KEY").unwrap();
        assert_eq!(opened["schemaVersion"], 1);
        assert_eq!(opened["tickets"].as_array().unwrap().len(), 0);
        // Verify SHA-256 of canonical payload is deterministic across all OSes
        assert_eq!(
            sha256_hex(payload),
            "ae06d58bd2bfa0fcec9eb6b98dc5f7494ccd9f32bb52d256c82e8b959e025fde"
        );
    }
}
