# Shiftline — Product Maturity Assessment & Launch Plan

> **Last Updated:** 2026-12-22  
> **Repository Baseline:** `main` (`ec0aef2`) · Latest Published Release: [`v0.5.1`](https://github.com/tol8901/shiftline/releases/tag/v0.5.1)  
> **Live Website:** https://tol8901.github.io/shiftline/ · **Wiki:** https://github.com/tol8901/shiftline/wiki  
> **Goal:** Turn Shiftline from a well-engineered open-source desktop application into a real, running free software product with active users — building the repeatable product, distribution, trust, and user-feedback skills needed for future (including paid) software products.

---

## 1. Executive Summary

All **Wave 1** engineering, security, storefront, visual documentation, governance, Wiki, free landing website, and MSIX Store-readiness infrastructure items are **100% complete and verified live**:

- **Engineering, Security, Docs & Storefront (~98% ready — Launch-Ready):** `v0.5.1` is published across Windows 11, macOS Universal, Ubuntu/Debian `.deb`, and RHEL/Fedora `.rpm` with verified GitHub Artifact Attestations (`gh attestation verify`) and `SHA256SUMS`. `main` has `0` SonarCloud issues (all **A** ratings), `0` Clippy warnings, `0` RustSec CVEs, strict `main` branch protection + [CODEOWNERS](../.github/CODEOWNERS) + fail-closed external fork PR gating, 6 illustrated GitHub Wiki pages, a free zero-tracker landing website at https://tol8901.github.io/shiftline/, the zero-network **Check for updates ↗** button (for standalone builds), and complete **Microsoft Store (MSIX)** runtime readiness + `scripts/build-msix.ps1`.
- **Product in the Wild (~76% ready):** Before public outreach, complete **personal end-to-end self-testing across your own machines**, then publish on the **Microsoft Store ($0 free Microsoft-signed distribution, zero SmartScreen on day 1)** and put Shiftline in front of real MSP engineers to start the user-feedback loop.

---

## 2. Detailed Maturity Scorecard (Progression)

| Dimension | Initial (`v0.5.0`) | `v0.5.1` Checkpoint | **Current (`main`)** | Verified Current State | Remaining Gaps |
|---|---|---|---|---|---|
| **1. Core Product & UX Scope** | 8.5 / 10 | 9.0 / 10 | **9.0 / 10** | Shift-based ticket tracker with paste reconciliation, customer grouping, statuses (`1`–`4`), shift-scoped check (`Space`), follow-ups, handover (`H`), opt-in encrypted `.slbak` / `.json` local backups, Light-theme contrast fix, standalone **Check for updates ↗** button, and MSIX runtime compatibility (VFS Explorer resolution + Store Policy 10.2.5 compliance). | Personal cross-OS self-testing + real-world external PSA paste edge cases (Autotask, ConnectWise, HaloPSA, ServiceNow, Zendesk, Freshdesk). |
| **2. Engineering, Security & Governance** | 9.0 / 10 | 9.8 / 10 | **9.8 / 10** | `0` SonarCloud issues (Quality Gate `OK`, all **A** ratings); `0` Clippy `-D warnings`; `0` RustSec CVEs; `35` Rust + `14` frontend unit/scale + `13` E2E tests green; symlink-safe atomic I/O; strict CSP & navigation guard; pre-release gated `release.yml`; active `main` Ruleset (`30152736`) + [CODEOWNERS](../.github/CODEOWNERS) + fail-closed fork PR SonarQube gate; Secret Scanning, Push Protection, Private Vulnerability Reporting, and Dependabot active. | Optionally mirror `SONAR_TOKEN` to GitHub **Dependabot Secrets** so Dependabot PRs run SonarQube automatically. |
| **3. Storefront & Web Presence** | 4.0 / 10 | 9.0 / 10 | **9.8 / 10** | Adaptive Dark/Light hero screenshots + 3 looping GIFs + top nav in [README.md](../README.md); [USAGE-EXAMPLES.md](USAGE-EXAMPLES.md); **6-page illustrated GitHub Wiki** live; **free zero-tracker GitHub Pages landing website** live at https://tol8901.github.io/shiftline/ (wired into repo About & README); 10 GitHub topics; `LICENSE` (`tol8901`); [CONTRIBUTING.md](../CONTRIBUTING.md); 4 structured `.github/ISSUE_TEMPLATE/` forms. | Add "Get it from Microsoft Store" badge/CTA to website & README once Store listing is approved. |
| **4. Trust & OS Installability** | 5.0 / 10 | 6.5 / 10 | **7.0 / 10** | `v0.5.1` live for all 4 OS targets with verified **`gh attestation verify`** provenance + `SHA256SUMS`; MSIX Store manifest, `scripts/build-msix.ps1`, and submission kit merged on `main`; `winget validate`-verified Winget manifests & Scoop JSON under [docs/packaging/](packaging/README.md); [IT-SECURITY-SHEET.md](IT-SECURITY-SHEET.md) & [PRIVACY.md](../PRIVACY.md) up to date. | **SignPath Foundation** deferred until broader public visibility (stars/discussions). **Primary $0 Windows path:** publish MSIX on **Microsoft Store** for instant Microsoft signing & zero SmartScreen. Submit Winget/Scoop later; reapply to SignPath once traction grows (or evaluate Certum Open Source ~€49/yr for standalone `.exe`). |
| **5. Feedback & Real-World Running** | 2.5 / 10 | 4.5 / 10 | **4.5 / 10** | GitHub Discussions, issue templates, Wiki, website, and outreach drafts in [LAUNCH-OUTREACH-TEMPLATES.md](LAUNCH-OUTREACH-TEMPLATES.md) are all live and ready. | `0` external users/stars yet — complete personal self-test first, then Microsoft Store + soft launch. |

---

## 3. Why This Free Product Is the Ideal Training Ground for Paid Products

Running Shiftline as a real free open-source product builds the five core muscles required for commercial software — with **$0/month infrastructure cost** and **zero financial risk**:

1. **ICP Focus & Distribution:** Shiftline targets a concrete audience (*MSP & IT operations engineers working shifts*). Reaching 20 real MSP engineers organically trains the exact same skill needed to acquire your first 20 paying B2B customers.
2. **First-60-Second Activation:** Watching strangers install, open, paste their first real PSA lines, and either "get it" or bounce teaches onboarding design better than any book.
3. **Enterprise Trust & Compliance as a Moat:** Microsoft Store signing, [IT-SECURITY-SHEET.md](IT-SECURITY-SHEET.md), [PRIVACY.md](../PRIVACY.md), build provenance attestations, and clean SAST ratings are *rare* in indie software and directly translate to selling B2B/enterprise tools later.
4. **Zero-Telemetry Product Discovery:** Without analytics, you learn to run real user conversations, read issue patterns, and separate polite compliments from actual retention signals.
5. **Spotting Commercial Demand:** Real paid product ideas emerge from observing repeated user pull — e.g., corporate MSI/Intune deployment bundles, team handover workflows, priority support, or adjacent paid MSP utilities.

---

## 4. Phased Action Plan & Live Status

### Phase A — Storefront, Visuals, Governance, Wiki & Website *(100% Completed)*

- [x] Update copyright holder in [LICENSE](../LICENSE#L3) to `Copyright (c) 2026 tol8901`.
- [x] Fix Light-theme form-control contrast on Dark-mode OSes ([app.css](../src/styles/app.css)).
- [x] Capture Light & Dark hero screenshots (`docs/assets/shiftline-dark.png`, `shiftline-light.png`), 3 looping animated GIF screencasts (`shiftline-quick-tour.gif`, `usage-paste-and-reconcile.gif`, `usage-backup-and-restore.gif`), and 4 focused modal screenshots.
- [x] Embed hero screenshots, Quick Tour GIF, and top navigation bar in [README.md](../README.md), and publish [USAGE-EXAMPLES.md](USAGE-EXAMPLES.md).
- [x] Configure all 10 GitHub Topics, enable **GitHub Discussions** and **GitHub Wiki**, add `.github/ISSUE_TEMPLATE/` forms (`bug_report.yml`, `feature_request.yml`, `psa_paste_format.yml`, `config.yml`), and add [CONTRIBUTING.md](../CONTRIBUTING.md).
- [x] Publish 6 illustrated **GitHub Wiki** pages (`Home`, `Getting-Started`, `Usage-Examples`, `Backup-and-Restore`, `Keyboard-Shortcuts`, `Security-Privacy-and-IT-Review`) + `_Sidebar` + `_Footer`.
- [x] Launch free zero-tracker **GitHub Pages** website at https://tol8901.github.io/shiftline/ (automated via [.github/workflows/pages.yml](../.github/workflows/pages.yml), wired into repo Homepage & README).
- [x] Harden `main` governance: active Ruleset `30152736` (no direct pushes, required PR + `@tol8901` [CODEOWNERS](../.github/CODEOWNERS) approval + SonarQube & RustSec gates) + fail-closed fork PR SonarQube check in [security-and-sonar.yml](../.github/workflows/security-and-sonar.yml).

---

### Phase B — Ship `v0.5.1` & Prepare MSIX / Update Infrastructure *(100% Completed)*

- [x] Ship and verify [`v0.5.1`](https://github.com/tol8901/shiftline/releases/tag/v0.5.1) across Windows 11, macOS Universal, Linux `.deb` + Xvfb smoke test, and Linux `.rpm` with `SHA256SUMS` and verified `gh attestation verify` build provenance.
- [x] Generate & validate (`winget validate`) Winget and Scoop manifests under [docs/packaging/](packaging/README.md).
- [x] Add zero-network manual **Check for updates ↗** button in Settings for standalone builds (`open_releases_page` IPC, merged on `main` via PR #21).
- [x] Submit initial **SignPath Foundation** application and document feedback / re-application milestones in [SIGNPATH-APPLICATION-NOTES.md](SIGNPATH-APPLICATION-NOTES.md).
- [x] Implement **Microsoft Store (MSIX)** runtime readiness (`GetCurrentPackageFamilyName`, VFS Explorer folder resolution, Policy 10.2.5 Store update compliance) + `docs/packaging/msix/AppxManifest.template.xml` + `scripts/build-msix.ps1` + [docs/packaging/msix/README.md](packaging/msix/README.md) (merged on `main` via PR #27).

---

### Phase C.0 — Personal Self-Test Across Your Own Machines *(Current Focus — Before Store Upload & Launch)*

**Objective:** Hands-on verification of every Shiftline feature on your own hardware before submitting to the Microsoft Store or inviting external users.

#### 1. Core Shift Workflow (Test on Primary Machine)
- [ ] **First launch & empty state:** Clean startup, window geometry/position restores cleanly across restarts (including multi-monitor dock/undock).
- [ ] **Paste & reconcile (`Ctrl+Shift+V` / `Cmd+Shift+V`):** Paste real-style multi-line tickets (plain text + tab-separated PSA table); verify column selector memory, new/updated/reopen/skipped classification, and duplicate ticket-number protection.
- [ ] **Customer grouping & manual ordering:** Create/rename/delete customers (tickets move safely to `Unassigned`), test Alphabetical vs. Manual drag-and-drop order.
- [ ] **Daily shift triage:** Quick-add (`N`), live search (`/` or `Ctrl+F`), status keys (`1`–`4`), checked-this-shift (`Space`), mark-all-checked per customer group, complete (`Ctrl+Enter`) + Undo toast.
- [ ] **Shift lifecycle & Handover (`H`):** Verify **Start shift** resets checked markers to `0` and automatically writes a local recovery backup in `backups/`; verify **Handover (`H`)** text excludes `Monitoring` and notes by default (and includes them when toggled).
- [ ] **Follow-up timers & local notifications:** Set a follow-up 1–2 minutes ahead, confirm OS notification fires cleanly and clicking it focuses Shiftline; also test the **Test** button in Settings.
- [ ] **Themes & readability:** Switch `System` → `Light` → `Dark` (check form inputs, buttons, modals, and title bar contrast in both Light and Dark OS modes).
- [ ] **Custom parse patterns:** Add a custom regex with `(?<number>...)` and test a sample line in Settings.

#### 2. Local Storage, Encrypted & Unencrypted Backups, and Zero-Network Verification
- [ ] **Crash-recovery local data:** Click **Open folder** in Settings → confirm `data.json`, `window-state.json`, and `backups/shiftline-backup-*.json` exist locally.
- [ ] **Manual Encrypted Export & Restore (`.slbak`):** Export with a passphrase AND with a generated `SHFT-...` Recovery Key; verify wrong passphrase is rejected cleanly; restore and confirm `data.pre-restore.json` safety copy is created before overwriting.
- [ ] **Manual Unencrypted Export & Restore (`.json`):** Confirm plaintext warning appears, file is readable JSON, and restore works cleanly.
- [ ] **Scheduled Portable Backups (Opt-In):** Configure a local destination folder, enable Daily / On New Shift cadence in Encrypted mode, confirm OS credential store caching (Windows Credential Manager / macOS Keychain / Linux Secret Service) + Day-1 round-trip verification succeeds, test **Back up now**, test **Forget cached secret**, and test switching to Unencrypted + Off.
- [ ] **Cloud-sync folder warning:** Temporarily pick a OneDrive / Dropbox / iCloud folder and confirm the cloud-sync warning banner triggers properly.
- [ ] **Zero-network spot check:** Confirm zero outbound connections in Resource Monitor / Activity Monitor / `ss` during normal use.

#### 3. Platform-Specific & Packaging Checks (Across Your Machines)
- [ ] **Windows 11 — Standalone (`shiftline.exe` / NSIS installer):** Install per-user without admin, verify **Check for updates ↗** opens `https://github.com/tol8901/shiftline/releases/latest` in your default browser.
- [ ] **Windows 11 — Local Sideloaded MSIX (Dev Test):** Follow the copy-paste sideloading steps in [docs/packaging/msix/README.md](packaging/msix/README.md#local-self-test-on-your-windows-machine-optional-sideloading) and verify:
  - [ ] App launches cleanly with sharp taskbar/Start icons (no blurry tile box) and working WebView2.
  - [ ] Settings hides **Check for updates ↗** and displays *"Updates managed by Microsoft Store"*.
  - [ ] Clicking **Open folder** opens the real `LocalCache\Local\Shiftline` directory in File Explorer (containing `data.json`).
  - [ ] Encrypted export/restore & Windows Credential Manager scheduled backups work cleanly inside the MSIX container.
  - [ ] Cleanly uninstall dev MSIX and remove the temporary local dev certificate when finished.
- [ ] **macOS (if available):** Open `.dmg`, verify native menu bar (`Cmd+C/V/X/A`, Quit, Reopen from Dock), notifications, Keychain scheduled backups, and **Check for updates ↗**.
- [ ] **Linux Ubuntu/Debian `.deb` or RHEL/Fedora `.rpm` (if available):** Install package, launch from app menu, verify `$XDG_DATA_HOME/Shiftline` (or `~/.local/share/Shiftline`), `notify-send` notifications, Secret Service / fallback notice, and **Check for updates ↗**.
- [ ] **Log any bugs or rough edges found:** Fix anything discovered during self-testing in a clean PR and cut **`v0.5.2`** (which will include the new standalone update button + MSIX readiness + any self-test polish).

---

### Phase C — Remove OS Trust & Distribution Friction *(Right After Self-Test)*

**Objective:** Eliminate Windows SmartScreen warnings at **$0 cost** via the Microsoft Store, while keeping Shiftline 100% zero-network.

1. **Primary $0 Path — Publish Shiftline on the Microsoft Store (MSIX):**
   - [ ] Register a free Individual Developer account ($0, ID + selfie, no credit card) at https://storedeveloper.microsoft.com.
   - [ ] Reserve `Shiftline` in Microsoft Partner Center and copy `Package/Identity/Name`, `Package/Identity/Publisher`, and `PublisherDisplayName`.
   - [ ] Cut `v0.5.2` (once self-testing is complete) and build the upload-ready **unsigned** `.msix` using `scripts/build-msix.ps1 -Store ...` (exact commands and copy-paste `runFullTrust` certification notes in [docs/packaging/msix/README.md](packaging/msix/README.md)).
   - [ ] Upload to Partner Center (Microsoft signs automatically with Microsoft's trusted certificate → **zero SmartScreen from day 1** + automatic Store updates).
   - [ ] Once live, add the Microsoft Store link/badge as the primary Windows CTA on https://tol8901.github.io/shiftline/ and [README.md](../README.md).
2. **Secondary / Future Standalone `.exe` Signing & Package Managers:**
   - [ ] **Reapply to SignPath Foundation (Free)** once Shiftline has visible community adoption (stars, public Reddit/LinkedIn/Discussions threads, Microsoft Store downloads/reviews) — criteria tracked in [SIGNPATH-APPLICATION-NOTES.md](SIGNPATH-APPLICATION-NOTES.md).
   - [ ] *(Alternative if standalone `.exe` signing is needed before SignPath approval)* Evaluate **Certum Open Source Code Signing (Cloud / SimplySign, ~€49/year)**.
   - [ ] Submit updated [docs/packaging/winget/](packaging/README.md) manifests to `microsoft/winget-pkgs` and publish Scoop manifest (`docs/packaging/scoop/shiftline.json`).
   - [ ] *(Optional later)* Generate an offline GPG release-signing keypair and add `GPG_PRIVATE_KEY` + `GPG_PASSPHRASE` in GitHub Actions Secrets so releases also attach `SHA256SUMS.asc`.
   - [ ] *(Optional)* Copy `SONAR_TOKEN` into GitHub **Settings → Secrets and variables → Dependabot** so Dependabot PRs pass `SonarQube Quality Gate` automatically.

**Exit criteria:** Windows 11 users install Shiftline from the Microsoft Store with zero SmartScreen prompts and automatic updates, while portable/macOS/Linux users continue downloading verified builds from GitHub Releases.

---

### Phase D — Soft Launch & First 10–20 Real MSP Users *(Highest Learning ROI)*

**Objective:** Get real MSP engineers using Shiftline during live shifts and collect unfiltered feedback before adding more features.

- [ ] **Recruit 3–5 Friendly Beta Testers First (Direct Outreach):**
  - [ ] Send **Template 1** from [LAUNCH-OUTREACH-TEMPLATES.md](LAUNCH-OUTREACH-TEMPLATES.md) (linking https://tol8901.github.io/shiftline/ and Microsoft Store) to 3–5 MSP/IT peers for an **unguided 1-week trial**.
  - [ ] Send the 4 Day-5 follow-up questions (*install friction, PSA paste quirks, shift workflow slowdown, whether they'll keep using it next week*).
- [ ] **Public Soft Launch (1–2 High-Signal Communities):**
  - [ ] Post **Template 2** (with `docs/assets/shiftline-quick-tour.gif` attached) to `r/msp` or MSP peer communities (respecting community rules).
  - [ ] Follow up with **Template 3** on LinkedIn / `r/sysadmin` / *Show HN* once initial feedback is incorporated.
  - [ ] Respond within 24 hours to every comment, Discussion thread, and anonymized PSA Paste Format issue.
- [ ] **Track Real Feedback:**
  - [ ] Group incoming reports into *Install/Trust*, *Paste Parsing*, *Daily Workflow Friction*, and *Feature Requests*.
  - [ ] Prioritize anything requested by **2+ independent users** over speculative solo ideas.

**Exit criteria:** At least 10 external users have tried Shiftline, and your `v0.6.0` backlog is driven by real user evidence.

---

### Phase E — Feedback-Driven Releases (`v0.5.2` → `v0.6.0`) & 90-Day Retrospective

- [ ] Ship **`v0.5.2`** right after your personal self-test (bundling standalone **Check for updates ↗**, MSIX readiness, and any self-test fixes — and upload `v0.5.2.0` to Microsoft Store).
- [ ] Ship **`v0.6.0`** driven by the top user-reported PSA paste parser & shift UX improvements, crediting reporters in release notes.
- [ ] **Run a 90-Day Product Retrospective:**
  - Review Microsoft Store installs + GitHub Release downloads, Discussions/Issues themes, and repeat-user retention.
  - Reapply to **SignPath Foundation** with documented public traction.
  - Note any enterprise/team pull (MSI/Intune silent deployment, team handover templates, commercial support, or adjacent paid MSP tools) to guide your next product decision.

---

## 5. Zero-Telemetry Product Metrics (How to Measure Success)

Because Shiftline makes zero network calls by design, track product health strictly through public, privacy-respecting signals:

| Metric | Where to Check | 30-Day Target | 90-Day Target |
|---|---|---|---|
| **Installs & Downloads** (Microsoft Store + GitHub Releases) | Partner Center + `gh api repos/tol8901/shiftline/releases` | 30+ installs/downloads | 200+ installs/downloads |
| **External Feedback Items** (Issues / Discussions / Comments) | GitHub Issues, Discussions & Store Reviews | 5+ real user threads | 20+ threads |
| **Retention Signal** (Users returning on `v0.5.2+` or requesting tweaks) | Repeat commenters / testers | 3+ repeat users | 10+ repeat users |
| **GitHub Stars / Watchers** | Repo header | 15+ stars | 50+ stars |
| **Security & Reliability Health** | SonarCloud + GitHub Actions | `0` open issues, `0` CVEs, `100%` green releases | Maintained |

---

## 6. Common First-Product Pitfalls to Avoid

1. **Building more speculative features before real users try Shiftline:** Finish your personal self-test, ship to the Microsoft Store, and let real MSP engineers tell you what hurts.
2. **Underestimating Windows SmartScreen:** Using the $0 Microsoft Store MSIX path clears SmartScreen from download #1 without waiting months for reputation or paying for an EV cert.
3. **Compromising the zero-network promise:** Keep Shiftline 100% offline — Store installs delegate updates to the Microsoft Store; standalone installs open GitHub Releases strictly in the user's external browser on explicit click.
4. **Treating `git log` as release notes:** Always translate releases into user outcomes (*what got faster, safer, or easier during a shift*).
