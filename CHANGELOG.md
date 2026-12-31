# Changelog

All notable changes to **Ariadne** are documented in this file.
This Markdown changelog is kept in sync with the canonical in-app changelog in [`src/lib/changelog.ts`](src/lib/changelog.ts) (newest first).

> Note: `package.json`, `src/lib/changelog.ts`, `DESIGN.md`, `AGENTS.md`, and `README.md` are kept in version parity (`v5.7.0`).

---

## v5.7.0 — Dec 30, 2026

- Capture, ask and search from Home. Follow the thread through grouped rooms and the labyrinth.
- Plan supports rules, One thing, saved places and starting an unestimated task in a short window.
- Pages continues to use Google Workspace. New display pairing requires a separate Apps Script deployment.
- Private hosting and database migration remain optional. See `server/ROLLOUT.md`.

## v5.6.0 — Dec 30, 2026

**iPhone usability overhaul, Ribbon-framed glass vessels, PWA reliability & WebKit E2E CI**

### iPhone & Touch Fixes
- Fixed the haptics proxy focus bug that tripped `html.kb-open` and hid bottom navigation, FAB, and feedback bubble after taps.
- Eliminated iOS Safari auto-zoom by raising mobile inputs (including Command Palette and subtask quick-add) to `>= 16px`, and ensured primary chrome, Home icons, and habit grids stay comfortably tappable (`2×7` mobile habit grid).
- Restored missing component styles (`.weekhead`, `.stackbar`, `.srow`, `.med-ring`, `.med-timer`, `.tchecks`, `.tcheck`, `.tbox`, `.subtasks`, `.plink`, `.w5`, `.w6`, `.sleep-notes`, `.passed-date`, `.rec-tag`, `.big-chart`, global `.hide-sm`).
- Fixed Calendar `.suggest-card` clipping, narrow-phone month cells, scrollable 5-tab `.seg` bars, universal multi-field `.row` stacking, `>= 11px` typography floor, and `public/bedside.html` narrow-phone overflow.

### Continuous Golden Ribbon UX
- Upgraded Ribbon-framed overlays (Quick Hub, Search, Capture, Feedback) to sculpted frosted glass vessels centered via `visualViewport` (`--vv-h`, `--vv-top`) with the Open Organic Oval Ribbon (`z-index: 41`) wrapping cleanly outside their perimeter.
- Moved tall editors (`FeelSheet`, `JournalEditor`) and `ChangelogModal` to clean scrollable bottom sheets.
- Added a visible Search trigger and touch Ribbon inflection to Menu View (`#/menu`), widened mobile menu rows, unified `Menu` navigation labels, and added a subtle `Tap for Menu` cue on mobile Home.

### Reliability, Customizations & Automated QA
- Switched service worker updates to strictly prompt-based (`registerType: 'prompt'`, `skipWaiting: false`, `clientsClaim: false`) with non-disruptive `UpdateBanner`, single-shot `vite:preloadError` stale-chunk recovery, and centralized `?demo` boot registrations (`src/lib/demo-rows.ts`).
- Added a 61-test Playwright WebKit + Chromium mobile E2E suite (`tests/e2e/mobile_e2e.py`), expanded `tests/guardrails.test.mjs`, enabled CI on `push: [main]` with WebKit E2E + deploy gating, and added repo-tracked `.agents/skills/` and `.agents/hooks.json`.

---

## v5.5.0 — Dec 29, 2026

**Continuous Golden Ribbon (v9 Sign-Off): calligraphic polygon engine, Menu View, Organic Oval, Atlas script & Backyard Playground**

