# State management, persistence, and shift engine

This document details how Shiftline stores, validates, mutates, and persists application state in [`poc/index.html`](../../poc/index.html), and how time-dependent shift and follow-up rules are evaluated.

## Persistent state vs. ephemeral UI state

Application state is split into two distinct objects so transient view choices never pollute the exported JSON schema:

### 1. Persistent `state` (serialized to `localStorage` and JSON export)

Matches [DATA-MODEL.md](../DATA-MODEL.md) (`schemaVersion: 1`), with two POC/MVP UI settings included under `settings`:

```json
{
  "schemaVersion": 1,
  "shift": { "startedAt": "2026-12-17T16:00:00+01:00" },
  "settings": {
    "usualShiftStart": "16:00",
    "completionSound": true,
    "customParsePatterns": [],
    "autoRemoveCompletedDays": null,
    "theme": "system",
    "unassignedCollapsed": false
  },
  "customers": [],
  "tickets": []
}
```

| Added setting | Type | Purpose |
|---|---|---|
| `settings.theme` | `'system' \| 'light' \| 'dark'` | Persists the Settings theme choice (`system` follows OS `prefers-color-scheme`). |
| `settings.unassignedCollapsed` | `boolean` | Remembers collapsed state of the built-in **Unassigned** group (since Unassigned is not stored in `customers[]`). |

### 2. Ephemeral `ui` (in-memory only, reset on reload)

| Field | Type | Purpose |
|---|---|---|
| `activeView` | `string` | Active sidebar selection: `'all'`, `'unchecked'`, `'action'`, `'waiting'`, `'followup'`, `'completed'`, or `'customer:<id\|__UNASSIGNED__>'`. |
| `searchQuery` | `string` | Live filter query applied across ticket number, header, next action, and customer name. |
| `selectedTicketId` | `string \| null` | Ticket currently shown in the Detail Pane. |
| `bannerDismissed` | `boolean` | Tracks "Not now" dismissal of the new-shift banner until next reload or `visibilitychange` resume. |
| `completingIds` | `Set<string>` | Prevents double-triggering completion while the 430 ms completion animation is in flight. |
| `pasteItems` | `Array<PasteItem>` | Staging rows currently displayed in the Paste Preview dialog. |
| `pasteDefaultCustomerId` | `string \| null` | Selected bulk target customer in the Paste Preview dialog. |
| `pasteRawOpen` | `boolean` | Whether the raw editable paste textarea is expanded inside the Paste Preview dialog. |

## Persistence lifecycle and reliability

### Startup & defensive normalization (`loadState` → `normalizeLoadedState`)

1. Reads `localStorage.getItem('shiftline')`.
2. If empty, initializes `createDefaultState()` with `shift.startedAt = toLocalISOString(new Date())`.
3. If JSON parsing succeeds, `normalizeLoadedState(raw)` defensively sanitizes every field:
   - Coerces missing/invalid settings back to defaults (`usualShiftStart` validated against `/^\d{2}:\d{2}$/`).
   - Builds a `Set` of valid customer IDs and reassigns any orphaned `ticket.customerId` to `null` (Unassigned).
   - Validates `ticket.status` against `['action', 'waiting', 'scheduled', 'monitoring']` (fallback `'action'`).
   - Recomputes `numberKey` if missing and filters out any malformed ticket lacking a `number`.
4. Runs `pruneOldCompletedTickets()` if `settings.autoRemoveCompletedDays` is enabled.

### Corrupted storage protection (NFR-R3)

If `JSON.parse` throws on `localStorage.getItem('shiftline')`:

- The raw string is captured in `corruptedRawData` (not overwritten).
- `saveState()` immediately returns as a no-op whenever `corruptedRawData !== null`, guaranteeing the broken data in `localStorage` is never clobbered.
- `showCorruptedDataDialog()` opens a blocking recovery dialog offering:
  - **Download raw data** (`shiftline-corrupted-data.json`) for manual inspection.
  - **Start fresh** — clears `corruptedRawData`, initializes clean default state, and persists it.

### Write strategy (NFR-R1)

`saveState(immediate = false)` supports two modes:

- **Immediate (`saveState(true)`):** Used for all discrete structural mutations (adding/deleting/completing/reopening tickets, toggling checked, changing status, customer CRUD, shift start, settings changes, import). Cancels any pending debounce timer and writes synchronously.
- **Debounced (`saveState(false)`, 200 ms):** Used during continuous typing in Detail Pane text inputs (`number`, `header`, `nextAction`, `notes`) to keep typing responsive while staying well within the 1-second NFR-R1 persistence budget.
- **Unload flush:** A `window` `beforeunload` listener flushes any pending debounced write before the tab closes.

