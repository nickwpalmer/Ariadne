# Writing to Life's Data: Rules for AI Assistants (v2)

Life is a personal app. Its code lives in this public repository; its **data lives in Google Workspace** (`Life System DB` Google Sheet + Google Calendar) and never in this repo.

## Ground Rules

1. **Never put personal data or secrets in this repository.** No schedules, school records, names, IDs, or API tokens in code, commits, or `src/lib/demo.ts`.
2. **Never store:** passwords, SSNs, full card/bank numbers, recovery phrases, or API keys in Google Sheets rows.
3. **Time zone:** `America/Detroit`. Store ISO timestamps or `YYYY-MM-DD` date strings consistently.
4. **Don't duplicate:** check existing rows before inserting (match on `id`, title, or `(kind, day)`).
5. **Prefer status changes over deletes:** mark tasks `done` or `dropped` rather than deleting unless explicitly asked.

## Google Sheets Tabs (`Life System DB`)

| Tab | Purpose | Notes |
|---|---|---|
| `Config` | Profile & `settings.prefs` | Single row (`id: 'nick'`) |
| `Areas` | Life areas (`education`, `mental`, `health`, `work`, `relationships`, `growth`, `home`) | |
| `Metrics` | Trackers & habits (`mood`, `anxiety`, `energy`, `focus`, `sleep_hours`, etc.) | |
| `Tasks` | Inbox, open, doing, waiting, done, dropped tasks | Supports `tags`, `recurrence`, `goal_id`, `parent_id`, checklist lines `- [ ]` in `notes` |
| `Logs` | Daily and timed metric values | `source='daily'` at local noon, `'app'` timed, `'ring'` / `'fixed'` |
| `Checkins` | Morning, night, and weekly reviews | Upserted by `(kind, day)`; weekly reviews use `kind='weekly'` |
| `Goals` | Active, paused, and achieved goals | Linked tasks via `tasks.goal_id` |
| `Journal` | Journal entries (`author`: `'nick'` or `'gemini'`) | |
| `Notes` | Reference notes, ideas (`tags` includes `idea`), cited knowledge notes (`tags` includes `knowledge`) | See Citations format below |
| `Records` | Insurance, vehicle, taxes, IDs, housing, certs | Set `expires_on` (`YYYY-MM-DD`) and `asset_id` when linked to car/home |
| `Assets` / `Asset_Logs` | Vehicles, homes, maintenance logs | Linked by `asset_id` and `tasks.tags` |
| `Books` | Reading list (`reading`, `to_read`, `paused`, `done`) | |
| `People` | Contacts, birthdays (`YYYY-MM-DD` or `MM-DD`), keep-in-touch intervals | |
| `Inventories` | Categorized item lists (`list`, `name`, `qty`, `category`, `location`, `value`) | |
| `Courses` / `Degree_Reqs` / `Scholarships` / `Key_Dates` / `Edu_Schools` / `Edu_Courses` | Personal LMS for WSU BSBME Honors + Minor in ECE | |
| `Ring_Days` | Normalized Ultrahuman Ring daily snapshots | Populated by `syncUltrahumanRing()` in `gas/Code.gs` |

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