### Ribbon Craft Engine
- Rebuilt the Canvas 2D renderer with centripetal Catmull-Rom resampling (`168` pts), 5-point smoothed normals, and curvature-clamped variable-width ribbon polygons (`pinched` ends, `hairline` nib) in `src/thread/math.ts`.
- Locked 4-pass crisp-core layering: behind-core halo aura (`0.60x`), lifted drop shadow + orbiting 5-stop liquid-gold body, clipped organic dual-wave sheen (`0.45` intensity, `0.20` speed), and crisp specular crest (`#FFFEF4`).
- Disabled pointer breeze outside Playground (`pointerBreeze: 0`), switched to `700ms` tip-first unspool transitions with continuous width interpolation (zero post-arrival pop-widen), and added loading comet + global simultaneous completion shimmer swells wired through `gas.ts`, `sync.ts`, `CommandPalette`, `Feedback`, `Capture`, and `Feel`.

### Signature A, Menu View & Spatial Poses
- Refined Soft Crest Signature A (`src/thread/poses.ts`) with G1-smooth teardrop loop and crossbar junctions; enlarged A on Menu View with no redundant `"Ariadne"` label.
- Added full-screen Menu View (`#/menu`, `src/views/MenuView.tsx`) on iPhone with lower-left tail routing, Quick Log actions, hidden mobile TabBar on Home, and `Menu` tab on inner pages.
- Added `180ms` hover-intent left-rail engagement on Desktop/Mac/iPad, dedicated Tasks Stream pose (`makeTasksPose`), upgraded grand Header wave, continuous 5-curve Ambient morphing, and in-theme gold/navy/ivory/bronze milestone dots (`.ribbon-dot` / `.mh-dot`).

### Organic Oval Modals, Atlas Script & Playground
- Framed Quick Hub, Search (fixed height, zero jitter), Feedback, Capture, and Mood inside a borderless open Organic Oval over a frosted backdrop scrim while keeping tall editors as scrollable cards/drawers.
- Added Editorial Italic cursive `"Atlas"` write-in (`0.40x` slender nib) panning smoothly into the live horizontal (Desktop/iPad) or vertical (iPhone) tree and pausing unexpanded on the dynamically detected active semester folder (`findActiveSemesterPath`).
- Upgraded Backyard Playground (`src/thread/playground.ts`) with enlarged galvanized grey corrugated metal crawl-tube, 6-iteration non-stretching PBD rigid wall collision, 4 trees, red/golden apples (max 4), DE-APPLER reset robot, always-on blinking eyes, and obstacle-aware continuously flowing 5s idle flourish.

---

## v5.4.0 — Dec 29, 2026

**Thread-on-top modal framing, Education dashboard redesign, offline queue hardening & multi-device polish**

### Golden Thread & Motion
- Framed Search (`CommandPalette`), Feedback, Quick Hub, Capture, and standard `<Sheet>` dialogs on top with a non-blocking golden perimeter (`z-index: 43`, `pointer-events: none`) backed by a nested modal stack (`src/thread/store.ts`, `src/thread/poses.ts`, `src/ui/kit.tsx`).
- Fixed desktop Tasks sidebar band layering (`.role-sidebar` at `z-index: 11`) and Thread Playground layering (`z-index: 44` with dimmed chrome).
- Eliminated per-frame `ctx.shadowBlur`, added dirty-rect crossing compositing, pooled point buffers, `Path2D` reuse, AABB crossing culling, `ResizeObserver`-cached sidebar width, liquid Daylight/Night ink transitions, Home `"A"` press-charge glow, and ~30fps idle breathing (`src/thread/engine.ts`).
- Replaced DOM confetti particles with calm luminous Thread shimmers.

### Education Dashboard & Class Rooms
- Modularized `src/views/Education.tsx` under `src/views/education/` with `'upcoming'` status support and smart default term selection honoring `Config` `currentTerm` and upcoming Winter 2027 courses.
- Redesigned Overview as a calm dashboard (term hero + degree ring + GPA snapshot, Up Next strip, container-queried course cards, deep nav row).
- Surfaced live `CourseMeta` details inside Class Rooms (weekly sessions, logistics, focus notes, interactive prep checklists, units, deliverables, linked books, Drive/Canvas links).

