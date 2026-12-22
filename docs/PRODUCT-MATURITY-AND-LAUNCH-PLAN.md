# Shiftline — Product Maturity Assessment & Launch Plan

> **Last Updated:** 2026-12-22  
> **Repository Baseline:** `main` (`dcc9b43`) · Latest Published Release: [`v0.5.1`](https://github.com/tol8901/shiftline/releases/tag/v0.5.1)  
> **Goal:** Turn Shiftline from a well-engineered open-source desktop application into a real, running free software product with active users — building the repeatable product, distribution, trust, and user-feedback skills needed for future (including paid) software products.

---

## 1. Executive Summary

All **Wave 1** engineering, security, storefront, visual documentation, governance, and `v0.5.1` release infrastructure items are now **100% complete and verified live**:

- **Engineering, Security & Storefront (~95% ready — Launch-Ready):** `v0.5.1` is published across Windows 11, macOS Universal, Ubuntu/Debian `.deb`, and RHEL/Fedora `.rpm` with verified GitHub Artifact Attestations (`gh attestation verify`) and `SHA256SUMS`. `main` has `0` SonarCloud issues (all **A** ratings), `0` Clippy warnings, `0` RustSec CVEs, strict `main` branch protection + [CODEOWNERS](../.github/CODEOWNERS) + fail-closed external fork PR gating, animated GIF screencasts, [USAGE-EXAMPLES.md](USAGE-EXAMPLES.md), and the zero-network **Check for updates ↗** button ready on `main` for `v0.5.2`.
- **Product in the Wild (~72% ready — Ready for Soft Launch Today):** The remaining ~28% cannot be achieved by writing more code — it requires **external code signing (SignPath Foundation)**, **package manager submission (Winget/Scoop)**, and **putting Shiftline in front of real MSP engineers** to start the user-feedback loop.

---

## 2. Detailed Maturity Scorecard (Before → Now)

| Dimension | Initial (`v0.5.0`) | Current (`v0.5.1` + `main`) | Verified Current State | Remaining Gaps |
|---|---|---|---|---|
| **1. Core Product & UX Scope** | 8.5 / 10 | **9.0 / 10** | Crisp shift-based ticket tracker with paste reconciliation, customer grouping, statuses (`1`–`4`), shift-scoped check (`Space`), follow-ups, handover (`H`), opt-in encrypted `.slbak` / `.json` local backups, Light-theme contrast fix ([app.css](../src/styles/app.css)), and zero-network manual **Check for updates ↗** button ready on `main` for `v0.5.2`. | Real-world validation against external MSP PSA paste edge cases (Autotask, ConnectWise, HaloPSA, ServiceNow, Zendesk, Freshdesk). |
| **2. Engineering, Security & Governance** | 9.0 / 10 | **9.8 / 10** | `0` SonarCloud issues (Quality Gate `OK`, all **A** ratings); `0` Clippy `-D warnings`; `0` RustSec CVEs; `33` Rust + `14` frontend unit/scale + `13` E2E tests green across Windows/Linux/macOS; symlink-safe atomic I/O; strict CSP & navigation guard; pre-release gated `release.yml`; active `main` Ruleset (`30152736`) + [CODEOWNERS](../.github/CODEOWNERS) + fail-closed fork PR SonarQube gate; Secret Scanning, Push Protection, Private Vulnerability Reporting, and Dependabot active. | Optionally copy `SONAR_TOKEN` to GitHub **Dependabot Secrets** so automated Dependabot PRs pass `SonarQube Quality Gate` without manual consolidation. |
| **3. Storefront & Visual Presentation** | 4.0 / 10 | **9.0 / 10** | Adaptive Dark/Light hero screenshot + 5-step looping Quick Tour GIF + top nav bar in [README.md](../README.md); dedicated [USAGE-EXAMPLES.md](USAGE-EXAMPLES.md) with 3 animated GIFs, 4 modal screenshots & shortcut table; 10 GitHub topics; `LICENSE` updated to `tol8901`; [CONTRIBUTING.md](../CONTRIBUTING.md); 4 structured `.github/ISSUE_TEMPLATE/` forms (including anonymized PSA Paste Format). | Initialize GitHub **Wiki** tab with one browser click (`Save Page` on `/wiki/_new`), then push pre-built `Home.md`, `Usage-Examples.md`, and `_Sidebar.md`. |
| **4. Trust & OS Installability** | 5.0 / 10 | **6.5 / 10** | `v0.5.1` live for all 4 OS targets with verified **`gh attestation verify`** provenance + `SHA256SUMS`; `winget validate`-verified Winget manifests & Scoop JSON committed under [docs/packaging/](packaging/README.md); [IT-SECURITY-SHEET.md](IT-SECURITY-SHEET.md) & [PRIVACY.md](../PRIVACY.md) up to date. | **Unsigned binaries** still prompt Windows SmartScreen / macOS Gatekeeper until **SignPath Foundation** approves open-source Windows code signing. Winget & Scoop manifests not yet submitted upstream. Optional GPG signing secrets (`GPG_PRIVATE_KEY`) not yet configured. |
| **5. Feedback & Real-World Running** | 2.5 / 10 | **4.5 / 10** | GitHub Discussions live; issue templates live; ready-to-use outreach & soft-launch drafts in [LAUNCH-OUTREACH-TEMPLATES.md](LAUNCH-OUTREACH-TEMPLATES.md). | `0` external users/stars yet — soft launch & beta outreach have not started yet. |

---

## 3. Why This Free Product Is the Ideal Training Ground for Paid Products

Running Shiftline as a real free open-source product builds the five core muscles required for commercial software — with **\$0/month infrastructure cost** and **zero financial risk**:

1. **ICP Focus & Distribution:** Shiftline targets a concrete audience (*MSP & IT operations engineers working shifts*). Reaching 20 real MSP engineers organically trains the exact same skill needed to acquire your first 20 paying B2B customers.
2. **First-60-Second Activation:** Watching strangers install, open, paste their first real PSA lines, and either "get it" or bounce teaches onboarding design better than any book.
3. **Enterprise Trust & Compliance as a Moat:** Code signing (SignPath Foundation), [IT-SECURITY-SHEET.md](IT-SECURITY-SHEET.md), [PRIVACY.md](../PRIVACY.md), build provenance attestations, and clean SAST ratings are *rare* in indie software and directly translate to selling B2B/enterprise tools later.
4. **Zero-Telemetry Product Discovery:** Without analytics, you learn to run real user conversations, read issue patterns, and separate polite compliments from actual retention signals.
5. **Spotting Commercial Demand:** Real paid product ideas emerge from observing repeated user pull — e.g., corporate MSI/Intune deployment bundles, team handover workflows, priority support, or adjacent paid MSP utilities.

---

## 4. Phased Action Plan & Live Status

### Phase A — Storefront, Visuals, Governance & Feedback Infrastructure *(Completed — PRs #17, #20, #22–#24)*

- [x] Update copyright holder in [LICENSE](../LICENSE#L3) to `Copyright (c) 2026 tol8901`.
- [x] Fix Light-theme form-control contrast on Dark-mode OSes ([app.css](../src/styles/app.css)).
- [x] Capture Light & Dark hero screenshots (`docs/assets/shiftline-dark.png`, `shiftline-light.png`), 3 looping animated GIF screencasts (`shiftline-quick-tour.gif`, `usage-paste-and-reconcile.gif`, `usage-backup-and-restore.gif`), and 4 focused modal screenshots.
- [x] Embed hero screenshots, Quick Tour GIF, and top navigation bar in [README.md](../README.md), and publish [USAGE-EXAMPLES.md](USAGE-EXAMPLES.md).
- [x] Configure all 10 GitHub Topics, enable **GitHub Discussions** and **GitHub Wiki**, add `.github/ISSUE_TEMPLATE/` forms (`bug_report.yml`, `feature_request.yml`, `psa_paste_format.yml`, `config.yml`), and add [CONTRIBUTING.md](../CONTRIBUTING.md).
- [x] Add [SIGNPATH-APPLICATION-NOTES.md](SIGNPATH-APPLICATION-NOTES.md) and [LAUNCH-OUTREACH-TEMPLATES.md](LAUNCH-OUTREACH-TEMPLATES.md).
- [x] Harden `main` governance: active Ruleset `30152736` (no direct pushes, required PR + `@tol8901` [CODEOWNERS](../.github/CODEOWNERS) approval + SonarQube & RustSec gates) + fail-closed fork PR SonarQube check in [security-and-sonar.yml](../.github/workflows/security-and-sonar.yml).
- [ ] **Remaining 30-second manual step:** Click **Save Page** once at `https://github.com/tol8901/shiftline/wiki/_new` to initialize `shiftline.wiki.git`, then push `Home.md`, `Usage-Examples.md`, and `_Sidebar.md`.

---

### Phase B — Ship `v0.5.1` (Hardened Open-Source Release) *(Completed — PRs #18, #19 & Tag `v0.5.1`)*

- [x] Bump version `0.5.0` → `0.5.1` across `Cargo.toml`, `Cargo.lock`, `tauri.conf.json`, `src/index.html`, `README.md`, and issue templates.
- [x] Run `scripts/local-security-scan.ps1`, merge PR #18, tag & push `v0.5.1`.
- [x] Verify `.github/workflows/release.yml` passes both pre-release gates (`sonarqube-gate` + `rust-security-audit`) and builds all 4 OS targets (`Windows`, `macOS Universal`, `Linux .deb` + Xvfb smoke test, `Linux .rpm`).
- [x] Verify downloaded Windows artifacts against `SHA256SUMS` and `gh attestation verify --repo tol8901/shiftline`.
- [x] Publish user-friendly release notes on [`v0.5.1`](https://github.com/tol8901/shiftline/releases/tag/v0.5.1).
- [x] Generate & validate (`winget validate`) Winget and Scoop manifests under [docs/packaging/](packaging/README.md).
- [ ] *(Optional later)* Generate an offline GPG release-signing keypair and add `GPG_PRIVATE_KEY` + `GPG_PASSPHRASE` in GitHub Actions Secrets so future releases also attach `SHA256SUMS.asc`.

---

### Phase C — Remove OS Trust & Package-Manager Friction *(Next Up — Wave 2)*
**Objective:** Eliminate Windows SmartScreen warnings and make installing/updating Shiftline effortless while keeping Shiftline 100% zero-network.

- [x] Add zero-network manual **Check for updates ↗** button in Settings (`open_releases_page` IPC using hardcoded GitHub Releases URL — merged on `main` via PR #21, ready to ship in `v0.5.2`).
- [ ] **Apply to SignPath Foundation (Free Open-Source Windows Code Signing):**
  - [ ] Submit application at https://signpath.org/ using the ready-to-paste answers in [SIGNPATH-APPLICATION-NOTES.md](SIGNPATH-APPLICATION-NOTES.md).
  - [ ] Once approved (~1–2 weeks review), integrate the SignPath signing action into `.github/workflows/release.yml` for `shiftline.exe` and `Shiftline_*_x64-setup.exe`.
- [ ] **Submit Package Manager Manifests (Best right after signed `v0.5.2`):**
  - [ ] Submit [docs/packaging/winget/](packaging/README.md) (updated to signed `v0.5.2` hashes) to `microsoft/winget-pkgs` so Windows users can run `winget install tol8901.Shiftline` and `winget upgrade tol8901.Shiftline`.
  - [ ] Publish [docs/packaging/scoop/shiftline.json](packaging/scoop/shiftline.json) to a Scoop bucket for portable binary users.
  - [ ] Evaluate **Homebrew Cask** / Apple Developer ID (\$99/yr) later only if macOS user demand justifies it.
- [ ] *(Optional)* Copy `SONAR_TOKEN` into GitHub **Settings → Secrets and variables → Dependabot** so automated Dependabot PRs pass `SonarQube Quality Gate` automatically.

**Exit criteria:** Windows 11 users install Shiftline with zero SmartScreen prompts and upgrade cleanly via `winget` or the in-app **Check for updates ↗** button.

---

### Phase D — Soft Launch & First 10–20 Real MSP Users *(Highest Learning ROI — Wave 2/3)*
**Objective:** Get real MSP engineers using Shiftline during live shifts and collect unfiltered feedback before adding more features.

- [ ] **Recruit 3–5 Friendly Beta Testers First (Direct Outreach):**
  - [ ] Send **Template 1** from [LAUNCH-OUTREACH-TEMPLATES.md](LAUNCH-OUTREACH-TEMPLATES.md) to 3–5 MSP/IT peers for an **unguided 1-week trial**.
  - [ ] Send the 4 Day-5 follow-up questions (*install friction, PSA paste quirks, shift workflow slowdown, whether they'll keep using it next week*).
- [ ] **Public Soft Launch (1–2 High-Signal Communities):**
  - [ ] Post **Template 2** (with `docs/assets/shiftline-quick-tour.gif` attached!) to `r/msp` or MSP peer communities (respecting community rules).
  - [ ] Follow up with **Template 3** on LinkedIn / `r/sysadmin` / *Show HN* once initial feedback is incorporated (or right after SignPath signing lands).
  - [ ] Respond within 24 hours to every comment, Discussion thread, and anonymized PSA Paste Format issue.
- [ ] **Track Real Feedback:**
  - [ ] Group incoming reports into *Install/Trust*, *Paste Parsing*, *Daily Workflow Friction*, and *Feature Requests*.
  - [ ] Prioritize anything requested by **2+ independent users** over speculative solo ideas.

**Exit criteria:** At least 10 external users have tried Shiftline, and your `v0.5.2` backlog is driven by real user evidence.

---

### Phase E — Ship `v0.5.2` → `v0.6.0` & 90-Day Product Retrospective *(Wave 3)*
**Objective:** Operate a crisp feedback-driven release cycle and evaluate commercial/future-product signals.

- [ ] **Hold `v0.5.2` until SignPath approval OR first 2–3 real user-reported fixes arrive**, then ship `v0.5.2` bundling:
  - The zero-network **Check for updates ↗** button (already merged on `main`)
  - SignPath Foundation Windows Authenticode signing (once approved)
  - Top user-reported PSA paste parser & UX fixes
  - Updated Winget/Scoop submission with signed `v0.5.2` hashes
- [ ] **Write human-centered release notes** crediting reporters (e.g., *"Thanks @handle for reporting ConnectWise paste edge case"*).
- [ ] **Run a 90-Day Product Retrospective:**
  - Review GitHub Release downloads, Discussions/Issues themes, and repeat-user retention.
  - Note any enterprise/team pull (MSI/Intune silent deployment, team handover templates, commercial support, or adjacent paid MSP tools) to guide your next product decision.

---

## 5. Zero-Telemetry Product Metrics (How to Measure Success)

Because Shiftline makes zero network calls by design, track product health strictly through public, privacy-respecting signals:

| Metric | Where to Check | 30-Day Target | 90-Day Target |
|---|---|---|---|
| **Release Downloads** (`.exe`, `.dmg`, `.deb`, `.rpm`) | `gh api repos/tol8901/shiftline/releases` | 30+ downloads | 200+ downloads |
| **External Feedback Items** (Issues / Discussions / Comments) | GitHub Issues & Discussions | 5+ real user threads | 20+ threads |
| **Retention Signal** (Users returning on `v0.5.2+` or requesting tweaks) | Repeat commenters / testers | 3+ repeat users | 10+ repeat users |
| **GitHub Stars / Watchers** | Repo header | 15+ stars | 50+ stars |
| **Security & Reliability Health** | SonarCloud + GitHub Actions | `0` open issues, `0` CVEs, `100%` green releases | Maintained |

---

## 6. Execution Split — Current Status Summary

- **Wave 1 (Autonomous Engineering, Storefront, `v0.5.1` Release, GIFs, Governance):** **100% Complete.**
- **Wave 2 (Your Immediate Manual Steps — Exact Order):**
  1. **Initialize GitHub Wiki (30s):** Open `https://github.com/tol8901/shiftline/wiki/_new` → click **Save Page** once → let Antigravity push `Home.md`, `Usage-Examples.md`, and `_Sidebar.md`.
  2. **Apply to SignPath Foundation (5m):** Submit at `https://signpath.org/` using [SIGNPATH-APPLICATION-NOTES.md](SIGNPATH-APPLICATION-NOTES.md).
  3. **Recruit 3–5 MSP Beta Testers (10m):** Send Template 1 from [LAUNCH-OUTREACH-TEMPLATES.md](LAUNCH-OUTREACH-TEMPLATES.md).
  4. **Public Soft Launch:** Share Template 2/3 with `docs/assets/shiftline-quick-tour.gif`.
- **Wave 3 (Post-Launch Iteration):**
  - Antigravity wires SignPath signing into `release.yml`, implements user-reported PSA paste/UX fixes, ships signed `v0.5.2`, and prepares the final Winget/Scoop upstream PRs.

---

## 7. Common First-Product Pitfalls to Avoid

1. **Building more features before 10 strangers use `v0.5.1`:** Stop coding infrastructure until real users tell you what hurts.
2. **Underestimating Windows SmartScreen:** Prioritize the SignPath Foundation submission early so corporate MSP trials aren't blocked at install.
3. **Compromising the zero-network promise:** Keep Shiftline 100% offline — even the new in-app update button strictly hands off to the user's external browser with zero network code inside Shiftline.
4. **Treating `git log` as release notes:** Always translate releases into user outcomes (*what got faster, safer, or easier during a shift*).
