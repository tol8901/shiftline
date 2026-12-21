# Feature Specification: Local Backup & Restore (Encrypted & Unencrypted)

> **Status:** Implemented (`v0.5.0`)  
> **Scope:** Cross-platform (Windows, macOS, Linux)  
> **Architectural Constraint:** Strictly zero-network, local-only, opt-in by default.

---

## 1. Objective

Enable Shiftline users to automatically and manually export their complete application state into a **self-contained backup file** saved to a user-selected directory (such as a local folder synced independently by OneDrive, Google Drive, iCloud, Dropbox, an external drive, or a network share).

Users can explicitly choose between two backup formats:
- **Encrypted (Recommended / Default):** Authenticated, password- or Recovery-Key-protected `.slbak` files safe for cloud-synced folders and shared storage.
- **Unencrypted (Plain JSON):** Human-readable `.json` backup files requiring no passphrase or OS keyring, suited for already-encrypted local drives (BitLocker, FileVault, LUKS), offline archival, or easy inspection.

In the event of application failure, OS reinstallation, or workstation hardware replacement, the user can install Shiftline on any supported OS, point it to a backup file, enter their encryption secret (if encrypted), and restore their exact state without manual copy-pasting.

### Design Philosophy: "Export, Seal, and Forget"
- **Write-only during normal operation:** Shiftline never reads from or locks the backup folder during regular use. The live state file (`data.json`) remains strictly in the OS-native local application data directory.
- **Backup, not two-way sync:** Shiftline never merges or syncs live state across devices. Restoration is always an explicit, user-initiated action.
- **Zero network footprint:** Shiftline makes zero outbound network calls, uses no cloud SDKs, and handles no cloud OAuth tokens. File synchronization is delegated entirely to whatever external tool or storage medium the user chooses.

---

## 2. Backup Modes & Security Model

Backups often contain sensitive client names, ticket numbers, and hostnames. Shiftline offers a clear choice of backup mode while defaulting to authenticated encryption.

### Mode A: Encrypted Backup *(Recommended Default)*
Provides real, portable, authenticated encryption so backups remain unreadable to unauthorized parties while remaining restorable on a brand-new machine.

#### Key & Secret Strategy
- **User Secret (Portable):** When enabling encrypted backups (or running a manual encrypted export), the user establishes an encryption secret—either a **user-chosen passphrase** or an **app-generated high-entropy Recovery Key** (e.g., `SHFT-XXXX-XXXX-XXXX`). The UI must instruct the user to store this secret safely in their password manager.
- **No hardcoded keys:** Encryption keys must never be embedded in the application binary.
- **OS-Agnostic Secret Caching:** To allow silent scheduled encrypted backups without daily prompts, the app caches the secret in the operating system's native credential store via a cross-platform abstraction (e.g., Windows Credential Manager, macOS Keychain, Linux Secret Service).
  - If the OS credential store is unavailable (e.g., minimal Linux desktop without a keyring daemon), the app must gracefully inform the user and offer manual-only encrypted export/restore or opting into scheduled unencrypted backups (with the plaintext warning).

#### Cryptographic Primitives
- **Key Derivation (KDF):** `Argon2id` with a unique, cryptographically random salt generated per backup file.
- **Authenticated Encryption (AEAD):** `XChaCha20-Poly1305` or `AES-256-GCM` with a unique, cryptographically random nonce per backup file.
- **Integrity Guarantee:** AEAD authentication tags must be verified before any decrypted payload is parsed or written to live storage. Corrupted, truncated, or tampered files must be rejected cleanly.
- **No Plaintext Metadata Leaks:** Filenames and unencrypted file headers must never expose customer names, ticket titles, or ticket counts.

### Mode B: Unencrypted Backup *(Opt-In Plain JSON)*
Stores the backup envelope in readable JSON without requiring a passphrase, Recovery Key, or OS credential store.

- **Explicit Plaintext Warning:** Because the file is readable by anyone with access to the destination directory or cloud sync account, selecting **Unencrypted** in Settings or manual export must display a prominent inline warning advising users to use this mode only on encrypted drives or trusted private storage.
- **Integrity Verification:** Even without encryption, unencrypted backup envelopes include a `SHA-256` checksum of the canonical payload so restore cleanly detects accidental truncation, disk corruption, or partial sync writes.
- **No Keyring Dependency:** Scheduled unencrypted backups run on all platforms without accessing the OS credential store.
- **Mode-Switch Notice:** If a user switches scheduled backups from **Unencrypted** to **Encrypted**, display a notice clarifying that previously written `.json` files in the backup folder remain unencrypted on disk until pruned or manually deleted.

---

## 3. Backup Scope & File Formats (`.slbak` / `.json`)

### What Is Included
- **1:1 State Fidelity:** The complete contents of `data.json` as currently stored on disk (open tickets, customer groups, shift state, and any retained completed tickets).
- **Portable Preferences:** Non-machine-specific UI preferences (theme, sound toggle, etc.).