### Reliability & Performance
- Fixed offline queue stale-snapshot data-loss race (`src/lib/queue.ts`), protected queued tables in `bootstrap()`, and fixed `setDaily()` duplicate row creation (`src/lib/db.ts`).
- Fixed Atlas folder inspection race (`src/views/Atlas.tsx`), `Checkin` reactive logs (`src/views/Checkin.tsx`), skip-link hash routing (`src/app.tsx`), and Home sleep rounding (`src/views/Home.tsx`).
- Added route-level `lazy`/`Suspense` splitting (`src/app.tsx`), lazy-mounted closed `CommandPalette`, throttled `installRefresh()`, and replaced `O(N²)` `TaskRow` array selectors with primitives.

### iPhone, iPad, MacBook Pro & Echo Show Polish
- Added `visualViewport` keyboard-open detection (`html.kb-open`), >=44px coarse touch targets + 2×5 `.scale` grid on narrow phones, auto-collapsed sidebar on iPad portrait, container queries on `.app:not(.is-home)`, and editorial reading measures on single-column rooms.
- Loaded variable `Outfit` / `Plus Jakarta Sans` font axes, unified `h1` weight (`600`), theme-tokenized modal/pill shadows & SVG gold stops, and removed redundant `backdrop-filter` from ordinary cards.
- Updated `public/bedside.html` with aspect-safe `clamp()` sizing, `America/Detroit` time/rollover alignment, persisted 4 AM reload dedupe, explicit Cancel + Save check-in buttons with double-submit guard, and cached ~12fps Night Dim canvas.

---

## v5.3.0 — Dec 29, 2026

**Wave 5 Finale: Records renewals, Car Service Timeline, iPhone 17 Pro polish & Echo Show easy setup**

### Records Renewals & Copy Links
- Added calm `auto_renew` styling (`"Auto-renews in Xd"` / `"Auto-renewed · verify docs"`) so autopay renewals never show alarming overdue warnings (`src/lib/renewals.ts`, `src/views/Records.tsx`, `src/views/Home.tsx`).
- Added `upcoming_policy` support with clean Current and Upcoming policy sections in the detail drawer and automatic promotion when the effective date arrives.
- Added dedicated **View / Print Copy** (`copy_link`) actions on record cards, detail drawers, and the editor, plus the renewal check & follow-up task lifecycle (`src/lib/db.ts`, `src/views/Tasks.tsx`).
- Reconciled `Records` schema in `gas/Code.js` (`auto_renew`, `upcoming_policy`, `copy_link`, with `upcoming_policy` registered in `JSON_COLS`).

### Car Page (`#/records/car`) & Service History
- Added a continuous single-stroke golden Thread hatchback silhouette on the vehicle hero card with an optional Drive-hosted photo slot (`photo_url` in `assets.meta`).
- Added an odometer / annual spend / records stat strip, maintenance interval schedule with 1-tap `Log` actions, and a chronological vertical Service Timeline (`src/views/Assets.tsx`).
- Consolidated vehicle service history entries into `Ariadne DB -> Asset_Logs` and logged duplicate Drive PDF snapshots in `File_Redundancies` (copy-never-move, zero auto-deletes).

### iPhone 17 Pro Mobile-First Polish & Home Thread
- Scaled the Home calligraphic **"A"** proportionally to its stage container across desktop and mobile viewports (`src/thread/poses.ts`, `src/styles.css`).
- Polished safe-area insets, `scroll-padding-bottom`, 44px touch targets, mobile Habits card wrapping, Calendar focus-window header alignment, short/keyboard-open `402×478` Home clearance, and fixed doubled `/Ariadne/Ariadne/` icon paths in `index.html` and `public/bedside.html`.

