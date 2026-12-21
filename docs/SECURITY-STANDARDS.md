# Shiftline Permanent Security & Quality Standards

This document defines mandatory, permanent engineering and security guardrails for **all human contributors and AI coding agents (including Antigravity)** working on the Shiftline repository.

---

## 1. Zero-Network Runtime Invariant (Non-Negotiable)

- Shiftline's desktop runtime MUST remain **100% local-only** with **zero outbound network requests**.
- Never introduce HTTP clients, telemetry, analytics, crash reporters, remote fonts/CDNs, cloud SDKs, PSA API integrations, or auto-updaters into `src/` or `src-tauri/`.
- Never add network-capable Tauri plugins (`tauri-plugin-http`, `tauri-plugin-updater`, `tauri-plugin-shell`, or broad `tauri-plugin-fs`).
- All security scanning, dependency auditing, and SAST tooling (`sonar`, `cargo audit`, SonarQube Cloud, Dependabot) is strictly **dev-time or CI-time** and must never ship inside the application binary.

---

## 2. Strict Tauri 2 Security Perimeter

- **Content Security Policy (`src-tauri/tauri.conf.json`):** Maintain a strict CSP with `default-src 'self'; connect-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'`. Never add external origins, `http:`/`https:` wildcards, or `'unsafe-eval'`.
- **Capabilities (`src-tauri/capabilities/default.json`):** Keep webview permissions scoped to least-privilege (`core:default` only). Any filesystem interaction must be explicitly validated in Rust IPC commands rather than exposed directly to JavaScript.
- **Navigation Lockdown (`src-tauri/src/lib.rs`):** Keep `navigation_guard_plugin` enabled so the WebView rejects any navigation outside local Tauri origins (`http://tauri.localhost`, `tauri://`, `about:blank`).

---

## 3. Safe Local File I/O & Backup Hygiene

- **Atomic writes & symlink safety:** Always write `data.json`, configuration files, and backups using a uniquely created temporary file (`OpenOptions::new().write(true).create_new(true)`) followed by an atomic rename/replace. Reject writing over a symbolic link at the target path (`fs::symlink_metadata`), and never follow symlinks when scanning or pruning backup directories (`entry.file_type()`).
- **Least-privilege file permissions:** On Unix platforms (macOS and Linux), apply `0600` (`rw-------`) permissions to state, configuration, pre-restore safety copies, and backup files.
- **Encryption & metadata privacy:**
  - Encrypted backups (`.slbak`) MUST use strong authenticated encryption (`Argon2id` + `XChaCha20-Poly1305`) with fresh per-backup random salts and nonces and zero hardcoded keys.
  - Never leak customer names, ticket numbers, ticket titles, or next-action notes into filenames, unencrypted envelope headers, error messages, or logs.
- **Crash-recovery & backward compatibility:**
  - Keep local shift-start recovery snapshots inside the local app data directory intact.
  - Keep optional Backup & Restore features opt-in (`Off`) by default.
  - Never break existing `data.json` schemas, `.slbak`/`.json` backup formats, or Tauri IPC contracts silently. Any schema change must include an explicit migration path and unit tests.

---

## 4. Mandatory Quality & Security Gates

Before merging any Pull Request into `main` or tagging a `v*` release, ALL of the following must pass:

1. **SonarQube Cloud Quality Gate = Passed** and **Security Rating = A** (`0` open vulnerabilities, `0` open bugs):
   - Live dashboard: https://sonarcloud.io/summary/new_code?id=tol8901_shiftline
   - Enforced automatically on PRs, `main`, and `v*` tags via `.github/workflows/security-and-sonar.yml` and pre-release via `.github/workflows/release.yml`.
2. **Zero Rust Clippy Warnings:**
   ```bash
   cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --locked -- -D warnings
   ```
3. **Full Test Suites Passing:**
   - Rust unit & integration tests across Windows, macOS, and Linux (`cargo test --manifest-path src-tauri/Cargo.toml --locked`).
   - Frontend unit & E2E tests (`powershell -ExecutionPolicy Bypass -File tests/run-frontend-tests.ps1`).
4. **Clean Dependency Audit & Secret Scan:**
   - RustSec vulnerability audit (`cargo audit`) via CI and `scripts/local-security-scan.*`.
   - Zero secrets, tokens, keys, credentials, or real client ticket data committed to Git (`sonar analyze secrets`).
5. **CI Workflow Hardening:**
   - Pin all third-party GitHub Actions to full 40-character commit SHAs.
   - Keep workflow-level `permissions: { contents: read }`; grant write/attestation permissions only at the specific job level where required.
   - Use `--ignore-scripts` for any `npx` CLI invocations in CI.

---

## 5. Strict Ban on Fake Fixes & Suppressions

- **Never** hide or silence genuine bugs, security findings, or compiler/linter warnings with `// NOSONAR`, `#[allow(...)]`, or weakened lint rules.
- Only exclude genuine non-production artifacts (build outputs, `src-tauri/gen/**`, archived prototype `poc/**`) in `sonar-project.properties`.
- If a third-party dependency introduces a vulnerability or copyleft license conflict, flag it explicitly for maintainer review rather than silently ignoring it.

---

## 6. Local Pre-Release Security Check

Run the local security scan helper before opening a release PR or pushing a `v*` tag:

- **Windows (PowerShell):**
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts/local-security-scan.ps1
  ```
- **macOS / Linux (Bash):**
  ```bash
  ./scripts/local-security-scan.sh
  ```
