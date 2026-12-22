# SignPath Foundation Application Notes (Open-Source Windows Code Signing)

Reference notes, submission history, and re-application criteria for the [SignPath Foundation](https://signpath.org/) free open-source Windows code-signing program.

---

## Submission History & Status

- **2026-12-22 — Initial Application Submitted & Deferred (Visibility Threshold):**
  - SignPath Foundation reviewed the submission and noted that the deferral was **not** a judgment on Shiftline's code or security quality, purely that the Foundation program requires established **public visibility and community adoption signals** before issuing a Foundation certificate:
    - Community adoption (GitHub stars, forks, contributors)
    - External articles or independent references/discussions (Reddit, Stack Overflow, YouTube, etc.)
    - Evidence of sustained public activity and engagement
  - SignPath explicitly encouraged reapplying once Shiftline gains broader public recognition.
- **Interim Windows Signing Strategy ($0):**
  - Publish Shiftline on the **Microsoft Store (MSIX)** (see [docs/packaging/msix/README.md](packaging/msix/README.md)) so Windows 10/11 users immediately get Microsoft-signed installs with zero SmartScreen warnings while building real-world user traction.
  - Once public visibility milestones below are reached, reapply to SignPath Foundation to sign standalone GitHub Releases `.exe` / NSIS installers as well (or evaluate **Certum Open Source Code Signing ~€49/yr** if standalone `.exe` signing is needed earlier).

---

## Project & Organization Profile

- **Project Name:** Shiftline
- **Website URL:** `https://tol8901.github.io/shiftline/`
- **Repository URL:** `https://github.com/tol8901/shiftline`
- **Wiki URL:** `https://github.com/tol8901/shiftline/wiki`
- **Maintainer GitHub Handle:** `tol8901`
- **License:** MIT License (`Copyright (c) 2026 tol8901` — see [`LICENSE`](../LICENSE))
- **Privacy Policy URL:** `https://github.com/tol8901/shiftline/blob/main/PRIVACY.md`
- **Security Policy URL:** `https://github.com/tol8901/shiftline/blob/main/SECURITY.md`
- **IT & Security Fact Sheet:** `https://github.com/tol8901/shiftline/blob/main/docs/IT-SECURITY-SHEET.md`

---

## Tagline (Ready to Paste)

> A local-only, open-source desktop shift notepad for MSP and IT operations engineers to track open tickets across shifts with zero network traffic.

---

## Project Purpose & Description (Ready to Paste)

> Shiftline is a free, open-source, strictly local-only desktop shift notepad built for Managed Service Provider (MSP) and IT operations engineers. It lets engineers paste plain-text ticket lists from any ticketing system, organize work by customer, track which tickets have been checked during the current shift without midnight resets, record next actions and follow-up reminders, and generate clean shift handover summaries. All data stays strictly on the user's local filesystem with zero PSA integrations, zero telemetry, and zero outbound network requests.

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

## Re-Application Readiness Checklist

- [x] `v0.5.1` published on GitHub Releases with `SHA256SUMS` and verified GitHub Artifact Attestations.
- [x] `LICENSE`, `PRIVACY.md`, `SECURITY.md`, `CONTRIBUTING.md`, GitHub Wiki, and landing website (`https://tol8901.github.io/shiftline/`) are live.
- [x] GitHub Discussions, Topics, branch protection Ruleset, and SonarCloud Quality Gate are active.
- [ ] Microsoft Store listing live with public installs/reviews.
- [ ] External community visibility established (e.g., 50+ GitHub stars, public `r/msp` / LinkedIn / community discussion threads, external feedback issues/PRs, and multiple sustained releases).
- [ ] Reapply at `https://signpath.org/` with updated reputation links (Store listing, Reddit/community threads, GitHub Insights, download counts).
- [ ] After approval, integrate the SignPath GitHub Action into `.github/workflows/release.yml` via PR to sign standalone Windows `.exe` releases automatically.