### Echo Show 5 One-Time Pairing
- Added client-side URL-fragment auto-setup (`#url=...&token=...`) in `public/bedside.html` that writes to `localStorage` and immediately strips the fragment via `history.replaceState`.
- Added a zero-dependency local SVG QR code generator (`src/lib/qr.ts`) and copyable setup link inside **Settings → Connections → Echo Show 5** so credentials never touch third-party APIs or GitHub servers.

---

## v5.0.1 — Dec 24, 2026

**Overnight audit: backend hardening, WCAG AA polish, privacy scrub, tests & CI**

Local branch: `overnight-audit-2026-12-24` (unpushed; no live Apps Script deploy or Google Workspace mutations performed).

### Backend (`gas/Code.js` v5.0), Auth, Concurrency & Backups (M1)
- Added re-entrant `LockService.getScriptLock()` serialization (`withScriptLock_`, 15 s wait) across all mutating `doPost` actions and scheduled triggers (including `importJournalAndNotesFromDrive`), returning `{ ok: false, error: 'BUSY: retry shortly' }` on contention.
- Hardened authentication with constant-time comparison (`constTimeEq_`) strictly from `POST` JSON bodies; rejected query-string tokens in both `doGet` and `doPost`.
- Enforced strict `force === true` protection against hard-deleting `Config`, `profiles`, and `File_Redundancies` (blank/null IDs treated as safe no-ops).
- Reconciled `DEFAULT_SHEET_HEADERS` across all 24 `Ariadne DB` tabs (including `Tasks.estimate_min`, `Tasks.external_id`, `Degree_Reqs`, `Edu_Schools`, `Scholarships`, `Key_Dates`, `Edu_Courses`, `Books`, `Checkins`, `Goals`, and `Metrics`).
- Made `insertRow_` idempotent on non-empty caller `id` values (auto-generating UUIDs and protecting timestamps on blank/null IDs); deduplicated yearly Journal Doc appends (`[ar-j:<id>]`) and returned `doc_synced` / `doc_deduped` / `doc_error` metadata; parsed date-only `occurred_at` in `America/Detroit`.
- Fixed all-day Google Calendar UTC-to-Detroit date shifts (`parseAllDayDate_`, duration-preserving partial moves, DST-safe next-day noon bumps), prevented double-JSON serialization (`serializeCell_`), enforced `@` text formats on `DATE_ONLY_COLS`/`TIME_ONLY_COLS`, expanded `isFormulaRisk_`, and replaced all `.appendRow()` calls with batched `setValues()`.
- Broadened `detectSecretRisk_` (hard-blocks PEM/PGP private key blocks; warns on API tokens, SSNs, and Luhn-valid card numbers), guarded `Config.settings: null` updates and `Date` serialization, and shallow-merged `Config.settings` across string or object updates.
- Aligned check-in rollover to 4:00 AM `America/Detroit` (`CHECKIN_ROLLOVER_HOUR = 4`) in both `buildBedsideView_` and `handleBedsideCheckin_`.
- Hardened Drive/sync helpers: `resolveDrivePath_` root handling & `.`/`..` rejection, `escMd_` escaping in `System Index.md`, `total_inbox_count` + 400-file search cap with bounded BFS fallback, strict error on missing non-`Main` calendars (`findCalendarForRole_`), underscore support in `extractLsId_`/`stripLsId_`, `syncGoogleTasks` pagination/`external_id`/notes sync, and `syncUltrahumanRing` auth abort (including mixed `401`/`403` + `404`), 5xx/429 retry/backoff, field merge, and DST-safe `noonIso_`.
- Added non-destructive `backupAriadneDbSnapshot()` exporting timestamped JSON snapshots (`ariadne-db-snapshot-v1`) to `My Drive / Ariadne / System & Admin / Backups/` without auto-deleting prior snapshots (`backup_snapshot` action + weekly Sunday 2 AM `America/Detroit` trigger in `setupAutoSync()`).
- Untracked `.clasp.json` (kept intact locally), updated `scripts/gas-setup.sh` to use `jq` + `chmod 600` targeting `gas/.clasp.json`, added `node --check gas/Code.js` + `umask 077` in `.github/workflows/deploy-gas.yml`, and corrected `scripts/logos.py` docstring.
- Scrubbed hardcoded coordinates, addresses, workplace/school/calendar names, and owner defaults from `gas/Code.js` (now configured via `Script Properties` / `Config` with generic defaults).