### What Is Excluded
- Machine-specific filesystem paths (including the configured backup destination directory itself), so restoring a backup across different operating systems or user profiles never breaks.

### File Naming & Retention
- **Immutable Timestamped Filenames:**
  - Encrypted: `shiftline-YYYY-MM-DD_HHMMSS.slbak`
  - Unencrypted: `shiftline-YYYY-MM-DD_HHMMSS.json`
  - Uses UTC or local ISO-safe timestamps and distinct extensions so plaintext vs. encrypted backups are immediately distinguishable in the filesystem. Never overwrite a single static backup file, preventing a corrupted local state from overwriting the last known-good backup.
- **Rolling Retention:** Keep the most recent `N` snapshots (default: `15`, configurable or fixed) in the target directory. Automatically prune only older app-managed backup files (`shiftline-*.slbak` and `shiftline-*.json`) after a new snapshot succeeds.

### Self-Describing Envelope Structure
Both formats share a versioned JSON envelope with an explicit `"encrypted"` flag so restore auto-detects the format from file contents rather than relying solely on the filename extension.

#### Encrypted Envelope (`.slbak`)
```json
{
  "format": "shiftline-backup",
  "version": 1,
  "encrypted": true,
  "created_at": "2026-12-20T13:00:00Z",
  "kdf": {
    "algorithm": "argon2id",
    "salt_b64": "...",
    "memory_kib": 65536,
    "iterations": 3,
    "parallelism": 1
  },
  "cipher": {
    "algorithm": "xchacha20poly1305",
    "nonce_b64": "..."
  },
  "payload_b64": "<encrypted-compressed-json-bytes>"
}
```

#### Unencrypted Envelope (`.json`)
```json
{
  "format": "shiftline-backup",
  "version": 1,
  "encrypted": false,
  "created_at": "2026-12-20T13:00:00Z",
  "checksum_sha256": "<hex-sha256-of-canonical-payload-json>",
  "payload": {
    "data": { "...": "contents of data.json" },
    "preferences": { "...": "portable UI preferences" }
  }
}
```

---

## 4. Scheduling & Trigger Logic

Because desktop apps are opened and closed across irregular shifts, scheduled backups must use an **overdue check** rather than a fixed wall-clock cron time.

### User-Configurable Settings
- **Backup Format:**
  - `Encrypted (.slbak)` *(default / recommended)*
  - `Unencrypted (.json)` *(opt-in with plaintext warning)*
- **Cadence:**
  - `Off` *(default)*
  - `Daily` *(maximum frequency: once per 24 hours)*
  - `Weekly` *(once per 7 days)*
  - `Monthly` *(once per 30 days)*
  - *(Optional)* `On New Shift` *(triggers when the user starts a new shift)*

### Change-Aware Overdue Check
1. Persist `last_backup_at` (timestamp), `last_backup_hash` (SHA-256 digest of the serialized logical backup payload), and `last_backup_mode` (`encrypted` | `unencrypted`) in local app metadata.
2. Evaluate whether a backup is due on:
   - Application startup
   - A lightweight periodic check while running (e.g., every 60 minutes)
   - Clean application exit
3. Execute a scheduled backup **only if**:
   - The configured interval has elapsed since `last_backup_at`, **AND**
   - The current state's SHA-256 hash differs from `last_backup_hash` (or the configured backup mode differs from `last_backup_mode`).
4. Always provide a manual **"Back up now"** / **"Export Backup"** action in Settings that bypasses the interval and hash checks and lets the user choose `Encrypted (.slbak)` or `Unencrypted (.json)` (defaulting to their configured preference, or `Encrypted` if scheduled backups are off).

---

## 5. Filesystem Safety & Sync-Client Resilience

Cloud sync agents (OneDrive, Google Drive, Dropbox, etc.) aggressively lock newly created files. All backup writes—both encrypted and unencrypted—must follow safe atomic semantics:

1. Serialize the backup payload (and compress + encrypt it when in Encrypted mode, or compute `checksum_sha256` when in Unencrypted mode) in memory or in a temporary file inside the app's local data directory.
2. Write the complete `.slbak` or `.json` bytes to a temporary file (`*.tmp`) and flush to disk (`sync_all`).
3. Atomically rename/move the temporary file to the final `shiftline-YYYY-MM-DD_HHMMSS.slbak` (or `.json`) path in the destination directory (falling back to copy-then-delete if crossing filesystem/mount boundaries, writing to a `.tmp` name in the destination first and renaming once complete).
4. Update `last_backup_at`, `last_backup_hash`, and `last_backup_mode` **only after** the final file is confirmed on disk.
5. Run retention pruning only after the new backup succeeds.

---

## 6. Restore Flow

1. **Entry Points:**
   - Accessible from **Settings → Backup & Restore → Restore from Backup**.
   - Accessible from the **empty first-run screen** (e.g., *"Restoring from another machine? Import a backup (`.slbak` or `.json`)"*).
