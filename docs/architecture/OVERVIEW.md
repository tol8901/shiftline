# Architecture overview

This document describes the concrete software architecture implemented in the Shiftline working prototype ([`poc/index.html`](../../poc/index.html)) and how its internal boundaries map to the planned Phase 1 Windows 11 desktop application (Tauri 2).

## Architectural style

The prototype is a **single-file, zero-build, strictly local web application** designed to open directly from disk (`file:///…/poc/index.html`) in Microsoft Edge or Google Chrome.

- **Zero dependencies:** No frameworks, bundlers, external fonts, icons, audio assets, or network libraries.
- **Unidirectional state → render flow:** Mutations update an in-memory `state` object, persist to `localStorage`, and re-render affected UI surfaces.
- **Explicit separation of concerns inside one IIFE:** All JavaScript lives inside a strict-mode Immediately Invoked Function Expression (`(function () { 'use strict'; … })()`), preventing global namespace leakage except for one read-only testing hook (`window.__shiftlineParser`).

## Internal layering (`poc/index.html`)

```
┌──────────────────────────────────────────────────────────────────────┐
│ HTML Shell (3-pane layout + 4 modal backdrops + toast container)     │
│ CSS Design System (Fluent light/dark tokens + component styles)      │
├──────────────────────────────────────────────────────────────────────┤
│ 1. Event & Shortcut Router    (initEvents, keydown, paste, timers)   │
│ 2. Rendering & Modal Layer    (renderAll, in-place row patch, DnD)   │
│ 3. Platform & Media Adapters  (Web Audio chime, Clipboard, File I/O) │
│ 4. Domain Actions & Selectors (CRUD, shift logic, filters, handover) │
│ 5. Paste Parsing Engine       (parseLine, parseBulkText)             │
│ 6. State & Persistence Layer  (loadState, normalize, saveState)      │
│ 7. Core Utilities             (local ISO dates, Intl format, escape) │
└──────────────────────────────────────────────────────────────────────┘
```

### Section map in `poc/index.html`

| Layer | Responsibility | Key symbols |
|---|---|---|
| CSS Design System | Light/dark theme variables, 3-pane grid, row hierarchy, animations, modals, toasts | `:root`, `[data-theme]`, `.app-shell`, `.ticket-row`, `.modal-backdrop` |
| HTML Shell | Semantic 3-pane markup (`<aside>`, `<main>`, `<aside>`) and dialog containers | `#smart-views-list`, `#customers-list`, `#ticket-list-container`, `#detail-pane`, `#modal-paste`, `#modal-handover`, `#modal-settings`, `#modal-dialog` |
| Core Utilities | Local-offset ISO 8601 timestamps, regional `Intl.DateTimeFormat`, UUID generation, HTML escaping | `toLocalISOString`, `localDateKey`, `generateId`, `escapeHtml` |
| Paste Parsing Engine | PSA-agnostic line parser, ticket-number token validator, duplicate & reopen classifier | `extractTokenNumber`, `normalizeNumberKey`, `parseLine`, `parseBulkText` |
| State & Persistence | Schema v1 defaults, defensive normalization, debounced/immediate `localStorage` writes, corruption guard | `createDefaultState`, `normalizeLoadedState`, `loadState`, `saveState`, `showCorruptedDataDialog` |
| Domain Actions & Selectors | Customer/ticket CRUD, shift boundary checks, follow-up due checks, stable grouping, handover formatting | `isCheckedThisShift`, `isFollowUpDue`, `shouldShowNewShiftBanner`, `getGroupedOpenTickets`, `buildHandoverText` |
| Platform & Media Adapters | Synthesized completion chime, clipboard read/write with `file://` fallback, JSON file export/import | `playCompletionSound`, `copyToClipboard`, `exportJsonFile`, `importJsonFile` |
| Rendering & Modal Layer | Full renders, selection updates, focus-safe in-place row edits, drag-and-drop, stacked modals | `renderAll`, `renderTicketList`, `renderDetailPane`, `updateRowTextInPlace`, `getOpenModalId` |
| Event & Shortcut Router | Global keyboard navigation, document `paste`, modal hotkeys, 30 s timer, `visibilitychange` wake check | `moveSelection`, `isTextInputFocused`, `initEvents` |

## Security and locality boundaries

Mandatory requirements [NFR-L1 and NFR-L6](../REQUIREMENTS.md#21-privacy-and-locality-mandatory) are enforced directly in the document:

1. **Strict Content Security Policy** (`<meta http-equiv="Content-Security-Policy">`):
   - `default-src 'none'` — blocks all external subresources by default.
   - `connect-src 'none'`, `font-src 'none'`, `frame-src 'none'`, `object-src 'none'`, `base-uri 'none'` — guarantees zero outbound network requests (`fetch`, `XMLHttpRequest`, WebSockets, remote fonts, embeds).
   - `script-src 'unsafe-inline'; style-src 'unsafe-inline'` — allows only the single self-contained inline script and stylesheet.
   - `img-src data:` — allows inline data URIs only.
2. **XSS protection:** All dynamic user strings (`number`, `header`, `nextAction`, `notes`, `rawLine`, customer names, search queries) are either assigned via `textContent` / `.value` or escaped through `escapeHtml()` before insertion into `innerHTML`.
3. **No remote assets:** Typography uses the local Windows Fluent / system font stack (`Segoe UI Variable`, `Segoe UI`, `Cascadia Mono`, `Consolas`). Audio is synthesized locally via the Web Audio API.

## Migration path to Phase 1 (Tauri 2 Windows MVP)

The prototype is structured so that business logic and UI port directly into the Tauri 2 webview while swapping only the persistence and OS integration seams:

| Component | Phase 0 (HTML POC) | Phase 1 (Tauri 2 MVP) |
|---|---|---|
| Paste Parsing Engine | Pure JS (`parseLine`, `parseBulkText`) | Reused directly (optionally typed in TypeScript) |
| Domain Logic & Shift Engine | Pure JS operating on `state` | Reused directly |
| UI, CSS Tokens & Shortcuts | Self-contained HTML/CSS/JS | Reused directly inside WebView2 |
| Completion Sound | Web Audio API synthesizer | Reused directly |
| Primary Persistence | `localStorage` (`shiftline` key) | Rust Tauri command: atomic write (`data.json.tmp` → `data.json`) in `%LOCALAPPDATA%\Shiftline\` |
| Automatic Backups | Manual JSON export | Rust command on `Start shift`: write `backups\shiftline-backup-….json`, prune to last 10 |
| Cloud-Sync Warning (NFR-L4) | Not applicable (`localStorage`) | Rust path check against OneDrive/Dropbox/Google Drive/iCloud roots |
| File Picker & Open Folder | `<input type="file">` + `<a download>` | Tauri dialog & shell opener plugins scoped to chosen/app-data paths |
| Resume-from-sleep Check | `visibilitychange` + 30 s `setInterval` | Same + optional native OS power-resume event |

## Related architecture documents

- [STATE-AND-STORAGE.md](STATE-AND-STORAGE.md) — State shape, persistence lifecycle, corruption guard, and shift/follow-up time engine.
- [UI-AND-INTERACTION.md](UI-AND-INTERACTION.md) — Fluent theming, rendering strategy, focus preservation, modal stacking, shortcuts, drag-and-drop, and Web Audio synthesis.
- [PASTE-PIPELINE.md](PASTE-PIPELINE.md) — Exact regexes, 3-stage parsing precedence, paste preview staging model, and commit semantics.