### Client Core Libs, Offline Queue, Sync, Shell & PWA (M2 + M6c)
- Scrubbed personal data from `src/lib/demo.ts`, `src/lib/commute.ts`, `src/lib/parse.ts`, `src/lib/readiness.ts`, and `src/lib/db.ts` (`'default'` profile fallback); removed hardcoded live Apps Script endpoint URL from `src/lib/gas.ts` in favor of optional `VITE_GAS_URL` (wired into `.github/workflows/deploy.yml`) plus device `localStorage` override.
- Added centralized HTTPS `validateGasUrl()` (with URL credential rejection) and `AbortController` timeouts (`25 s` default, `60 s` heavy ops) in `src/lib/gas.ts`.
- Hardened `src/lib/queue.ts` with expanded `isTransientError` (`429`, `BUSY`, `lock`, `AbortError`, `5xx`, network/timeout), exponential backoff (capped at 5 min), and persisted `failedWrites` quarantine (`life_v3_failed_queue`) instead of silently dropping writes.
- Serialized `syncAll()` (`flushQueue` → `syncGoogleTasks` → `syncRing` → single `bootstrap`) in `src/lib/sync.ts` and removed redundant second `bootstrap()` inside `syncRing()`.
- Exported `America/Detroit` helpers (`DETROIT_TZ`, `CHECKIN_ROLLOVER_HOUR = 4`, `detroitHour`, `detroitHHMM`, `detroitYear`) and DST-safe `fromKey()`/`weekStart()` in `src/lib/dates.ts`; switched `cal.ts`, `drive.ts`, `Assets.tsx`, and `Records.tsx` to `detroitYear()`; switched `repeat.ts`/`parse.ts` to UTC-noon date math with leap-day clamping and regex-safe hyphenated course codes.
- Added `shallowEqual` slice equality in `src/lib/store.ts`; added `timeOnly`/`birthdayOnly` normalization, optimistic rollback on rejection, and `insert()` response metadata forwarding (`deduped`, `doc_synced`, `doc_deduped`, `doc_error`, `warning`) in `src/lib/db.ts` (forwarding finalized in M5); added `clearDriveCache()` and `total_inbox_count` support in `src/lib/drive.ts`.
- Added Preact `ErrorBoundary`, `keydown` cleanup, effect-scoped `setTabs()`, `atlas` shortcut (`1–7`), and skip link / `#main-content` in `src/app.tsx`.
- Hardened UI primitives: `Sheet` focus trap/initial focus/fresh `onCloseRef`, unique `Ring` SVG gradient IDs (`useId`), `ScalePicker` `aria-pressed`, `ListInputs` labels (`src/ui/kit.tsx`); ref-safe step/timer + accessible `<button>` step dots (`src/ui/flow.tsx`); theme-aware `var(--line)` gridlines and gold palette (`src/ui/charts.tsx`).
- Added `<meta name="description">` in `index.html` and excluded unused `logos/*.png` from Workbox precache in `vite.config.ts` (`2505.22 KiB` / 31 entries → `1257.78 KiB` / 21 entries after M2; `1271.71 KiB` / 21 entries after M5 build).