### Export & import (FR-M1, FR-M2)

- **Export (`exportJsonFile`):** Serializes `state` with 2-space indentation, wraps it in a `Blob` (`application/json`), and triggers a synthetic `<a download="shiftline-export-YYYY-MM-DD.json">` click using `URL.createObjectURL`, revoking the object URL after 1 second.
- **Import (`importJsonFile`):** Reads the chosen file via `FileReader.readAsText`, verifies JSON syntax and presence of `customers[]` and `tickets[]`, runs `normalizeLoadedState()`, and requires explicit confirmation via `openConfirmDialog` before replacing `state` and saving immediately.

## Timestamp, shift, and follow-up engine

### Local-offset ISO 8601 timestamps

`toLocalISOString(date)` formats dates as `YYYY-MM-DDTHH:mm:ss±HH:mm` (matching the examples in [DATA-MODEL.md](../DATA-MODEL.md)). All comparisons convert timestamps to epoch milliseconds via `Date.parse()` rather than lexicographic string comparison, ensuring correctness across:

- Daylight saving time transitions (`+01:00` vs `+02:00`).
- Imported files containing UTC (`Z`) timestamps or different timezone offsets.

### Checked-this-shift rule (FR-SH1, FR-SH2)

```js
function isCheckedThisShift(ticket) {
  if (!ticket.checkedAt || !state.shift.startedAt) return false;
  return Date.parse(ticket.checkedAt) >= Date.parse(state.shift.startedAt);
}
```

- **Start shift** only updates `state.shift.startedAt = toLocalISOString(new Date())`; no ticket records are touched.
- Crossing midnight or reloading the page never alters `shift.startedAt` or `ticket.checkedAt`.
- Unchecking a ticket sets `ticket.checkedAt = null`.
- Reopening a completed ticket sets `completedAt = null` and `checkedAt = null` while preserving `customerId` and `status`.

### New-shift prompt banner (FR-SH3)

`shouldShowNewShiftBanner()` evaluates:

1. `!ui.bannerDismissed`
2. `localDateKey(new Date(state.shift.startedAt)) < localDateKey(new Date())` (strictly earlier local calendar day)
3. `Date.now() >= todayAt(settings.usualShiftStart)`

Re-evaluation triggers:
- Initial page load.
- `document` `visibilitychange` (when tab returns to `visible`, `ui.bannerDismissed` is reset to `false` so resuming after sleep or switching back the next afternoon re-checks the banner).
- Settings update to `usualShiftStart`.
- Periodic 30-second interval timer.

### Follow-up due evaluation (FR-T7)

- `isFollowUpDue(ticket)` returns `true` when `!ticket.completedAt && ticket.followUpAt && Date.parse(ticket.followUpAt) <= Date.now()`.
- Every 30 seconds, the background interval refreshes:
  - Top bar & shift banner (`renderTopBarAndBanner`).
  - Sidebar smart-view counts (`renderSidebar`).
  - Follow-up due chips in place (`.followup-chip.due`) without re-rendering the Detail Pane, avoiding cursor disruption while typing.
  - Full list re-render only if the user is currently viewing the `Follow-up due` smart view.

### Auto-removal of old completed tickets (FR-D8)

`pruneOldCompletedTickets()` deletes tickets where `completedAt != null` and `Date.now() - Date.parse(completedAt) > autoRemoveCompletedDays * 86_400_000`. It runs on startup and immediately when the setting is updated in Settings.

## IDs and ordering invariants

- **IDs:** `generateId(prefix)` uses `crypto.randomUUID()` when available, falling back to `<prefix>-<base36 timestamp>-<random>`.
- **Customer ordering:** Always sorted alphabetically via `localeCompare(…, undefined, { sensitivity: 'base' })` in `getSortedCustomers()`, with **Unassigned** pinned above customer groups when present.
- **Stable ticket ordering (FR-S5):** Within each customer group, open tickets are sorted strictly by `(sortOrder asc, Date.parse(createdAt) asc)`. New, reopened, or moved tickets receive `getNextSortOrder(customerId)` (`max + 1` among open tickets in that customer), appending them to the bottom. Toggling `checkedAt` or `status` never alters `sortOrder`.
- **Completed view ordering (FR-D6):** Sorted by `Date.parse(completedAt)` descending (newest first).
