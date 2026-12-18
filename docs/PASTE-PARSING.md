# Paste parsing

The app knows nothing about any specific PSA. It turns **one line of plain text** into **ticket number + header** using generic rules, plus optional user-defined patterns.

## Input

- Clipboard text, split into lines on `\r\n`, `\n` or `\r`.
- Each line is trimmed; non-breaking spaces are converted to normal spaces.
- Empty lines are ignored silently.

## Rules, applied in order (first match wins)

### 1. Custom patterns (optional, from Settings)

Regular expressions with named groups `number` and (optionally) `header`. Tried in the order listed.

```
^(?<number>[A-Z]{2,5}-\d+)\s*[:\-–]\s*(?<header>.*)$
```

If `header` is not captured, the header is the rest of the line with the matched number removed.

### 2. Tab-separated line (copied from a grid/table)

If the line contains a tab:

1. Split into cells and drop empty ones.
2. The **number** is the first cell that is a ticket-number token (rule below).
3. The **header** is the first cell after it that is *not* a ticket-number token and *not* a date/time.
4. If there is no such cell, the header is empty.

### 3. Plain line

1. Split on whitespace.
2. Look at the **first 3 tokens** for a ticket-number token. The first one found is the **number**.
3. The **header** is everything after that token, with leading separators removed: `-` `–` `—` `:` `|` `·` `•` and spaces.

If no rule finds a number, the line is **Skipped (no number)** and shown as such in the paste preview.

## Ticket-number token

After stripping leading `#`, `[`, `(` and trailing `]`, `)`, `:`, `,`, `;`, `|`, `-`, a token is a ticket number when **all** of these hold:

- at least 3 characters long;
- contains at least one digit;
- contains only letters, digits and `.` `_` `-` `/`;
- is **not** a time (`HH:mm`, `H:mm`) or a date (`dd.mm.yyyy`, `yyyy-mm-dd`, `dd/mm/yyyy`, `mm/dd/yyyy`).

## Normalisation

Used for duplicate detection (`numberKey`):

- trim, remove a leading `#`;
- convert to upper case.

`#48213`, `48213` and ` 48213 ` are the same ticket. `t20261215.0042` equals `T20261215.0042`.

## Result per line (paste preview)

| Result | When | Default action |
|---|---|---|
| **New** | `numberKey` not found | Add to the chosen customer, status Action required, not checked |
| **Update header** | Exists and is open, header differs and the new header is not empty | Replace the header; keep everything else |
| **Already exists** | Exists and is open, same or empty header | Nothing |
| **Reopen** | Exists but is completed | Reopen (checkbox, on by default); header updated if different |
| **Skipped** | No number found | Nothing; line shown greyed out |
| **Duplicate in paste** | Same `numberKey` appeared earlier in the same paste | Ignored; the first occurrence wins |

Existing tickets keep their customer. The paste's customer choice applies to **New** tickets only.

## Test cases

| # | Input line | Number | Header | Notes |
|---|---|---|---|---|
| 1 | `T20261215.0042 Printer offline` | `T20261215.0042` | `Printer offline` | Autotask-style |
| 2 | `T20261215.0042 - Printer offline` | `T20261215.0042` | `Printer offline` | Separator removed |
| 3 | `#48213 - VPN not connecting` | `48213` | `VPN not connecting` | `#` stripped |
| 4 | `SD-1234: Mailbox full` | `SD-1234` | `Mailbox full` | Trailing `:` stripped |
| 5 | `Ticket 48213 VPN not connecting` | `48213` | `VPN not connecting` | Number is 2nd token |
| 6 | `[INC0012345] Outlook crashes` | `INC0012345` | `Outlook crashes` | Brackets stripped |
| 7 | `T20261215.0042⇥Contoso⇥Printer offline⇥15.12.2026` | `T20261215.0042` | `Contoso` | ⚠ Tab rule picks the first text cell. Fix with a custom pattern or by editing; see open question below |
| 8 | `15.12.2026⇥T20261215.0042⇥Printer offline` | `T20261215.0042` | `Printer offline` | Date cell skipped |
| 9 | `T20261215.0042` | `T20261215.0042` | *(empty)* | Allowed; shown as "(no title)" |
| 10 | `Printer offline in Warsaw` | — | — | Skipped (no number) |
| 11 | `14:30 call back customer` | — | — | Time is not a number → Skipped |
| 12 | `Server 2019 upgrade` | `2019` | `upgrade` | ⚠ Known false positive; user fixes it in the preview or detail pane |
| 13 | `   ` | — | — | Empty line, ignored silently |
| 14 | `48213 VPN` and `#48213 VPN down` in the same paste | `48213` | `VPN` | Second line = Duplicate in paste |

## Tab-separated column selection (implemented in `v0.2.0`)

**Tab-separated rows (case 7):** when a grid paste has 3 or more columns, the default rule still picks the first non-number, non-date/time cell, **and** the Paste Preview displays a **Header column** dropdown listing each non-number column with a sample value. Choosing a different column updates the preview immediately and remembers the choice per column count (`settings.tabHeaderColumns`).