### Styles, Daylight WCAG AA Contrast & Views (M3a + M3b + M6c + M6e + M6f)
- `src/styles.css`: Fixed Daylight and Night contrast tokens to meet WCAG AA (≥ 4.5:1 across `--cta-ink`, `--on-accent`, `--gold-text`, `--faint`, semantic/chart series including `--surface-3` and Night `--gold-soft`, tuned `--grad-3` / `.scale.cool button.on`, dark-surface toast accent tokens `--toast-gold`/`--toast-mint`/`--toast-danger`, theme-aware `--breathe-grad` with `--cta-ink` on `.b-circle`, `.days button.on .wd`, and solid-accent controls, plus `color-mix(in srgb, var(--c) 10%, var(--surface))` on `.pill` and `.rec-cat-pill`), removed duplicate `.app` and `.atlas-files-col` media overrides, added `.skip-link` and `.flow-bar button` rules, and expanded coarse-pointer touch targets to ≥ 44 px.
- Deleted dead `src/views/HomeWidgets.tsx` (206 lines, 0 imports).
- Primary & utility views (M3a): Fixed `CommandPalette` icon keys, `#/atlas` route, dialog a11y, and Detroit dates; fixed `Atlas` cache invalidation (`cacheEpoch`), per-file `Move` targeting, error/Retry states, and generalized category keywords; fixed `Today` `Priority` link, `calRole`, and numeric `Date.parse()`; fixed `Tasks`/`TasksGtd` false toasts, hash sync, `Show N more` toggle, and blur timer cleanup; aligned `Health`/`Insights`/`Ring` chart tokens, `"Stress"` label, deterministic check-in sorting, duplicate CTA removal, and `useMemo`; fixed `Journal` Detroit year, unsaved-edits guard, `doc_synced` warning check, and editor deps; replaced `Checkin` native confirmation dialog with an in-app `Sheet`; added modal focus trap/Escape/gold tokens to `ChangelogModal`; surfaced quarantined `failedWrites` with Retry/Dismiss in `SyncStatus`; updated `Auth`, `Feedback`, and `Help`.
- Secondary views (M3b + M6c + M6e + M6f): Hardened `Settings` (`clearData(true)` + local draft wipe, `validateGasUrl`, `.catch()` on `savePrefs`/`saveProfile`, controlled inputs, demo-mode connection status, `"Save DB Snapshot"` action, accessible disconnect `Sheet`); fixed `Education` to pass plain `Courses.meta` objects (zero `JSON.stringify`), fixed broken icon keys (`settings` → `gear`, `calendar` → `cal`), switched inline Daylight `color:var(--gold)` text in `Education`, `School`, and `Calendar` and Daylight `--c: var(--gold)` pills in `Goals`, `Review`, `Ring`, `Records`, and `Education` (`COURSE_COLORS[0]`) to `var(--gold-text)`, replaced 5 native confirmation dialogs with in-app UI, switched all 8 inline `--danger` confirm buttons across `Education` (4), `Settings`, `School`, `Records`, and `CalendarPlus` from `#fff` to `var(--on-accent)` (Night WCAG AA `2.43:1` → `7.78:1`; Daylight `6.53:1`), replaced pastel hexes with theme tokens, and fixed numeric date compares; expanded `Records` `looksSecret` (Luhn card check, API keys, PEM/PGP private keys, SSN); eliminated all native confirmation dialogs across `src/`, false delete success toasts (`Reading`, `Inventory`, `Feel`), and remaining personal placeholders/real-world labels (`Assets`, `Calendar`, `CalendarPlus`, `Capture`, `Education`, `Notes`, `Settings`); added keyboard accessibility (`Calendar`, `Education`, `Goals`, `Notes`, `People`, `Settings`) and fixed `Area` theme tokens.

