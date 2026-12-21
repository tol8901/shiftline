# Security Policy

## Supported Versions

Security fixes are released for the latest minor version of Shiftline:

| Version | Supported |
| --- | --- |
| `0.5.x` | Yes |
| `< 0.5.0` | No |

## Security Architecture

Shiftline is designed as a **100% local-only, zero-network desktop application**:

- **Zero outbound network traffic:** No telemetry, analytics, crash reporting, remote fonts/CDNs, cloud SDKs, PSA integrations, or automatic update checks.
- **Strict Tauri 2 WebView perimeter:** Enforces a strict Content Security Policy (`connect-src 'none'`, `object-src 'none'`, `frame-src 'none'`, `base-uri 'none'`, `form-action 'none'`), least-privilege capabilities (`core:default`), and a native Rust navigation guard restricting navigation strictly to local Tauri origins.
- **Hardened local storage & backups:** All state (`data.json`) and optional backups use symlink-safe atomic writes (`create_new` temporary file + atomic rename) and owner-only (`0600`) file permissions on macOS and Linux. Optional encrypted backups (`.slbak`) use pure-Rust `Argon2id` + `XChaCha20-Poly1305` with zero hardcoded keys and no plaintext customer or ticket metadata in headers or filenames.

For a full technical review, see [docs/IT-SECURITY-SHEET.md](docs/IT-SECURITY-SHEET.md), [docs/SECURITY-STANDARDS.md](docs/SECURITY-STANDARDS.md), and [PRIVACY.md](PRIVACY.md).

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub Issues, Discussions, or Pull Requests.**

Instead, report vulnerabilities privately through GitHub Security Advisories:

- **Private report link:** https://github.com/tol8901/shiftline/security/advisories/new

Please include as much of the following as possible to help reproduce and assess the issue quickly:

1. Affected Shiftline version and operating system (Windows 11, macOS, Ubuntu/Debian, or RHEL/Fedora).
2. Clear description of the vulnerability and potential security impact.
3. Step-by-step reproduction instructions or a minimal proof of concept.
4. Any suggested remediation or mitigation, if known.

### Response Process

- **Acknowledgment:** Within 3 business days of receiving a private report.
- **Triage & Fix:** Confirmed vulnerabilities are prioritized for remediation on a private branch, verified through our automated security gates (SonarQube Cloud SAST, Rust Clippy `-D warnings`, and RustSec `cargo audit`), and released as a patched version.
- **Disclosure:** Coordinated disclosure after a fix is published.

## Verifying Official Releases

Before installing a release artifact, verify both its GitHub build provenance attestation and signed checksums as documented in [README.md#verification](README.md#verification).
