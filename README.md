# Ariadne

Personal life & archive system: check-ins, quick logs, tasks, calendar, education, health, yearly journal, records, Atlas Drive mind-map viewer, and insights.
Installable web app (PWA) for iPhone and desktop, plus a standalone Echo Show 5 bedside display.

- Live PWA: https://nickwpalmer.github.io/Ariadne/
- Bedside Display: https://nickwpalmer.github.io/Ariadne/bedside.html

## Architecture (v4 — Unified Google Workspace)

- **Front end:** Vite + Preact + TypeScript + `vite-plugin-pwa`, deployed to GitHub Pages via `.github/workflows/deploy.yml`.
- **Backend:** Google Apps Script Web App (`gas/Code.js`) bound to `Ariadne DB` inside `My Drive / Ariadne/`:
  - **Google Sheets (`Ariadne DB`):** Config, Areas, Metrics, Tasks, Logs, Checkins, Goals, People, Records, Assets, Asset_Logs, Books, Inventories, Courses, Degree_Reqs, Scholarships, Key_Dates, Edu_Schools, Edu_Courses, Ring_Days, Journal, Notes, Feedback, File_Redundancies.
  - **Google Drive (`My Drive / Ariadne/`):** Unified archive (`Inbox/`, `Records/`, `Libraries/`, `System & Admin/`). Atlas browses folders in a nested Mind Map or mobile Tree, uploads files (<= 8 MB), creates standalone reference Google Docs, triages `Inbox` drops, and auto-regenerates `System & Admin / System Index.md` on every change (strictly zero auto-deletes).
  - **Yearly Journal:** Mirrors entries directly into `Ariadne / Records / Journal / <YYYY> Journal` (auto-rolling over to `<YYYY+1> Journal` on Jan 1).
  - **Google Calendar:** Exclusively reads `Main`, `Classes`, and live read-only `Connecteam-Shelby Township, MI` shifts. Action items and renewals stay in Google Tasks (`Ariadne` list) and `Ariadne DB`.
  - **Ultrahuman Ring:** Synced via Apps Script (`syncUltrahumanRing()` + scheduled trigger) using `ULTRAHUMAN_TOKEN` in Script Properties.
- **Security:** Public repo contains zero credentials or personal data. Each device prompts once for `API_TOKEN` (stored only in `localStorage`) and validates via `POST` (`Content-Type: text/plain;charset=utf-8` to skip CORS preflight).

## Code Map

- `src/lib/gas.ts` — Google Apps Script POST client and `localStorage` credential helpers.
- `src/lib/db.ts` — Core store hydration, optimistic CRUD, repeating tasks, check-ins, and weekly reviews.
- `src/lib/drive.ts` — Ariadne Drive Vault, Atlas folder graph, direct uploads, Inbox triage, `System Index.md`, and yearly Journal Doc client.
- `src/lib/rows.ts` — Lazy-loaded tables (`records`, `assets`, `books`, `courses`, `degree_reqs`, `scholarships`, `ring_days`, etc.).
- `src/lib/sync.ts` — Live calendar, Google Tasks, Ultrahuman Ring, and service worker update status.
- `src/views/Atlas.tsx` — Interactive nested Mind Map + mobile Tree viewer for `My Drive / Ariadne/`.
- `src/views/` — App screens (`Today`, `Tasks`, `Calendar`, `Education`, `Health`, `Journal`, `Notes`, `Records`, `Atlas`, `Settings`, etc.).
- `public/bedside.html` — Standalone Echo Show 5 (960×480) touch display with Open-Meteo weather, commute leave-by alerts, quick-tap morning/night check-ins, night auto-dimming, and 4 AM OTA reload.
- `gas/` — Google Apps Script backend managed via `@google/clasp`.