### Calligraphic Thread Engine & Echo Show 5 Bedside (M4 + M6c)
- Replaced `ctx.filter` / `octx.filter` blur assignments in both `src/thread/engine.ts` and `public/bedside.html` with layered semi-transparent strokes for cross-browser and Silk performance.
- Hardened `src/thread/engine.ts`: backdrop highlight alpha scaling, `findCrossings()` caching, `document.hidden` render guards, and `syncPose(true)` during scroll anchor refreshes.
- Hardened `public/bedside.html`: removed hardcoded live endpoint and GPS coordinates (now read from backend payload or device `localStorage` via `#setup`), added `fetchWithTimeout` (`AbortController`, 25 s RPC / 15 s weather), aligned 4:00 AM `America/Detroit` check-in rollover (`checkinDayKey`), fixed rounding, `ev.target` guards, and rapid-tap check-in timer races, forced canvas redraw on resize, paused rAF when hidden, unlocked zoom, added `<meta name="description">`, `<main>`, solid warm-ivory Awake `#clock` `<h1>`, `:focus-visible` rings, inline SVG icons, `#ckIn` label, morning completion checkmark, modal Escape/focus trap/restoration, and single-quote escaping in `esc()`.

### Automated Tests, PR CI, Docs & Backups Migration (M5 + M6c)
- Added zero-dependency Node 22 `node:test` suite using existing `esbuild` (`tests/helpers/load-ts.mjs`, `tests/lib.test.mjs`, `tests/gas.test.mjs`, `tests/guardrails.test.mjs`) with tightened privacy/safety guardrails and regression tests covering M6c fixes (`npm test`).
- Configured PR CI in `.github/workflows/ci.yml` (`npm ci`, `npx tsc --noEmit`, `npm test`, `npm run build`, `node --check gas/Code.js`, `bash -n scripts/gas-setup.sh`, `python3 -m py_compile scripts/logos.py`).
- Verified `package.json` `test` and `gas:push` (`-P gas`) alignment with `scripts/gas-setup.sh`; aligned `README.md` (`APP_VERSION = 'v5.0.1'`), `.gitignore` (`__pycache__/`, `*.pyc`), and `AGENTS.md` to v5.0 and marked `REBUILD_PLAN.md` as archived/superseded.
- Updated `life-system-backups` docs (`README.md`, `RESTORE.md`, `BACKUP_MIGRATION.md` aligned to `tab_count >= 20` and opt-in pruning) and hardened the inactive `.github/workflows/ariadne-sheets-backup.yml.template` (`trap` temp-file cleanup, `--passphrase-fd 0`, `BUSY`/429/5xx retry/backoff + timeout, commented-out opt-in 26-week pruning for additive-only safety). All 3 legacy `.dump.gpg` archives and legacy workflows preserved untouched.

### Verification Snapshot (Post-M6e Verification Gate)
- `npx tsc --noEmit`: 0 errors
- `npm run build`: exit 0 (`vite build` in `2.32s`, precache `21 entries (1278.13 KiB)`)
- `npm test`: `31/31` pass (`0 fail / 0 skipped`) across `TZ=UTC`, `TZ=America/Detroit`, and `TZ=Pacific/Kiritimati`
- Inline contrast check: 0 remaining `var(--danger)` buttons with `#fff` / `white` across `src/views/` and `src/ui/`
- `node --check gas/Code.js && bash -n scripts/gas-setup.sh && python3 -m py_compile scripts/logos.py`: OK
- Zero-PII and zero-secret checks clean across modified files (`src/lib/changelog.ts` historical entries scrubbed in M6a).

### Manual-Approval Follow-Ups (Kept Untouched)
- Live Google Drive `System & Admin/` still contains 2 extra index files (`Libraries Index.md`, `Records Index.md`) alongside `System Index.md`.
- Private `life-system-backups` repository retains legacy `SUPABASE_DB_URL` / `ULTRAHUMAN_TOKEN` GitHub secrets, manually disabled legacy workflows, and 3 encrypted `.dump.gpg` archives.
- Public git history retains legacy `.clasp.json` commit (`17159c7`) and earlier hardcoded strings until the owner decides whether to rewrite history, rotate deployment IDs, or configure the `VITE_GAS_URL` secret.
- Deploying `gas/` to live Apps Script and opening/merging a PR from `overnight-audit-2026-12-24` into `main` require explicit owner approval.

