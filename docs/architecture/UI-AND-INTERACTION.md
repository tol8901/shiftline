# UI, interaction, and media architecture

This document covers the visual design tokens, DOM rendering strategy, focus preservation, modal stacking, keyboard shortcut routing, drag-and-drop, and synthesized audio in [`poc/index.html`](../../poc/index.html).

## Layout and Fluent theming

### 3-pane grid shell

`.app-shell` uses a full-viewport CSS Grid (`100vw × 100vh`, `overflow: hidden`) with independent vertical scroll areas per pane:

- **Left pane (`.sidebar`):** `244px` (`215px` below `1020px` viewport width) — brand header, live search, smart views, customer list, footer actions.
- **Center pane (`.main-pane`):** `minmax(360px, 1fr)` (`minmax(300px, 1fr)` below `1020px`) — shift top bar, optional new-shift banner, view header, quick-add bar, scrollable ticket list.
- **Right pane (`.detail-pane`):** `348px` (`300px` below `1020px`) — scrollable ticket editor with sticky bottom action footer, or keyboard shortcut cheat sheet when no ticket is selected.

### Theme token resolution (NFR-U3)

Theme tokens are CSS custom properties on `:root`:

1. Default `:root` defines the **Light** Fluent palette.
2. `@media (prefers-color-scheme: dark)` applies the **Dark** Fluent palette whenever `:root:not([data-theme="light"])` matches.
3. Explicit `:root[data-theme="dark"]` forces Dark mode regardless of OS preference.
4. `applyTheme()` sets or removes `data-theme` on `document.documentElement` based on `state.settings.theme` (`'system'`, `'light'`, `'dark'`).

Each ticket row sets `--row-status-color` via `data-status="action|waiting|scheduled|monitoring"`, driving both the `4px` left accent bar (`.ticket-row::before`) and the status glyph color (`.status-glyph`). Status is always conveyed by both color and a distinct icon (`●`, `⏸`, `⏰`, `👁`) to satisfy NFR-U2.

## Rendering strategy and focus preservation

The prototype avoids virtual DOM overhead while preserving smooth editing by using three rendering granularities:

| Function | When called | Scope updated |
|---|---|---|
| `renderAll()` | Structural state changes (add/delete/complete/reopen ticket, move customer, view switch, shift start, import) | Theme, top bar & banner, sidebar, view header, ticket list, detail pane |
| `renderSelectionAndDetail()` | Clicking a row or navigating with `↑`/`↓` | Toggles `.selected` class on existing `.ticket-row` nodes and re-renders `#detail-pane` only |
| `updateRowTextInPlace(ticket)` | Typing into `number`, `header`, or `nextAction` in the Detail Pane | Patches only the matching `.ticket-row`'s `.ticket-number`, `.ticket-header-text`, and `.ticket-next-action` nodes — **never re-renders the Detail Pane**, preventing cursor/selection loss |

Similarly, changing the follow-up `datetime-local` input updates `renderSidebar()`, `renderTicketList()`, `renderViewHeader()`, and the inline "Due now" label without rebuilding the Detail Pane.

## Modal stacking and inline customer creation

The HTML shell declares four `.modal-backdrop` containers in fixed DOM order:

1. `#modal-paste` (`z-index: 1000`)
2. `#modal-handover` (`z-index: 1000`)
3. `#modal-settings` (`z-index: 1000`)
4. `#modal-dialog` (`z-index: 1100`) — shared reusable dialog for confirmations, New/Rename/Delete customer prompts, and corrupted-storage recovery.

### Why stacking matters (FR-C8)

Every customer `<select>` (Detail Pane, Paste Preview bulk dropdown, and Paste Preview per-line dropdowns) is built by `populateCustomerSelect()` with a trailing sentinel `<option value="__NEW__">+ New customer…</option>`.

When `+ New customer…` is chosen inside `#modal-paste`:

1. The `<select>` is immediately reverted to its previous value (so cancelling leaves no broken sentinel selected).
2. `openNewCustomerDialog(onCreated)` opens `#modal-dialog` **above** `#modal-paste` (`z-index: 1100`).
3. `getOpenModalId()` inspects `document.querySelectorAll('.modal-backdrop.open')` and returns the **last** (topmost) open modal ID, ensuring `Esc` closes only `#modal-dialog` and leaves `#modal-paste` intact underneath.
4. On confirm, the callback assigns the new customer ID, refreshes all dropdowns and the sidebar, and re-renders the paste preview table.

## Keyboard shortcut routing

