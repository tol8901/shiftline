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
5. **Local Backups (Opt-In):** Export or schedule local backups — encrypted `.slbak` (`Argon2id` + `XChaCha20-Poly1305`) or plain `.json` — to any folder you choose (off by default).

👉 **[Explore the full Usage Examples, Screencast GIFs & Shortcuts Guide →](docs/USAGE-EXAMPLES.md)** *(also available in the **[GitHub Wiki tab](https://github.com/tol8901/shiftline/wiki/Usage-Examples)**)*

## Problem

During a shift an MSP engineer juggles many tickets across many customer companies. The PSA (Autotask, ConnectWise, etc.) is the system of record, but it is a poor *personal working list*:

- There is no quick, at-a-glance view of "which of my tickets have I already looked at this shift, and which ones need me to do something".
- General-purpose to-do apps are designed around personal daily checklists rather than customer-grouped ticket queues, and their calendar-day "Today" views roll over at midnight — which doesn't fit shifts that run past 24:00.

## Solution in one sentence

A clean, Fluent-style desktop shift notepad where each item is **one line of plain text (ticket number + header)** pasted from any PSA, grouped by **customer**, with a **colour status**, a **"checked this shift"** marker, and a **next-action** note — stored **only on the local machine**.

## Goals

1. See all my open tickets, grouped by customer, in one screen.
2. Know instantly which tickets I have / haven't checked **this shift** — independent of the calendar day.
3. Know instantly which tickets need **action from me**, and what that action is.
4. Get tickets in by **copy-paste** from any ticketing system, with no integration.
5. Close tickets by hand with a satisfying completion sound.
6. Keep all data **local only**. This is a hard requirement.

## Download (Windows 11, macOS & Linux)

- **Windows 11:** **[Download Shiftline_0.5.1_x64-setup.exe](https://github.com/tol8901/shiftline/releases/download/v0.5.1/Shiftline_0.5.1_x64-setup.exe)** *(Windows 11 x64 · per-user installer, no admin rights required)*
- **macOS (Apple Silicon & Intel):** **[Download Shiftline_0.5.1_universal.dmg](https://github.com/tol8901/shiftline/releases/download/v0.5.1/Shiftline_0.5.1_universal.dmg)** *(macOS 12+ Universal · drag `Shiftline.app` to Applications)*
- **Linux — Ubuntu / Debian:** **[Download Shiftline_0.5.1_amd64.deb](https://github.com/tol8901/shiftline/releases/download/v0.5.1/Shiftline_0.5.1_amd64.deb)** *(Ubuntu 22.04 / 24.04 LTS, Debian 12+ · `sudo apt install ./Shiftline_0.5.1_amd64.deb`)*
- **Linux — RHEL / Rocky / Alma / Fedora:** **[Download Shiftline-0.5.1-1.x86_64.rpm](https://github.com/tol8901/shiftline/releases/download/v0.5.1/Shiftline-0.5.1-1.x86_64.rpm)** *(RHEL 10, Rocky Linux 10, AlmaLinux 10, Fedora 40+ · requires WebKitGTK 4.1 · `sudo dnf install ./Shiftline-0.5.1-1.x86_64.rpm`)*
- Browse all builds, standalone portable `shiftline.exe`, and `SHA256SUMS` on the **[GitHub Releases page](https://github.com/tol8901/shiftline/releases/latest)**.

> **Privacy & IT note:** Shiftline stores all ticket data locally (`%LOCALAPPDATA%\Shiftline\data.json` on Windows, `~/Library/Application Support/Shiftline/data.json` on macOS, `~/.local/share/Shiftline/data.json` on Linux) and makes zero network connections. Includes optional scheduled local backups — encrypted `.slbak` or plain `.json` — to any folder you choose (see [BACKUP-RESTORE-SPEC.md](docs/BACKUP-RESTORE-SPEC.md) / [Wiki: Backup & Restore](https://github.com/tol8901/shiftline/wiki/Backup-and-Restore)). See also [PRIVACY.md](PRIVACY.md), [IT-SECURITY-SHEET.md](docs/IT-SECURITY-SHEET.md), and [LICENSE](LICENSE) (MIT).
>
> **Updating Shiftline:** Shiftline never auto-updates or checks the network in the background. To check for a newer release manually, open **Settings → Check for updates ↗** (opens GitHub Releases in your default browser while keeping Shiftline 100% offline), or click **Watch → Custom → Releases** on GitHub for release notifications. Installing a newer version over an existing install preserves all local ticket data (`data.json`).

### Step-by-Step Installation (Unsigned Open-Source Builds)

> **Why do Windows and macOS show a security warning?** Shiftline is a free, independent open-source project without a paid commercial code-signing certificate yet. Because the installers are currently unsigned, Windows Defender SmartScreen and macOS Gatekeeper display an *"unrecognized / unverified developer"* warning on first launch. Before running the installer, you can cryptographically verify that the file was built by this repository's official GitHub Actions pipeline using the [Verification](#verification) commands below.

<details>
<summary><strong>Windows 11 (x64) — Per-User Installer or Portable Executable</strong></summary>

#### Option A — Per-User Installer (`Shiftline_0.5.1_x64-setup.exe`, recommended, no admin rights required)

1. Download `Shiftline_0.5.1_x64-setup.exe` from the [GitHub Releases page](https://github.com/tol8901/shiftline/releases/latest) *(optional: verify its hash against `SHA256SUMS` or run `gh attestation verify`)*.
2. **If Microsoft Edge or Chrome blocks the download** (*"isn't commonly downloaded"*): click **`...` (More actions)** next to the file in your browser's Downloads bar → **Keep** → **Show more** → **Keep anyway**.
3. Double-click `Shiftline_0.5.1_x64-setup.exe`.
4. When **Windows Defender SmartScreen** shows **"Windows protected your PC"**:

   - Click **`More info`** (just under the warning text).
   - Confirm the App name is `Shiftline_0.5.1_x64-setup.exe`, then click **`Run anyway`**.

5. Complete the short setup wizard — Shiftline installs per-user under `%LOCALAPPDATA%\Programs\Shiftline` with **no administrator prompt**.
6. Launch **Shiftline** from the Start menu. *(If SmartScreen prompts once on first launch of the installed app, click **`More info`** → **`Run anyway`**.)*

#### Option B — Portable Executable (`shiftline.exe`, zero installation)

1. Download `shiftline.exe` from GitHub Releases and move it to a local folder (for example, `C:\Tools\Shiftline\`).
2. *(Recommended to clear the download zone flag cleanly)* Right-click `shiftline.exe` → **Properties** → check **`Unblock`** at the bottom of the **General** tab → **Apply** → **OK** (or run `Unblock-File .\shiftline.exe` in PowerShell).
3. Double-click `shiftline.exe` to launch *(if SmartScreen still prompts, click **`More info`** → **`Run anyway`**)*.

*Managed corporate Windows 11 endpoints:* If AppLocker, WDAC, or SmartScreen Group Policy blocks unsigned executables, share [docs/IT-SECURITY-SHEET.md](docs/IT-SECURITY-SHEET.md) and the `gh attestation verify` command with your IT/Security team for local allow-listing.

</details>

<details>
<summary><strong>macOS (Apple Silicon &amp; Intel — macOS 12 Monterey through macOS 15 Sequoia+)</strong></summary>

1. Download `Shiftline_0.5.1_universal.dmg` from the [GitHub Releases page](https://github.com/tol8901/shiftline/releases/latest) *(optional: verify with `shasum -a 256 -c SHA256SUMS --ignore-missing` or `gh attestation verify`)*.
2. Double-click `Shiftline_0.5.1_universal.dmg` to mount it, drag **`Shiftline.app`** into the **`Applications`** folder, and eject the disk image.
3. Open **Shiftline** once from **Applications**. macOS Gatekeeper will warn that Apple cannot verify the developer (or that the app cannot be checked for malicious software). Click **`Done`** / **`OK`** — do **not** click *Move to Trash*.
4. Allow Shiftline using **either** the System Settings GUI **or** Terminal:

   - **Option 1 — System Settings (macOS 15 Sequoia+ and macOS 13–14):**
     1. Open **System Settings** → **Privacy & Security**.
     2. Scroll down to the **Security** section — look for *"Shiftline was blocked to protect your Mac"*.
     3. Click **`Open Anyway`**, authenticate with Touch ID or your Mac password, then click **`Open`**.

     *(On macOS 12–14, you can also right-click `Shiftline.app` in Finder → **Open** → **Open**.)*

   - **Option 2 — Terminal (fastest — works on all macOS versions, including if macOS says the app *"is damaged"*):**

     ```bash
     xattr -cr /Applications/Shiftline.app
     open /Applications/Shiftline.app
     ```

     *(Clears the browser's `com.apple.quarantine` download attribute from the unsigned open-source app bundle.)*

5. All subsequent launches open normally with no warnings.

</details>

<details>
<summary><strong>Linux — Ubuntu / Debian (<code>.deb</code>)</strong></summary>

*Supported: Ubuntu 22.04 / 24.04 LTS, Debian 12+, Linux Mint, Pop!_OS (`x86_64`).*

1. Download `Shiftline_0.5.1_amd64.deb` from the [GitHub Releases page](https://github.com/tol8901/shiftline/releases/latest) *(optional: verify with `sha256sum -c SHA256SUMS --ignore-missing` or `gh attestation verify`)*.
2. Open a terminal in your Downloads folder and install via `apt` (automatically installs `libwebkit2gtk-4.1` and `libgtk-3` runtime dependencies):

   ```bash
   sudo apt update
   sudo apt install ./Shiftline_0.5.1_amd64.deb
   ```

   *(Keep the leading `./` so `apt` installs the local `.deb` file. Any `Download is performed unsandboxed as root` notice for a local file is harmless.)*

3. Launch **Shiftline** from your application launcher or run `shiftline` from a terminal.
4. *(Optional)* For desktop follow-up notifications, ensure `notify-send` is available: `sudo apt install libnotify-bin`.

</details>

<details>
<summary><strong>Linux — RHEL / Rocky / AlmaLinux / Fedora (<code>.rpm</code>)</strong></summary>

*Supported: RHEL 10, Rocky Linux 10, AlmaLinux 10, Fedora 40+ (`x86_64`, requires WebKitGTK 4.1).*

1. Download `Shiftline-0.5.1-1.x86_64.rpm` from the [GitHub Releases page](https://github.com/tol8901/shiftline/releases/latest) *(optional: verify with `sha256sum -c SHA256SUMS --ignore-missing` or `gh attestation verify`)*.
2. Open a terminal in your Downloads folder and install via `dnf`:

   ```bash
   sudo dnf install ./Shiftline-0.5.1-1.x86_64.rpm
   ```

   *(Because the `.rpm` is currently unsigned, if `dnf` refuses local unsigned packages under your system policy, verify `SHA256SUMS` / `gh attestation verify` first and install with `sudo dnf install --nogpgcheck ./Shiftline-0.5.1-1.x86_64.rpm`.)*

3. Launch **Shiftline** from your desktop application menu or run `shiftline` in a terminal.
4. *(Optional)* Ensure `libnotify` (`notify-send`) is installed for desktop follow-up notifications.

</details>

## Verification

Every Shiftline release publishes **GitHub Artifact Attestations** (SLSA build provenance) and **`SHA256SUMS`** checksums.

### 1. Verify Build Provenance (GitHub CLI)

Confirm that a downloaded installer or binary was built directly by this repository's official GitHub Actions release workflow:

```bash
gh attestation verify <downloaded-file> --repo tol8901/shiftline
```

### 2. Verify `SHA256SUMS` Checksums

Download `SHA256SUMS` from the same release alongside your installer, then verify the file hash:

```bash
# Linux
sha256sum -c SHA256SUMS --ignore-missing

# macOS
shasum -a 256 -c SHA256SUMS --ignore-missing
```

On Windows (PowerShell), compare the file hash against the matching entry in `SHA256SUMS`:

```powershell
Get-FileHash .\Shiftline_0.5.1_x64-setup.exe -Algorithm SHA256
```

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
| [USAGE-EXAMPLES.md](docs/USAGE-EXAMPLES.md) | Step-by-step usage examples, animated GIF screencasts, screenshots, and keyboard shortcut cheat sheet |
| [IT-SECURITY-SHEET.md](docs/IT-SECURITY-SHEET.md) | One-page Security & IT review fact sheet (zero-network, `%LOCALAPPDATA%` footprint, per-user install) |
| [PRIVACY.md](PRIVACY.md) | Privacy Policy (100% local-only, zero telemetry, zero network requests) |
| [SECURITY.md](SECURITY.md) | Vulnerability reporting policy (GitHub Security Advisories) and supported versions |
| [BACKUP-RESTORE-SPEC.md](docs/BACKUP-RESTORE-SPEC.md) | Local Backup & Restore specification (Encrypted `.slbak` & Unencrypted `.json`, scheduling, OS keyring, restore) |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Contributor guidelines, local testing, security rules, and safe PSA paste reporting |

<details>
<summary>Architecture, Specs &amp; Project Planning Docs</summary>

| File | Contents |
|---|---|
| [LICENSE](LICENSE) | MIT License |
| [SECURITY-STANDARDS.md](docs/SECURITY-STANDARDS.md) | Permanent security, SAST, Tauri perimeter, and safe file I/O guardrails |
| [REQUIREMENTS.md](docs/REQUIREMENTS.md) | Functional and non-functional requirements with IDs, priorities and acceptance criteria |
| [DATA-MODEL.md](docs/DATA-MODEL.md) | Entities, fields, shift logic, storage file and JSON format |
| [PASTE-PARSING.md](docs/PASTE-PARSING.md) | How a pasted line becomes a ticket, plus the test cases |
| [UI-SPEC.md](docs/UI-SPEC.md) | Layout, interactions, colours, keyboard shortcuts, sound, handover text |
| [ROADMAP.md](docs/ROADMAP.md) | Phases, technology choice, risks and open questions |
| [WINDOWS-11-BEST-PRACTICES.md](docs/WINDOWS-11-BEST-PRACTICES.md) | Windows 11 desktop engineering standards, security, NTFS persistence, packaging and QA |
| [RELEASE-PROCESS.md](docs/RELEASE-PROCESS.md) | Build, testing, packaging, and signing release runbook |
| [packaging/README.md](docs/packaging/README.md) | Windows distribution assets (Microsoft Store MSIX, Winget, Scoop) |
| [PRODUCT-MATURITY-AND-LAUNCH-PLAN.md](docs/PRODUCT-MATURITY-AND-LAUNCH-PLAN.md) | Product maturity scorecard, self-test checklist, and phased launch roadmap |
| [SIGNPATH-APPLICATION-NOTES.md](docs/SIGNPATH-APPLICATION-NOTES.md) | SignPath Foundation open-source code signing notes and re-application criteria |
| [LAUNCH-OUTREACH-TEMPLATES.md](docs/LAUNCH-OUTREACH-TEMPLATES.md) | Beta-tester outreach and community soft-launch templates |
| [architecture/OVERVIEW.md](docs/architecture/OVERVIEW.md) | Architecture overview, CSP/locality boundaries, and Tauri 2 map |
| [architecture/IPC-CONTRACT.md](docs/architecture/IPC-CONTRACT.md) | Typed Rust ↔ WebView2 IPC command and event contract |
| [architecture/STATE-AND-STORAGE.md](docs/architecture/STATE-AND-STORAGE.md) | State model, persistence, corruption recovery, and shift/follow-up engine |
| [architecture/UI-AND-INTERACTION.md](docs/architecture/UI-AND-INTERACTION.md) | Fluent theming, rendering, modal stacking, shortcuts, drag-and-drop, and Web Audio chime |
| [architecture/PASTE-PIPELINE.md](docs/architecture/PASTE-PIPELINE.md) | Paste parser regexes, 3-stage precedence, staging reconciliation, and commit rules |

</details>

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
