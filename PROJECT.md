# Project: Ariadne Life System — Overnight Deep Audit & Improvement

## Architecture
- **Frontend SPA:** Preact 10 + Vite 7 + TypeScript 5.9 + `vite-plugin-pwa`, deployed to GitHub Pages (`/Ariadne/`). Custom micro-batched store (`src/lib/store.ts`), hash routing (`src/app.tsx`), Canvas 2D Calligraphic Thread (`src/thread/`), shared UI primitives (`src/ui/`), 34 views (`src/views/`), monolithic design stylesheet (`src/styles.css`, Midnight Navy Night + Aegean Marble Daylight + Continuous Golden Thread).
- **Standalone Display:** `public/bedside.html` — self-contained Echo Show 5 (960×480) touch UI with Night Dim / Awake modes, weather, check-in modal, and 4 AM OTA reload.
- **Backend:** Google Apps Script (`gas/Code.js`, `gas/appsscript.json`) deployed as Web App (`USER_DEPLOYING` / `ANYONE_ANONYMOUS` + shared `API_TOKEN`). Unified Google Drive architecture (`My Drive / Ariadne/`) + 24-tab `Ariadne DB` Google Sheet + Google Calendar (`Main`, `Classes`, `Connecteam`) + Google Tasks (`Ariadne` list) + Yearly Journal Doc + `System Index.md` + Ultrahuman Ring sync.
- **Backups Repo:** `/home/antigravity/nickwpalmer/life-system-backups` (private; legacy Supabase Postgres workflows currently `disabled_manually`, zero automated Workspace backups).
- **Canonical Changelog:** `src/lib/changelog.ts` (`APP_VERSION`, `CHANGELOG: ChangelogRelease[]`, rendered by `src/views/Changelog.tsx`), mirrored in root `CHANGELOG.md` created during this run.
- **Git / Deploy Safety Rule:** Do **NOT** push to remote `main` or run `gas:push` (auto-deploy triggers are active on `main`). Work locally on branch `overnight-audit-2026-12-24` cut from `37d99ae`. Do **NOT** mutate or delete live Google Workspace data or existing `.dump.gpg` backups.

## Code Layout
- `gas/` — `Code.js`, `appsscript.json`
- `scripts/` — `gas-setup.sh`, `logos.py`
- `.github/workflows/` — `deploy.yml`, `deploy-gas.yml`, `ci.yml` (new)
- `src/lib/` — client data/sync/domain utilities, `changelog.ts`
- `src/thread/` — `engine.ts`, `poses.ts`, `store.ts`, `ThreadCanvas.tsx`, `types.ts`
- `src/ui/` — `kit.tsx`, `flow.tsx`, `charts.tsx`, `icons.tsx`
- `src/views/` — room views (note: `HomeWidgets.tsx` is dead code)
- `src/app.tsx`, `src/styles.css`, `index.html`, `vite.config.ts`
- `public/bedside.html` — Echo Show 5 standalone client
- `tests/` — new automated unit & static guardrail test suite (Node 22 `node:test`)
- `CHANGELOG.md` — new root changelog synced with `src/lib/changelog.ts`

## Feature Inventory (Audit & Improvement Items)
Every Step 0 Survey finding assigned to a milestone (none unassigned):

