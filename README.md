# Life

Nick's private life system: check-ins, quick logs, tasks, calendar, education, health, journal, reference notes, and insights.
Installable web app (PWA) for iPhone and desktop, plus a standalone Echo Show 5 bedside display.

Live PWA: https://nickwpalmer.github.io/life-system/
Bedside Display: https://nickwpalmer.github.io/life-system/bedside.html

## Architecture (v2 — Google Workspace Native)

- **Front end:** Vite + Preact + TypeScript + `vite-plugin-pwa`, deployed to GitHub Pages via `.github/workflows/deploy.yml`.
- **Backend:** Google Apps Script Web App (`gas/Code.gs`) backed by Google Workspace:
  - **Google Sheets (`Life System DB`):** Config, Areas, Metrics, Tasks, Logs, Checkins, Goals, People, Records, Assets, Asset_Logs, Books, Inventories, Courses, Degree_Reqs, Scholarships, Key_Dates, Edu_Schools, Edu_Courses, Ring_Days, Journal, Notes.
  - **Google Calendar:** Live events across Main, Classes, Canvas, Prime IV, Family, and Gemini calendars on every refresh.
  - **Ultrahuman Ring:** Synced via Apps Script (`sync_ring` action + scheduled trigger) using `ULTRAHUMAN_TOKEN` in Script Properties.
- **Security:** Public repo contains zero credentials. Each device prompts once for `API_TOKEN` (stored only in `localStorage`) and validates via `POST` (`Content-Type: text/plain;charset=utf-8` to skip CORS preflight).
- **Assistant:** Gemini reads and writes Google Workspace data directly.

## Code Map

- `src/lib/gas.ts` — Google Apps Script POST client and `localStorage` credential helpers.
- `src/lib/db.ts` — Core store hydration, optimistic CRUD, repeating tasks, check-ins, and weekly reviews.
- `src/lib/rows.ts` — Lazy-loaded tables (`records`, `assets`, `books`, `courses`, `degree_reqs`, `scholarships`, `ring_days`, etc.).
- `src/lib/sync.ts` — Live calendar + Ultrahuman Ring + service worker update status.
- `src/views/` — App screens (`Today`, `Tasks`, `Calendar`, `Education`, `Health`, `Journal`, `Notes`, `Records`, `Settings`, etc.).
- `public/bedside.html` — Standalone Echo Show 5 (960×480) touch display with Open-Meteo weather, commute leave-by alerts, quick-tap morning/night check-ins, night auto-dimming, and 4 AM OTA reload.
- `gas/` — Google Apps Script backend managed via `@google/clasp`.
