# Writing to Ariadne's Data: Rules for AI Assistants (v5.7)

## Shared work

Read the pinned [Ariadne work queue](https://github.com/nickwpalmer/Ariadne/issues/13) at session start for current priorities, decisions and handoffs. For queue work, check issue comments and open PRs, claim one available task, then refresh to verify ownership. Follow the issue's scope and acceptance check. Use a separate branch per task. Post changes, checks, outstanding questions and a resumable checkpoint on that issue before ending the session. If GitHub is read-only, return findings with the issue number. Direct owner requests take precedence.

Ariadne (`nickwpalmer/Ariadne`) is a personal life & archive app. Its code lives in this public repository; its **data lives in Google Workspace** (`My Drive / Ariadne/` + `Ariadne DB` Google Sheet + Google Calendar + Google Tasks) and never in this repo.

## Ground Rules

1. **Never put personal data or secrets in this repository.** No real addresses, coordinates, schedules, school/workplace names, IDs, live Apps Script deployment URLs, or API tokens in code, tests, docs, commits, or `src/lib/demo.ts`.
2. **Never store secrets in Sheets rows:** passwords, SSNs, full card/bank numbers, recovery phrases, private keys, or API keys are forbidden (`detectSecretRisk_` hard-blocks private key blocks and warns on token/card/SSN patterns).
3. **Never auto-delete Drive or local files.** Cleanup and backup workflows must be additive, staged, or require manual owner approval (`backupAriadneDbSnapshot()` never deletes prior snapshots).
4. **Time zone & rollover:** `America/Detroit`. Store ISO timestamps or `YYYY-MM-DD` date strings consistently. Night check-ins before **4:00 AM** (`CHECKIN_ROLLOVER_HOUR = 4`) belong to the previous day on both backend and frontend.
5. **Don't duplicate:** check existing rows before inserting (match on `id`, title, or `(kind, day)`). `insertRow_` is idempotent on non-empty caller `id` values.
6. **Prefer status changes over deletes:** mark tasks `done` or `dropped` rather than deleting unless explicitly asked. `Config` (`profiles`) and `File_Redundancies` reject unforced hard deletes (`force: true` required).
7. **Keep the Calendar / Tasks split strict:** Google Calendar (`Main`, `Classes`, and read-only **Work shifts** matched by Script Property `WORK_CAL_PATTERN`) is exclusively for fixed time-bound commitments; action items and renewal reminders belong in `Tasks` / Google Tasks (`Ariadne` list) and `Ariadne DB`.
8. **Follow `DESIGN.md` for all UI work:** Before modifying frontend styles, components, icons, or `public/bedside.html`, read `DESIGN.md` at the repo root and use its Midnight Navy (Night) + Aegean Marble (Daylight) + Continuous Golden Thread tokens and rules rather than arbitrary colors or generic styling.
9. **Auth & Concurrency:** Backend Web App tokens are validated in constant time (`constTimeEq_`) strictly from the `POST` JSON body — never query parameters. All mutating `doPost` actions and scheduled triggers serialize with `LockService.getScriptLock()` and return `{ ok: false, error: 'BUSY: retry shortly' }` on contention.
10. **Deployment & Testing:** `gas/.clasp.json` must remain gitignored (never committed at repo root). Use `npm run gas:setup` / `npm run gas:push` (`-P gas`), and configure optional `VITE_GAS_URL` via build env/secret. Run `npm test`, `npx tsc --noEmit`, and `npm run build` before opening PRs (`.github/workflows/ci.yml`).

## Unified Google Drive Architecture (`My Drive / Ariadne/`)

- `Inbox/` — Single root intake dropzone (manual drops and sweeps).
- `Records/` — Unified vault & knowledge base (`Education/`, `Identity & Legal/`, `Finance/`, `Health & Medical/`, `Home & Auto/`, `Work/`, `Projects & Maker/`, `Journal/`, `Reference & Captures/`).
  - `Records / Journal / <YYYY> Journal` — One yearly Google Doc (auto-rollover on Jan 1 in `America/Detroit`; `insert` returns `doc_synced` / `doc_error`).
  - Standalone reference Google Docs live directly in their matching `Records/` folder.
- `Libraries/` — Consolidated long-term archives inside `Ariadne/`.
- `System & Admin/` — Audit logs, automation scripts, `Backups/` (additive `ariadne-db-snapshot-YYYY-MM-DD_HHmmss.json` files created by `backupAriadneDbSnapshot()`), and the single auto-generated `System Index.md` (updated automatically whenever Ariadne creates, uploads, or moves files).
- Root files: `Ariadne DB` (Google Sheet) and `Ariadne System Overview` (Google Doc).

## Google Sheets Tabs (`Ariadne DB` — v5.7 Reconciled Schema, 26 Tabs)

| Tab | Key Headers / Purpose | Notes |
|---|---|---|
| `Config` | `id`, `display_name`, `timezone`, `settings` | Single row (client fallback `id: 'default'`); `settings` JSON merges safely |
| `Areas` | `id`, `key`, `name`, `color`, `icon`, `sort`, `archived` | Life areas (`education`, `mental`, `health`, `work`, `relationships`, `growth`, `home`) |
| `Metrics` | `id`, `area_id`, `key`, `name`, `kind`, `unit`, `role`, `target`, `target_period`, `higher_is_better`, `icon`, `sort`, `active`, `show_today` | Trackers & metrics (`mood`, `anxiety`, `energy`, `focus`, `sleep_hours`, etc.) |
| `Tasks` | `id`, `area_id`, `goal_id`, `parent_id`, `title`, `notes`, `status`, `priority`, `due_date`, `due_time`, `scheduled_for`, `recurrence`, `tags`, `source`, `resume`, `estimate_min`, `external_id`, `completed_at`, `created_at`, `updated_at` | Synced two-way with Google Tasks (`Ariadne` list) |
| `Logs` | `id`, `metric_id`, `value_num`, `value_text`, `occurred_at`, `note`, `source`, `external_id` | `source='daily'` at local noon, `'app'` timed, `'ring'` / `'fixed'` |
| `Checkins` | `id`, `kind`, `day`, `mood`, `energy`, `stress`, `focus`, `sleep_quality`, `intention`, `top_three`, `gratitude`, `win`, `lesson`, `reflection`, `data`, `created_at`, `updated_at` | Upserted by `(kind, day)` (`morning`, `night`, `weekly`) |
| `Goals` | `id`, `area_id`, `title`, `why`, `status`, `target_date`, `suggested`, `next_step`, `progress`, `sort`, `horizon`, `created_at`, `updated_at` | Linked tasks via `tasks.goal_id` |
| `Journal` | `id`, `area_id`, `title`, `body`, `mood`, `tags`, `author`, `occurred_at`, `created_at`, `updated_at` | Schema `author`: `'nick'` or `'gemini'`; mirrors to `<YYYY> Journal` |
| `Notes` | `id`, `area_id`, `title`, `body`, `pinned`, `tags`, `created_at`, `updated_at` | Quick reference notes, ideas, cited `knowledge` notes |
| `Records` | `id`, `asset_id`, `name`, `category`, `issuer`, `details`, `location`, `link`, `login_hint`, `expires_on`, `renews`, `pinned`, `notes`, `auto_renew`, `upcoming_policy`, `copy_link` | Link directly to real files/folders in `Ariadne / Records/` |
| `Assets` | `id`, `name`, `kind`, `tag`, `details`, `inventory_list`, `notes`, `sort`, `meta` | Linked by `asset_id` and `tasks.tags` |
| `Asset_Logs` | `id`, `asset_id`, `done_on`, `what`, `miles`, `cost`, `where_done`, `notes` | Service & maintenance timeline linked to `Assets` |
| `Books` | `id`, `title`, `author`, `status`, `rating`, `pages`, `current_page`, `cover_url`, `isbn`, `started_on`, `finished_on`, `notes`, `sort`, `created_at`, `updated_at` | Reading list (`reading`, `to_read`, `paused`, `done`) |
| `People` | `id`, `name`, `relation`, `birthday`, `contact_every_days`, `last_contact`, `notes`, `phone`, `email`, `org`, `created_at`, `updated_at` | Birthdays stored as `YYYY-MM-DD` or `MM-DD` |
| `Inventories` | `id`, `list`, `name`, `qty`, `category`, `location`, `value`, `acquired_on`, `notes`, `created_at`, `updated_at` | Categorized item lists |
| `Courses` | `id`, `code`, `name`, `term`, `credits`, `instructor`, `meets`, `status`, `grade`, `starts_on`, `ends_on`, `sort`, `meta` | Send `meta` as an object; `serializeCell_` prevents double-JSON |
| `Degree_Reqs` | `id`, `program`, `grp`, `code`, `title`, `credits`, `status`, `term`, `grade`, `notes`, `sort` | Reconciled with live sheet & `Education.tsx` |
| `Scholarships` | `id`, `name`, `sponsor`, `amount`, `amount_note`, `deadline`, `decision_on`, `url`, `requirements`, `notes`, `renewable`, `status` | Reconciled with live sheet & `Education.tsx` |
| `Key_Dates` | `id`, `day`, `title`, `course`, `kind`, `area_key`, `source`, `done` | Reconciled with live sheet & `Education.tsx` |
| `Edu_Schools` | `id`, `name`, `kind`, `started`, `ended`, `credential`, `honors`, `gpa`, `credits`, `notes`, `sort` | Reconciled with live sheet & `Education.tsx` |
| `Edu_Courses` | `id`, `school_id`, `term`, `term_order`, `code`, `title`, `credits`, `grade`, `note` | Reconciled with live sheet & `Education.tsx` |
| `Ring_Days` | `id`, `day`, `source`, `vals`, `fetched_at` | Normalized Ultrahuman Ring daily snapshots |
| `Feedback` | `id`, `status`, `kind`, `route`, `context`, `message`, `resolution`, `created_at`, `updated_at` | In-app bug/feature feedback queue |
| `File_Redundancies` | `id`, `logged_at`, `source_location`, `source_name`, `source_url`, `copy_location`, `copy_name`, `copy_url`, `category`, `status`, `notes` | Manual-review log (protected from unforced delete) |
| `Habits` | `id`, `name`, `mode`, `area_id`, `cadence`, `target_per_week`, `days_of_week`, `tiny_version`, `milestones`, `status`, `sort`, `notes`, `created_at`, `updated_at` | Build/break habits (`days_of_week` and `milestones` JSON) |
| `Habit_Logs` | `id`, `habit_id`, `day`, `status`, `value`, `trigger_tag`, `note`, `occurred_at`, `created_at` | Daily habit completions, slips, and trigger tags |

## Frontend, iPhone, PWA & Release Rules

1. **No iOS Safari auto-zoom:** Text-entry `<input>`, `<textarea>`, and `<select>` elements MUST keep `font-size >= 16px` on mobile (CSS and inline styles).
2. **Coarse-pointer touch targets:** Primary controls, header icon buttons, and interactive rows MUST stay `>= 44×44px` on `@media (pointer: coarse)`. Later `@media` blocks (e.g., `max-width: 390px` or `max-height: 540px`) must never shrink them below `44px`.
3. **Focus & keyboard safety:** Hidden/proxy elements (such as haptics `<input type="checkbox" switch>`) MUST never hold focus or trip `html.kb-open` / `body:has(input:focus)` chrome hiding. Mark proxy elements with `data-haptic-proxy="true"` and `aria-hidden="true"`, and restrict `kb-open` detection to visible text-entry inputs.
4. **Viewport & iOS keyboard layout:** Use `dvh` instead of raw `vh` for app viewport sizing. Track `window.visualViewport` (`--vv-h`, `--vv-top`) for keyboard-safe overlays and modals — iOS Safari ignores `interactive-widget=resizes-content`.
5. **PWA updates & lazy-chunk recovery:** Keep `vite-plugin-pwa` `registerType` consistent with Workbox `skipWaiting`/`clientsClaim` (`registerType: 'prompt'` with `skipWaiting: false`, `clientsClaim: false`). Never force-reload mid-session; retain `vite:preloadError` stale-chunk recovery with a single-shot `sessionStorage` guard.
6. **Mobile compositing budget:** Keep `backdrop-filter` bounded over the animated fixed Canvas 2D on `<700px` viewports so iOS WebKit scrolling stays responsive.
7. **Complete `?demo` boot:** Register all `RowTable` demo generators centrally at `?demo` boot (`src/lib/demo-rows.ts`) with synthetic, PII-free data so Home and Search work cold without loading lazy view chunks.
8. **Mandatory WebKit mobile QA:** Every UI, CSS, Thread, or route change MUST pass real WebKit mobile E2E (`python3 tests/e2e/mobile_e2e.py --dist dist --browser webkit`) plus screenshot inspection across `320–430px` portrait, landscape, and keyboard-open heights before shipping. Use the `mobile-qa` and `ariadne-release` skills in `.agents/skills/`.
9. **Canonical repo & PR workflow:** `nickwpalmer/Ariadne` is the canonical repository — avoid parallel edits in duplicate local checkouts. Prefer PRs to `main` with green CI (`.github/workflows/ci.yml` runs on both `pull_request` and `push`, and `deploy.yml` gates Pages deploys on `tsc --noEmit`, `npm test`, and `npm run build`).

## Notes and Citations

Every fact in a `knowledge` note cites its source inline:

```text
Summary line on what this note covers.

- A fact in one sentence. [1]
- A fact backed by two sources. [1][2]

Sources
[1] https://example.org/the/page
[2] Email from Sam Lee, 2026-11-12
```
