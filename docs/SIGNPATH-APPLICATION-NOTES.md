# SignPath Foundation Application Notes (Open-Source Windows Code Signing)

Ready-to-paste reference answers for applying to the [SignPath Foundation](https://signpath.org/) free open-source Windows code-signing program once `v0.5.1` is published.

---

## Project & Organization Profile

- **Project Name:** Shiftline
- **Project / Repository URL:** `https://github.com/tol8901/shiftline`
- **Maintainer GitHub Handle:** `tol8901`
- **License:** MIT License (`Copyright (c) 2026 tol8901` — see [`LICENSE`](../LICENSE))
- **Privacy Policy URL:** `https://github.com/tol8901/shiftline/blob/main/PRIVACY.md`
- **Security Policy URL:** `https://github.com/tol8901/shiftline/blob/main/SECURITY.md`
- **IT & Security Fact Sheet:** `https://github.com/tol8901/shiftline/blob/main/docs/IT-SECURITY-SHEET.md`

---

## Project Purpose & Description (Ready to Paste)

> Shiftline is a free, open-source, 100% local-only desktop shift notepad for Managed Service Provider (MSP) and IT operations engineers. Built with Tauri 2 (Rust backend + Microsoft Edge WebView2 UI), it lets engineers paste plain-text ticket lines from any ticketing system, group them by customer, track shift-scoped "checked" status and next actions, and store everything strictly on the local filesystem (`%LOCALAPPDATA%\Shiftline\`) with zero PSA API integrations, zero telemetry, and zero outbound network requests.

---

## Privacy & User-Data Handling (Ready to Paste)

> Shiftline operates strictly offline on the user's local machine and makes zero outbound network connections (`connect-src 'none'` CSP, native Rust navigation guard, least-privilege `core:default` Tauri capability, and zero analytics, crash reporting, or auto-updater code). Optional local backups (`.slbak`) use authenticated pure-Rust encryption (`Argon2id` + `XChaCha20-Poly1305`) and remain disabled (`Off`) by default. Full details are published in [`PRIVACY.md`](../PRIVACY.md) and [`docs/IT-SECURITY-SHEET.md`](IT-SECURITY-SHEET.md).

---

## Build Reproducibility, Provenance & Quality Controls (Ready to Paste)

- **Automated GitHub Actions Release Workflow:** `.github/workflows/release.yml`
  - **Pre-release Blocking Gates:** Every release build is gated on:
    1. `sonarqube-gate` — SonarQube Cloud SAST scan (`https://sonarcloud.io/summary/new_code?id=tol8901_shiftline`) enforcing `Quality Gate = Passed` and `Security Rating = A` (`0` open vulnerabilities/bugs).
    2. `rust-security-audit` — `cargo clippy --all-targets --locked -- -D warnings`, full Rust test suite (`--locked`), and RustSec vulnerability auditing (`cargo audit`).
  - **Build Provenance & Checksums:** `publish-release` generates GitHub Artifact Attestations (`actions/attest-build-provenance`, SLSA build provenance verifiable via `gh attestation verify`) and `SHA256SUMS` checksums for all release assets.
- **Target Windows Artifacts to Sign:**
  - `Shiftline_<version>_x64-setup.exe` (per-user Windows 11 x64 NSIS installer, zero admin rights required)
  - `shiftline.exe` (standalone portable Windows x64 executable)
- **Team & Contributor Policy:** See [`CONTRIBUTING.md`](../CONTRIBUTING.md) and [`docs/SECURITY-STANDARDS.md`](SECURITY-STANDARDS.md) (strict ban on `// NOSONAR`, `#[allow(...)]`, and secrets in Git).

---

## Pre-Submission Checklist

- [ ] `v0.5.1` tag is published on GitHub Releases with `SHA256SUMS` and GitHub Artifact Attestations.
- [ ] `LICENSE`, `PRIVACY.md`, `SECURITY.md`, `CONTRIBUTING.md`, and `README.md` (with screenshots) are live on `main`.
- [ ] GitHub Discussions and Topics are enabled on `tol8901/shiftline`.
- [ ] Submit application at `https://signpath.org/` using `tol8901` GitHub authentication.
- [ ] After approval, integrate the SignPath GitHub Action into `.github/workflows/release.yml` via PR and cut signed `v0.5.2`.
