# Writing to Ariadne's Data: Rules for AI Assistants (v4)

Ariadne is a personal life & archive app. Its code lives in this public repository; its **data lives in Google Workspace** (`My Drive / Ariadne/` + `Ariadne DB` Google Sheet + Google Calendar + Google Tasks) and never in this repo.

## Ground Rules

1. **Never put personal data or secrets in this repository.** No schedules, school records, names, IDs, or API tokens in code, commits, or `src/lib/demo.ts`.
2. **Never store:** passwords, SSNs, full card/bank numbers, recovery phrases, or API keys in Google Sheets rows.
3. **Never auto-delete Drive or local files.** Cleanup workflows must stage or require manual approval.
4. **Time zone:** `America/Detroit`. Store ISO timestamps or `YYYY-MM-DD` date strings consistently.
5. **Don't duplicate:** check existing rows before inserting (match on `id`, title, or `(kind, day)`).
6. **Prefer status changes over deletes:** mark tasks `done` or `dropped` rather than deleting unless explicitly asked.
7. **Keep the Calendar / Tasks split strict:** Google Calendar (`Main`, `Classes`, `Connecteam-Shelby Township, MI`) is exclusively for fixed time-bound commitments; action items and renewal reminders belong in `Tasks` / Google Tasks (`Ariadne` list) and `Ariadne DB`.
8. **Follow `DESIGN.md` for all UI work:** Before modifying frontend styles, components, icons, or `public/bedside.html`, read `DESIGN.md` at the repo root and use its Midnight Navy (Night) + Aegean Marble (Daylight) + Continuous Golden Thread tokens and rules rather than arbitrary colors or generic styling.

## Unified Google Drive Architecture (`My Drive / Ariadne/`)

- `Inbox/` — Single root intake dropzone (weekly Mac sweep + manual drops).
- `Records/` — Unified vault & knowledge base (`Education/`, `Identity & Legal/`, `Finance/`, `Health & Medical/`, `Home & Auto/`, `Work/`, `Projects & Maker/`, `Journal/`, `Reference & Captures/`).
  - `Records / Journal / <YYYY> Journal` — One yearly Google Doc (auto-rollover on Jan 1).
  - Standalone reference Google Docs live directly in their matching `Records/` folder.
- `Libraries/` — Consolidated long-term archives inside `Ariadne/`.
- `System & Admin/` — Audit logs, automation scripts, and the single auto-generated `System Index.md` (updated automatically whenever Ariadne creates, uploads, or moves files).
- Root files: `Ariadne DB` (Google Sheet) and `Ariadne System Overview` (Google Doc).

## Google Sheets Tabs (`Ariadne DB`)

| Tab | Purpose | Notes |
|---|---|---|
| `Config` | Profile & `settings.prefs` | Single row (`id: 'nick'`) |
| `Areas` | Life areas (`education`, `mental`, `health`, `work`, `relationships`, `growth`, `home`) | |
| `Metrics` | Trackers & habits (`mood`, `anxiety`, `energy`, `focus`, `sleep_hours`, etc.) | |
| `Tasks` | Inbox, open, doing, waiting, done, dropped tasks | Synced two-way with Google Tasks (`Ariadne`) |
| `Logs` | Daily and timed metric values | `source='daily'` at local noon, `'app'` timed, `'ring'` / `'fixed'` |
| `Checkins` | Morning, night, and weekly reviews | Upserted by `(kind, day)`; weekly reviews use `kind='weekly'` |
| `Goals` | Active, paused, and achieved goals | Linked tasks via `tasks.goal_id` |
| `Journal` | Journal entries (`author`: `'nick'` or `'gemini'`) | Mirrors to `Ariadne / Records / Journal / <YYYY> Journal` |
| `Notes` | Quick reference notes, ideas (`idea`), cited notes (`knowledge`) | Long-form docs belong in `Ariadne / Records/` |
| `Records` | Insurance, vehicle, taxes, IDs, housing, certs | Link directly to real files/folders in `Ariadne / Records/` |
| `Assets` / `Asset_Logs` | Vehicles, homes, maintenance logs | Linked by `asset_id` and `tasks.tags` |
| `Books` | Reading list (`reading`, `to_read`, `paused`, `done`) | |
| `People` | Contacts, birthdays (`YYYY-MM-DD` or `MM-DD`), keep-in-touch intervals | |
| `Inventories` | Categorized item lists (`list`, `name`, `qty`, `category`, `location`, `value`) | |
| `Courses` / `Degree_Reqs` / `Scholarships` / `Key_Dates` / `Edu_Schools` / `Edu_Courses` | Personal LMS | |
| `Ring_Days` | Normalized Ultrahuman Ring daily snapshots | Populated by `syncUltrahumanRing()` in `gas/Code.js` |
| `Feedback` | In-app bug/feature feedback queue | |
| `File_Redundancies` | Manual-review log for copied files | Copy-never-move guardrail |

## Notes and Citations

Every fact in a `knowledge` note cites its source inline:

```text
Summary line on what this note covers.

- A fact in one sentence. [1]
- A fact backed by two sources. [1][2]

Sources
[1] https://example.org/the/page
[2] Email from Sam Lee to Nick, 2026-11-12
```
