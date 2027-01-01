# Ariadne

**Contributors** · [Ariadne work queue](https://github.com/nickwpalmer/Ariadne/issues/13) tracks current tasks, changes, questions and claims across tools.

Personal life & archive system: check-ins, quick logs, tasks, calendar, education, health, yearly journal, records, Atlas Drive mind-map viewer, and insights.
Installable web app (PWA) for iPhone and desktop, plus a standalone Echo Show 5 bedside display.

- Repository: `https://github.com/nickwpalmer/Ariadne`
- Live PWA: `https://nickwpalmer.github.io/Ariadne/`
- Bedside Display: `https://nickwpalmer.github.io/Ariadne/bedside.html`

## Architecture (v5.7 — Unified Google Workspace)

- **Front end:** Vite 7 + Preact 10 + TypeScript 5.9 + `vite-plugin-pwa`, deployed to GitHub Pages via `.github/workflows/deploy.yml` (set optional `VITE_GAS_URL` repository secret to pre-populate the Web App endpoint at build time).
- **Backend:** Google Apps Script Web App (`gas/Code.js` v5.7) bound to `Ariadne DB` inside `My Drive / Ariadne/`:
  - **Google Sheets (`Ariadne DB`, 26 tabs):** `Config`, `Areas`, `Metrics` (includes `icon`), `Tasks` (includes `estimate_min`, `external_id`), `Logs`, `Checkins` (`created_at`, `updated_at`), `Goals` (`suggested`, `created_at`, `updated_at`), `Journal`, `Notes`, `Records` (includes `auto_renew`, `upcoming_policy`, `copy_link`), `Assets`, `Asset_Logs`, `Books` (`cover_url`, `isbn`), `People`, `Inventories`, `Courses`, `Degree_Reqs` (`grp`, `code`, `term`, `grade`), `Scholarships` (`sponsor`, `amount_note`, `requirements`, `renewable`), `Key_Dates` (`course`, `area_key`, `source`), `Edu_Schools` (`started`, `ended`, `credential`, `honors`, `credits`), `Edu_Courses` (`note`), `Ring_Days`, `Feedback`, `File_Redundancies`, `Habits`, `Habit_Logs`.
  - **Google Drive (`My Drive / Ariadne/`):** Unified archive (`Inbox/`, `Records/`, `Libraries/`, `System & Admin/`). Atlas browses folders in a nested Mind Map or mobile Tree, uploads files (`<= 8 MB`), creates standalone reference Google Docs, triages `Inbox` drops, and auto-regenerates `System & Admin / System Index.md` on every change (strictly zero auto-deletes).
  - **Additive Backups (`backupAriadneDbSnapshot()`):** Exports timestamped JSON snapshots (`schema: 'ariadne-db-snapshot-v1'`) to `My Drive / Ariadne / System & Admin / Backups/` without auto-deleting prior snapshots. Runnable manually from Settings (`Save DB Snapshot`) or weekly via the trigger installed by `setupAutoSync()`.
  - **Yearly Journal:** Mirrors entries into `Ariadne / Records / Journal / <YYYY> Journal` (auto-rolling over on Jan 1 in `America/Detroit`) and returns `doc_synced` / `doc_error` status to the client.
  - **Google Calendar:** Reads `Main` (writable), `Classes` (writable), and a read-only **Work shifts** calendar matched by `WORK_CAL_PATTERN` (default `Connecteam|^Work$`). Action items and renewals stay in Google Tasks (`Ariadne` list) and `Ariadne DB`.
  - **Ultrahuman Ring:** Synced via Apps Script (`syncUltrahumanRing()` + scheduled trigger) using `ULTRAHUMAN_TOKEN` in Script Properties.
- **Security & Privacy:** Public repo contains zero credentials, live deployment URLs, or personal data. Each device configures its endpoint (from `VITE_GAS_URL` or device `localStorage`) and `API_TOKEN`, validated over HTTPS and sent strictly in the `POST` JSON body (`Content-Type: text/plain;charset=utf-8` to skip CORS preflight). Query-string tokens are rejected. Mutating backend paths serialize via `LockService.getScriptLock()`, compare tokens in constant time (`constTimeEq_`), block private keys via `detectSecretRisk_`, and protect `Config` / `File_Redundancies` from unforced hard deletes.

## Configuration

### Apps Script `Script Properties` (`Project Settings -> Script Properties`)

| Key | Required | Purpose |
|---|---|---|
| `API_TOKEN` | Yes | Shared secret sent in `POST` JSON body (40+ random characters) |
| `ULTRAHUMAN_TOKEN` | Optional | Ultrahuman Personal API Token for `syncUltrahumanRing()` |
| `WEATHER_LAT` / `WEATHER_LON` | Optional | Coordinates for weather-aware commute alerts and bedside weather |
| `HOME_ADDR` / `SCHOOL_ADDR` / `WORK_ADDR` | Optional | Default commute addresses (overridable via `Config.settings`) |
| `WORK_CAL_PATTERN` | Optional | Regex source for read-only Work shifts calendar (default `Connecteam\|^Work$`) |
| `EXCLUDED_CAL_NAMES` | Optional | Comma-separated retired calendar names to skip |

### Frontend Environment & `localStorage` Keys

- **Build-time env:** `VITE_GAS_URL` (optional HTTPS Apps Script `/exec` URL injected by `.github/workflows/deploy.yml`).
- **Device `localStorage` keys:**
  - Auth & endpoint: `life.gas_url`, `life.gas_token`
  - Offline caches & queues: `life_v3_boot`, `life_v3_rows_*`, `life_v3_drive_tree`, `life_v3_queue`, `life_v3_failed_queue`, `life_v3_timer`
  - UI & drafts: `life-theme`, `life-logo`, `life-pause-motion`, `life-side-mini`, `life-haptics`, `ariadne_seen_version`, `sort-*`, `journal-draft`, `review-draft-*`

## Development, Testing & Deployment

```bash
npm ci                 # install dependencies
npm run dev            # local Vite dev server
npm test               # Node 22 unit tests & static guardrails (tests/*.test.mjs)
npx tsc --noEmit       # strict TypeScript type-check
npm run build          # type-check + production PWA build (dist/)
node --check gas/Code.js
bash -n scripts/gas-setup.sh
python3 -m py_compile scripts/logos.py
python3 tests/e2e/mobile_e2e.py --dist dist --browser webkit   # real WebKit mobile E2E suite
```

- **CI (`.github/workflows/ci.yml`):** Runs `npm ci`, `npx tsc --noEmit`, `npm test`, `npm run build`, syntax checks (`gas/Code.js`, `scripts/gas-setup.sh`, `scripts/logos.py`, `.agents/hooks/ariadne_hooks.py`), and a Playwright WebKit mobile E2E job (`tests/e2e/mobile_e2e.py`) on both pull requests and pushes to `main`.
- **Pages Deploy (`.github/workflows/deploy.yml`):** Gates GitHub Pages deploys on `npx tsc --noEmit`, `npm test`, and `npm run build`.
- **Antigravity Customizations (`.agents/`):** Tracks workspace skills (`mobile-qa`, `ariadne-release` under `.agents/skills/`) and lifecycle hooks (`.agents/hooks.json`, `.agents/hooks/ariadne_hooks.py`). Local teamwork metadata in `.agents/teamwork/` is gitignored.
- **Apps Script Setup & Push:** `npm run gas:setup` runs `scripts/gas-setup.sh` to create a local gitignored `gas/.clasp.json` (never committed at repo root). `npm run gas:push` pushes `gas/` using `clasp -P gas push --force`. Automated pushes on `main` touching `gas/**` run via `.github/workflows/deploy-gas.yml`.
- **Check-in Rollover:** Both backend and frontend use `4:00 AM` (`CHECKIN_ROLLOVER_HOUR = 4`) in `America/Detroit`.

## Code Map

- `src/lib/gas.ts` — HTTPS-validated Apps Script `POST` client (`AbortController` timeouts) and `localStorage` credential helpers.
- `src/lib/db.ts` — Store hydration, `timeOnly`/`birthdayOnly` normalization, optimistic CRUD with `insert()` response metadata forwarding (`doc_synced`, `doc_error`, `deduped`, `warning`), and rollback on permanent errors.
- `src/lib/queue.ts` — Offline-safe FIFO write queue with transient error detection, exponential backoff, and quarantined `failedWrites` recovery.
- `src/lib/drive.ts` — Ariadne Drive Vault, Atlas folder graph, uploads, Inbox triage, `System Index.md`, `clearDriveCache()`, and yearly Journal Doc client.
- `src/lib/dates.ts` — Canonical `America/Detroit` date/hour/year helpers, DST-safe `fromKey()`/`weekStart()`, and 4 AM rollover logic.
- `src/lib/sync.ts` — Sequential `syncAll()` (`flushQueue` → `syncGoogleTasks` → `syncRing` → `bootstrap`), live calendar, and update checks.
- `src/lib/rows.ts` — Lazy-loaded tables (`records`, `assets`, `books`, `courses`, `degree_reqs`, `scholarships`, `ring_days`, `habits`, `habit_logs`, etc.).
- `src/lib/demo.ts` / `src/lib/demo-rows.ts` — Synthetic, PII-free `?demo` dataset and boot-time `RowTable` demo registrations.
- `src/lib/changelog.ts` — Canonical in-app release changelog (`APP_VERSION = 'v5.7.0'`).
- `src/thread/` — Framework-free Calligraphic Gold Thread Canvas 2D engine (`engine.ts`) and poses.
- `src/views/` — App rooms (`Home`, `MenuView`, `Tasks`, `Habits`, `Calendar`, `Education`, `Health`, `Journal`, `Notes`, `Records`, `Atlas`, `Settings`, etc.).
- `public/bedside.html` — Standalone Echo Show 5 (960×480) touch display with one-time pairing, unnamed commitments, optional local weather and night dimming. Deploy the matching Apps Script before pairing. See [private rollout and credential rotation](server/ROLLOUT.md).
- `gas/` — Google Apps Script backend (`Code.js`, `AI.js` for Ask and Capture sorting, `appsscript.json`) managed via `@google/clasp -P gas`.
- `tests/` — Zero-dependency Node 22 `node:test` suite (`lib.test.mjs`, `gas.test.mjs`, `guardrails.test.mjs`, etc.) using existing `esbuild`.
- `tests/e2e/` — Python Playwright WebKit/Chromium mobile E2E suite (`mobile_e2e.py`) testing real touch viewports (`320–430px`, landscape, keyboard-open) and `bedside.html`.
- `.agents/` — Tracked Antigravity workspace customizations (`skills/mobile-qa`, `skills/ariadne-release`, `hooks.json`, `hooks/ariadne_hooks.py`).
