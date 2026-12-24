---
name: Ariadne Design System
version: 5.1
status: locked-visual-direction   # visual language approved by Nick 2026-12-23; open items listed in "Open Decisions"
reference_prototype: design/prototypes/ariadne_calligraphic_v5_1.html
modes:
  - light   # "Daylight" — Aegean Marble & Gold
  - dark    # "Night" — Midnight Navy & Gold
  - echo    # Echo Show 5 bedside — Night Dim / Awake
colors:
  dark:
    background: '#08101F'
    surface: '#101E38'          # solid card
    surfaceGlass: 'rgba(13, 25, 48, 0.80)'
    well: 'rgba(7, 14, 28, 0.64)'
    border: 'rgba(238, 194, 92, 0.32)'
    borderSoft: 'rgba(155, 180, 224, 0.14)'
    textPrimary: '#F7F3EB'
    textSecondary: '#A8B9D6'
    textMuted: '#6F82A3'
    gold: '#ECC058'
    goldSoft: 'rgba(236, 192, 88, 0.16)'
    onGold: '#091120'
    maze: 'rgba(126, 158, 214, 0.075)'
    scrim: 'rgba(4, 8, 17, 0.70)'
    nav: 'rgba(10, 19, 36, 0.88)'
  light:
    background: '#F6F1E7'
    surface: '#FFFDF9'
    surfaceGlass: 'rgba(255, 253, 249, 0.86)'
    well: 'rgba(234, 224, 205, 0.56)'
    border: 'rgba(186, 134, 34, 0.34)'
    borderSoft: 'rgba(24, 34, 56, 0.10)'
    textPrimary: '#141C2D'
    textSecondary: '#4B5870'
    textMuted: '#78849A'
    gold: '#B87914'
    goldSoft: 'rgba(184, 121, 20, 0.14)'
    onGold: '#FFFDF9'
    maze: 'rgba(132, 108, 72, 0.095)'
    scrim: 'rgba(18, 25, 40, 0.46)'
    nav: 'rgba(255, 253, 249, 0.90)'
  echoNight:
    background: '#000000'
    surface: '#0A0F1A'
    textPrimary: '#C9A155'      # dim antique gold clock
    textSecondary: '#70582E'
    gold: '#AD853A'
  semantic:
    success: '#2E9E75'
    successDark: '#52D1A0'
    warning: '#D98A1F'
    warningDark: '#F2B84B'
    danger: '#C94444'
    dangerDark: '#F07575'
thread:
  inkNight: ['#FFF3C4', '#F2C85B', '#D99E28', '#A86C10']   # champagne -> burnished gold
  inkDay:   ['#F7DC84', '#E0AA32', '#C68618', '#9C620B']
  glow: '#EBC052'
  widths:                      # px, desktop / mobile
    homeA: [24, 26]
    tasksBand: [170, 58]
    header: [74, 64]
    atlasPath: [26, 22]
    modalFlourish: [40, 30]
    echoNight: 32
    echoAwake: 42
  motion:
    flight: '840ms'            # tip-first travel between unrelated rooms
    flightUnfurl: '980ms'      # flight when the destination is >=1.6x wider
    unfurl: '600ms'            # width growth AFTER arrival (cosine ease-in-out)
    headerMorph: '500ms'
    atlasMorph: '520ms'
typography:                    # interim — see Open Decisions #1
  direction: 'Warm Sculpted Sans (Optima / Avenir Next feel)'
  fontFamily:
    display: "'Optima', 'Avenir Next', 'Gill Sans', -apple-system, sans-serif"
    body: "'Avenir Next', 'Optima', -apple-system, 'Segoe UI', sans-serif"
    clock: "'Optima', 'Avenir Next', 'Gill Sans', sans-serif"
radii:
  card: '20px'
  cardSm: '14px'
  button: '12px'
  pill: '9999px'
spacing:
  unit: '4px'
  cardPadding: '20px'
  sidebarWidth: '248px'
  bottomNavHeight: '64px'
---

# Ariadne Design System (v5.1)

Ariadne is a calm personal life OS and Google Workspace archive. Its identity comes from the myth: **a single golden thread that guides you through a labyrinth.** In the app, that thread is a living **2D minimalist calligraphic gold stroke** ("the Thread") that is present on every screen and travels between them.

> **Source of truth:** the approved interactive prototype is [`design/prototypes/ariadne_calligraphic_v5_1.html`](design/prototypes/ariadne_calligraphic_v5_1.html). When this document and the prototype disagree on *look or motion*, the prototype wins; when they disagree on *rules* (privacy, copy, accessibility), this document wins.