A single `document` `keydown` listener handles all shortcuts from [UI-SPEC.md](../UI-SPEC.md#keyboard-shortcuts):

1. **`Escape` (highest priority):** Closes topmost open modal → else clears search & blurs active input → else clears active search query → else deselects the current ticket.
2. **Paste modal `Enter`:** Commits import when `#modal-paste` is open (unless typing inside `#paste-raw-input` without `Ctrl`, or interacting with a `<select>`).
3. **Modal guard:** All other global shortcuts return early when any modal is open.
4. **Input-safe Ctrl shortcuts:**
   - `Ctrl/Cmd+F`: focuses and selects `#search-input` (prevents browser find bar).
   - `Ctrl/Cmd+Enter`: completes the selected ticket even if focus is inside a Detail Pane textarea.
5. **Single-key shortcuts (guarded by `!isTextInputFocused()` and no modifier keys):**
   - `↑` / `↓`: moves selection along `getVisibleTicketIdsInOrder()` (skips collapsed customer groups and calls `scrollIntoView({ block: 'nearest' })`).
   - `←` / `→`: collapses/expands the selected ticket's customer group in grouped views.
   - `Space`: toggles checked this shift (`preventDefault()` avoids scrolling).
   - `1`–`4`: sets status (`action`, `waiting`, `scheduled`, `monitoring`) without touching `checkedAt`.
   - `Enter`: focuses `#detail-next-action`.
   - `N`: focuses `#quick-add-input`.
   - `/`: focuses `#search-input`.
   - `C`: copies selected ticket number.
   - `M`: focuses `#detail-customer-select` (and invokes `showPicker()` where supported).
   - `H`: opens Shift Handover modal.
   - `Delete`: opens permanent delete confirmation for selected ticket.

## Clipboard integration and `file://` resilience

Browsers often restrict `navigator.clipboard.readText()` / `writeText()` on `file://` origins. The prototype handles both gracefully:

- **Global paste (`Ctrl+V`):** Handled via `document`'s native `paste` event (`e.clipboardData.getData('text/plain')`), which works reliably on `file://` without permission prompts whenever focus is outside text inputs and no modal is open.
- **Quick-add multi-line paste:** Pasting text containing newlines into `#quick-add-input` intercepts the paste and opens `#modal-paste` directly.
- **`[Paste]` button (`handlePasteButtonClick`):** Attempts `navigator.clipboard.readText()`. If blocked or empty on `file://`, opens `#modal-paste` with the raw paste textarea automatically expanded and focused so the user can press `Ctrl+V` right into it and watch the preview populate live.
- **Copying (`copyToClipboard`):** Tries `navigator.clipboard.writeText(text)` first, falling back to an off-screen `<textarea>` + `document.execCommand('copy')`.

## Drag-and-drop (FR-T4)

Open ticket rows are `draggable="true"`:

- `dragstart` writes `ticket.id` into `e.dataTransfer` (`text/plain`) and adds `.dragging` opacity styling.
- `attachCustomerDropTarget(el, targetCustomerId)` attaches `dragover`, `dragleave`, and `drop` handlers to:
  - Every customer item in `#customers-list` (including **Unassigned**).
  - Every customer `.group-header` in the center ticket list.
- Dropping invokes `moveTicketToCustomer(ticketId, targetCustomerId, true)`, appending the ticket to the bottom of the target customer (`getNextSortOrder`) and displaying a confirmation toast.

## Completion animation, Undo toast, and Web Audio chime

### Two-phase completion sequence (`completeTicket`)

1. Guarded by `ui.completingIds.add(ticketId)` so rapid clicks or repeated `Ctrl+Enter` presses cannot double-complete a row.
2. Plays `playCompletionSound()` immediately if `state.settings.completionSound` is enabled.
3. Adds `.completing` to the row (fills the round `.complete-btn` with green `✔` and strikes through text) for `150 ms`.
4. Adds `.completing-fade` (collapses `max-height`, padding, border, and fades `opacity` to `0`) for `280 ms`.
5. Commits `ticket.completedAt = toLocalISOString()`, selects the adjacent visible ticket (if any), saves immediately, re-renders, and displays a 5-second Undo toast. Clicking **Undo** restores `completedAt = null`, keeping `checkedAt`, `status`, `customerId`, and `sortOrder` intact.

### Original Web Audio synthesizer (`playCompletionSound`)

To meet FR-D3 (original sound, zero external assets, zero copyright risk), the chime is synthesized at runtime using a lazily created `AudioContext`:

- **Master gain:** `0.18` (follows system volume).
- **Two rising notes:** `E5` (`659.25 Hz`, start `+0.00 s`, duration `0.16 s`) → `B5` (`987.77 Hz`, start `+0.09 s`, duration `0.28 s`), total length `~370 ms`.
- **Timbre:** Fundamental `sine` oscillator layered with a gentle `2×` harmonic `triangle` overtone at `0.14` gain, shaped by a fast `12 ms` linear attack and exponential decay envelope.
- Wrapped in `try/catch` so restricted browser autoplay policies never throw.
