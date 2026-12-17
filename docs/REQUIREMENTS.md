# Requirements

Priority: **Must** = needed for the Windows MVP · **Should** = wanted in the MVP if time allows · **Could** = later.
Phase: **POC** = HTML prototype · **MVP** = Windows 11 app · **Later** = after MVP.

---

## 1. Functional requirements

### 1.1 Customers

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| FR-C1 | Create a customer by name. | Must | POC |
| FR-C2 | Rename a customer. | Must | POC |
| FR-C3 | Delete a customer. If it has tickets, ask whether to move them to **Unassigned** or delete them too. | Must | POC |
| FR-C4 | A built-in **Unassigned** group always exists. It cannot be renamed or deleted. | Must | POC |
| FR-C5 | Customers are shown as collapsible groups. The collapsed/expanded state is remembered. | Must | POC |
| FR-C6 | Customers are sorted alphabetically by default; manual drag order is optional. | Should (manual order: Could) | MVP |
| FR-C7 | Each customer group header shows counts: open tickets, not checked this shift, action required. | Must | POC |
| FR-C8 | A new customer can be created directly from any customer dropdown ("+ New customer…"), without leaving the current task. | Must | POC |

**Acceptance (FR-C3):** deleting a customer with 3 tickets and choosing "Move to Unassigned" leaves 3 tickets in Unassigned with all other fields unchanged.

### 1.2 Adding tickets (paste)

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| FR-P1 | Paste one or many lines of plain text to add tickets (Ctrl+V anywhere outside a text field, or via a "Paste tickets" button). | Must | POC |
| FR-P2 | Each line is parsed into **ticket number** and **header** according to [PASTE-PARSING.md](PASTE-PARSING.md). The app has no PSA-specific logic. | Must | POC |
| FR-P3 | Before importing, a **paste preview** shows every line with its parsed number, header and result: *New*, *Update header*, *Already exists*, *Reopen (completed)*, *Skipped (no number)*. | Must | POC |
| FR-P4 | The paste preview has a **customer dropdown** that applies to all new tickets in that paste. It defaults to the customer currently selected in the sidebar, otherwise Unassigned. | Must | POC |
| FR-P5 | The customer can be overridden per line in the preview. | Should | MVP |
| FR-P6 | Duplicates are detected by normalised ticket number (see parsing doc). An existing open ticket is never duplicated; only its header may be updated. | Must | POC |
| FR-P7 | A completed ticket pasted again is offered for **reopening** (checked by default in the preview). | Must | POC |
| FR-P8 | A quick-add box ("Add a ticket line…") at the top of the list accepts a single typed line, using the same parser, into the current customer. | Must | POC |
| FR-P9 | The original pasted line is stored unchanged (`rawLine`) so a wrong parse can be corrected. | Should | POC |
| FR-P10 | New tickets get status **Action required** and are **not checked** this shift. | Must | POC |

**Acceptance (FR-P1–P6):** pasting 5 lines where 1 is an existing open ticket with a changed header and 1 has no number produces: 3 New, 1 Update header, 1 Skipped. After import there are exactly 3 more tickets.

### 1.3 Ticket details and editing

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| FR-T1 | Selecting a ticket opens a detail pane (like To Do) showing all its fields. | Must | POC |
| FR-T2 | Edit ticket number and header. Changing the number to one that already exists is refused with a message. | Must | POC |
| FR-T3 | **Customer dropdown** in the detail pane to assign or change the customer at any time. | Must | POC |
| FR-T4 | Drag a ticket onto a customer in the sidebar to move it there. | Should | MVP |
| FR-T5 | **Next action**: multi-line plain text describing what needs to be done. Shown as one line under the header in the list. | Must | POC |
| FR-T6 | **Notes**: multi-line plain text for anything else. Not shown in the list. | Should | POC |
| FR-T7 | **Follow-up at**: optional date and time. When reached, the ticket shows a "due" marker. | Should | MVP |
| FR-T8 | Windows notification when a follow-up time is reached (local notification only). | Could | Later |
| FR-T9 | Copy actions: copy ticket number; copy the full line ("number header"). | Must | POC |
| FR-T10 | All edits save automatically; there is no Save button. | Must | POC |
| FR-T11 | Delete a ticket permanently (with confirmation). | Must | POC |

### 1.4 Status and "checked this shift"

