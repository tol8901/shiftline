# Shiftline — Usage Examples & Visual Walkthrough

> **Navigation:** [Overview](../README.md) · **Usage Examples & GIFs** · [Download](../README.md#download-windows-11-macos--linux) · [Verification](../README.md#verification) · [IT Security Sheet](IT-SECURITY-SHEET.md) · [Discussions](https://github.com/tol8901/shiftline/discussions)

All screenshots and animated GIFs below show the real **Shiftline** UI loaded with built-in fictional demo data (`Contoso`, `Fabrikam`, `Northwind` — zero real customer data).

---

## Quick Tour (15-Second Workflow)

![Shiftline 5-step Quick Tour animated screencast](assets/shiftline-quick-tour.gif)

1. **Paste (`Ctrl+V` / `⌘V`):** Copy ticket lines from any PSA and paste directly anywhere in Shiftline.
2. **Group by Customer:** Review all open tickets grouped cleanly by customer with a live shift progress bar.
3. **Triage in the Detail Pane:** Set a status (`1`–`4`), write your **Next action**, and schedule a follow-up reminder.
4. **Mark Checked (`Space`):** Track which tickets you already reviewed **this shift** — independent of midnight.
5. **Handover (`H`):** Generate a clean plain-text shift handover summary ready to copy into Teams, Slack, email, or your PSA.

---

## Example 1: Pasting & Reconciling Tickets from Any PSA

Shiftline deliberately has **no PSA API integration** — you copy rows from Autotask, ConnectWise Manage, HaloPSA, ServiceNow, Zendesk, Freshdesk, or Jira and press **`Ctrl+V`** (`⌘V` on macOS).

![Pasting and reconciling tab-separated PSA tickets](assets/usage-paste-and-reconcile.gif)

### Sample Anonymized Input (Tab-Separated PSA Grid)

```text
T20261218.0001	Contoso	Switch port flapping on Floor 2	Open
T20261217.0042	Contoso	Printer offline in Warsaw office	In Progress
T20261215.0003	Contoso	Reset MFA for M. Kowalski (reopened)	Reopened
INC-7741	Fabrikam	Teams Rooms audio echo in Boardroom B	New
```

### What Happens in the Paste Preview Modal

![Paste Preview modal with tab-column selector and reconciliation badges](assets/usage-paste-modal.png)

- **Smart Reconciliation:**
  - **`+ New`** — Ticket is not yet in Shiftline; will be imported as *Action required* and *Unchecked*.
  - **`• Exists`** — Already open in Shiftline; skipped automatically so your existing **Next action**, **Notes**, and **Checked** status are never overwritten.
  - **`↺ Reopen`** — Previously completed ticket appeared in your PSA again; check the box to reopen it cleanly.
- **Tab-Column Memory:** If your PSA puts Customer in Column 2 and Ticket Title in Column 3, pick **Col 3** once in the **Header column** dropdown — Shiftline remembers your choice automatically for future pastes with the same column count.
- **Plain-Text Lines Also Work:** You can also paste simple one-line entries like `T20261218.0001 - Switch port flapping` or `INC-7741: Teams Rooms audio echo`, or press **`N`** to quick-add a single line.

---

## Example 2: Customer Grouping, Statuses & "Checked This Shift"

| Dark Theme | Light Theme |
|---|---|
| ![Shiftline Dark Theme](assets/shiftline-dark.png) | ![Shiftline Light Theme](assets/shiftline-light.png) |

- **Status Hotkeys (`1`–`4`):** Select any ticket and press **`1`** (*Action required*), **`2`** (*Waiting*), **`3`** (*Scheduled*), or **`4`** (*Monitoring*). Changing status never jumps the ticket out of position and never marks it checked automatically.
- **Shift-Scoped Checking (`Space`):** Press **`Space`** to toggle **Checked this shift**. Unlike generic to-do apps, your checked markers **survive midnight** and reset only when *you* click **Start shift** (which also creates a local crash-recovery snapshot first).
- **Drag-and-Drop Reordering:** Drag a ticket row onto any customer in the left sidebar to reassign it, or drag rows within a group to order your personal priorities.

---

## Example 3: Fast Search, Smart Views, Follow-Ups & Undo

- **Instant Search (`/` or `Ctrl+F` / `⌘F`):** Filters live across ticket number, header, next action, customer name, collapsed groups, and completed tickets. Press **`Esc`** to clear.
- **Smart Views (Left Sidebar):** Jump straight to **Not checked this shift**, **Action required**, **Waiting**, **Follow-up due**, or **Completed**.
- **Follow-Up Timers:** In the Detail Pane, click **`+1h`**, **`+3h`**, or **`Tomorrow 09:00`** (or pick any exact date/time). When a follow-up comes due, Shiftline highlights the row and can send a local OS notification.
- **Complete with Undo (`Ctrl+Enter` / `⌘Enter`):** Completes the selected ticket with an optional subtle chime and shows an **Undo** toast in case you hit it by mistake.

---

## Example 4: Generating an End-of-Shift Handover Summary

Press **`H`** (or click **Handover**) at the end of your shift to generate a structured plain-text summary grouped by customer:

![Shift Handover modal](assets/usage-handover-modal.png)

- By default, **Monitoring** tickets and private **Notes** are excluded so the handover stays focused on actionable items and next steps.
- Toggle **Include Monitoring tickets** or **Include Notes** if needed, tweak any line directly in the editable box, and click **Copy**.

---

## Example 5: Settings & Custom PSA Regex Patterns

Click **Settings** in the bottom-left sidebar to configure your shift start time, theme (`System`, `Light`, `Dark`), customer sort order, completion sound, and custom PSA regex patterns:

![Shiftline Settings modal](assets/usage-settings-modal.png)

If your ticketing system uses a non-standard ticket ID format, add a regex with named groups `(?<number>...)` and optional `(?<header>...)`, then verify it immediately with the built-in **Test a line** box:

```regex
^(?<number>CASE-\d{5,})\s*\|\s*(?<header>.+)$
```

---

## Example 6: Opt-In Local Backup & Restore (`.slbak` / `.json`)

Shiftline stores live state strictly on your local workstation (`%LOCALAPPDATA%\Shiftline\data.json` on Windows, `~/Library/Application Support/Shiftline/data.json` on macOS, `~/.local/share/Shiftline/data.json` on Linux). Optional **Backup & Restore** is **Off** by default and stays 100% local (zero cloud APIs).

![Local Backup & Restore animated walkthrough](assets/usage-backup-and-restore.gif)

### Choosing Your Backup Format

![Export Backup dialog with Encrypted .slbak and generated Recovery Key](assets/usage-backup-modal.png)

| Mode | Extension | Protection | Best For |
|---|---|---|---|
| **Encrypted *(Recommended default)*** | `.slbak` | Pure-Rust `Argon2id` + `XChaCha20-Poly1305` authenticated encryption; zero customer/ticket metadata in filenames or headers | Exporting to synced folders (OneDrive, Dropbox, iCloud, Google Drive), USB drives, or migrating across Windows/macOS/Linux |
| **Unencrypted** | `.json` | Plain readable JSON with `SHA-256` integrity checksum + explicit plaintext warning | Already-encrypted local volumes or manual inspection |

- **Recovery Key or Passphrase:** Generate a high-entropy Recovery Key (`SHFT-XXXX-XXXX-XXXX-XXXX`) or enter your own passphrase. Store it in your password manager — because Shiftline is 100% offline, lost secrets cannot be recovered.
- **Scheduled Local Backups:** Optionally enable daily or on-new-shift backups inside **Settings → Scheduled Local Backups**. On encrypted schedules, Shiftline can cache your secret locally in your OS credential store (Windows Credential Manager, macOS Keychain, or Linux Secret Service).

---

## Keyboard Shortcuts Cheat Sheet

| Action | Windows / Linux | macOS |
|---|---|---|
| Move selection up / down | `↑` / `↓` | `↑` / `↓` |
| Collapse / expand customer group | `←` / `→` | `←` / `→` |
| Toggle **Checked this shift** | `Space` | `Space` |
| Set status (Action / Waiting / Scheduled / Monitoring) | `1` / `2` / `3` / `4` | `1` / `2` / `3` / `4` |
| Edit **Next action** | `Enter` | `Enter` |
| Complete selected ticket | `Ctrl+Enter` | `⌘Enter` |
| Paste ticket lines (opens Preview) | `Ctrl+V` | `⌘V` |
| Focus quick-add input | `N` | `N` |
| Search tickets | `/` or `Ctrl+F` | `/` or `⌘F` |
| Copy ticket number | `C` | `C` |
| Move ticket to customer | `M` | `M` |
| Open **Shift handover** modal | `H` | `H` |
| Delete ticket | `Delete` | `Delete` |
| Close modal / clear search / deselect | `Esc` | `Esc` |

---

Have a PSA paste format that doesn't parse cleanly, or a shift workflow question?
- Share **anonymized** sample lines via the **[PSA Paste Format issue template](../.github/ISSUE_TEMPLATE/psa_paste_format.yml)**
- Join **[GitHub Discussions](https://github.com/tol8901/shiftline/discussions)**
