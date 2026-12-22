# Contributing to Shiftline

Thank you for helping make **Shiftline** better! Before opening a pull request or issue, please review the architectural rules and security standards below.

## Mandatory Reading & Compliance

All contributors and AI coding agents must follow:

- [docs/SECURITY-STANDARDS.md](docs/SECURITY-STANDARDS.md) — Permanent security, SAST, Tauri perimeter, and safe file I/O guardrails
- [PRIVACY.md](PRIVACY.md) — Zero-network, zero-telemetry privacy guarantee
- [SECURITY.md](SECURITY.md) — Vulnerability reporting policy (private GitHub Security Advisories only)
- [AGENTS.md](AGENTS.md) — Git branching, PR policy, and core architectural invariants

## Core Architecture & Non-Negotiable Invariants

Shiftline is a **100% local-only, zero-network desktop application** built with:

- **Frontend (`src/`):** Zero-bundler, vanilla HTML/CSS/ES modules (`src/index.html`, `src/main.js`, `src/domain/logic.js`, `src/parser/pasteParser.js`, `src/platform/bridge.js`, `src/styles/app.css`).
- **Backend (`src-tauri/`):** Tauri 2 + Rust handling local atomic storage, symlink-safe backups, optional `.slbak` encryption (`Argon2id` + `XChaCha20-Poly1305`), OS keyring caching, and WebView perimeter enforcement.

Every contribution must preserve these invariants:

1. **Zero outbound network traffic:** Never introduce HTTP clients, telemetry, analytics, crash reporting, remote fonts/CDNs, cloud SDKs, PSA APIs, or auto-updaters. Keep WebView capabilities scoped to `core:default` and preserve the strict CSP (`connect-src 'none'`).
2. **Cross-platform compatibility:** Changes must build and pass tests on Windows 11 (`x64`), macOS (`universal-apple-darwin`), Linux Ubuntu/Debian (`.deb`), and Linux RHEL/Fedora (`.rpm`).
3. **Data & recovery safety:** Keep crash-recovery snapshots intact, keep optional Backup & Restore features opt-in (`Off`) by default, and preserve `data.json` (`Schema v1`) and `.slbak`/`.json` backward compatibility.

## Git Branching & Pull Request Policy

1. **Never commit directly to `main`.** Branch off an up-to-date `main` using a descriptive branch name (e.g., `feat/<short-name>`, `fix/<short-name>`, `docs/<short-name>`).
2. **Keep commits clean and atomic**, and open **one Pull Request** targeting `main`.
3. **All required CI & security checks must pass before merge:**
   - `SonarQube Quality Gate` (Security Rating = `A`, zero open bugs/vulnerabilities)
   - `Rust Security Audit, Clippy & Tests` (`cargo clippy -- -D warnings`, `cargo test`, `cargo audit`)
   - Cross-platform CI (`test-windows`, `test-macos`, `test-linux` via `.github/workflows/ci.yml`)
   - **External / Fork PR note:** For security, GitHub withholds `SONAR_TOKEN` on fork PRs so `SonarQube Quality Gate` fails closed until a maintainer reviews the diff and triggers a trusted SonarQube scan. Any SonarQube, Clippy, RustSec, or CI findings will receive review feedback and block merge until all checks are green.

## Strict Bans

- **No suppressions or fake fixes:** Never use `// NOSONAR`, `#[allow(...)]`, or weakened lint rules to silence warnings or security findings.
- **No secrets or credentials:** Never commit tokens, private keys, passwords, or connection strings.
- **No real customer or ticket data:** Never include real company names, end-user PII, hostnames, IP addresses, or production ticket subjects in tests, docs, screenshots, or GitHub issues.

## Local Build, Test & Security Verification

Run these commands locally before opening a PR:

### Rust Lint & Tests (All Platforms)

```bash
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --locked -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --locked
```

### Frontend Unit, Scale & E2E Tests (Windows with Microsoft Edge)

```powershell
powershell -ExecutionPolicy Bypass -File tests/run-frontend-tests.ps1
```

### Full Local Pre-PR Security & Quality Scan

- **Windows (PowerShell):**

  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts/local-security-scan.ps1
  ```

- **macOS / Linux (Bash):**

  ```bash
  ./scripts/local-security-scan.sh
  ```

## Contributing PSA Paste Parser Cases Safely

If you want to report a paste-parsing edge case or add parser tests in `src/parser/pasteParser.js` and `tests/frontend-tests.mjs`:

1. Read [docs/PASTE-PARSING.md](docs/PASTE-PARSING.md) to review the 3-stage parsing precedence (custom regexes -> tab-separated grid -> plain whitespace line).
2. **Anonymize every line first:** replace all real customer names, end-user names, emails, hostnames, IPs, and ticket subjects with synthetic placeholders (such as `Contoso`, `Fabrikam`, `T20261217.0042`, `Printer offline in Warsaw office`) while preserving exact tabs, delimiters, and whitespace.
3. Submit edge cases via the **[PSA paste format](.github/ISSUE_TEMPLATE/psa_paste_format.yml)** issue template, or add synthetic unit test cases to `tests/frontend-tests.mjs` in a PR.

## Questions & Security Reports

- **General questions, workflow ideas & discussion:** Use [GitHub Discussions](https://github.com/tol8901/shiftline/discussions).
- **Security vulnerabilities:** Report privately via [GitHub Security Advisories](https://github.com/tol8901/shiftline/security/advisories/new) per [SECURITY.md](SECURITY.md) — never disclose security issues publicly.