Two independent dimensions. See [DATA-MODEL.md](DATA-MODEL.md#shift-logic) for the logic.

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| FR-S1 | Each open ticket has exactly one **status**: Action required (red), Waiting (amber), Scheduled (blue), Monitoring (grey). | Must | POC |
| FR-S2 | Status is changed with one click (in the list or the detail pane) or one key (`1`–`4`). | Must | POC |
| FR-S3 | Each ticket shows whether it has been **checked this shift**. Toggling it takes one click or one key (`Space`). | Must | POC |
| FR-S4 | Changing a ticket's status, next action or notes does **not** automatically mark it as checked. Checking is always deliberate. | Must | POC |
| FR-S5 | Marking checked or changing status **never reorders the list**. Rows stay in place so that a top-to-bottom sweep is not disturbed. | Must | POC |
| FR-S6 | A "Mark all checked" action exists per customer group (with confirmation). | Could | MVP |

### 1.5 Shifts

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| FR-SH1 | A **Start shift** action begins a new shift. From that moment every ticket counts as not checked. | Must | POC |
| FR-SH2 | The shift **never ends or resets automatically**, not at midnight and not on app restart. Checked markers stay valid until the next Start shift. | Must | POC |
| FR-SH3 | Setting: **usual shift start time** (e.g. 16:00). On app launch or wake, if the current shift started on an earlier calendar day *and* the current time is at or after the usual start time, the app shows a banner: "Start a new shift?" with [Start shift] and [Not now]. It never starts a shift without the user. | Must | MVP (POC: button only) |
| FR-SH4 | The top bar shows when the current shift started and progress: "Checked 12 of 30". | Must | POC |
| FR-SH5 | Starting a shift asks for confirmation if any tickets are still unchecked. | Should | POC |

**Acceptance (FR-SH2):** with the shift started at 16:00 on day 1, tickets checked at 23:50 are still shown as checked at 00:30 on day 2 and after restarting the app. They show as unchecked only after Start shift is used.

### 1.6 Completing tickets

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| FR-D1 | Complete a ticket by hand (click the complete control or press `Ctrl+Enter`). | Must | POC |
| FR-D2 | Completing plays a short **completion sound** and a brief strike-through/fade animation before the ticket leaves the list. | Must | POC |
| FR-D3 | The completion sound is **original** to this app (not copied from Microsoft To Do or any other product), similar in feel: short, bright, pleasant. | Must | POC |
| FR-D4 | Setting to turn the completion sound off. | Must | POC |
| FR-D5 | After completing, a toast offers **Undo** for about 5 seconds. | Should | POC |
| FR-D6 | Completed tickets are listed in a **Completed** view, newest first, and can be reopened (back to their customer, status kept, not checked). | Must | POC |
| FR-D7 | "Clear completed" permanently deletes all completed tickets (with confirmation). | Must | POC |
| FR-D8 | Optional automatic removal of completed tickets older than N days (default: off). | Could | MVP |

### 1.7 Views, search and handover

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| FR-V1 | Smart views in the sidebar, each with a count: **All open**, **Not checked this shift**, **Action required**, **Waiting**, **Follow-up due**, **Completed**. | Must (Follow-up due: Should) | POC |
| FR-V2 | Selecting a customer shows only that customer's tickets. | Must | POC |
| FR-V3 | Search box filters by ticket number, header, next action and customer name as you type. `Ctrl+F` or `/` focuses it. | Must | POC |
| FR-V4 | **Shift handover**: generate a plain-text summary of open tickets grouped by customer (format in UI-SPEC) and copy it to the clipboard. | Should | POC |
| FR-V5 | Keyboard navigation of the whole list (see shortcut table in UI-SPEC). | Must | POC |

### 1.8 Data management

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| FR-M1 | **Export** all data to a JSON file chosen by the user. Default file name: `shiftline-export-YYYY-MM-DD.json` (the repo's `.gitignore` relies on this prefix). Backups use `shiftline-backup-…json`. | Must | POC |
| FR-M2 | **Import** from such a file, replacing current data after confirmation. | Must | POC |
| FR-M3 | Automatic local backup: once per shift start, write a copy to a local backup folder and keep the last 10. | Should | MVP |
| FR-M4 | Show the data file location in Settings with an "Open folder" button. | Should | MVP |

---

## 2. Non-functional requirements

### 2.1 Privacy and locality (mandatory)

| ID | Requirement |
|---|---|
| NFR-L1 | **All data stays on the local machine.** The app makes **no network connections** of any kind: no sync, no telemetry, no crash reporting, no analytics, no update checks, no web fonts, no CDNs. |
| NFR-L2 | The desktop app enforces NFR-L1 technically, e.g. a strict Content Security Policy (`default-src 'self'`, no `connect-src` to remote hosts) and no network-capable plugins enabled. |
| NFR-L3 | Default data location is the user's local, non-roaming app data folder (Windows: `%LOCALAPPDATA%\Shiftline\`). |
| NFR-L4 | If the user chooses a data or backup folder inside a cloud-synced location (OneDrive, OneDrive for Business, Dropbox, Google Drive, iCloud), the app shows a clear warning that data would leave the machine, and requires explicit confirmation. |
| NFR-L5 | Updates are installed manually from a file the user obtains. The app never downloads anything. |
| NFR-L6 | The POC stores data only in the browser's local storage on the PC and loads no external resources. It is opened from a local file. |

### 2.2 Reliability

| ID | Requirement |
|---|---|
| NFR-R1 | Every change is saved within 1 second. Closing the app or a crash loses at most the last second of typing. |
| NFR-R2 | Writes are atomic (write to a temporary file, then rename), so a crash can never leave a half-written data file. |
| NFR-R3 | If the data file is unreadable, the app does not overwrite it. It offers to restore the latest backup and keeps the broken file renamed for inspection. |
| NFR-R4 | The data file carries a `schemaVersion`; newer app versions migrate older files automatically after making a backup. |

### 2.3 Performance

| ID | Requirement |
|---|---|
| NFR-P1 | Smooth with 100 customers and 1,000 tickets (open and completed combined). |
| NFR-P2 | App ready to use within 2 seconds of launch on a typical company laptop. |
| NFR-P3 | Parsing and previewing a paste of 200 lines takes under 1 second. |

### 2.4 Usability and accessibility

| ID | Requirement |
|---|---|
| NFR-U1 | Every frequent action is reachable by keyboard. |
| NFR-U2 | Colour is never the only signal: each status also has an icon or text label, and checked has a ✓ mark. |
| NFR-U3 | Follows the Windows light/dark theme. |
| NFR-U4 | UI text in English; dates and times follow the Windows regional format. |
| NFR-U5 | Visual style close to Windows 11 / Microsoft To Do (clean, Segoe UI, rounded corners) so it feels familiar. |

### 2.5 Installation (Windows MVP)

| ID | Requirement |
|---|---|
| NFR-I1 | Installs per user without admin rights (or runs as a portable executable). |
| NFR-I2 | Installer size target: under 20 MB. |
| NFR-I3 | Code-signed if possible, to avoid SmartScreen warnings and ease approval by company IT. |
