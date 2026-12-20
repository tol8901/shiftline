# Feature Specification: Encrypted Local Backup & Restore

> **Status:** Proposed  
> **Scope:** Cross-platform (Windows, macOS, Linux)  
> **Architectural Constraint:** Strictly zero-network, local-only, opt-in by default.

---

## 1. Objective

Enable Shiftline users to automatically and manually export their complete application state into an **encrypted, self-contained backup file** saved to a user-selected directory (such as a local folder synced independently by OneDrive, Google Drive, iCloud, Dropbox, or a network share).

In the event of application failure, OS reinstallation, or workstation hardware replacement, the user can install Shiftline on any supported OS, point it to a backup file, enter their encryption secret, and restore their exact state without manual copy-pasting.

### Design Philosophy: "Export, Seal, and Forget"
- **Write-only during normal operation:** Shiftline never reads from or locks the backup folder during regular use. The live state file (`data.json`) remains strictly in the OS-native local application data directory.
- **Backup, not two-way sync:** Shiftline never merges or syncs live state across devices. Restoration is always an explicit, user-initiated action.
- **Zero network footprint:** Shiftline makes zero outbound network calls, uses no cloud SDKs, and handles no cloud OAuth tokens. File synchronization is delegated entirely to whatever external tool or storage medium the user chooses.

---

## 2. Security & Encryption Model

Backups often contain sensitive client names, ticket numbers, and hostnames. Backups **must** use real, portable, authenticated encryption so they remain unreadable to unauthorized parties while remaining restorable on a brand-new machine.

### Key & Secret Strategy
- **User Secret (Portable):** When enabling encrypted backups, the user establishes an encryption secret—either a **user-chosen passphrase** or an **app-generated high-entropy Recovery Key** (e.g., `SHFT-XXXX-XXXX-XXXX`). The UI must instruct the user to store this secret safely in their password manager.
- **No hardcoded keys:** Encryption keys must never be embedded in the application binary.
- **OS-Agnostic Secret Caching:** To allow silent scheduled backups without daily prompts, the app caches the secret in the operating system's native credential store via a cross-platform abstraction (e.g., Windows Credential Manager, macOS Keychain, Linux Secret Service).
  - If the OS credential store is unavailable (e.g., minimal Linux desktop without a keyring daemon), the app must gracefully fall back to manual-only encrypted export/restore with a clear user notice.

### Cryptographic Primitives
- **Key Derivation (KDF):** `Argon2id` with a unique, cryptographically random salt generated per backup file.
- **Authenticated Encryption (AEAD):** `XChaCha20-Poly1305` or `AES-256-GCM` with a unique, cryptographically random nonce per backup file.
- **Integrity Guarantee:** AEAD authentication tags must be verified before any decrypted payload is parsed or written to live storage. Corrupted, truncated, or tampered files must be rejected cleanly.
- **No Plaintext Metadata Leaks:** Filenames and unencrypted file headers must never expose customer names, ticket titles, or ticket counts.

---

## 3. Backup Scope & File Format (`.slbak`)

### What Is Included
- **1:1 State Fidelity:** The complete contents of `data.json` as currently stored on disk (open tickets, customer groups, shift state, and any retained completed tickets).
- **Portable Preferences:** Non-machine-specific UI preferences (theme, sound toggle, etc.).

### What Is Excluded
- Machine-specific filesystem paths (including the configured backup destination directory itself), so restoring a backup across different operating systems or user profiles never breaks.

### File Naming & Retention
- **Immutable Timestamped Filenames:** `shiftline-YYYY-MM-DD_HHMMSS.slbak` (UTC or local ISO-safe format). Never overwrite a single static backup file, preventing a corrupted local state from overwriting the last known-good backup.
- **Rolling Retention:** Keep the most recent `N` snapshots (default: `15`, configurable or fixed) in the target directory. Automatically prune only older `shiftline-*.slbak` files created by the app after a new snapshot succeeds.

### Self-Describing Envelope Structure
Each `.slbak` file must carry a small unencrypted versioned header (JSON or binary) followed by the authenticated ciphertext:

