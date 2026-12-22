# Shiftline Project Engineering & Git Guidelines

## Git Branching & Pull Request Policy (Permanent)

1. **Single feature branch per feature:** Never commit feature work directly to `main`. Create one dedicated feature branch from an up-to-date `main` (e.g., `feat/<short-name>`, `fix/<short-name>`) containing all phases of the feature as clean, atomic commits.
2. **Pull Request required:** Push the feature branch and open a single Pull Request targeting `main`.
3. **Cross-platform CI & Security Quality Gates:** All required GitHub Actions checks (Windows, Linux, macOS via `ci.yml`, plus the mandatory `SonarQube Quality Gate` and `Rust Security Audit, Clippy & Tests` via `security-and-sonar.yml`) must pass on the PR before merging, and `release.yml` enforces both the pre-release `SonarQube Quality Gate` and `Rust Security Audit & Clippy` before building or publishing release artifacts.
4. **Merge & post-merge testing:** Never push directly to `main` (blocked by GitHub Ruleset). For PRs created as part of a user-requested task, once all required CI and security quality gates pass, the agent is allowed to merge the PR into `main` on the maintainer's behalf (using `gh pr merge --admin` where required by GitHub's no-self-approval rule) unless the user explicitly asks to review the PR before merging. After merging into `main`, sync local `main`, delete the merged feature branch, and run post-merge verification (CI on `main` and local/release tests as applicable).
5. **External contributor PR security review protocol (strict fail-closed):**
   - **Scan & audit first:** Before approving or moving any external PR forward, inspect the full diff for security and architectural violations (zero-network invariant, strict CSP, `core:default` capabilities, `build.rs`/workflow tampering, hardcoded secrets, real client data, or `// NOSONAR` / `#[allow(...)]` suppressions).
   - **Fork PR SonarQube handling:** On fork PRs, GitHub withholds `SONAR_TOKEN` and `SonarQube Quality Gate` intentionally fails closed. Never expose secrets to untrusted fork code; only after manually auditing the diff for safety, run a trusted SonarQube scan (e.g., via local `sonar` CLI or a reviewed branch in `tol8901/shiftline`).
   - **Feedback & strict block until 100% green:** If SonarQube (Quality Gate, Security Rating A, 0 bugs/vulnerabilities), `Rust Security Audit, Clippy & Tests` (`clippy -D warnings`, `cargo test`, `cargo audit`), cross-platform CI (`Windows`, `Linux`, `macOS`), or security review find **any** issue, post concrete actionable feedback on the PR (`gh pr review --request-changes`) and **do NOT approve or allow merging** until every security and quality check is green and verified. External PRs always require maintainer review/approval (or explicit instruction to approve on the maintainer's behalf after all checks pass).

## Core Architectural Invariants

- **Strictly local-only / zero network:** Never introduce outbound network calls, telemetry, remote fonts/CDNs, cloud SDKs, or auto-updaters. Keep Tauri webview permissions scoped to `core:default`.
- **Cross-platform support:** Every feature must compile and behave cleanly on Windows 11 (`x64`), macOS (`universal-apple-darwin`), Linux Ubuntu/Debian (`.deb`), and Linux RHEL/Fedora (`.rpm`).
- **Preserve crash-recovery safety:** Keep local shift-start recovery snapshots inside the local app data folder intact, and keep optional Backup & Restore features opt-in by default.
- **Permanent Security & Quality Standards:** Follow all mandatory rules in [docs/SECURITY-STANDARDS.md](docs/SECURITY-STANDARDS.md) (strict CSP, symlink-safe atomic I/O, zero Clippy `-D warnings`, clean `cargo audit`, SonarQube Quality Gate = Passed / Security Rating = A, and zero `// NOSONAR` or `#[allow(...)]` suppressions).
