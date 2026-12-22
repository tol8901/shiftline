# Shiftline Launch & Beta Outreach Templates

Ready-to-use templates for recruiting initial MSP/IT beta testers and running the public soft launch once personal self-testing and (ideally) the Microsoft Store listing are complete.

> **Note:** Customize placeholders (such as `[Name]` or `[Microsoft Store link]`) before sending, and always clarify that screenshots and sample ticket lines use synthetic demo data.

---

## Template 1 — Direct Outreach to 3–5 MSP / IT Peers (1-Week Unguided Trial)

### Initial Invite Message

```text
Hey [Name] — I built a small, free, open-source desktop app called Shiftline for MSP/IT shift engineers and would love your honest, unfiltered feedback.

The problem it solves: keeping track of which open tickets across different customers you've already checked *this shift* (without midnight resets, and without connecting anything to your PSA). You just copy-paste ticket lines from Autotask/ConnectWise/Halo/etc., group by customer, mark checked/status/next-action, and generate a shift handover.

Key constraint by design: it is 100% local-only (zero cloud, zero PSA APIs, zero telemetry, zero outbound network traffic).

Could you try using it for one full work week without me walking you through it?
Overview, GIF tour & downloads: https://tol8901.github.io/shiftline/
Microsoft Store (Windows 11, Microsoft-signed): [Microsoft Store link — or use GitHub Releases below]
Direct downloads (Win/Mac/Linux): https://github.com/tol8901/shiftline/releases/latest

After Day 5, I'd love to ask you 4 quick questions. Appreciate it!
```

### Day-5 Follow-Up Questions (Send After 5 Workdays)

```text
Thanks for trying Shiftline this week! Whenever you have 2 minutes, here are the 4 questions that would help me most:

1. Did anything block or scare you during installation?
2. Which PSA did you paste from, and did any lines parse wrong?
3. What was the first thing that felt confusing or slow during a busy shift?
4. Will you keep using it next week — and if not, why?
```

---

## Template 2 — `r/msp` Soft-Launch Post Draft

**Title:** `I built a free, 100% local-only shift notepad for MSP engineers (paste from any PSA, zero APIs/telemetry)`

**Body:**

```markdown
During busy shifts, the PSA is the system of record — not a great personal working list. General-purpose to-do apps are built around personal daily checklists rather than customer-grouped ticket queues, and calendar-day "Today" lists roll over at midnight (which doesn't fit late or overnight shifts).

I built **Shiftline** (MIT licensed, Windows 11 / macOS / Linux) to solve just that one workflow:

- **Paste plain-text ticket lines** from any PSA (Autotask, ConnectWise, HaloPSA, ServiceNow, Zendesk, etc.) — no API tokens, scrapers, or integrations.
- **Grouped by Customer**, with a **Checked this shift** marker (resets only when *you* start your next shift), 4 **status** states (*Action required*, *Waiting*, *Scheduled*, *Monitoring*), **follow-up** timers, and a one-click **handover summary**.
- **Strictly local-only / zero network:** All data stays in `%LOCALAPPDATA%\Shiftline\data.json` (or OS equivalent). Strict CSP (`connect-src 'none'`), zero telemetry, zero auto-updaters. Optional encrypted local backups (`.slbak`, `Argon2id` + `XChaCha20-Poly1305`) are off by default.

*(All screenshots and GIFs use built-in synthetic demo data — zero real client data.)*

**Links:**
- **Website & Quick Tour:** https://tol8901.github.io/shiftline/
- **Microsoft Store (Windows 10/11):** [Microsoft Store link — add once published]
- **GitHub Repo & Wiki:** https://github.com/tol8901/shiftline · https://github.com/tol8901/shiftline/wiki
- **Direct Downloads (Win/Mac/Linux + SHA256SUMS + GitHub Attestations):** https://github.com/tol8901/shiftline/releases/latest
- **IT & Security Review Fact Sheet:** https://github.com/tol8901/shiftline/blob/main/docs/IT-SECURITY-SHEET.md
- **Privacy Policy:** https://github.com/tol8901/shiftline/blob/main/PRIVACY.md
- **Questions / PSA Paste Edge Cases:** https://github.com/tol8901/shiftline/discussions

*Note on direct GitHub downloads:* The Microsoft Store build is signed by Microsoft (zero SmartScreen warnings); standalone GitHub `.exe`/`.dmg` downloads include `SHA256SUMS` and `gh attestation verify` build provenance while community adoption builds toward free open-source code signing.

If your PSA exports a weird tab/plain-text format that doesn't parse cleanly, feel free to share **anonymized** example lines via GitHub Issues/Discussions and I'll add test cases for it.
```

---

## Template 3 — LinkedIn / `r/sysadmin` Secondary Post Draft

```markdown
Working an IT Ops or MSP shift usually means juggling dozens of open tickets across multiple customers — and constantly asking: "Which tickets did I already check *this shift*, and what needs action from me next?"

I open-sourced **Shiftline** (MIT, Windows 11 / macOS / Linux) as a fast, keyboard-first local shift notepad:

- Copy-paste plain-text ticket lines from any ticketing system (zero PSA integration or credentials required)
- Group by customer, track "checked this shift" independently of midnight, set next actions & follow-ups, and export a shift handover
- 100% local-only by architecture: zero outbound network calls, zero telemetry, strict WebView CSP (`connect-src 'none'`), and opt-in Argon2id + XChaCha20-Poly1305 encrypted local backups

Built with Tauri 2 (Rust) + vanilla ES modules, with automated cross-platform CI, SonarCloud Quality Gate, GitHub build attestations, and a public IT Security Fact Sheet for security review. (Screenshots use synthetic demo data.)

Website & tour: https://tol8901.github.io/shiftline/
GitHub & Wiki: https://github.com/tol8901/shiftline
IT Security Fact Sheet: https://github.com/tol8901/shiftline/blob/main/docs/IT-SECURITY-SHEET.md
Feedback & Discussions: https://github.com/tol8901/shiftline/discussions
```
