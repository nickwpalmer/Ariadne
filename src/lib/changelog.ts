/**
 * App version & automatic "What's New" changelog shown once after updates.
 */
export const APP_VERSION = 'v5.7.0'
const SEEN_KEY = 'ariadne_seen_version'

export type ChangelogRelease = {
  version: string
  date: string
  headline: string
  sections: { title: string; items: string[] }[]
}

export const CHANGELOG: ChangelogRelease[] = [
  {
    version: 'v5.7.0',
    date: 'Dec 30, 2026',
    headline: 'A quieter Home and a place to pick up again',
    sections: [
      { title: 'Home', items: ['Capture, ask or search from one place. Explore rooms by what you want to do.'] },
      { title: 'Plan', items: ['Open One thing to focus. Save a place, then ask “Where did I leave off?”',
        'Choose a time window to start a task even when you haven’t estimated it.'] },
      { title: 'Bedside', items: ['New pairing requires the updated Apps Script. Keep your account token off the display.'] },
    ],
  },
  {
    version: 'v5.6.0',
    date: 'Dec 30, 2026',
    headline: 'iPhone usability overhaul, Ribbon-framed glass vessels, PWA reliability & WebKit E2E CI',
    sections: [
      {
        title: 'iPhone & Touch Fixes',
        items: [
          'Fixed the haptics proxy focus bug that tripped html.kb-open and hid bottom navigation, FAB, and feedback bubble after taps.',
          'Eliminated iOS Safari auto-zoom by raising mobile inputs (including Command Palette and subtask quick-add) to >= 16px, and ensured primary chrome, Home icons, and habit grids stay comfortably tappable.',
          'Restored missing component styles (.weekhead, .stackbar, .srow, .med-ring, .med-timer, .tchecks, .tcheck, .tbox, .subtasks, .plink, .sleep-notes, .passed-date, .rec-tag, .big-chart, .hide-sm).',
          'Fixed Calendar suggestion card clipping, narrow-phone month cells, scrollable 5-tab segmented bars, multi-field form row wrapping, typography >= 11px floor, and bedside.html phone overflow.',
        ],
      },
      {
        title: 'Continuous Golden Ribbon UX',
        items: [
          'Upgraded Ribbon-framed overlays (Quick Hub, Search, Capture, Feedback) to sculpted frosted glass vessels centered via visualViewport with the Open Organic Oval Ribbon wrapping outside their perimeter.',
          'Moved tall editors (Log Mood, Journal Editor) and What’s New to clean scrollable bottom sheets.',
          'Added a visible Search trigger and touch Ribbon inflection to Menu View (#/menu), widened mobile menu rows, and added a subtle Tap for Menu cue on mobile Home.',
        ],
      },
      {
        title: 'Reliability, Customizations & Automated QA',
        items: [
          'Switched service worker updates to strictly prompt-based (no mid-session auto-reload) with single-shot vite:preloadError lazy-chunk recovery and centralized cold-boot ?demo row registrations.',
          'Added a 61-test Playwright WebKit + Chromium mobile E2E suite, expanded guardrails (schema/version/demo/PWA/input-zoom parity), updated CI/deploy gating, and added repo-tracked Antigravity skills & hooks.',
        ],
      },
    ],
  },
  {
    version: 'v5.5.0',
    date: 'Dec 29, 2026',
    headline: 'Continuous Golden Ribbon (v9 Sign-Off): calligraphic polygon engine, Menu View, Organic Oval, Atlas script & Backyard Playground',
    sections: [
      {
        title: 'Ribbon Craft Engine',
        items: [
          'Rebuilt the Canvas 2D renderer with centripetal Catmull-Rom resampling (168 pts), 5-point smoothed normals, and curvature-clamped variable-width ribbon polygons (pinched tips, hairline nib).',
          'Locked 4-pass crisp-core layering: behind-core halo aura, lifted drop shadow + orbiting 5-stop liquid gold, clipped organic dual-wave sheen, and crisp specular crest.',
          'Removed pointer breeze outside Playground, switched to 700ms tip-first unspool transitions with continuous width interpolation, and added loading comet + global simultaneous completion shimmer swells.',
        ],
      },
      {
        title: 'Signature A, Menu View & Spatial Poses',
        items: [
          'Refined Soft Crest Signature A with G1-smooth teardrop loop and crossbar junctions; enlarged A on Menu View without redundant caption text.',
          'Added full-screen Menu View (#/menu) on iPhone (lower-left tail routing, Quick Log strip, TabBar hidden on Home, Menu tab on inner pages) and 180ms hover-intent rail engagement on Desktop/iPad.',
          'Deployed dedicated Tasks Stream pose, upgraded grand Header wave, continuous 5-curve Ambient morphing, and in-theme gold/navy/ivory/bronze milestone dots.',
        ],
      },
      {
        title: 'Organic Oval Modals, Atlas Script & Playground',
        items: [
          'Framed Quick Hub, Search (fixed height, zero jitter), Feedback, Capture, and Mood inside a borderless open Organic Oval over a frosted scrim while keeping tall editors as scrollable cards/drawers.',
          'Added Editorial Italic cursive "Atlas" write-in (0.40x slender nib) panning smoothly into the live horizontal/vertical tree and pausing unexpanded on the active semester folder.',
          'Upgraded Backyard Playground with enlarged grey corrugated metal crawl-tube, 6-iteration non-stretching PBD rigid wall collision, 4 trees, red/golden apples, DE-APPLER reset robot, always-on blinking eyes, and obstacle-aware flowing 5s idle flourish.',
        ],
      },
    ],
  },
  {
    version: 'v5.4.0',
    date: 'Dec 29, 2026',
    headline: 'Thread-on-top modal framing, Education dashboard redesign, offline queue hardening & multi-device polish',
    sections: [
      {
        title: 'Golden Thread & Motion',
        items: [
          'Threaded modals across Search, Feedback, and standard sheets now sit inside a stacked on-top golden perimeter frame (non-blocking pointer-events: none).',
          'Fixed desktop Tasks sidebar layering (role-sidebar z-index 11) and Playground layering (z-index 44 with softly dimmed chrome).',
          'Removed per-frame shadowBlur, added dirty-rect crossing compositing, pooled point buffers, Path2D reuse, AABB crossing culling, cached sidebar width via ResizeObserver, liquid Daylight/Night ink interpolation, Home A press-charge glow, and ~30fps idle breathing.',
          'Replaced DOM confetti bursts with calm luminous Thread shimmers across Tasks, Check-In, Weekly Review, Mood, and Journal saves.',
        ],
      },
      {
        title: 'Education Dashboard & Class Rooms',
        items: [
          'Modularized Education into focused views with smart default term selection honoring upcoming Winter 2027 courses and Config currentTerm.',
          'Redesigned the dashboard with a term countdown/progress hero, degree progress ring, GPA snapshot, Up Next strip, container-queried course cards, and quick links to Degree Plan, Scholarships, and History.',
          'Surfaced weekly sessions, campus logistics, focus notes, interactive prep checklists, course units, deliverables, linked books, and Drive/Canvas links inside each Class Room.',
        ],
      },
      {
        title: 'Reliability & Performance',
        items: [
          'Fixed offline write queue concurrency race, protected queued optimistic tables from bootstrap overwrites, and fixed setDaily duplicate-row debouncing.',
          'Added route-level code splitting, split closed Command Palette away from root subscriptions, throttled visibility reloads, optimized TaskRow selectors, fixed Atlas folder race conditions, and fixed Home sleep rounding.',
        ],
      },
      {
        title: 'iPhone, iPad, MacBook Pro & Echo Show Polish',
        items: [
          'Fixed tall-iPhone keyboard overlap via visualViewport tracking, bumped coarse touch targets to >=44px with a 2x5 scale grid on narrow phones, and auto-collapsed the sidebar on iPad portrait.',
          'Added container queries for grids, capped modal widths, added comfortable reading measures on single-column rooms, and loaded variable Outfit/Plus Jakarta Sans fonts.',
          'Echo Show bedside display now uses aspect-safe clamp() sizing, America/Detroit clock/rollover alignment, persisted 4 AM reload dedupe, explicit Cancel + Save check-in buttons with double-submit protection, and a ~12fps cached Night Dim canvas.',
        ],
      },
    ],
  },
  {
    version: 'v5.3.0',
    date: 'Dec 29, 2026',
    headline: 'Wave 5 Finale: Records renewals, Car Service Timeline, iPhone 17 Pro polish & Echo Show easy setup',
    sections: [
      {
        title: 'Records Renewals & Copy Links',
        items: [
          'Added calm auto-renew policy styling ("Auto-renews in Xd" / "Auto-renewed · verify docs") so autopay renewals never trigger alarming overdue warnings.',
          'Added upcoming_policy support with clean Current and Upcoming policy sections in the record drawer and automatic promotion when the effective date arrives.',
          'Added dedicated View / Print Copy actions (copy_link) on record cards, detail drawers, and the editor, plus the renewal check and follow-up task lifecycle.',
        ],
      },
      {
        title: 'Car Page (#/records/car) & Service History',
        items: [
          'Added a continuous single-stroke golden Thread hatchback silhouette on the vehicle header with an optional Drive-hosted photo slot.',
          'Added an odometer/annual spend/records summary strip, maintenance interval schedule with 1-tap Log actions, and a chronological vertical Service Timeline.',
          'Consolidated canonical vehicle service logs into Ariadne DB Asset_Logs and logged duplicate Drive PDF snapshots in File_Redundancies (zero auto-deletes).',
        ],
      },
      {
        title: 'iPhone 17 Pro Mobile-First Polish & Home Thread',
        items: [
          'Scaled the Home calligraphic "A" proportionally to its stage container on both desktop and mobile viewports.',
          'Polished safe-area insets, scroll padding, 44px touch targets, Habits card wrapping, Calendar focus-window headers, short/keyboard-open Home 100dvh clearance, and fixed doubled base icon URLs.',
        ],
      },
      {
        title: 'Echo Show 5 One-Time Pairing',
        items: [
          'Added URL-fragment auto-setup (#url=...&token=...) in bedside.html that saves to localStorage and strips the fragment immediately via history.replaceState.',
          'Added a local zero-dependency SVG QR code generator and copyable setup link inside Settings -> Connections -> Echo Show 5 so tokens never leave the device.',
        ],
      },
    ],
  },
  {
    version: 'v5.0.1',
    date: 'Dec 24, 2026',
    headline: 'Overnight audit: backend hardening, WCAG AA polish, privacy scrub, tests & CI',
    sections: [
      {
        title: 'Backend (Apps Script v5.0), Auth & Backups',
        items: [
          'Added re-entrant LockService serialization across all mutating Web App actions and scheduled triggers, returning retryable BUSY errors on contention.',
          'Hardened authentication to constant-time comparison strictly from POST JSON bodies (query-param tokens rejected) and protected Config and File_Redundancies from unforced hard deletes.',
          'Reconciled all 24 Ariadne DB tab headers (including Tasks.estimate_min, Tasks.external_id, Education tabs, Books, Checkins, Goals, and Metrics), made inserts idempotent by ID, deduplicated yearly Journal Doc mirrors with doc_synced status, and aligned check-in rollover to 4:00 AM America/Detroit.',
          'Fixed all-day Calendar DST/timezone handling, prevented JSON double-stringification, guarded null Config.settings and Date serialization, replaced appendRow() with batched setValues(), broadened secret/formula checks, hardened Drive path/search/index handling, and improved Google Tasks and Ultrahuman Ring sync resilience.',
          'Added non-destructive backupAriadneDbSnapshot() JSON exports to System & Admin / Backups/ (manual action + weekly trigger), untracked .clasp.json, hardened gas-setup.sh and deploy-gas.yml, and moved personal defaults to Script Properties / Config.',
        ],
      },
      {
        title: 'Client Core, Offline Queue & PWA',
        items: [
          'Removed hardcoded live Apps Script endpoint and personal defaults across client libs; added VITE_GAS_URL build env support, centralized HTTPS validation with URL credential rejection, and AbortController timeouts (25s default / 60s heavy ops).',
          'Expanded offline queue transient error matching and exponential backoff, quarantining permanent failures to persisted failedWrites instead of silently dropping data.',
          'Serialized syncAll() to avoid backend lock contention, switched repeat/parse date math to UTC-noon with leap-day clamping and regex-safe hyphenated course codes, aligned America/Detroit year helpers (incl. Assets and Records), forwarded insert() metadata (doc_synced, doc_error, deduped, warning), and added optimistic rollback.',
          'Added App ErrorBoundary, skip link, keyboard shortcut cleanup (including Atlas), Sheet focus traps/restoration, unique Ring gradient IDs, accessible flow dots, and trimmed unused logo PNGs from Workbox precache (2.51 MB → 1.27 MB).',
        ],
      },
      {
        title: 'Styles, Daylight Contrast & Views',
        items: [
          'Fixed Daylight and Night contrast tokens to meet WCAG AA (≥ 4.5:1 across text, chart series, --surface-3, --grad-3 / cool scales, toast actions & icons, breathing circle, active weekday labels, .pill/.rec-cat-pill 10% --surface tints, and solid-accent controls), removed duplicate CSS overrides, expanded coarse-pointer touch targets to ≥ 44px, and removed dead HomeWidgets.tsx.',
          'Eliminated native browser confirmation dialogs across src/ in favor of accessible in-app confirmation sheets/cards (with var(--on-accent) on --danger confirm buttons for Night WCAG AA contrast), removed false success toasts on failed deletes/updates, and fixed Education icon keys, inline Daylight gold text and --c: var(--gold-text) pills (Goals, Review, Ring, Records, Education), Atlas cache refresh, file Move targeting, and Tasks hash sync.',
          'Updated Education to pass plain Courses.meta objects, expanded Records secret detection (Luhn cards, API keys, private keys, SSN), surfaced quarantined failed writes in SyncStatus, added Settings Save DB Snapshot & full disconnect cache wipe, and scrubbed personal placeholders across views.',
        ],
      },
      {
        title: 'Calligraphic Thread & Echo Show 5 Bedside',
        items: [
          'Replaced canvas ctx.filter blur calls with layered semi-transparent strokes in both src/thread/engine.ts and public/bedside.html, scaled backdrop highlight alpha, cached crossing scans, and paused hidden-tab rendering.',
          'Hardened bedside.html: removed hardcoded endpoint and GPS defaults (now read from backend payload or localStorage setup), added request timeouts, aligned 4:00 AM America/Detroit check-in rollover, fixed rounding, event target, and rapid-tap timer guards, unlocked zoom, and added semantic headings, focus rings, modal traps, and single-quote escaping.',
        ],
      },
      {
        title: 'Tests, CI, Docs & Backup Migration',
        items: [
          'Added zero-dependency Node 22 node:test suite (tests/) covering pure client libs, mocked gas/Code.js behavior, and tightened static privacy/safety guardrails, plus PR CI (.github/workflows/ci.yml).',
          'Aligned README.md (APP_VERSION v5.0.1), .gitignore (__pycache__/, *.pyc), AGENTS.md, and archived REBUILD_PLAN.md to v5.0, and hardened the inactive backup workflow template (trap cleanup, --passphrase-fd 0, BUSY retry/backoff, additive-by-default opt-in pruning, tab_count >= 20 doc sync) in the private backups repository (existing archives untouched).',
        ],
      },
      {
        title: 'Manual-Approval Follow-Ups (Untouched)',
        items: [
          'Live Drive extra index files, legacy backup archives/workflows/secrets, public git history cleanup/rotation, VITE_GAS_URL secret setup, live Apps Script deploy, and merging branch overnight-audit-2026-12-24 all await explicit owner approval.',
        ],
      },
    ],
  },
  {
    version: 'v5.0',
    date: 'Dec 23, 2026',
    headline: 'Minimalist Calligraphic Gold redesign, living Thread transitions & Echo Show 5 v5',
    sections: [
      {
        title: 'Midnight Navy & Aegean Marble + Living Gold Thread',
        items: [
          'Redesigned desktop, mobile, and bedside views around Midnight Navy & Gold (Night) and Aegean Marble & Gold (Daylight) with Outfit and Plus Jakarta Sans typography.',
          'Added a persistent 2D Calligraphic Gold Thread that forms an unbroken "A" on Today, sweeps into a reactive sidebar on Tasks, carries integrated headers on Health and Journal, guides the horizontal mind map in Atlas, and wraps Capture and Log Mood modals.',
          'Added a Pause ribbon motion toggle in Settings and full reduced-motion support.',
        ],
      },
      {
        title: 'Uncluttered Home, Deep Atlas & Echo Show 5',
        items: [
          'Streamlined Today to essentials: date & greeting, sleep pill, time-of-day check-in, Schedule with Leave-by cue, and Priority tasks + Inbox triage count.',
          'Upgraded Atlas into a progressive horizontal mind map across desktop and iPhone with dynamic subfolder drilling, pan controls, and inline file actions.',
          'Rebuilt bedside.html with true-black Night Dim antique-gold clock + double wave (tap to wake) and Midnight Navy Awake view.',
        ],
      },
    ],
  },
  {
    version: 'v4.0',
    date: 'Dec 23, 2026',
    headline: 'Ariadne rebrand, Atlas mind-map archive viewer & live Drive Vault sync',
    sections: [
      {
        title: 'Atlas — Interactive Drive Archive Viewer',
        items: [
          'Explore My Drive › Ariadne in a nested Mind Map (with zoom, pan, and expandable branches) or switch to fast mobile Tree view.',
          'Browse any folder, search across Ariadne, open files directly in Google Drive, upload PDFs/photos straight into Records, create standalone reference Google Docs, and triage Inbox drops without ever auto-deleting.',
          'Every file change automatically regenerates Ariadne / System & Admin / System Index.md.',
        ],
      },
      {
        title: 'Yearly Journal, Records & Streamlined Calendars',
        items: [
          'Journal entries now mirror directly to Ariadne / Records / Journal / <YYYY> Journal (auto-rolling over each January 1).',
          'Records cards link straight to their real Google Drive files & folders, plus an integrated Drive file picker inside the Record editor.',
          'Calendars streamlined to Main, Classes, and live read-only work shifts across web, mobile, and Echo Show 5 bedside.',
        ],
      },
    ],
  },
  {
    version: 'v3.0',
    date: 'Dec 15, 2026',
    headline: 'Bright Material 3 Expressive redesign, smart weather commutes & GTD workflow',
    sections: [
      {
        title: 'Fresh Design & Motion',
        items: [
          'Bright Daylight first-class orange & purple palette (plus refined Plum Dark mode) with a quick header theme switcher.',
          'Google Material 3 Expressive spring physics on buttons, sheets, chips, and View Transitions.',
        ],
      },
      {
        title: 'Home, Calendar & GTD Tasks',
        items: [
          'Weather- & traffic-aware Leave-by commute card (flags snow & ice delays + 1-tap Google Maps directions).',
          'Physiology-backed Ultrahuman readiness summary vs. your 14-day personal baseline.',
          'Visual hourly Timeline + List toggle on Calendar, manual Event create/edit/delete, and optional suggestions without forced time-blocking.',
          '1-tap Snooze chips, GTD Waiting tab, @context / ~duration filters, course-aware Capture, Cmd/Ctrl+K Command Palette, and Google Tasks widget sync.',
        ],
      },
      {
        title: 'Education, Health & System',
        items: [
          'Customizable progressive course pages with room, office hours, links drawer, linked notes, and a built-in Study Timer.',
          'Cross-metric insights connecting Ring sleep/HRV/recovery & habits to mood, focus, and energy.',
          'Instant offline-safe SWR caching + write queue, Morning Readiness on Echo Show 5, [[wiki-links]] in Notes, and a persistent Feedback bubble.',
        ],
      },
    ],
  },
  {
    version: 'v2.1',
    date: 'Dec 14, 2026',
    headline: 'Education Degree Plan & Ultrahuman Health Overhaul',
    sections: [
      {
        title: 'Highlights',
        items: [
          'Full Ultrahuman readiness hero, 7-night sleep strip, stage breakdown, and interactive scrubbable trend charts.',
          'Degree program tracker, key-date editor, GPA trajectory chart, and scholarship pipeline.',
        ],
      },
    ],
  },
]

export function shouldShowChangelog(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) !== APP_VERSION
  } catch {
    return false
  }
}

export function markChangelogSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, APP_VERSION)
  } catch {
    /* ignore */
  }
}