```json
{
  "format": "shiftline-backup",
  "version": 1,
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

---

## 4. Scheduling & Trigger Logic

Because desktop apps are opened and closed across irregular shifts, scheduled backups must use an **overdue check** rather than a fixed wall-clock cron time.

### User-Configurable Cadence
- `Off` *(default)*
- `Daily` *(maximum frequency: once per 24 hours)*
- `Weekly` *(once per 7 days)*
- `Monthly` *(once per 30 days)*
- *(Optional)* `On New Shift` *(triggers when the user starts a new shift)*

### Change-Aware Overdue Check
1. Persist `last_backup_at` (timestamp) and `last_backup_hash` (SHA-256 digest of the serialized backup payload) in local app metadata.
2. Evaluate whether a backup is due on:
   - Application startup
   - A lightweight periodic check while running (e.g., every 60 minutes)
   - Clean application exit
3. Execute a backup **only if**:
   - The configured interval has elapsed since `last_backup_at`, **AND**
   - The current state's SHA-256 hash differs from `last_backup_hash`.
4. Always provide a manual **"Back up now"** action in Settings that bypasses the interval and hash checks.

---

## 5. Filesystem Safety & Sync-Client Resilience

Cloud sync agents (OneDrive, Google Drive, Dropbox, etc.) aggressively lock newly created files. All backup writes must follow safe atomic semantics:

1. Serialize, compress, and encrypt the payload in memory or in a temporary file inside the app's local data directory.
2. Write the complete `.slbak` bytes to a temporary file (`*.tmp`) and flush to disk (`sync_all`).
3. Atomically rename/move the temporary file to the final `shiftline-YYYY-MM-DD_HHMMSS.slbak` path in the destination directory (falling back to copy-then-delete if crossing filesystem/mount boundaries, writing to a `.tmp` name in the destination first and renaming once complete).
4. Update `last_backup_at` and `last_backup_hash` **only after** the final file is confirmed on disk.
5. Run retention pruning only after the new backup succeeds.

---

## 6. Restore Flow

1. **Entry Points:**
   - Accessible from **Settings → Backup & Restore → Restore from Backup**.
   - Accessible from the **empty first-run screen** (e.g., *"Restoring from another machine? Import a `.slbak` backup"*).
2. **Verification Before Mutation:**
   - User selects a `.slbak` file via the OS native file picker and enters their passphrase / Recovery Key.
   - App validates header version, derives the key, decrypts and verifies the AEAD tag, and validates the restored JSON against the current `data.json` schema (running schema migrations if the backup came from an older Shiftline version).
   - If decryption or schema validation fails, abort cleanly with a clear error message and leave live data untouched.
3. **Safe Replacement:**
   - Before overwriting an existing non-empty `data.json`, save a local safety copy (e.g., `data.pre-restore.json`) in the local app data directory.
   - Atomically replace `data.json` and reload application state in the UI.

---

## 7. Failure Handling & User Experience

- **Day-1 Round-Trip Verification:** When the user first enables backups and selects a folder, immediately write an initial `.slbak` file, read it back, and verify decryption in memory before displaying *"Backups active"*.
- **Non-Intrusive Error Reporting:** If a scheduled background backup fails (e.g., external drive disconnected, sync folder moved, OS permission revoked, disk full):
  - Never interrupt active shift work with modal popups.
  - Record the error reason and timestamp, and display a subtle passive warning indicator on the Settings icon (e.g., *"Last backup failed 2 days ago: destination folder unavailable"*).
  - Retry automatically on the next overdue check.
- **IT & Privacy Guidance in UI:** Include a brief note in Backup Settings recommending an employer-approved sync folder or encrypted drive, reminding users that Shiftline itself remains 100% offline.

---

## 8. Phased Implementation Plan

### Phase 1: Manual Encrypted Export & Restore
- Implement `.slbak` envelope serialization, `Argon2id` + AEAD encryption/decryption, and schema validation in the backend.
- Add IPC commands for manual export and restore.
- Add UI controls in Settings and the empty first-run screen.
- Unit tests: round-trip encrypt/decrypt, wrong passphrase rejection, tampered ciphertext rejection, cross-version schema handling.

### Phase 2: Scheduled Auto-Backup & OS Keyring
- Add cross-platform OS credential store integration for caching the encryption secret.
- Add backup folder picker, schedule selector (`Off / Daily / Weekly / Monthly`), and Day-1 round-trip verification.
- Implement overdue + SHA-256 change-hash scheduler, atomic writes, rolling retention pruning, and passive failure status indicator.
- Update `docs/IT-SECURITY-SHEET.md` and `docs/DATA-MODEL.md` to document the opt-in encrypted backup capability.

---

## 9. Acceptance Criteria

- [ ] Default installation has automated backups disabled and touches only the standard local app data directory.
- [ ] Zero network requests are made during backup setup, execution, or restore.
- [ ] A `.slbak` file created on Windows can be decrypted and restored cleanly on macOS or Linux (and vice versa) using only the file and the user's passphrase/Recovery Key.
- [ ] Modifying even a single byte of a `.slbak` file causes restore to fail safely without altering live `data.json`.
- [ ] Scheduled backups do not create duplicate files when `data.json` has not changed since the last backup.
- [ ] Missing or unwritable backup directories never crash the app or block the UI; they surface a passive status indicator in Settings.