| # | Feature / Finding | Description | Milestone | Source |
|---|-------------------|-------------|-----------|--------|
| 1 | Branch & Build Baseline | Cut local `overnight-audit-2026-12-24`, install `npm ci`, verify baseline `npm run build` | M1 | system survey |
| 2 | `.clasp.json` Untracking & Setup | `git rm --cached .clasp.json`, align `gas-setup.sh` (`jq` JSON, `gas/.clasp.json`, canonical `nickwpalmer/Ariadne`), add `node --check` + `umask 077` in `deploy-gas.yml`, fix `logos.py` docstring | M1 | system H1, backend C-1/M-4/L-11 |
| 3 | GAS Concurrency (`LockService`) | Wrap all mutating GAS paths and triggers with `LockService.getScriptLock()` + retryable `BUSY` error | M1 | backend C-4 |
| 4 | GAS Schema Drift Reconciliation | Update `DEFAULT_SHEET_HEADERS` to match live `Ariadne DB` + `Education.tsx` (9 drifted tabs) AND add `Tasks.estimate_min`, `Tasks.external_id` | M1 | system H3, backend H-1 |
| 5 | GAS Idempotency & Journal Sync | Dedupe `insertRow_` by `id`; dedupe `appendJournalEntryToDoc_` & return `doc_synced`/`doc_error` | M1 | backend H-3/M-9 |
| 6 | GAS Auth & Delete Safety | Constant-time token compare, reject query-param token, protect `config`/`file_redundancies` from hard delete | M1 | backend H-2 |
| 7 | GAS Timezone, Serialization & Hygiene | Fix all-day Calendar UTC→Detroit `-1 day`, `serializeCell_` double-JSON, `readSheet_` `due_time`/`birthday` & `@` format, harden `isFormulaRisk_`, replace `appendRow`, 4 AM rollover, `syncGoogleTasks` fixes, `syncUltrahumanRing` auth abort/merge/DST noon/backoff, Drive search cap & `total_inbox_count`, batch row writes, Markdown escaping, reject `.`/`..`, `findCalendarForRole_` error, secret-pattern guard, merge `Config.settings` | M1 | backend H-4/H-7/M-1/M-2/M-3/M-6/M-7/M-8/L-1–L-9 |
| 8 | GAS PII Scrub & Non-Destructive Backup Helper | Move hardcoded addresses/ZIP/coords/school/work/cal pattern to `Script Properties`/`Config` with generic defaults; add non-destructive `backupAriadneDbSnapshot()` (exports JSON snapshot to `System & Admin / Backups/`, never auto-deletes) | M1 | system C1/H2, backend C-3/H-8 |
| 9 | Client Libs Privacy & Security | Scrub PII from `demo.ts`, `commute.ts`, `parse.ts`, `readiness.ts`; remove hardcoded live GAS URL from `gas.ts` (support `VITE_GAS_URL` env in `deploy.yml` + graceful setup prompt); centralize HTTPS validation | M2 | frontend C1, backend C-2/C-3/M-11 |
| 10 | Client State, Sync, Queue & Timezone | `store.ts` slice equality check; `gas.ts` `AbortController` timeouts; `queue.ts` transient regex/backoff/dropped-write alerts; `sync.ts` sequential `syncAll()` + leaner `syncRing()`; `db.ts` normalization & optimistic rollback; `drive.ts` `clearDriveCache()` + `total_inbox_count` + Detroit year; `dates.ts` Detroit helper | M2 | frontend H7/H8/M4, backend C-4/H-5/H-6/M-2/M-5/M-8/L-6/L-9 |
| 11 | App Shell, UI Primitives & PWA | `app.tsx` `ErrorBoundary`, cleanup `keydown`, remove render-time `setTabs()`, `atlas` shortcut, skip link, clean `stopQueue`; `ui/kit.tsx` `Sheet` focus trap/initial focus/fresh `onClose`, unique `Ring` gradient ID, `ScalePicker` `aria-pressed`, `ListInputs` labels; `ui/flow.tsx` stale closures/timeout/button dots; `ui/charts.tsx` `var(--line)` gridlines + accessible palette; `index.html`/`vite.config.ts` meta description + trim unused logo PNGs from precache | M2 | frontend H1/H4/M2/M6/M7/L1/L2 |
| 12 | Styles, Daylight WCAG AA & CSS Cleanup | Fix Daylight `--cta-ink` (`#141c2d`), darken Daylight `--gold-text`/`--faint` ≥ 4.5:1; deduplicate `.atlas-node`, `.atlas-file-card`, `.card`, `.btn.primary`; touch targets ≥ 44px; normalize core contrast tokens | M3a | frontend H1/M1/L5 |
| 13 | Primary & Utility Views Fixes | `CommandPalette` icons/route/copy/error tone/UTC/a11y; `Atlas` cache refresh/Move/error states/labels/privacy/copy; `Today` Priority link/`calRole`/ISO compare; `Tasks` & `TasksGtd` false toasts/hash sync/blur timeout/privacy/a11y; `Health`/`Insights`/`Ring` chart palette/Anxiety label/unsorted checkin/duplicate CTA/memo; `Journal` false toast/mid-file import/editor deps/labels/Detroit year; `Checkin` false toast/confirm; `Changelog` modal a11y/badge; `Feedback` UTC/copy; `Auth` URL/placeholder/`.morph`; `SyncStatus`/`Help` copy; delete dead `HomeWidgets.tsx` | M3a | frontend C1/H1/H2/H3/H4/H8/M2/M3/M4/M6/M8/L1–L8 |
| 14 | Secondary Views Privacy, A11y & Fixes | `Settings` disconnect `clearData(true)`+`clearDriveCache()`, `.catch()`, controlled inputs, URL validation, privacy, `vice` cleanup, Gemini demo state, `confirm()`; `Education` `meta` object (not stringified), privacy, chart colors, a11y, `confirm()`; `Assets`/`Calendar`/`CalendarPlus`/`Capture`/`Records`/`School`/`Area`/`Review`/`Goals`/`DailyLog`/`Notes`/`People`/`Reading`/`Inventory`/`Feel` privacy, a11y, `confirm()`, ISO compare, `looksSecret` expansion | M3b | frontend C1/H1/H8/M4/M6/M8/L1, backend C-3/H-6/M-1/M-11/L-7 |
| 15 | Thread Engine & `bedside.html` Hardening | Replace `ctx.filter` blur in `engine.ts` + `bedside.html`; fix backdrop alpha, hidden-tab pause, `findCrossings` caching, scroll `syncPose`; `bedside.html` privacy (`DEFAULT_GAS_URL`, `LAT`/`LON`), scale-tap race/null deref, UTC `demoView().day`, resize blank canvas, hidden rAF pause, clock gradient-text removal, zoom unlock, `<main>`/`<h1>`/`:focus-visible`, modal focus/Escape, `#ckIn` label, morning ✓, `AbortController` timeout, `esc()` single-quote, `<meta name="description">` | M4 | frontend C1/H4/H5/H6/M5/L2, backend C-2/C-3/H-5/L-6/L-8 |
| 16 | Automated Test Suite, PR CI & Docs/Backups | `tests/` using Node 22 `node:test` (pure libs, queue transient logic, `gas/Code.js` helpers & header parity, zero-delete & privacy checks); `.github/workflows/ci.yml` PR workflow; `package.json` `test` script & `gas:push` alignment; update `README.md`, `AGENTS.md`, `REBUILD_PLAN.md`; add non-destructive Google Sheets backup migration guide & disabled workflow template in `life-system-backups/` (no deletions!) | M5 | system C1/H4/M2/M3/M5/L3, backend H-8/M-4/M-10 |
| 17 | Changelog & Final Whole-Project Verification | Record all overnight changes cleanly in `src/lib/changelog.ts` (generic, no PII) and root `CHANGELOG.md`; run full verification (`npm run build`, `npm test`, privacy/UTC/icon/contrast gates, headless check if available); whole-project Forensic Auditor; summarize manual-approval follow-ups | M6 | system L1, ORIGINAL_REQUEST.md |

