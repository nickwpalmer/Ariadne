# Ariadne v5 Rebuild Plan & Delegation Playbook (Archived — Superseded)

> **Status: Superseded / Historical Archive (v5.0 shipped).**
> Phases A1–A7 below are complete and `v5.0` is live on `main` (`nickwpalmer/Ariadne`). Do **not** follow the pre-launch branching or delegation prompts in §0–§4 for new changes.
> For current architecture, rules, testing, CI, and deployment instructions, read [`README.md`](README.md), [`AGENTS.md`](AGENTS.md), [`DESIGN.md`](DESIGN.md), and [`PROJECT.md`](PROJECT.md).
> Apps Script deployments now use `npm run gas:setup` / `npm run gas:push` (`gas/.clasp.json`, gitignored) rather than manual copy-paste into the editor.

---

**Historical Goal:** rebuild Ariadne's frontend (PWA + Echo Show bedside) around the approved **v5.1 Minimalist Calligraphic Gold** design, without breaking the working v4 data layer (Google Sheets / Drive / Calendar / Tasks via `gas/Code.js`).

**Historical reading list:**
1. [`AGENTS.md`](AGENTS.md): data and privacy rules (no personal data in the repo, ever).
2. [`DESIGN.md`](DESIGN.md): the locked visual contract plus the Open Decisions list.
3. [`design/prototypes/ariadne_calligraphic_v5_1.html`](design/prototypes/ariadne_calligraphic_v5_1.html): the approved interactive reference. Open it in a browser and use the top bar to switch device, room, and theme.
4. This file, retained for historical context on the v5.0 rebuild phases.

---

## 0. How work flows

```mermaid
flowchart LR
  N0["Nick: deploy gas/Code.js (v4 backend)"]
  G1["Gemini: font shoot-out"] --> D1{"Nick picks fonts"}
  G2["Gemini: room content spec"] --> D2{"Nick picks nav + room contents"}
  G3["Gemini: Finances exploration"]
  D1 --> A1["Antigravity A1: Foundation + Thread engine + Today"]
  D2 --> A1
  A1 --> A2["A2: Tasks / Health / Journal / pop-ups"]
  A1 --> A3["A3: Atlas mind map"]
  A4["A4: Echo Show bedside (independent)"]
  A5["A5: Icons + PWA (independent)"]
  A2 --> A6["A6: Restyle remaining rooms"]
  A3 --> A7["A7: QA + release v5.0.0"]
  A6 --> A7
  A4 --> A7
  A5 --> A7
```

### Branching (recommended)
- An integration branch, **`v5`**, is cut from `main`. The live site (`main`, GitHub Pages) keeps running v4 until v5 is ready.
- Each coding chat works on its own branch `v5-<phase>` (for example `v5-a1-foundation`) and opens a PR **into `v5`**.
- A7 merges `v5` → `main` once QA passes. **Never force-push. Never commit directly to `main` during the rebuild.**

### File ownership (this is what makes parallel work safe)
| Phase | Owns (may edit) | Must not touch |
|---|---|---|
| A1 | `src/thread/**` (new), `src/styles.css`, `src/app.tsx`, `index.html`, `src/views/Today.tsx`, `src/ui/kit.tsx` | `public/bedside.html`, `gas/**` |
| A2 | `src/views/Tasks.tsx`, `TasksGtd.tsx`, `Health.tsx`, `Journal.tsx`, `Capture.tsx`, `Checkin.tsx`, `src/thread/poses/{sidebar,header,modal}.ts` | `src/thread/engine.ts` (ask A1 or file an issue), `src/app.tsx` beyond adding a route |
| A3 | `src/views/Atlas.tsx`, `src/lib/drive.ts`, `src/thread/poses/atlas.ts` | Everything else |
| A4 | `public/bedside.html` only | Everything else |
| A5 | `scripts/logos.py`, `public/icon*`, `public/apple-touch-icon.png`, `public/logos/**`, PWA manifest block in `vite.config.ts` | Everything else |
| A6 | One or more of the remaining `src/views/*.tsx` (split by file across chats) | `src/thread/**`, `src/styles.css` tokens section |
| A7 | Anything needed to fix QA findings, `package.json` version, `src/views/Changelog.tsx` | — |