## 1. Brand

- **Logo mark:** a rounded-square carved labyrinth tile with **one continuous, unbroken gold stroke** forming a capital "A". Variants: Night (Midnight Navy tile), Daylight (Aegean Marble tile), B&W silhouette (for iOS tinted / "Liquid Glass" home-screen icons), Thread-only (no tile).
- **Day / Night pairing:**
  - **Night — Midnight Navy & Gold:** `#08101F` canvas, `#101E38` cards, `#F7F3EB` ink, `#ECC058` gold.
  - **Daylight — Aegean Marble & Gold:** `#F6F1E7` canvas, `#FFFDF9` cards, `#141C2D` ink, `#B87914` gold.
- **The subtle labyrinth:** canvases may carry a faint orthogonal maze hairline (`maze` token). It must read as engraved paper / carved stone and never compete with content.
- **Gold discipline:** gold is the single hero accent: the Thread, primary CTAs, active nav, key highlights. Don't put it on every icon or border.

## 2. The Thread (calligraphic gold stroke)

### 2.1 Look
- One bold stroke with **round caps and round joins**, inked in four passes on a single `<canvas>`:
  1. warm ambient glow (`glow`, ~1.42× width, blur 16px, low alpha);
  2. body: 4-stop gradient (`thread.inkNight` / `thread.inkDay`) with a soft lifted drop shadow;
  3. champagne satin band (~26% of width);
  4. crisp specular crest (~8.5% of width).
- The gradient direction shifts slightly with pointer position, like light in a room. Keep it **subtle**: no particle sparkles, no shimmer animation playing over the stroke.
- **One continuous path, always.** The stroke is never drawn as separately-capped pieces. Over/under depth at self-crossings (e.g. the A's crossbar crossing both legs) is added with **crossing patches**: a contact shadow masked to the under-strand, then the over-strand re-inked over a short window with **butt caps** (pixel-identical to the base, so the patch edges don't show). *(v5.1 fix for the "A looks like two pieces" bug.)*
- Backdrop roles (Tasks band, headers, Echo Awake) render the body at ~0.86–0.88 alpha so content stays legible. Crossing patches only apply when the body is fully opaque.

### 2.2 Motion
- **Tip-first travel:** between unrelated rooms the stroke's leading tip travels along a bridge curve and the rest follows along its own length, like a ribbon being pulled. It never jumps point to point, and it never bulges ("snake swallowing").
- **Width unfurls on arrival:** if the destination is ≥1.6× wider (A → Tasks band, A → header), the stroke stays sleek (≈ the narrower width × 1.1) for the whole flight, then widens with a 600ms cosine ease-in-out once it has landed. Widths never grow mid-flight. *(v5.1 fix for the A → Tasks "explosion".)* Narrowing (band → A) may happen early in the flight ("gathering").
- **Header ↔ header (Health ↔ Journal):** gentle in-place morph (a small wave up/down), not a flight.
- **Atlas ↔ Atlas:** morph that pivots at the **lowest common ancestor**. The shared part of the path stays still and only the divergent branch swings.
- **Idle:** a slow, low-amplitude breathing wave. On desktop the Tasks band ripples gently toward the pointer.
- **Easing:** calm cosine-based ease (`0.78·cosine + 0.22·linear`). No overshoot, no bounce, no sudden acceleration.

### 2.3 Roles by room
| Room | Thread role |
|---|---|
| **Today (Home)** | Centered calligraphic "A" sized to fit the content column. On iPhone it scrolls with the page (not fixed over cards). No wordmark under it, and no boxed "A" in the corner. |
| **Tasks** | Wide vertical band that *is* the desktop sidebar backdrop (frosted nav pills sit on it). On mobile: a bold horizontal wave behind the sub-pills (`Critical`, `Inbox`, `Upcoming`, `Renewals`). |
| **Health, Journal** | Bold horizontal header stroke; the page title **and** the primary action (`Log Mood`, `Nightly Check-In`) sit directly on it. |
| **Atlas** | Path through the horizontal mind map (root → … → selected node), routed with the LCA pivot rule. |
| **Pop-ups** (Quick Capture, Check-In) | Canvas promotes above the scrim (z 40) and below the card (z 50) and forms a bounded asymmetric S-flourish around the card. Never a plain circle, never clipped by the screen edge. |
| **Echo Show — Night Dim** | Dim antique-gold double wave beneath the clock. |
| **Echo Show — Awake** | Large abstract background swoosh behind content. |