## Milestones
| # | Name | Scope (Exclusive Files) | Dependencies | Status |
|---|------|-------------------------|-------------|--------|
| M1 | Backend (`gas/`), Config & Security Hardening | `gas/Code.js`, `gas/appsscript.json`, `.clasp.json` (untrack), `scripts/gas-setup.sh`, `scripts/logos.py`, `.github/workflows/deploy-gas.yml` (+ branch setup & `npm ci`) | none | DONE (M6g CLEAN gate) |
| M2 | Client Core Libs, App Shell, UI Primitives & PWA | `src/lib/*` (except `changelog.ts`), `src/app.tsx`, `src/ui/{kit,flow,charts}.tsx`, `index.html`, `vite.config.ts`, `.github/workflows/deploy.yml` | M1 (branch + `npm ci`) | DONE (M6g CLEAN gate) |
| M3a | Styles, Daylight WCAG AA & Primary Views | `src/styles.css`, `src/views/{Today,Tasks,TasksGtd,Atlas,Health,Insights,Ring,Journal,Checkin,CommandPalette,Changelog,Feedback,Auth,SyncStatus,Help,More}.tsx`, remove dead `src/views/HomeWidgets.tsx` | M2 | DONE (M6g CLEAN gate; WCAG AA ≥ 4.5:1 verified) |
| M3b | Secondary Views Privacy, A11y & Bug Fixes | `src/views/{Settings,Education,Assets,Calendar,CalendarPlus,Capture,Records,School,Area,Review,Goals,DailyLog,Notes,People,Reading,Inventory,Feel}.tsx` | M2 | DONE (M6g CLEAN gate; 8 `--danger` buttons `6.53:1`/`7.78:1`, 0 missing icons) |
| M4 | Thread Engine & `bedside.html` Hardening | `src/thread/engine.ts`, `public/bedside.html` | M1 (branch + `npm ci`) | DONE (M6g CLEAN gate) |
| M5 | Automated Tests, PR CI, Docs & Backups Migration | `tests/**`, `.github/workflows/ci.yml`, `package.json`, `src/lib/db.ts` (`insert()` return forwarding), `README.md`, `AGENTS.md`, `REBUILD_PLAN.md`, `../life-system-backups/{README.md,RESTORE.md,BACKUP_MIGRATION.md,.github/workflows/ariadne-sheets-backup.yml.template}` | M1, M2, M3a, M3b, M4 | DONE (M6g CLEAN gate; `31/31` pass across 3 TZs) |
| M6 | Changelog, Final Verification & Whole-Project Audit | `src/lib/changelog.ts`, `CHANGELOG.md` (+ M6b–M6g fixes & verification waves) | M5 | DONE (M6g unanimous: APPROVE + APPROVE + CLEAN; `build` `2.38s`, `1278.32 KiB`) |