2. **Auto-Detection & Verification Before Mutation:**
   - User selects a `.slbak` or `.json` backup file via the OS native file picker.
   - App parses the envelope header, validates `"format": "shiftline-backup"` and supported `"version"`, and inspects `"encrypted"`:
     - **If `"encrypted": true`:** Prompt the user for their passphrase / Recovery Key, derive the key via `Argon2id`, decrypt the payload, and verify the AEAD authentication tag.
     - **If `"encrypted": false`:** Do not prompt for a passphrase; verify `checksum_sha256` against the serialized payload.
   - Validate the restored state against the current `data.json` schema (running schema migrations if the backup came from an older Shiftline version).
   - If header validation, decryption, checksum verification, or schema validation fails, abort cleanly with a clear error message and leave live data untouched.
3. **Safe Replacement:**
   - Before overwriting an existing non-empty `data.json`, save a local safety copy (e.g., `data.pre-restore.json`) in the local app data directory.
   - Atomically replace `data.json` (and apply portable preferences) and reload application state in the UI.

---

## 7. Failure Handling & User Experience

- **Day-1 Round-Trip Verification:** When the user first enables backups, changes the destination folder, or switches backup mode, immediately write an initial backup file in the selected mode, read it back, and verify integrity (full decryption in memory for encrypted mode; JSON parse, checksum, and schema validation for unencrypted mode) before displaying *"Backups active"*.
- **Non-Intrusive Error Reporting:** If a scheduled background backup fails (e.g., external drive disconnected, sync folder moved, OS permission revoked, disk full):
  - Never interrupt active shift work with modal popups.
  - Record the error reason and timestamp, and display a subtle passive warning indicator on the Settings icon (e.g., *"Last backup failed 2 days ago: destination folder unavailable"*).
  - Retry automatically on the next overdue check.
- **IT & Privacy Guidance in UI:**
  - Include a brief note in Backup Settings recommending **Encrypted** backups for any cloud-synced or shared folder, and advising users to use an employer-approved sync folder or encrypted drive while reminding them that Shiftline itself remains 100% offline.
  - Clearly differentiate Encrypted vs. Unencrypted options in the UI so users cannot accidentally select plaintext backups without seeing the warning.

---

## 8. Phased Implementation Plan

### Phase 1: Manual Export & Restore (Encrypted & Unencrypted)
- Implement unified envelope serialization for both encrypted (`.slbak` with `Argon2id` + AEAD) and unencrypted (`.json` with `SHA-256` checksum) formats, plus format auto-detection and schema validation in the backend.
- Add IPC commands for manual export (accepting format choice: encrypted vs. unencrypted) and restore.
- Add UI controls in Settings (defaulting to Encrypted, with inline warning when Unencrypted is selected) and on the empty first-run screen.
- Unit tests: encrypted round-trip, unencrypted round-trip, wrong passphrase rejection, tampered ciphertext rejection, corrupted/tampered unencrypted checksum rejection, cross-version schema handling.

### Phase 2: Scheduled Auto-Backup & OS Keyring
- Add cross-platform OS credential store integration for caching the encryption secret (used when scheduled mode is Encrypted; skipped when Unencrypted).
- Add backup folder picker, format selector (`Encrypted` / `Unencrypted`), schedule selector (`Off / Daily / Weekly / Monthly`), mode-switch notice, and Day-1 round-trip verification for both modes.
- Implement overdue + SHA-256 change-hash scheduler, atomic writes, rolling retention pruning across `shiftline-*.slbak` and `shiftline-*.json`, and passive failure status indicator.
- Update `docs/IT-SECURITY-SHEET.md` and `docs/DATA-MODEL.md` to document both encrypted and unencrypted opt-in local backup capabilities.

---

## 9. Acceptance Criteria

- [x] Default installation has automated backups disabled and touches only the standard local app data directory.
- [x] Zero network requests are made during backup setup, execution, or restore in either mode.
- [x] Users can choose between **Encrypted (`.slbak`, default)** and **Unencrypted (`.json`)** for both manual exports and scheduled backups, with a clear plaintext warning shown whenever Unencrypted is chosen.
- [x] An encrypted `.slbak` file created on Windows can be decrypted and restored cleanly on macOS or Linux (and vice versa) using only the file and the user's passphrase/Recovery Key; an unencrypted `.json` backup restores cleanly across OSes without a passphrase.
- [x] Modifying even a single byte of an encrypted `.slbak` file (AEAD verification) or an unencrypted `.json` backup's payload (checksum/schema verification) causes restore to fail safely without altering live `data.json`.
- [x] Scheduled backups do not create duplicate files when `data.json` and backup mode have not changed since the last backup.
- [x] Missing or unwritable backup directories never crash the app or block the UI; they surface a passive status indicator in Settings.
