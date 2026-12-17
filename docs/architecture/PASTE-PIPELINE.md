# Paste parsing engine and staging pipeline

This document details the implementation of the PSA-agnostic paste parser and preview/import pipeline in [`poc/index.html`](../../poc/index.html), implementing [PASTE-PARSING.md](../PASTE-PARSING.md) and [FR-P1–FR-P10](../REQUIREMENTS.md#12-adding-tickets-paste).

## Pure parser module (`window.__shiftlineParser`)

The parsing functions are pure (no DOM or global `state` dependencies) and exposed on `window.__shiftlineParser` (`normalizeNumberKey`, `extractTokenNumber`, `parseLine`, `parseBulkText`) so automated test harnesses can verify parser behavior directly.

### Core regular expressions

| Constant | Pattern | Role |
|---|---|---|
| `RE_TIME` | `/^\d{1,2}:\d{2}(:\d{2})?(\s*(AM\|PM))?$/i` | Rejects time tokens (`14:30`, `9:05 AM`) as ticket numbers |
| `RE_DATE` | `/^(?:\d{1,2}\.\d{1,2}\.\d{2,4}\|\d{4}-\d{1,2}-\d{1,2}\|\d{1,2}\/\d{1,2}\/\d{2,4})$/` | Rejects `dd.mm.yyyy`, `yyyy-mm-dd`, `dd/mm/yyyy`, `mm/dd/yyyy` as ticket numbers |
| `RE_DATE_OR_TIME_CELL` | `/^(?:\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM\|PM))?\|(?:\d{1,2}[.\/-]\d{1,2}[.\/-]\d{2,4}\|\d{4}[.\/-]\d{1,2}[.\/-]\d{1,2})(?:\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM\|PM))?)?)$/i` | Skips date, time, and combined date-time columns when picking a header cell in tab-separated rows |
| `RE_ALLOWED_NUM_CHARS` | `/^[A-Za-z0-9._\-\/]+$/` | Restricts ticket numbers to letters, digits, `.`, `_`, `-`, `/` |
| `RE_LEADING_SEPARATORS` | `/^[\s\-–—:\|·•]+/` | Strips punctuation separating a ticket number from its header in plain lines |

### Token extraction and normalization

1. `extractTokenNumber(rawToken)`:
   - Strips leading `[#[(]+` and trailing `[\]):,;|-]+`.
   - Requires length `>= 3`, at least one digit (`/\d/`), full match against `RE_ALLOWED_NUM_CHARS`, and non-match against `RE_TIME` and `RE_DATE`.
2. `normalizeNumberKey(num)`:
   - Trims, removes any leading `#`, and uppercases (`#48213` → `48213`, `t20261215.0042` → `T20261215.0042`).

### 3-stage line parsing (`parseLine(rawLine, customPatterns)`)

Input preprocessing replaces non-breaking spaces (`\u00A0`) with regular spaces and trims. Blank lines return `null` and are silently ignored.

```
rawLine
  │
  ▼ (replace \u00A0, trim; blank → null)
[Stage 1: Custom regex patterns]   (settings.customParsePatterns in order)
  │ match with named group (?<number>…) → return { number, numberKey, header, rawLine, rule }
  ▼ (no match)
[Stage 2: Tab-separated line]      (only when line contains '\t')
  │ split on '\t', trim, drop empty cells
  │ first ticket-number cell = number
  │ first subsequent cell that is neither ticket-number nor date/time = header
  ▼ (no ticket-number cell)
[Stage 3: Plain line]              (inspect first 3 /\S+/ tokens with exact string offsets)
  │ first ticket-number token = number
  │ slice remainder after token.end, strip RE_LEADING_SEPARATORS = header
  ▼ (no match)
Skipped                            ({ number: null, numberKey: null, header: cleaned, rawLine, rule: 'Skipped' })
```

Custom pattern safety:
- Patterns added in Settings are validated with `new RegExp(pat)` and required to contain `(?<number>`.
- Invalid regexes (e.g., from an externally edited JSON import) are caught inside `try/catch` and skipped safely.
- When a custom pattern omits `(?<header>…)`, the matched number substring is removed from the line and leading separators are stripped to derive the header.

## Bulk reconciliation and staging (`parseBulkText`)

`parseBulkText(text, existingTickets, customPatterns)` splits on `/\r\n|\n|\r/`, indexes `existingTickets` in a `Map<numberKey, Ticket>`, and tracks `seenInPaste` (`Set<numberKey>`) to classify every non-empty line in O(n) time (handles 200+ lines well under NFR-P3's 1-second target):

| `result` | Condition | Default `selected` | Target customer |
|---|---|---|---|
| `'new'` | `numberKey` not in existing tickets | `true` | Bulk dropdown customer (overridable per line) |
| `'reopen'` | Exists and `completedAt != null` | `true` (FR-P7) | Existing ticket's customer (preserved) |
| `'update'` | Exists, open, parsed header is non-empty and differs from `existing.header` | `true` | Existing ticket's customer (preserved) |
| `'exists'` | Exists, open, same header or parsed header is empty | `false` | Existing ticket's customer |
| `'dup'` | `numberKey` already seen earlier in the same paste | `false` | — |
| `'skipped'` | No ticket number found | `false` | — |

### Per-line editing and customer override (FR-P5)

Each staged item carries `{ customerId, customerOverridden }`:

- Initially, every `'new'` item inherits `ui.pasteDefaultCustomerId` (which defaults to the active sidebar customer, or `null` / Unassigned from smart views) with `customerOverridden = false`.
- Changing the top bulk dropdown updates `customerId` on all `'new'` items where `customerOverridden === false`.
- Changing a row's individual `<select>` sets `item.customerOverridden = true` so subsequent bulk changes preserve that manual override.
- Inline inputs on `'new'` rows allow editing `number` (immediately recomputing `numberKey`) and `header` directly in the preview to correct false positives (such as test case 12, `Server 2019 upgrade`) before import.

## Commit semantics (`commitPasteImport`)

When the user clicks **Import (N)** or presses `Enter`:

1. Maintains a live `existingKeys` `Set` across the commit loop so even if the user manually edits two `'new'` rows to have the same number in the preview, duplicates are still prevented.
2. **`'new'`:** Creates a ticket with `status: 'action'`, `checkedAt: null`, `completedAt: null` (FR-P10), `rawLine` preserved (FR-P9), appended to `getNextSortOrder(customerId)`.
3. **`'update'`:** Updates `header`, `rawLine`, and `updatedAt` only; preserves customer, status, checked state, next action, notes, follow-up, and `sortOrder`.
4. **`'reopen'`:** Clears `completedAt = null` and `checkedAt = null`, updates `header` if changed, keeps original `customerId` and `status`, and assigns `getNextSortOrder(t.customerId)`.
5. Selects the last imported/touched ticket, switches out of the `Completed` view to `All open` if needed, saves immediately (`saveState(true)`), re-renders, and shows a summary toast.

## Quick-add single-line path (`quickAddSingleLine`)

The top quick-add input (`#quick-add-input`, FR-P8) reuses `parseBulkText` on the single entered line:

- Multi-line paste into `#quick-add-input` automatically hands off to the full Paste Preview modal (`openPasteModal`).
- Single-line `Enter` immediately commits `'new'` (into the current sidebar customer or Unassigned), `'update'`, or `'reopen'`, or selects the existing ticket with a toast if `'exists'` / warns if `'skipped'`.