**Rule:** never run two agents that own the same file at the same time. A4 and A5 can run alongside anything. A2 and A3 can run alongside each other once A1 is merged.

---

## 1. Target architecture (A1 creates it, everyone else plugs into it)

```text
src/thread/
  engine.ts        // framework-free: arc-length sampling, tip-first flight, unfurl,
                   // morphs, 4-pass renderer, crossing patches (port from prototype)
  poses/
    homeA.ts       // the calligraphic "A" (single continuous path, crossbar = layer 1)
    sidebar.ts     // Tasks band (desktop) / wave (mobile)        <- A2
    header.ts      // Health / Journal header stroke               <- A2
    modal.ts       // bounded S-flourish around a dialog card      <- A2
    atlas.ts       // LCA-pivot path through mind-map nodes        <- A3
  store.ts         // tiny store: current role + anchor element + width
  ThreadCanvas.tsx // mounted ONCE in the app shell; aria-hidden, pointer-events:none
  useThread.ts     // hook rooms call: useThread({ role: 'header', anchor: ref })
```

- **Poses are anchored to DOM elements** (`getBoundingClientRect`), never hard-coded to the window size. That's how the prototype keeps the modal flourish and Atlas path aligned.
- Each pose module exports `build(anchorRect, viewport, device) => Point[]` (112 resampled points with a `layer` value) plus its `width`. A pose's id/key decides whether the transition is a **flight** (new room), a **morph** (same family: header↔header, atlas↔atlas), or nothing.
- The engine port must keep both **v5.1 fixes**, exactly as in the prototype's `drawStrokeBase`, `drawCrossingPatches`, and `drawFrame`:
  1. a single continuous path plus crossing patches (no split-and-recap seam);
  2. `unfurlPending` / `travelW` / post-arrival `unfurl` (no width growth mid-flight).
- Respect `prefers-reduced-motion`, a Settings "Pause motion" toggle, and stop the RAF loop when `document.hidden`.

---

## 2. Do these now, without Antigravity (Nick + Gemini chat)

### N0 · Deploy the v4 backend (Nick, ~5 min, no AI)
1. Open the Ariadne Apps Script project → replace `Code.gs` contents with [`gas/Code.js`](gas/Code.js) from `main`.
2. **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy.** Keep the same Web App URL.
3. Open the live app → Settings → confirm sync works and Atlas lists Drive folders.

### G1 · Font shoot-out (Gemini chat → resolves Open Decision #1)
Paste into Gemini:
> I'm designing a personal life-OS web app called Ariadne. Visual language: Midnight Navy `#08101F` with gold `#ECC058` (night) and warm marble `#F6F1E7` with gold `#B87914` (day), plus a bold calligraphic gold brush stroke as the signature motif. Typography direction: "Warm Sculpted Sans", humanist and slightly calligraphic, like Optima / Avenir Next. Nothing robotic or monospace, especially for a big bedside clock.
> Build a single self-contained HTML page (Canvas) that compares **8–10 Google Fonts pairings** (display + body + clock). Candidates to include: Outfit, Jost, Manrope, Plus Jakarta Sans, Urbanist, Marcellus, Cormorant Garamond, Tenor Sans, Josefin Sans, Fraunces. For each pairing show: a "Good evening" greeting at 34px, a date line, a card titled "Nightly Check-In" with a subtitle, a task row with a right-aligned time, a "Log Mood" pill button, and a huge "10:42" clock at 120px on black in dim antique gold `#C9A155`. Include a night/day toggle. Label each pairing with its numbers and the exact Google Fonts `<link>` tag.

Then tell any coding chat: *"Fonts = display X, body Y, clock Z"*. A1 will update `DESIGN.md`.

