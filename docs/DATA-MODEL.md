# Data model

The app keeps **current state only**: no history, no audit log.

## Entities

```
Customer 1 ──── * Ticket
(Unassigned is not stored; a ticket with customerId = null is Unassigned.)
```

### Customer

| Field | Type | Notes |
|---|---|---|
| `id` | string (UUID) | |
| `name` | string | Required, unique (case-insensitive), trimmed |
| `collapsed` | boolean | Group collapsed in the list |
| `sortOrder` | number | Used only if manual ordering is enabled |
| `createdAt` | ISO 8601 timestamp | |

### Ticket

| Field | Type | Notes |
|---|---|---|
| `id` | string (UUID) | Internal id; never shown |
| `number` | string | As parsed, e.g. `T20261215.0042`. Required |
| `numberKey` | string | Normalised number for duplicate detection (see [PASTE-PARSING.md](PASTE-PARSING.md#normalisation)) |
| `header` | string | May be empty; shown as "(no title)" |
| `rawLine` | string | The original pasted/typed line |
| `customerId` | string \| null | null = Unassigned |
| `status` | enum | `action` · `waiting` · `scheduled` · `monitoring` |
| `nextAction` | string | Multi-line plain text |
| `notes` | string | Multi-line plain text |
| `followUpAt` | ISO 8601 timestamp \| null | |
| `checkedAt` | ISO 8601 timestamp \| null | When last marked checked |
| `completedAt` | ISO 8601 timestamp \| null | null = open |
| `sortOrder` | number | Position within its customer group |
| `createdAt` | ISO 8601 timestamp | |
| `updatedAt` | ISO 8601 timestamp | |

### Status values

| Value | Label | Colour | Meaning |
|---|---|---|---|
| `action` | Action required | Red | I must do something |
| `waiting` | Waiting | Amber | Waiting on the customer, a vendor or a colleague |
| `scheduled` | Scheduled | Blue | Planned for a specific time (often with `followUpAt`) |
| `monitoring` | Monitoring | Grey | Nothing to do; just keep an eye on it |

## Shift logic

The shift is stored as a single timestamp:

```
shift.startedAt
```

A ticket is **checked this shift** when:

```
ticket.checkedAt != null  AND  ticket.checkedAt >= shift.startedAt
```

Consequences:

- **Start shift** only sets `shift.startedAt = now`. No ticket is modified; every earlier `checkedAt` simply becomes "older than this shift".
- Midnight, restarts and sleep change nothing. The state stays exactly as it was until the next Start shift — avoiding the midnight rollover of calendar-day to-do apps so shift progress is preserved past 24:00.
- Unchecking a ticket sets `checkedAt = null`.
- Reopening a completed ticket sets `checkedAt = null` and `completedAt = null`.

### New-shift prompt (FR-SH3)

On app launch or on resume from sleep:

```
if  date(shift.startedAt) < today
and now >= today at settings.usualShiftStart
then show banner "Start a new shift?"   (never start automatically)
```

"Not now" hides the banner until the next launch or resume.

Example with usual start 16:00:

| Moment | Banner? | Why |
|---|---|---|
| Day 1, 16:05, shift started day 1 16:02 | No | Shift is from today |
| Day 2, 00:30 (still working) | No | Before 16:00 on day 2 |
| Day 2, 10:00 | No | Before 16:00 |
| Day 2, 15:58 (arriving early) | No (user can press Start shift) | Before 16:00 |
| Day 2, 16:01 | Yes | New day and past usual start |

## Settings

| Key | Type | Default |
|---|---|---|
| `usualShiftStart` | `HH:mm` | `16:00` (to be confirmed) |
| `completionSound` | boolean | `true` |
| `followUpNotifications` | boolean | `true` (local Windows 11 notifications when follow-up time is reached, `FR-T8`) |
| `customerSortMode` | `'alpha' \| 'manual'` | `'alpha'` (`FR-C6`; switches to `'manual'` on sidebar drag reorder) |
| `customParsePatterns` | string[] (regex) | `[]` |
| `tabHeaderColumns` | `{ [colCount]: number }` | `{}` (remembered 0-based header column index per tab-separated column count) |
| `autoRemoveCompletedDays` | number \| null | `null` (off) |
| `theme` | `'system' \| 'light' \| 'dark'` | `'system'` |
| `unassignedCollapsed` | boolean | `false` (remembered collapsed state for built-in Unassigned group) |
| `backupFolder` | path | `%LOCALAPPDATA%\Shiftline\backups` (Windows MVP) |

## Storage

### Desktop Storage (Windows, macOS & Linux)

```
<OS Local App Data>/Shiftline/
    data.json                ← live state (customers, tickets, shift, portable settings)
    data.pre-restore.json    ← automatic local safety copy created right before any backup restore
    window-state.json        ← machine-local window geometry (excluded from backups)
    backup-config.json       ← machine-local scheduled backup settings & last-run metadata (excluded from backups)
    backups/
        shiftline-backup-2026-12-15T1602.json   (local shift-start crash snapshots; last 10 kept)
```

Optional user-configured portable backups (opt-in, `Off` by default) are written to a user-selected directory as immutable timestamped files (last 15 kept):
- **Encrypted (`.slbak`, recommended default):** `shiftline-YYYY-MM-DD_HHMMSS.slbak` — versioned JSON envelope (`format: "shiftline-backup"`, `version: 1`, `encrypted: true`) containing `Argon2id` KDF parameters, random salt, `XChaCha20-Poly1305` random nonce, and encrypted gzip-compressed portable state payload (machine-specific paths such as `backupFolder` are stripped).
- **Unencrypted (`.json`, opt-in):** `shiftline-YYYY-MM-DD_HHMMSS.json` — versioned JSON envelope (`format: "shiftline-backup"`, `version: 1`, `encrypted: false`) containing `checksum_sha256` and plaintext portable `payload` (`data` + `preferences`).

A single JSON file is enough at this scale (about 1,000 tickets, well under 1 MB). It is easy to back up, inspect and migrate. SQLite remains an option if the data grows significantly.

### POC

Browser `localStorage`, key `shiftline`, same JSON structure. Export/Import uses the same file format, so POC data can be carried into the Windows app.

## JSON example

```json
{
  "schemaVersion": 1,
  "shift": { "startedAt": "2026-12-15T16:02:11+01:00" },
  "settings": {
    "usualShiftStart": "16:00",
    "completionSound": true,
    "customParsePatterns": [],
    "autoRemoveCompletedDays": null,
    "theme": "system",
    "unassignedCollapsed": false
  },
  "customers": [
    { "id": "c-7f3a", "name": "Contoso", "collapsed": false, "sortOrder": 0,
      "createdAt": "2026-12-10T16:20:00+01:00" }
  ],
  "tickets": [
    {
      "id": "t-91bc",
      "number": "T20261215.0042",
      "numberKey": "T20261215.0042",
      "header": "Printer offline in Warsaw office",
      "rawLine": "T20261215.0042 - Printer offline in Warsaw office",
      "customerId": "c-7f3a",
      "status": "action",
      "nextAction": "Call Anna after 17:00, check print spooler",
      "notes": "",
      "followUpAt": "2026-12-15T17:00:00+01:00",
      "checkedAt": "2026-12-15T16:15:40+01:00",
      "completedAt": null,
      "sortOrder": 3,
      "createdAt": "2026-12-15T16:10:02+01:00",
      "updatedAt": "2026-12-15T16:15:40+01:00"
    }
  ]
}
```
