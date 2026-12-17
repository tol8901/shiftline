# UI specification

The look and feel follows Microsoft To Do and Windows 11: three panes, clean lists, Segoe UI, rounded corners, light/dark theme from Windows.

## Layout

```
┌──────────────────┬───────────────────────────────────────────┬────────────────────────┐
│ SIDEBAR          │ TOP BAR                                   │ DETAIL PANE            │
│                  │ Shift started Tue 15 Dec 16:02            │ (when a ticket is      │
│ 🔍 Search        │ ███████░░░░ Checked 12 of 30  [Start shift]│  selected)             │
│                  ├───────────────────────────────────────────┤                        │
│ ▸ All open   30  │ All open                 [Paste] [Handover]│ T20261215.0042  [⧉]   │
│ ▸ Not checked 18 │ + Add a ticket line…                      │ Printer offline in     │
│ ▸ Action req. 9  │                                           │ Warsaw office          │
│ ▸ Waiting     7  │ ▾ Contoso          8 open · 3 ○ · 2 ●     │                        │
│ ▸ Follow-up   2  │ ┃○ T20261215.0042  Printer offline…   ⏰17:00│ Customer [Contoso   ▾] │
│ ▸ Completed  41  │ ┃   → Call Anna after 17:00               │                        │
│ ──────────────── │ ┃✓ T20261214.0107  New user: J. Nowak     │ Status                 │
│ CUSTOMERS        │ ┃   → Waiting for licence approval        │ [●Action][Wait][Sched] │
│   Unassigned  1  │ ▾ Fabrikam         5 open · 1 ○ · 0 ●     │ [Monitor]              │
│   Contoso     8  │ ┃✓ T20261213.0011  Backup failed NAS      │                        │
│   Fabrikam    5  │ ...                                       │ [✓ Checked 16:15]      │
│   Northwind  16  │                                           │                        │
│ + New customer   │                                           │ Next action            │
│                  │                                           │ ┌────────────────────┐ │
│ ⚙ Settings       │                                           │ │Call Anna after ... │ │
│                  │                                           │ └────────────────────┘ │
│                  │                                           │ Follow-up [15.12 17:00]│
│                  │                                           │ Notes  ┌─────────────┐ │
│                  │                                           │        └─────────────┘ │
│                  │                                           │ [Complete ✔]  [🗑]     │
└──────────────────┴───────────────────────────────────────────┴────────────────────────┘
```

Group header counts: `8 open · 3 ○ (not checked) · 2 ● (action required)`.

## Ticket row

```
┃ ○  T20261215.0042   Printer offline in Warsaw office          ⏰ 17:00   ◯
┃    → Call Anna after 17:00
```

| Element | Meaning |
|---|---|
| `┃` left bar | Status colour (red / amber / blue / grey) |
| `○` / `✓` | Checked this shift. Click to toggle. Unchecked rows have **bold** text; checked rows have normal weight and a green ✓ |
| Number | Monospace, so numbers line up |
| Header | Truncated with ellipsis; full text in the detail pane and tooltip |
| `→` line | First line of Next action, muted colour. Hidden if empty |
| `⏰ 17:00` | Follow-up time. Turns red with "Due" when reached |
| `◯` at the right | **Complete** control, like the round checkbox in To Do |

**Visual rule:** "not checked" must stand out more than "checked", because during a sweep the eye is looking for what is left.

**Order rule (FR-S5):** rows never move when checked or when their status changes. New tickets are added at the bottom of their customer group. Manual drag reordering within a group is optional (Could).

## Colours

| Status | Light theme | Dark theme | Icon |
|---|---|---|---|
| Action required | `#C42B1C` | `#FF99A4` | ● |
| Waiting | `#BC6C00` | `#FCE100` | ⏸ |
| Scheduled | `#0F6CBD` | `#4CC2FF` | ⏰ |
| Monitoring | `#8A8A8A` | `#9A9A9A` | 👁 |
| Checked ✓ | `#107C10` | `#6CCB5F` | ✓ |

