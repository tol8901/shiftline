# Shiftline — Product Maturity Assessment & Launch Plan

> **Snapshot Date:** 2026-12-22  
> **Repository Baseline:** `main` (`c979c4b`) · Latest Published Release: [`v0.5.0`](https://github.com/tol8901/shiftline/releases/tag/v0.5.0)  
> **Goal:** Turn Shiftline from a well-engineered open-source desktop application into a real, running free software product with active users — building the repeatable product, distribution, trust, and user-feedback skills needed for future (including paid) software products.

---

## 1. Executive Summary

Shiftline has crossed the **engineering readiness** threshold, but has not yet crossed the **product launch & adoption** threshold:

- **As software (~88% ready):** Ready for daily real-world use (**Public Beta / Release Candidate**). The problem is sharp, the UX is focused, cross-platform builds are automated across Windows 11, macOS, Ubuntu/Debian, and RHEL/Fedora, and the security/compliance posture is unusually strong for an early-stage desktop app.
- **As a running product (~45–50% ready):** Pre-launch. There are currently `0` external stars/users, `v0.5.0` predates the latest security/attestation/MIT work on `main`, binaries are still unsigned (triggering Windows SmartScreen and macOS Gatekeeper warnings), [README.md](../README.md) has no visual proof (screenshots or GIF), and structured feedback channels (GitHub Discussions, issue templates, package managers) are not yet live.

The biggest opportunity now is **not writing more features** — it is **removing install friction, presenting the value visually in 5 seconds, putting Shiftline in front of 10–20 real MSP engineers, and running tight real-world iteration loops.**

---

## 2. Detailed Maturity Scorecard

| Dimension | Score | Current State (Verified) | Key Gaps Remaining |
|---|---|---|---|
| **1. Core Product & UX Scope** | **8.5 / 10** | Solves a narrow, real workflow (shift-based ticket list across customers, zero PSA integration, keyboard-first paste pipeline, follow-ups, handover summary, opt-in encrypted `.slbak` & unencrypted `.json` local backups). | Needs validation against real-world PSA copy-paste edge cases from external MSP teams (Autotask, ConnectWise, HaloPSA, ServiceNow, Zendesk, Freshdesk). |
| **2. Engineering, QA & Security** | **9.0 / 10** | Tauri 2 + Rust backend + zero-bundler ES modules; `0` SonarCloud issues (Quality Gate `OK`, all **A** ratings); `0` Clippy `-D warnings`; `0` RustSec CVEs; 32 Rust unit/integration tests + 14 frontend unit/scale tests + 13 E2E tests; symlink-safe atomic I/O; strict CSP & navigation guard; automated CI & pre-release security gates; Dependabot active. | Latest public release (`v0.5.0`) predates `PRIVACY.md`, `SECURITY.md`, symlink-hardening, GitHub Artifact Attestations, GPG signing support, and updated Rust crypto crates on `main`. |
| **3. Trust & OS Installability** | **5.0 / 10** | Per-user Windows NSIS installer (zero UAC), portable `.exe`, Universal macOS `.dmg`, `.deb` (with live Xvfb smoke test), `.rpm`, plus [IT-SECURITY-SHEET.md](IT-SECURITY-SHEET.md) and [PRIVACY.md](../PRIVACY.md). | **Unsigned binaries** trigger Windows 11 SmartScreen / enterprise AppLocker warnings and macOS Gatekeeper quarantine prompts — high friction for MSP engineers on corporate endpoints. GPG signing secrets (`GPG_PRIVATE_KEY`) not yet configured. |
| **4. Storefront & Positioning** | **4.0 / 10** | Clear problem statement, live SonarCloud & MIT badges, verification docs, and detailed architecture specs. | **Zero screenshots or demo GIF** in [README.md](../README.md); no GitHub Topics (`repositoryTopics: null`); no homepage/landing page; [LICENSE](../LICENSE) line 3 still shows a real name (`Anatolii Kravchenko`) if you prefer your GitHub handle (`tol8901`). |
| **5. Distribution & Upgrades** | **4.0 / 10** | Automated GitHub Releases for 4 OS targets (`SHA256SUMS` + build attestations ready in `release.yml`). | Manual GitHub downloads only. Not yet published on **Winget**, **Scoop**, or **Homebrew Cask** — important because Shiftline intentionally has no auto-updater. |
| **6. Feedback & Growth Loops** | **2.5 / 10** | GitHub Issues enabled; zero-network privacy is a strong differentiator. | GitHub Discussions disabled; no `.github/ISSUE_TEMPLATE/` forms; no `CONTRIBUTING.md`; no external user cohort or regular release-announcement cadence yet. |

---

## 3. Why This Free Product Is the Ideal Training Ground for Paid Products

Running Shiftline as a real free open-source product directly builds the five core muscles required for commercial software — with **\$0/month infrastructure cost** and **zero financial risk**:

1. **ICP Focus & Distribution:** Shiftline targets a concrete audience (*MSP & IT operations engineers working shifts*). Learning how to reach 20 real MSP engineers organically is the exact same skill needed to acquire your first 20 paying B2B customers.
2. **First-60-Second Activation:** Watching strangers install, open, paste their first real PSA lines, and either "get it" or bounce teaches onboarding design better than any book.
3. **Enterprise Trust & Compliance as a Moat:** Code signing (SignPath Foundation), [IT-SECURITY-SHEET.md](IT-SECURITY-SHEET.md), [PRIVACY.md](../PRIVACY.md), build provenance attestations, and clean SAST ratings are *rare* in indie software and directly translate to selling B2B/enterprise tools later.
4. **Zero-Telemetry Product Discovery:** Without spyware analytics, you learn to run real user conversations, read issue patterns, and separate polite compliments from actual retention signals.
5. **Spotting Commercial Demand:** Real paid product ideas emerge from observing repeated user pull — e.g., corporate MSI/Intune deployment bundles, team handover workflows, priority support, or adjacent paid MSP utilities.

---

## 4. Step-by-Step Action Plan

### Phase A — Storefront, Identity & Feedback Infrastructure
**Objective:** Make a first-time visitor understand Shiftline in 5 seconds and give them a zero-friction way to download or give feedback.  
**Estimated effort:** 1–2 hours.

- [ ] **Decide copyright holder in [LICENSE](../LICENSE#L3):** Keep current line or open a quick PR changing line 3 to `Copyright (c) 2026 tol8901`.
- [ ] **Capture high-clarity visuals (using realistic fictional demo data only — never real client tickets):**
  - [ ] 1 hero screenshot (`docs/assets/shiftline-hero-dark.png` and/or light mode) showing grouped customers, color statuses, checked markers, and next-action pane.
  - [ ] 1 short 10–15 second demo GIF or WebM (`docs/assets/shiftline-workflow.gif`) showing: *copy ticket lines → paste (`Ctrl+V`) → group by customer → mark checked (`Space`) → generate shift handover (`H`)*.
  - [ ] Embed the hero screenshot and workflow GIF near the top of [README.md](../README.md) (right above/below the Download section).
- [ ] **Configure GitHub Repository Discoverability & Community:**
  - [ ] Add GitHub Topics: `msp`, `tauri`, `rust`, `desktop-app`, `local-first`, `privacy`, `productivity`, `windows`, `macos`, `linux`.
  - [ ] Enable **GitHub Discussions** (categories: *Announcements*, *Q&A*, *Ideas*, *Show & Tell*).
  - [ ] Add `.github/ISSUE_TEMPLATE/` YAML forms:
    - `bug_report.yml` (OS, Shiftline version, steps to reproduce, expected vs. actual)
    - `feature_request.yml` (problem solved, shift workflow context)
    - `psa_paste_format.yml` (PSA name + **anonymized** example lines so users can safely request parser improvements without leaking customer data)
  - [ ] Add `CONTRIBUTING.md` linking to [SECURITY-STANDARDS.md](SECURITY-STANDARDS.md), local test commands, and branch/PR expectations.

**Exit criteria:** Someone landing on `https://github.com/tol8901/shiftline` sees what Shiftline looks like, understands why it exists in <10 seconds, and has clear links to download, ask questions, or report PSA paste formats.

---

### Phase B — Ship `v0.5.1` (Hardened Open-Source Release)
**Objective:** Publish a fresh release containing all recent security hardening, MIT license, `PRIVACY.md`, GitHub Artifact Attestations, and updated crypto dependencies so public downloads match `main`.  
**Estimated effort:** 1 hour.

- [ ] **Optional GPG Release Signing Setup:**
  - [ ] Generate a dedicated release-signing GPG keypair (keep private key offline/backed up; publish public key fingerprint in [README.md](../README.md) and `KEYS` or GitHub profile).
  - [ ] Add `GPG_PRIVATE_KEY` and `GPG_PASSPHRASE` under GitHub **Settings → Secrets and variables → Actions** so `release.yml` automatically attaches `SHA256SUMS.asc`.
- [ ] **Version Bump PR (`chore/release-v0.5.1`):**
  - [ ] Bump version `0.5.0` → `0.5.1` in [src-tauri/Cargo.toml](../src-tauri/Cargo.toml), [src-tauri/Cargo.lock](../src-tauri/Cargo.lock), [src-tauri/tauri.conf.json](../src-tauri/tauri.conf.json), and download links in [README.md](../README.md).
  - [ ] Run `powershell -ExecutionPolicy Bypass -File scripts/local-security-scan.ps1` locally and confirm all checks pass.
  - [ ] Merge PR to `main` after all CI + SonarQube + RustSec gates pass.
- [ ] **Tag & Publish `v0.5.1`:**
  - [ ] Tag `v0.5.1` and push tag (`git tag v0.5.1 && git push origin v0.5.1`).
  - [ ] Verify `.github/workflows/release.yml` passes both pre-release gates (`sonarqube-gate` + `rust-security-audit`), builds all 4 OS targets, generates GitHub Artifact Attestations, publishes `SHA256SUMS` (+ `SHA256SUMS.asc`), and creates the GitHub Release.
  - [ ] Edit the GitHub Release notes to be **user-friendly** (highlights, security/privacy improvements, verification commands, and a link to GitHub Discussions for feedback).
  - [ ] Run end-to-end verification on a downloaded Windows binary (`gh attestation verify`, `Get-FileHash`, fresh install + upgrade over existing `%LOCALAPPDATA%\Shiftline\data.json`).

**Exit criteria:** `v0.5.1` is live as `Latest` on GitHub Releases with verified attestations, checksums, and clean install/upgrade behavior.

---

### Phase C — Remove OS Trust & Package-Manager Friction
**Objective:** Eliminate Windows SmartScreen warnings and make installing/updating Shiftline a one-liner for engineers.  
**Estimated effort:** 2–4 hours (plus external review wait time).

- [ ] **Windows Code Signing (SignPath Foundation — Free for Open Source):**
  - [ ] Confirm all SignPath Foundation prerequisites are live on `main` and `v0.5.1`: public repo, OSI MIT license, `PRIVACY.md`, reproducible GitHub Actions build with attestations, clear maintainer identity.
  - [ ] Submit application at https://signpath.org/ (SignPath Foundation).
  - [ ] Once approved, integrate SignPath signing step into `.github/workflows/release.yml` for `shiftline.exe` and `Shiftline_*_x64-setup.exe`.
- [ ] **Package Managers (Zero-Network Friendly Updates):**
  - [ ] Submit Shiftline `v0.5.1` (or signed `v0.5.2`) to **Microsoft Winget** (`microsoft/winget-pkgs`) so Windows 11 users can run `winget install ...` and `winget upgrade ...`.
  - [ ] Optionally add a **Scoop** manifest (great for portable `shiftline.exe` users on Windows).
  - [ ] Evaluate **Homebrew Cask** for macOS (note: unsigned macOS builds require `--no-quarantine` or an Apple Developer ID certificate for seamless Gatekeeper approval).
- [ ] **Optional Dependabot Polish:**
  - [ ] Copy `SONAR_TOKEN` into GitHub **Settings → Secrets and variables → Dependabot** so future automated Dependabot PRs pass `SonarQube Quality Gate` automatically.

**Exit criteria:** Windows 11 users can install Shiftline cleanly with minimal/zero SmartScreen friction and update via `winget`.

---

### Phase D — Soft Launch & First 10–20 Real Users
**Objective:** Get real MSP engineers using Shiftline during live shifts and collect unfiltered feedback.  
**Estimated effort:** Ongoing over 2–4 weeks.

- [ ] **Recruit 3–5 Friendly Beta Testers First (Direct Outreach):**
  - [ ] Ask 3–5 MSP/IT peers to try Shiftline for **one full work week** without walking them through it.
  - [ ] Ask 4 specific questions after Day 5:
    1. *Did anything block or scare you during installation?*
    2. *Which PSA did you paste from, and did any lines parse wrong?*
    3. *What was the first thing that felt confusing or slow during a busy shift?*
    4. *Will you keep using it next week — and if not, why?*
- [ ] **Public Soft Launch (1–2 High-Signal Communities):**
  - [ ] Write a concise, authentic launch post (no hype, lead with the pain point + demo GIF + 100% local-only guarantee + link to [IT-SECURITY-SHEET.md](IT-SECURITY-SHEET.md)):
    - Primary: `r/msp` (or MSP-focused Discord/Slack communities, respecting self-promotion rules).
    - Secondary: `r/sysadmin` / Hacker News (*Show HN*) / LinkedIn IT Ops post once `v0.5.1` + screenshots are live.
  - [ ] Respond quickly (within 24 hours) to every comment, bug report, and PSA paste format request.
- [ ] **Start a Simple Product Feedback Log (`docs/USER-FEEDBACK.md` or GitHub Project Board):**
  - [ ] Group incoming feedback into: *Install/Trust*, *Paste Parsing*, *Daily Workflow Friction*, and *Feature Requests*.
  - [ ] Prioritize anything reported by **2+ independent users** over solo speculative ideas.

**Exit criteria:** At least 10 external users have tried Shiftline, and you have a prioritized backlog driven by real user evidence rather than assumptions.

---

### Phase E — Fast Iteration (`v0.5.2` → `v0.6.0`) & Learning Commercial Signals
**Objective:** Prove you can operate a live product with reliable releases and identify what users value enough to pay for in future work.

- [ ] **Ship `v0.5.2` within 1–2 weeks of soft launch** fixing the top 3 real-world friction points (typically PSA paste rules, keyboard shortcuts, or UI polish).
- [ ] **Write human-centered release notes** crediting reporters (e.g., *"Thanks @handle for reporting ConnectWise tab-paste edge case"* — builds community loyalty).
- [ ] **Run a 90-Day Product Retrospective:**
  - Review what got users to download vs. what made them stay.
  - Note any enterprise/team requests (e.g., Intune/MSI silent deployment, shared shift handover formats, custom branding, or companion tools) — these are direct signals for whether to keep Shiftline purely free/open-source, add optional paid B2B packaging/support, or apply the playbook to a dedicated paid product.

---

## 5. Zero-Telemetry Product Metrics (How to Measure Success)

Because Shiftline makes zero network calls by design, measure product health strictly through public, privacy-respecting signals:

| Metric | Where to Check | 30-Day Target | 90-Day Target |
|---|---|---|---|
| **Release Downloads** (`.exe`, `.dmg`, `.deb`, `.rpm`) | GitHub Releases API (`gh api repos/tol8901/shiftline/releases`) | 30+ downloads | 200+ downloads |
| **External Feedback Items** (Issues / Discussions / Comments) | GitHub Issues & Discussions | 5+ real user threads | 20+ threads |
| **Retention Signal** (Users returning on v0.5.2+ or requesting tweaks) | Repeat commenters / testers | 3+ repeat users | 10+ repeat users |
| **GitHub Stars / Watchers** | Repo header | 15+ stars | 50+ stars |
| **Security & Reliability Health** | SonarCloud + GitHub Actions | `0` open issues, `0` CVEs, `100%` green releases | Maintained |

---

## 6. Common First-Product Pitfalls to Avoid

1. **Building v0.6 features before 10 strangers use v0.5:** Resist adding big features until real users tell you what is missing.
2. **Underestimating Windows SmartScreen:** An unsigned installer silently kills 70–90% of corporate Windows trials. Prioritize SignPath Foundation early.
3. **Shipping without visuals:** Developers and engineers judge desktop tools visually in seconds; always keep screenshots/GIF up to date with the UI.
4. **Compromising the zero-network promise:** Never add "just tiny anonymous telemetry" — Shiftline's strict offline guarantee is its #1 differentiator in IT/MSP environments.
5. **Treating `git log` as release notes:** Always translate commits into user outcomes (*what got faster, safer, or easier during a shift*).

---

## 7. Execution Split — What Antigravity Can Do Now vs. Later

To make this plan immediately actionable, all tasks from Phases A–E are divided into **what I (Antigravity) can execute right now** versus **what requires your manual action, external approval, or real-user feedback later**.

---

### Wave 1 — Doable NOW (Autonomous Execution by Antigravity)

These items require zero external accounts or approvals and can be completed in 1–2 focused PRs immediately:

| # | Task | Phase | Deliverable |
|---|---|---|---|
| **1** | **Add GitHub Issue Templates** | Phase A | `.github/ISSUE_TEMPLATE/bug_report.yml`, `feature_request.yml`, `psa_paste_format.yml` (with strict anonymization reminder), and `config.yml` linking to Discussions & `SECURITY.md`. |
| **2** | **Add `CONTRIBUTING.md`** | Phase A | Clear contributor guide covering local setup, [SECURITY-STANDARDS.md](SECURITY-STANDARDS.md), branch/PR rules, and test commands. |
| **3** | **Configure GitHub Repo Metadata** | Phase A | Add repository topics (`msp`, `tauri`, `rust`, `desktop-app`, `local-first`, `privacy`, `productivity`, `windows`, `macos`, `linux`) and enable **GitHub Discussions** via `gh api`. |
| **4** | **Capture UI Screenshots & Embed in `README.md`** | Phase A | Render real Shiftline UI loaded with synthetic demo data (Light & Dark themes + Paste Preview / Backup dialog) via local headless Edge, save clean PNGs under `docs/assets/`, and embed a crisp hero showcase in [README.md](../README.md). |
| **5** | **Index & Commit Launch Plan** | Phase A | Include this plan cleanly in `docs/` (or keep as tracked repo roadmap alongside `docs/ROADMAP.md`). |
| **6** | **Draft Ready-to-Use Launch & SignPath Templates** | Phases C–D | Create ready-to-paste SignPath Foundation application notes and concise beta-tester / `r/msp` launch post drafts (under `docs/` or as a local handoff) so you don't start from a blank page. |
| **7** | **Prepare & Release `v0.5.1`** *(after Step 1–4 merge + your `LICENSE` decision)* | Phase B | Bump `0.5.0` → `0.5.1` across `Cargo.toml`, `Cargo.lock`, `tauri.conf.json`, and `README.md`; run full `scripts/local-security-scan.ps1`; merge PR; tag & push `v0.5.1`; monitor all 4 OS release builds + attestations + `SHA256SUMS`; write user-friendly release notes; verify Windows installer attestation & SHA-256 hash. |
| **8** | **Generate Winget & Scoop Manifests** *(immediately after `v0.5.1` publishes)* | Phase C | Auto-generate exact `v0.5.1` Winget YAML manifests and Scoop JSON using the published GitHub Release URLs and `SHA256SUMS`. |

---

### Wave 2 — Doable LATER (Requires Your Manual Decision, Offline Secrets, or External Approval)

These steps cannot (or should not, for security/authenticity reasons) be executed autonomously by an AI agent:

| # | Task | Phase | Why It Must Be Done By You / Later | What Antigravity Can Do Once Ready |
|---|---|---|---|---|
| **1** | **Decide `LICENSE` Copyright Holder** | Phase A | Legal/privacy preference: keep `Anatolii Kravchenko` or switch [LICENSE](../LICENSE#L3) to `tol8901`. | Execute the 1-line PR immediately once you say which one. |
| **2** | **Optional GPG Key Generation & Repo Secrets** | Phase B | Private signing keys must be generated offline on your machine and added directly in GitHub **Settings → Secrets → Actions** (`GPG_PRIVATE_KEY`, `GPG_PASSPHRASE`) — never pasted into chat. | Verify `SHA256SUMS.asc` attaches and passes `gpg --verify` on the next release tag. |
| **3** | **Copy `SONAR_TOKEN` to Dependabot Secrets** *(optional)* | Phase C | GitHub Actions secrets are write-only and cannot be read back via API to copy into **Dependabot Secrets**. | Verify next automated Dependabot PR passes `SonarQube Quality Gate` automatically. |
| **4** | **Apply to SignPath Foundation (Windows Signing)** | Phase C | Requires account creation & maintainer identity verification on https://signpath.org/ (~1–2 weeks approval). | Wire SignPath GitHub Action into `.github/workflows/release.yml` via PR and release signed `v0.5.2`. |
| **5** | **Submit Winget / Scoop / Homebrew PRs** | Phase C | Best submitted right after `v0.5.1` (or after SignPath Windows signing lands in `v0.5.2` so Winget distributes signed binaries). | Prepare exact manifest files and PR commands (or open the PR from your fork when you give the go-ahead). |
| **6** | **Record Optional Live Demo GIF** *(if you want interactive mouse motion)* | Phase A/D | Automated headless screenshots are crisp, while a 10–15s real-cursor screen recording (Windows Snipping Tool / ScreenToGif) feels most natural for Reddit/LinkedIn. | Optimize, compress, and embed your recorded GIF into [README.md](../README.md). |
| **7** | **Apple Developer ID Decision (\$99/yr)** *(optional)* | Phase C | Paid account decision; only worth paying if macOS user demand proves real after soft launch. | `.github/workflows/release.yml` already supports macOS signing & notarization automatically once Apple secrets are added. |

---

### Wave 3 — Post-Launch Loop (2–12 Weeks After `v0.5.1` Ships)

These items depend on real users using Shiftline in the wild:

| # | Task | Phase | Owner Split |
|---|---|---|---|
| **1** | **Direct Outreach to 3–5 MSP Peers & Community Soft Launch (`r/msp`, LinkedIn)** | Phase D | **You** post authentically under your own account (using our prepared screenshots/drafts) and collect real Day-5 impressions. |
| **2** | **Triage Real Bug Reports & PSA Paste Edge Cases** | Phase D–E | **You + Antigravity:** Paste anonymized user-reported PSA lines into our parser tests; I implement fixes, add regression test cases, and keep SonarQube/Clippy at 0 issues. |
| **3** | **Ship `v0.5.2` → `v0.6.0` Rapid Iteration Releases** | Phase E | **Antigravity** prepares PRs, version bumps, tests, tags, and user-facing release notes; **You** approve and announce in GitHub Discussions. |
| **4** | **90-Day Product & Monetization Retrospective** | Phase E | **You + Antigravity:** Pull GitHub Release download stats, review Discussions/Issues themes, and decide whether to keep Shiftline purely free, add paid enterprise B2B add-ons (MSI/Intune/support), or carry the validated playbook into a new paid product. |

---

## 8. Recommended Immediate Sequence

1. **Right now (Wave 1, PR 1 — Storefront & Community):** Confirm `LICENSE` copyright (`tol8901` vs. keep current), then I will execute Wave 1 items **#1–#6** in a single clean branch/PR (`chore/launch-storefront-and-community`).
2. **Next (Wave 1, PR 2 — Ship `v0.5.1`):** Optionally add your GPG secrets (or skip for now), then I will execute Wave 1 item **#7** to bump, verify, tag, and publish **`v0.5.1`** with full attestations and `SHA256SUMS`.
3. **Right after `v0.5.1` is live (Wave 2):** You submit the **SignPath Foundation** application (using the drafted text) and share Shiftline with your first 3–5 MSP beta testers.