### 2.4 Engineering constraints
- Pure Canvas 2D, no WebGL, no runtime dependencies. Target 60fps (120 on ProMotion) on Mac, iPad, iPhone PWA, and Echo Show 5 (Silk).
- DPR capped at 2. One `requestAnimationFrame` loop; stop it when the tab is hidden.
- **`prefers-reduced-motion: reduce`:** no flight or idle wave; poses swap instantly (an opacity crossfade is fine).
- Provide a **pause motion** control in Settings (WCAG 2.2.2).
- The canvas is decorative: `aria-hidden="true"`, `pointer-events: none`. All meaning lives in DOM content.

## 3. Rooms & content (keep them uncluttered)

- **Today:** greeting + date, sleep/readiness pill, a time-of-day **Check-In** card (Morning or Nightly), **Schedule** with a leave-by commute cue, **Priority** (critical tasks + Inbox count). On mobile, add a frosted bottom tab bar and a floating `+` capture button.
- **Tasks:** list with sub-views `Critical`, `Inbox`, `Upcoming`, `Renewals`. Calendar holds fixed commitments only; action items live in Tasks (AGENTS.md rule 7).
- **Health:** header stroke with `Log Mood`; metrics and ring data below.
- **Journal:** header stroke with `Nightly Check-In`; entries below. The current year's title is just `<YYYY> Journal`.
- **Atlas:** dedicated page with a horizontal progressive mind map (desktop **and** iPhone) down to Institution → Semester → Class → Files; `‹`/`›` pan, `+ Upload`, breadcrumbs (no redundant root "Ariadne").
- Remaining rooms (Calendar, Education, Records, People, Reading, Settings, …) get the same tokens, cards, and a header-role Thread unless a room gets its own spec later.

## 4. Copy rules (strict)

- **No AI filler and no technical provenance in the UI.** Examples to never ship: "Mirrors to Ariadne / Records / Journal / 2026 Journal", "Ariadne · Awake", "Ariadne" next to the A or next to "Atlas", explanatory taglines under obvious buttons.
- Labels are short, human, and literal ("Log Mood", "Review", "Leave by 5:15 PM").
- No personal data in code or demo content (AGENTS.md rule 1). Demo data must stay generic ("Course 101", "Evening Shift").

## 5. Typography

- Direction: **Warm Sculpted Sans**, humanist and slightly calligraphic (Optima / Avenir Next feel). Avoid robotic or monospace clocks.
- Interim stack is in the front-matter. The final Google Fonts choice is **Open Decision #1**.
- After any font swap, re-check kerning/tracking for display sizes (Nick flagged kerning regressions in v4 experiments). Use `font-feature-settings: "kern"` and tune `letter-spacing` per size.

## 6. Echo Show 5 (`public/bedside.html`, 960×480)

- **Night Dim (default):** true black, a huge non-robotic clock in dim antique gold, the double-wave Thread beneath. Tap anywhere to wake.
- **Awake:** huge clock + large date, weather, sleep/readiness, *Tomorrow / Up next* + leave-by, buttons for `Nightly Check-In` and `Log Mood`, abstract background swoosh. It returns to Night Dim after inactivity.
- Keep it a single self-contained file, light on CPU (Silk browser).

## 7. Accessibility

- WCAG AA contrast (≥ 4.5:1 body text) in both modes; gold-on-navy text only at ≥ 14px semibold.
- 44px minimum touch targets. Visible focus rings (gold, 2px offset).
- Modals: native `<dialog>` (or equivalent) with focus trap, Esc to close, focus restored to the trigger.

## 8. Don'ts (and approaches already tried and rejected)

- No literal cloth/organza/satin simulation, fake-3D twisting ribbon, WebGL ribbon, sparkle particles, or swallowtail ribbon ends (tried in v1–v4 and the ribbon lab, all rejected).
- No neon gradients, purple/pink SaaS glows, heavy black shadows.
- No auto-delete controls for Drive files (AGENTS.md rule 3).

## Open Decisions (Nick decides — agents must not pick these silently)

1. **Final fonts:** a display, body, and clock trio from Google Fonts (shortlist to compare: Outfit, Jost, Manrope, Plus Jakarta Sans, Urbanist, Marcellus / Cormorant for display or clock).
2. **Nav set:** which rooms get top-level tabs (mobile bar currently: Today, Tasks, Atlas, Health, Journal) and where Calendar / Education / Settings live.
3. **Home "A" size:** current mockup sizes are a starting point; tune on real devices.
4. **Finances room:** whether to add one (Monarch / Tiller / CSV). Separate exploration.
5. **App icon finals:** which logo render becomes the PWA / iOS icon set.