Based on the Windows 11 / Fluent palette. Colour is never the only signal (NFR-U2).

## Paste preview dialog

```
┌ Paste tickets ─────────────────────────────────────────────────┐
│ Add new tickets to:  [Contoso                          ▾]       │
│                                                                 │
│  Result          Number            Header                       │
│  ✚ New           T20261215.0042    Printer offline              │
│  ✚ New           T20261215.0051    Outlook keeps asking for pw  │
│  ✎ Update        T20261214.0107    New user: J. Nowak (+licence)│
│  ↺ Reopen  [✓]   T20261201.0003    Backup failed NAS            │
│  ⊘ Skipped       —                 "call back customer"         │
│                                                                 │
│                    2 new · 1 update · 1 reopen · 1 skipped      │
│                                        [Cancel]  [Import (4)]   │
└─────────────────────────────────────────────────────────────────┘
```

- `Enter` = Import, `Esc` = Cancel.
- The customer dropdown includes "+ New customer…" (FR-C8).

## Keyboard shortcuts

Shortcuts apply when the focus is not in a text field (except those using Ctrl).

| Key | Action |
|---|---|
| `↑` / `↓` | Move selection |
| `←` / `→` | Collapse / expand the current customer group |
| `Space` | Toggle checked this shift |
| `1` `2` `3` `4` | Status: Action / Waiting / Scheduled / Monitoring |
| `Enter` | Edit Next action of the selected ticket |
| `Ctrl+Enter` | Complete the selected ticket |
| `Ctrl+V` | Paste tickets (opens the preview) |
| `N` | Focus "Add a ticket line…" |
| `Ctrl+F` or `/` | Search |
| `C` | Copy the ticket number |
| `M` | Move to customer (opens the customer dropdown) |
| `H` | Shift handover text |
| `Esc` | Close dialog / clear search / leave a text field |
| `Delete` | Delete the ticket (with confirmation) |

Single-letter shortcuts are used instead of Ctrl combinations such as Ctrl+N, Ctrl+H and Ctrl+Shift+C, because the browser reserves those in the HTML POC. The desktop app keeps the same keys for consistency.

## Completion sound and animation

- **Trigger:** completing a ticket (FR-D1).
- **Sound:** an **original** short, bright two-note rising chime (about 250–400 ms), in the spirit of Microsoft To Do's completion sound but not a copy of it. Microsoft's sound file must not be used. Options: synthesise it in code (Web Audio API), or use a self-made or royalty-free sound file shipped with the app.
- **Volume:** follows the system volume; off switch in Settings (FR-D4).
- **Animation:** the complete circle fills with a ✔ (about 150 ms), the row text gets a strike-through, then the row fades and collapses (about 300 ms). The toast "Completed T20261215.0042 · Undo" appears for 5 seconds.

## Shift handover text (FR-V4)

Plain text, ready to paste into Teams, email or the PSA:

```
Shift handover – Tue 15.12.2026, 23:55
Open: 30 · Action required: 9 · Not checked this shift: 2

== Contoso (8) ==
[ACTION]    T20261215.0042  Printer offline in Warsaw office
            → Call Anna after 17:00, check print spooler
[WAITING]   T20261214.0107  New user: J. Nowak
            → Waiting for licence approval
...

== Fabrikam (5) ==
...
```

The dialog shows the text in an editable box with a [Copy] button. Options: include Monitoring tickets (default off) and include Notes (default off).

## Empty states

| Where | Text |
|---|---|
| No tickets at all | "Copy ticket lines from your ticketing system and press Ctrl+V here." |
| Smart view empty | e.g. Not checked: "Everything checked this shift ✓" |
| No selection (detail pane) | Short keyboard shortcut cheat sheet |

## Settings screen

- Usual shift start time
- Completion sound on/off (with a ▶ preview)
- Custom parse patterns (list, with a "test a line" box showing the parse result)
- Auto-remove completed after N days (off / number)
- Data file location (read-only path, [Open folder]); backup folder (with the cloud-sync warning, NFR-L4)
- Export / Import
- Theme: System / Light / Dark