---

## v5.0 — Dec 23, 2026

**Minimalist Calligraphic Gold redesign, living Thread transitions & Echo Show 5 v5**

### Midnight Navy & Aegean Marble + Living Gold Thread
- Redesigned desktop, mobile, and bedside views around Midnight Navy & Gold (Night) and Aegean Marble & Gold (Daylight) with Outfit and Plus Jakarta Sans typography.
- Added a persistent 2D Calligraphic Gold Thread forming an unbroken "A" on Today, a reactive sidebar on Tasks, integrated headers on Health and Journal, the horizontal mind map in Atlas, and Capture/Log Mood modal frames.
- Added a Pause ribbon motion toggle in Settings and full reduced-motion support.

### Uncluttered Home, Deep Atlas & Echo Show 5
- Streamlined Today to essentials: date & greeting, sleep pill, time-of-day check-in, Schedule with Leave-by cue, and Priority tasks + Inbox triage count.
- Upgraded Atlas into a progressive horizontal mind map across desktop and iPhone with dynamic subfolder drilling, pan controls, and inline file actions.
- Rebuilt `bedside.html` with true-black Night Dim antique-gold clock + double wave (tap to wake) and Midnight Navy Awake view.

---

## v4.0 — Dec 23, 2026

**Ariadne rebrand, Atlas mind-map archive viewer & live Drive Vault sync**

### Atlas — Interactive Drive Archive Viewer
- Explore `My Drive › Ariadne` in a nested Mind Map (zoom, pan, expandable branches) or mobile Tree view.
- Browse folders, search across Ariadne, open files in Google Drive, upload PDFs/photos into Records, create standalone reference Google Docs, and triage Inbox drops without ever auto-deleting.
- Every file change automatically regenerates `Ariadne / System & Admin / System Index.md`.

### Yearly Journal, Records & Streamlined Calendars
- Journal entries mirror directly to `Ariadne / Records / Journal / <YYYY> Journal` (auto-rolling over each January 1).
- Records cards link directly to Google Drive files & folders, with an integrated Drive file picker inside the Record editor.
- Calendars streamlined to Main, Classes, and live read-only work shifts across web, mobile, and Echo Show 5 bedside.

---

## v3.0 — Dec 15, 2026

**Bright Material 3 Expressive redesign, smart weather commutes & GTD workflow**

### Fresh Design & Motion
- Bright Daylight orange & purple palette (plus refined Plum Dark mode) with a quick header theme switcher.
- Google Material 3 Expressive spring physics on buttons, sheets, chips, and View Transitions.

### Home, Calendar & GTD Tasks
- Weather- & traffic-aware Leave-by commute card (flags snow & ice delays + 1-tap Google Maps directions).
- Physiology-backed Ultrahuman readiness summary vs. your 14-day personal baseline.
- Visual hourly Timeline + List toggle on Calendar, manual Event create/edit/delete, and optional suggestions without forced time-blocking.
- 1-tap Snooze chips, GTD Waiting tab, `@context` / `~duration` filters, course-aware Capture, `Cmd/Ctrl+K` Command Palette, and Google Tasks widget sync.

### Education, Health & System
- Customizable progressive course pages with room, office hours, links drawer, linked notes, and a built-in Study Timer.
- Cross-metric insights connecting Ring sleep/HRV/recovery & habits to mood, focus, and energy.
- Instant offline-safe SWR caching + write queue, Morning Readiness on Echo Show 5, `[[wiki-links]]` in Notes, and a persistent Feedback bubble.

---

## v2.1 — Dec 14, 2026

**Education Degree Plan & Ultrahuman Health Overhaul**

### Highlights
- Full Ultrahuman readiness hero, 7-night sleep strip, stage breakdown, and interactive scrubbable trend charts.
- Degree program tracker, key-date editor, GPA trajectory chart, and scholarship pipeline.