## Interface Contracts
### `gas/Code.js` ↔ `src/lib/` (`gas.ts`, `db.ts`, `sync.ts`, `drive.ts`)
- Auth: `doPost` JSON body `{ action, token, ... }`; reject `token` in GET query strings; constant-time compare (`constTimeEq_`).
- Concurrency: Mutating `doPost` actions and scheduled triggers acquire `LockService.getScriptLock()` (`tryLock(15000)`); contention returns `{ ok: false, error: 'BUSY: retry shortly' }`.
- `Tasks` headers include `estimate_min` and `external_id`.
- `Degree_Reqs`, `Edu_Schools`, `Scholarships`, `Key_Dates`, `Edu_Courses`, `Books` headers match live `Ariadne DB` and `src/views/Education.tsx`.
- `insertRow_` is idempotent by `id` (returns `{ ok: true, row, deduped: true }` on existing ID).
- `Courses.meta` is sent as an object from `Education.tsx`, and `serializeCell_` avoids double-stringifying valid JSON strings.
- `insert` on `journal` returns `{ ok: true, row, doc_synced: boolean, doc_error?: string }`.
- `buildDriveTree_` returns `total_inbox_count` alongside `inbox_files` (capped list).
- Check-in night rollover cutoff is `4:00 AM` (`hour < 4`) in `America/Detroit` on both backend and frontend.
- Protected tables (`config`, `file_redundancies`) reject unforced hard `delete`.
- `backupAriadneDbSnapshot()` writes a JSON snapshot copy to `System & Admin / Backups/` (never auto-deletes).

### Client `src/lib/gas.ts` ↔ `Auth.tsx` / `Settings.tsx` / `deploy.yml`
- Endpoint URL resolves from `localStorage` override → `import.meta.env.VITE_GAS_URL` → `''` (no hardcoded live URL in repo).
- `gasCallWith` enforces `AbortController` timeout (25s normal / 60s heavy ops) and centralized HTTPS validation.

### Client `src/lib/drive.ts` ↔ `Settings.tsx` disconnect
- `clearDriveCache()` clears in-memory `cachedTree` and Drive localStorage cache; `Settings.tsx` disconnect calls `clearData(true)` + `clearDriveCache()`.

## Open Decisions (Preserved from `DESIGN.md` — Do NOT Decide Unilaterally)
1. Final Google Fonts trio
2. Top-level nav set
3. Home "A" final sizing
4. Finances room
5. Final PWA app icon selection

## Manual-Approval Follow-Ups (Never Auto-Executed)
- Live Drive `System & Admin/` has 2 extra index files (`Libraries Index.md`, `Records Index.md`) alongside `System Index.md`.
- `life-system-backups/` has legacy `SUPABASE_DB_URL` / `ULTRAHUMAN_TOKEN` GitHub secrets and disabled Supabase workflows + 3 `.dump.gpg` archives (kept untouched).
- Public git history retains `.clasp.json` commit `17159c7` and old hardcoded strings until owner decides whether to rewrite history / rotate Apps Script deployment ID / add `VITE_GAS_URL` secret.
- Confirm whether `gas/` should be pushed to live Apps Script and whether `overnight-audit-2026-12-24` should be merged/PR'd into `main`.
