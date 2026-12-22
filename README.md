# Shiftline

[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=tol8901_shiftline&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=tol8901_shiftline)
[![Security Rating](https://sonarcloud.io/api/project_badges/measure?project=tol8901_shiftline&metric=security_rating)](https://sonarcloud.io/summary/new_code?id=tol8901_shiftline)
[![Vulnerabilities](https://sonarcloud.io/api/project_badges/measure?project=tol8901_shiftline&metric=vulnerabilities)](https://sonarcloud.io/summary/new_code?id=tol8901_shiftline)
[![Bugs](https://sonarcloud.io/api/project_badges/measure?project=tol8901_shiftline&metric=bugs)](https://sonarcloud.io/summary/new_code?id=tol8901_shiftline)
[![Maintainability Rating](https://sonarcloud.io/api/project_badges/measure?project=tol8901_shiftline&metric=sqale_rating)](https://sonarcloud.io/summary/new_code?id=tol8901_shiftline)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

> A local-only, PSA-agnostic shift notepad for MSP engineers.

**[Website](https://tol8901.github.io/shiftline/)** · **[Overview](#problem)** · **[Usage Examples & GIFs](docs/USAGE-EXAMPLES.md)** · **[Wiki](https://github.com/tol8901/shiftline/wiki/Usage-Examples)** · **[Download](#download-windows-11-macos--linux)** · **[Verification](#verification)** · **[IT Security](docs/IT-SECURITY-SHEET.md)** · **[Discussions](https://github.com/tol8901/shiftline/discussions)**

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/shiftline-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/shiftline-light.png">
    <img alt="Shiftline desktop shift notepad showing grouped customers, shift progress, statuses, and ticket detail pane (synthetic demo data)" src="docs/assets/shiftline-dark.png" width="100%">
  </picture>
</p>

<details>
<summary>View both Dark and Light themes (synthetic demo data)</summary>

| Dark Theme | Light Theme |
|---|---|
| ![Shiftline Dark Theme](docs/assets/shiftline-dark.png) | ![Shiftline Light Theme](docs/assets/shiftline-light.png) |

</details>

## Quick Tour (15-Second Workflow)

![Shiftline 5-step Quick Tour animated screencast](docs/assets/shiftline-quick-tour.gif)

1. **Paste (`Ctrl+V` / `⌘V`):** Copy ticket lines from any PSA and paste anywhere — parsed & reconciled locally.
2. **Group & Triage (`1`–`4`):** Organize by customer, set status, write your **Next action**, and set follow-up reminders.
3. **Check This Shift (`Space`):** Track tickets reviewed during your current shift — survives midnight until you start the next shift.
4. **Handover (`H`):** Generate a clean plain-text handover summary ready to copy.

👉 **[Explore the full Usage Examples, Screencast GIFs & Shortcuts Guide →](docs/USAGE-EXAMPLES.md)** *(also available in the **[GitHub Wiki tab](https://github.com/tol8901/shiftline/wiki/Usage-Examples)**)*

## Download (Windows 11, macOS & Linux)

- **Windows 11:** **[Download Shiftline_0.5.1_x64-setup.exe](https://github.com/tol8901/shiftline/releases/latest/download/Shiftline_0.5.1_x64-setup.exe)** *(Windows 11 x64 · per-user installer, no admin rights required)*
- **macOS (Apple Silicon & Intel):** **[Download Shiftline_0.5.1_universal.dmg](https://github.com/tol8901/shiftline/releases/latest/download/Shiftline_0.5.1_universal.dmg)** *(macOS 12+ Universal · drag `Shiftline.app` to Applications)*
- **Linux — Ubuntu / Debian:** **[Download Shiftline_0.5.1_amd64.deb](https://github.com/tol8901/shiftline/releases/latest/download/Shiftline_0.5.1_amd64.deb)** *(Ubuntu 22.04 / 24.04 LTS, Debian 12+ · `sudo apt install ./Shiftline_0.5.1_amd64.deb`)*
- **Linux — RHEL / Rocky / Alma / Fedora:** **[Download Shiftline-0.5.1-1.x86_64.rpm](https://github.com/tol8901/shiftline/releases/latest/download/Shiftline-0.5.1-1.x86_64.rpm)** *(RHEL 10, Rocky Linux 10, AlmaLinux 10, Fedora 40+ · requires WebKitGTK 4.1 · `sudo dnf install ./Shiftline-0.5.1-1.x86_64.rpm`)*
- Browse all builds, standalone portable `shiftline.exe`, `SHA256SUMS`, and `SHA256SUMS.asc` on the **[GitHub Releases page](https://github.com/tol8901/shiftline/releases/latest)**.

> **Privacy & IT note:** Shiftline stores all ticket data locally (`%LOCALAPPDATA%\Shiftline\data.json` on Windows, `~/Library/Application Support/Shiftline/data.json` on macOS, `~/.local/share/Shiftline/data.json` on Linux) and makes zero network connections. See [PRIVACY.md](PRIVACY.md), [IT-SECURITY-SHEET.md](docs/IT-SECURITY-SHEET.md), and [LICENSE](LICENSE) (MIT).
>
> **macOS first-launch note (unsigned build):** If macOS Gatekeeper warns that the developer cannot be verified, right-click `Shiftline.app` → **Open** (or run `xattr -dr com.apple.quarantine /Applications/Shiftline.app`).
>
> **Updating Shiftline:** Shiftline never auto-updates or checks the network in the background. To check for a newer release manually, open **Settings → Check for updates ↗** (opens GitHub Releases in your default browser while keeping Shiftline 100% offline), or click **Watch → Custom → Releases** on GitHub for release notifications. Installing a newer version over an existing install preserves all local ticket data (`data.json`).

## Verification

Every Shiftline release publishes **GitHub Artifact Attestations** (build provenance) and **`SHA256SUMS`** checksums (detach-signed as **`SHA256SUMS.asc`** when GPG release signing is configured).

### 1. Verify Build Provenance (GitHub CLI)

Verify that a downloaded installer or binary was built directly by this repository's official GitHub Actions release workflow:

```bash
gh attestation verify <downloaded-file> --repo tol8901/shiftline
```

### 2. Verify `SHA256SUMS.asc` GPG Signature & Checksums

Download `SHA256SUMS` and `SHA256SUMS.asc` from the same release alongside your installer, import the maintainer's public GPG key, then verify the detached signature and file hash:

```bash
# Verify the GPG signature on SHA256SUMS
gpg --verify SHA256SUMS.asc SHA256SUMS

# Verify the downloaded binary checksum (Linux)
sha256sum -c SHA256SUMS --ignore-missing

# Verify the downloaded binary checksum (macOS)
shasum -a 256 -c SHA256SUMS --ignore-missing
```

On Windows (PowerShell), compare the file hash against the matching entry in `SHA256SUMS`:

```powershell
Get-FileHash .\Shiftline_0.5.1_x64-setup.exe -Algorithm SHA256
```

## Problem

During a shift an MSP engineer juggles many tickets across many customer companies. The PSA (Autotask, ConnectWise, etc.) is the system of record, but it is a poor *personal working list*:

- There is no quick, at-a-glance view of "which of my tickets have I already looked at this shift, and which ones need me to do something".
- Generic to-do apps (e.g. Microsoft To Do) don't group by customer, and their "today" logic resets at midnight — which breaks for a shift that runs until 24:00 and is reviewed at the very end.

## Solution in one sentence

A Microsoft To Do–style desktop app where each item is **one line of plain text (ticket number + header)** pasted from any PSA, grouped by **customer**, with a **colour status**, a **"checked this shift"** marker, and a **next-action** note — stored **only on the local machine**.

## Goals

1. See all my open tickets, grouped by customer, in one screen.
2. Know instantly which tickets I have / haven't checked **this shift** — independent of the calendar day.
3. Know instantly which tickets need **action from me**, and what that action is.
4. Get tickets in by **copy-paste** from any ticketing system, with no integration.
5. Close tickets by hand with a satisfying completion sound.
6. Keep all data **local only**. This is a hard requirement.

## Non-goals

- No integration with any PSA (API, scraping, email parsing).
- No cloud storage, sync, accounts, telemetry or online services of any kind.
- No ticket history or audit log; the app keeps **current state only**.
- No multi-user or team features.
- No mobile platforms (workstation desktop only — keeps all customer data strictly on the work computer with zero sync).
- No sub-levels under customers (sites, projects). The structure is **Customer → Tickets** only.

## Target platforms

| Order | Platform | Status |
|---|---|---|
| 0 | HTML proof of concept (runs locally in Edge/Chrome) | Accepted ([poc/index.html](poc/index.html)) |
| 1 | Windows 11 desktop | Implemented ([src/](src/), [src-tauri/](src-tauri/)) |
| 2 | macOS (Apple Silicon & Intel) | Implemented ([src/](src/), [src-tauri/](src-tauri/)) |
| 3 | Linux (Ubuntu/Debian `.deb` & RHEL/Rocky/Alma/Fedora `.rpm`) | Implemented ([src/](src/), [src-tauri/](src-tauri/)) |

## Documents

| File | Contents |
|---|---|
| [LICENSE](LICENSE) | MIT License |
| [PRIVACY.md](PRIVACY.md) | Privacy Policy (100% local-only, zero telemetry, zero network requests) |
| [SECURITY.md](SECURITY.md) | Vulnerability reporting policy (GitHub Security Advisories) and supported versions |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Contributor guidelines, local testing, security rules, and safe PSA paste reporting |
| [USAGE-EXAMPLES.md](docs/USAGE-EXAMPLES.md) | Step-by-step usage examples, animated GIF screencasts, screenshots, and keyboard shortcut cheat sheet |
| [SECURITY-STANDARDS.md](docs/SECURITY-STANDARDS.md) | Permanent security, SAST, Tauri perimeter, and safe file I/O guardrails |
| [PRODUCT-MATURITY-AND-LAUNCH-PLAN.md](docs/PRODUCT-MATURITY-AND-LAUNCH-PLAN.md) | Product maturity scorecard and phased launch roadmap |
| [SIGNPATH-APPLICATION-NOTES.md](docs/SIGNPATH-APPLICATION-NOTES.md) | Ready-to-paste notes for SignPath Foundation open-source Windows code signing |
| [LAUNCH-OUTREACH-TEMPLATES.md](docs/LAUNCH-OUTREACH-TEMPLATES.md) | Beta-tester outreach and community soft-launch templates |
| [REQUIREMENTS.md](docs/REQUIREMENTS.md) | Functional and non-functional requirements with IDs, priorities and acceptance criteria |
| [DATA-MODEL.md](docs/DATA-MODEL.md) | Entities, fields, shift logic, storage file and JSON format |
| [BACKUP-RESTORE-SPEC.md](docs/BACKUP-RESTORE-SPEC.md) | Local Backup & Restore specification (Encrypted `.slbak` & Unencrypted `.json`, scheduling, OS keyring, restore) |
| [PASTE-PARSING.md](docs/PASTE-PARSING.md) | How a pasted line becomes a ticket, plus the test cases |
| [UI-SPEC.md](docs/UI-SPEC.md) | Layout, interactions, colours, keyboard shortcuts, sound, handover text |
| [ROADMAP.md](docs/ROADMAP.md) | Phases, technology choice, risks and open questions |
| [WINDOWS-11-BEST-PRACTICES.md](docs/WINDOWS-11-BEST-PRACTICES.md) | Windows 11 desktop engineering standards, security, NTFS persistence, packaging and QA for Phase 1 |
| [RELEASE-PROCESS.md](docs/RELEASE-PROCESS.md) | Windows 11 build, testing, NSIS packaging and Authenticode signing runbook |
| [IT-SECURITY-SHEET.md](docs/IT-SECURITY-SHEET.md) | One-page Security & IT review fact sheet (zero-network, `%LOCALAPPDATA%` footprint, per-user install) |
| [architecture/OVERVIEW.md](docs/architecture/OVERVIEW.md) | Implemented prototype architecture, CSP/locality boundaries and Tauri 2 migration map |
| [architecture/IPC-CONTRACT.md](docs/architecture/IPC-CONTRACT.md) | Typed Rust ↔ WebView2 IPC command and event contract for Phase 1 |
| [architecture/STATE-AND-STORAGE.md](docs/architecture/STATE-AND-STORAGE.md) | State model, `localStorage` persistence, corruption recovery and shift/follow-up engine |
| [architecture/UI-AND-INTERACTION.md](docs/architecture/UI-AND-INTERACTION.md) | Fluent theming, rendering, modal stacking, shortcuts, drag-and-drop and Web Audio chime |
| [architecture/PASTE-PIPELINE.md](docs/architecture/PASTE-PIPELINE.md) | Paste parser regexes, 3-stage precedence, staging reconciliation and commit rules |

## Glossary

| Term | Meaning |
|---|---|
| **PSA** | Professional Services Automation: the ticketing system (Autotask, ConnectWise, HaloPSA, …) |
| **Ticket line** | One line of plain text containing a ticket number and a header (title) |
| **Customer** | A customer company; the only grouping level |
| **Unassigned** | Built-in group for tickets not yet given a customer |
| **Status** | What the ticket needs: Action required / Waiting / Scheduled / Monitoring |
| **Checked (this shift)** | I looked at this ticket during the current shift |
| **Shift** | My working period. It starts when I start it and lasts until I start the next one, never at midnight |
| **Next action** | Free text describing what needs to be done on the ticket |
| **Complete** | I closed the ticket in the app (by hand) |

## License

Distributed under the [MIT License](LICENSE). See [PRIVACY.md](PRIVACY.md) for the privacy policy and [SECURITY.md](SECURITY.md) for security reporting.