### G2 · Room content spec (Gemini chat → resolves Open Decisions #2 and #3)
Paste into Gemini (attach or link `DESIGN.md`):
> Here is my app's design contract (DESIGN.md). Act as a ruthless UX editor. For each room (Today, Tasks, Calendar, Health, Journal, Atlas, Education, Records, People, Settings), propose: (1) the 3–6 things that must be on screen, in priority order; (2) what to cut; (3) the primary action; (4) which of these deserve a top-level tab on iPhone (max 5) versus living under "More". Follow the copy rules: no AI filler, no technical provenance labels, short literal labels. Output one compact table per room plus a final nav recommendation.

Bring the result back. A1 and A2 build from it.

### G3 · Finances exploration (separate Gemini chat, optional, resolves Open Decision #4)
> I want a Finances section in my personal app (data lives in a Google Sheet called "Ariadne DB", backend is Google Apps Script). Compare: (a) Monarch Money (official MCP server; no public REST API usable from Apps Script) plus a CSV export import; (b) Tiller / SheetLink-style bank feeds written directly into Google Sheets; (c) a Mac LaunchAgent that syncs on a schedule. For each: setup effort, cost, privacy, reliability, what the app could show (net worth, budgets, upcoming bills as Tasks/renewals). Recommend one and propose a minimal sheet schema (tab names + columns). Never suggest storing full account numbers or credentials in the sheet.

### G4 · Echo Show content (Gemini chat, optional)
> For a 960×480 Echo Show 5 bedside page: in Night Dim mode it shows only a huge clock and a dim gold wave; tap wakes it. Propose the exact Awake-mode layout (clock, date, weather, sleep/readiness, "Up next" with leave-by time, Nightly Check-In and Log Mood buttons), the inactivity timeout before dimming, and any auto-dim schedule. Keep it minimal and readable from bed.

---

## 3. Antigravity coding chats (one focused chat per phase)

Paste the **common header**, then the phase block.

### Common header (paste first in every coding chat)
> Repo: `nickwpalmer/Ariadne` (local checkout may be named `life-system`). Read `AGENTS.md`, `DESIGN.md`, and `REBUILD_PLAN.md` first, and open `design/prototypes/ariadne_calligraphic_v5_1.html`, which is the approved visual and motion reference. Work on a new branch `v5-<phase>` cut from `v5`. Only edit the files your phase owns (see the ownership table in REBUILD_PLAN.md). Never put personal data in code or demo content. Do not make product decisions listed under "Open Decisions" in DESIGN.md; ask me. When done: `npm run build` must pass, then open a PR into `v5` with screenshots (desktop 1440px, iPhone 402px, Night and Day), and reply with a short summary and anything you were unsure about.

### A1 · Foundation, Thread engine, Today (must go first)
> Phase A1. (1) Port the Thread from the prototype into `src/thread/` using the architecture in REBUILD_PLAN.md §1, in TypeScript, framework-free engine plus a Preact `ThreadCanvas` mounted once in the app shell. Keep both v5.1 fixes (single continuous path + crossing patches; travel sleek, unfurl after arrival). (2) Put the DESIGN.md tokens into `src/styles.css` as CSS custom properties for Night and Day, and load the chosen fonts in `index.html` (fonts: <FILL IN FROM G1>). (3) Rebuild the app shell: desktop 248px frosted sidebar, mobile frosted bottom tab bar + floating `+` (nav: <FILL IN FROM G2>). (4) Rebuild `Today` per DESIGN.md §3 with the centered calligraphic A (scrolls with the page on iPhone). Keep all existing data hooks (`src/lib/*`) working. No other rooms yet; they can keep their old look with the new tokens. Add the `homeA` pose plus a simple default `header` pose so every route has a Thread.

### A2 · Tasks, Health, Journal, pop-ups (after A1 is merged)
> Phase A2. Using `useThread`, implement: the Tasks sidebar band (desktop: the band is the sidebar backdrop with frosted pills over it and a gentle pointer ripple; mobile: a wave behind the `Critical / Inbox / Upcoming / Renewals` pills). Then Health and Journal integrated header strokes with the title and primary action (`Log Mood`, `Nightly Check-In`) sitting on the stroke. Then the bounded S-flourish around the Quick Capture and Check-In dialogs (canvas at z 40, card at z 50; use native `<dialog>` with focus restore). Remove all filler/provenance copy in these views (DESIGN.md §4). Verify A ↔ Tasks, Tasks ↔ Health, and Health ↔ Journal transitions match the prototype.

### A3 · Atlas mind map (after A1; can run alongside A2)
> Phase A3. Upgrade `src/views/Atlas.tsx` into the horizontal progressive mind map from the prototype, on desktop and iPhone: it expands column by column from the archive root down to Institution → Semester → Class → Files using live Drive data from `src/lib/drive.ts`. Add `‹`/`›` pan controls, `+ Upload`, breadcrumbs without a redundant root "Ariadne", and the `atlas` pose with the LCA pivot rule (only the divergent branch swings when switching siblings). Keep the Drive copy-never-move and no-delete guardrails.

### A4 · Echo Show bedside (independent; can start any time)
> Phase A4. Rebuild `public/bedside.html` (a single self-contained file, no build step) per DESIGN.md §6 and the prototype's Echo Show tab: Night Dim by default (true black, huge non-robotic clock in `#C9A155`, dim double-wave gold stroke), tap to wake into Awake (clock, large date, weather, sleep/readiness, Up next + leave-by, Nightly Check-In and Log Mood modals, background swoosh), and return to Night Dim after inactivity. Port only the minimal Thread renderer needed, inline. Keep all existing data fetching to the Apps Script Web App working. Must stay smooth on the Silk browser (960×480).

### A5 · Icons & PWA (independent; after Nick picks icon finals, Open Decision #5)
> Phase A5. Regenerate the app icon set from the chosen logo direction: a rounded labyrinth tile with a single continuous gold calligraphic "A", in Night, Day, and B&W/tinted variants. Update `scripts/logos.py` to produce `icon.svg`, 192/512/maskable PNGs, `apple-touch-icon.png`, and `public/logos/*`. Update the PWA manifest colors to the DESIGN.md tokens. Check the maskable safe zone.

### A6 · Restyle remaining rooms (after A2; split across chats by file)
> Phase A6. Restyle `<list the views for this chat>` to DESIGN.md: tokens, cards, header-role Thread via `useThread({ role: 'header' })`, short literal copy, no filler. Don't change data logic.

### A7 · QA & release
> Phase A7. On branch `v5`: run `npm run build`, test every route on desktop and iPhone widths in Night and Day, check `prefers-reduced-motion`, the Pause motion toggle, keyboard focus, dialog focus restore, contrast, and the RAF loop stopping when hidden. Check there is no personal data in the diff (`git diff main...v5`). Fix issues, bump `package.json` to `5.0.0`, add a Changelog entry, then merge `v5` → `main` (fast-forward or merge commit, no force) and confirm the GitHub Pages deploy succeeds at https://nickwpalmer.github.io/Ariadne/ and `/Ariadne/bedside.html`.

---

## 4. TaskAnt and other agents

Any agent that takes a scoped ticket can run a phase. Give it the **common header plus one phase block**, and enforce the ownership table. Good parallel pairs: **A1 + A4**, **A2 + A3 + A5**, several **A6** chats on different files.

## 5. Status board (update as phases land)

| Phase | Owner/chat | Branch | Status |
|---|---|---|---|
| N0 backend deploy | Nick | — | ☐ pending paste of `gas/Code.js` |
| G1 fonts | Locked (`Outfit` + `Plus Jakarta Sans`) | — | ☑ |
| G2 room spec | Implemented (Today, Tasks, Health, Journal, Atlas, More bar) | — | ☑ |
| G3 finances | Deferred to separate chat | — | ☐ optional |
| A1 foundation | Completed (`v2-google-workspace`) | `main` | ☑ |
| A2 rooms | Completed (`v2-google-workspace`) | `main` | ☑ |
| A3 atlas | Completed (`v2-google-workspace`) | `main` | ☑ |
| A4 bedside | Completed (`v2-google-workspace`) | `main` | ☑ |
| A5 icons | Completed (`v2-google-workspace`) | `main` | ☑ |
| A6 restyle | Global tokens + integrated header applied | `main` | ☑ |
| A7 release | Visual QA passed & launching `5.0.0` | `v5` → `main` | ☑ |
