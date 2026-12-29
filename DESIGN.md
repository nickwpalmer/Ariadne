---
name: Ariadne Design System
version: 5.2
status: locked-visual-direction   # v5.2 direction locked 2026-12-28 (Home 100dvh, interactive A, luminous fluid ribbon, 8 spatial poses)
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
  inkNight: ['#FFF8DC', '#F9DF8B', '#E8B647', '#C28218', '#8F580A']   # luminous champagne -> liquid gold -> deep bronze
  inkDay:   ['#FAE596', '#E8B642', '#CA8B1A', '#A86B0E', '#824F06']
  glow: '#EBC052'
  widths:                      # px, desktop / mobile
    homeA: [24, 25]
    frame: [20, 18]
    sidebar: [170, 56]
    spine: [28, 20]
    atlasPath: [24, 20]
    horizon: [36, 30]
    ambient: [24, 20]
    header: [72, 62]
    playground: [26, 26]
    echoNight: 32
    echoAwake: 42
  motion:
    flight: '840ms'            # tip-first travel between unrelated rooms
    flightFrame: '560ms'       # snappy wrap/unwrap between Home A and Quick Hub/modal frame
    flightUnfurl: '980ms'      # flight when the destination is >=1.6x wider
    unfurl: '600ms'            # width growth AFTER arrival (cosine ease-in-out)
    familyMorph: '500ms'       # in-family morph (header/spine/horizon/frame)
    atlasMorph: '520ms'        # LCA-pivot branch morph
typography:                    # locked for v5.0+
  direction: 'Warm Sculpted Sans'
  fontFamily:
    display: "'Outfit', 'Optima', 'Avenir Next', sans-serif"
    body: "'Plus Jakarta Sans', 'Avenir Next', -apple-system, sans-serif"
    clock: "'Outfit', 'Optima', 'Avenir Next', sans-serif"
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

# Ariadne Design System (v5.2)

Ariadne is a calm personal life OS and Google Workspace archive. Its identity comes from the myth: **a single golden thread that guides you through a labyrinth.** In the app, that thread is a living **2D luminous calligraphic gold stroke** ("the Thread") that is present on every screen, breathes softly with satin-champagne light, and travels gracefully between distinct spatial roles.

> **Source of truth:** the base calligraphic ink engine derives from [`design/prototypes/ariadne_calligraphic_v5_1.html`](design/prototypes/ariadne_calligraphic_v5_1.html), extended in v5.2 with the non-scrollable `100dvh` **Home** (`#/home`), interactive `"A"`, Return-Home medallion, luminous sheen, and 8 spatial room poses. When this document and a prototype disagree on *rules* (privacy, copy, accessibility), this document wins.

## 1. Brand

- **Logo mark:** a rounded-square carved labyrinth tile with **one continuous, unbroken gold stroke** forming a capital "A". Variants: Night (Midnight Navy tile), Daylight (Aegean Marble tile), B&W silhouette (for iOS tinted / "Liquid Glass" home-screen icons), Thread-only (no tile).
- **Return-Home "A" Medallion:** navigation features a sculpted gold-rimmed circular **"A"** medallion (top of desktop sidebar, slot 1 of mobile tab bar) so returning the ribbon home from any room—especially the Tasks vertical sidebar band—reads as putting the Thread back on its Home plinth.
- **Day / Night pairing:**
  - **Night — Midnight Navy & Gold:** `#08101F` canvas, `#101E38` cards, `#F7F3EB` ink, `#ECC058` gold.
  - **Daylight — Aegean Marble & Gold:** `#F6F1E7` canvas, `#FFFDF9` cards, `#141C2D` ink, `#B87914` gold.
- **The subtle labyrinth:** canvases may carry a faint orthogonal maze hairline (`maze` token). It must read as engraved paper / carved stone and never compete with content.
- **Gold discipline:** gold is the single hero accent: the Thread, primary CTAs, Return-Home medallion, active nav, key highlights. Don't put it on every icon or border.

## 2. The Thread (luminous calligraphic gold stroke)

### 2.1 Look
- One bold stroke with **round caps and round joins**, inked in four passes on a single `<canvas>`:
  1. **breathing warm ambient aureole** (concentric semi-transparent `#ebc052` strokes modulated gently at ~1.1 rad/s — never `ctx.filter` blur);
  2. **body:** 5-stop orbiting liquid-gold gradient (`thread.inkNight` / `thread.inkDay`) with a soft lifted drop shadow;
  3. **traveling satin-champagne sheen band** (~26% of width) whose highlight glides slowly along the stroke like light moving across burnished silk;
  4. **crisp specular crest** (~8.5% of width) tracing the ridge.
- The gradient direction drifts gently with both ambient time and lag-smoothed pointer position. Keep it **mesmerizing without distracting**: soft satin-champagne luminescence only—no sparkle particles, no flashing, no 3D cloth mesh.
- **One continuous path, always.** The stroke is never drawn as separately-capped pieces. Over/under depth at self-crossings (the A's crossbar, the Quick Hub frame corner knot, ambient spiral, playground loops) is added with **crossing patches**: a layered contact shadow masked to the under-strand, then the over-strand re-inked over a short window with **butt caps** (pixel-identical to the base gradient, so patch edges never show).
- Backdrop roles (`sidebar`, `header`, `spine`, `horizon`) render at ~0.84–0.86 alpha so foreground content stays crisp and legible. Crossing patches only apply when the body is fully opaque.

### 2.2 Motion
- **Tip-first travel:** between unrelated rooms the stroke's leading tip travels along a bridge curve and the rest follows along its own length, like a ribbon being pulled. It never jumps point to point, and it never bulges.
- **Width unfurls on arrival:** if the destination is ≥1.6× wider (A → Tasks band, A → header), the stroke stays sleek (≈ narrower width × 1.1) for the whole flight, then widens with a 600ms cosine ease-in-out once it lands. Narrowing may happen early in the flight ("gathering").
- **In-family morphs (`500–520ms`):** `header↔header`, `spine↔spine`, `horizon↔horizon`, `frame↔frame` morph softly in place. `atlas↔atlas` morphs pivot at the **lowest common ancestor** so shared segments stay still and only the divergent branch swings.
- **Quick Hub wrap (`560ms`):** tapping Home's `"A"` wraps the ribbon tip-first into the dialog's rounded-rectangle perimeter (`frame` pose) and unwraps smoothly on dismiss.
- **Fluid idle & pointer breeze:** dual-harmonic undulating motion with a soft vertical float and lag-smoothed Gaussian pointer deflection (clamped/damped on `atlas` node anchors and `frame` borders).
- **Playground / pet mode:** long-pressing Home's `"A"` unties the ribbon into a full-screen spring-verlet chain (`48` nodes) that gracefully follows the finger/cursor with figure-8 resting curl and tap ripples. Tapping **`Done`** flies the ribbon smoothly back into the stationary `"A"`.
- **Easing:** calm cosine-based ease (`0.78·cosine + 0.22·linear`). No overshoot, no bounce, no sudden acceleration.

### 2.3 Roles by room
| Room | Thread role | Spatial form |
|---|---|---|
| **Home** (`#/home`, `#/today` redirects) | `home` | Stationary centered calligraphic **"A"** inside a locked `100dvh` non-scrollable dashboard. Tap opens **Quick Hub**; long-press enters **Thread Playground**. |
| **Quick Hub & Modals** (Capture, Log Mood, Journal editor) | `frame` | Canvas promotes above the scrim (`z 41`) and below the card (`z 42`) and wraps the dialog's rounded-rectangle border with an over-crossing corner knot. |
| **Tasks, Inbox** | `sidebar` | Wide vertical band behind desktop sidebar (frosted nav pills sit on it, gentle pointer ripple). On mobile: bold horizontal wave behind sub-pills. |
| **Daily Log, Journal, Review, Check-In** | `spine` | Vertical chronological/reflective calligraphic S-spine along the editorial margin. |
| **Atlas** | `atlas` | Horizontal progressive mind-map path (root → … → selected node) with LCA pivot morphing. |
| **Calendar, Education, Goals, Area** | `horizon` | Sweeping upper-mid horizon arc framing timelines, terms, and horizons. |
| **Reading, People, Notes, More, Help** | `ambient` | Open-loop calligraphic spiral/flourish resting in the upper-right margin with subtle orientation shifts per room. |
| **Health, Records, Settings** | `header` | Bold integrated horizontal header stroke behind frosted pill title + primary CTA. |
| **Thread Playground** *(long-press Home "A")* | `playground` | Full-screen finger-following ribbon pet mode (`z 44`) with minimal frosted **`Done`** pill. |
| **Echo Show — Night Dim** | `echoNight` | Dim antique-gold double wave beneath the clock. |
| **Echo Show — Awake** | `echoAwake` | Large abstract background swoosh behind content. |

### 2.4 Engineering constraints
- Pure Canvas 2D, no WebGL, no runtime dependencies, zero `ctx.filter` assignments. Target 60fps (120 on ProMotion) on Mac, iPad, iPhone PWA, and Echo Show 5 (Silk).
- DPR capped at 2. One `requestAnimationFrame` loop; stop it when the tab is hidden.
- **`prefers-reduced-motion: reduce`:** no flight, sheen sweep, or idle wave; poses swap cleanly in place.
- Provide a **pause motion** control in Settings (WCAG 2.2.2).
- The canvas is decorative: `aria-hidden="true"`, `pointer-events: none`. All meaning and hit targets live in DOM content.

## 3. Rooms & content (keep them uncluttered)

- **Home (`#/home`, `#/today` redirects):** strictly non-scrollable (`100dvh`, `overflow: hidden`) three-zone layout:
  1. Compact top bar (date + greeting, Sleep/Readiness pill, Search, Feedback icon, Theme toggle).
  2. Stationary centered calligraphic **"A"** stage (interactive button: tap → Quick Hub, long-press → Thread Playground).
  3. Compact bottom glance deck: contextual **Check-In** / **Log Mood** strip + 2-column **Schedule** (next 2 events + leave-by cue) and **Priority** (top 2 tasks / Drive Inbox / expiring doc).
- **Quick Hub (tap Home `"A"`):** Thread-framed dialog containing **Quick Log** (Task, Mood, Journal, Note, contextual Check-In) and a **room switcher** grid. **Never include a `"Play with Thread"` chip**—Playground is discovered via direct long-press on the `"A"`.
- **Tasks:** vertical sidebar band (desktop) / horizontal wave behind sub-pills (mobile). Calendar holds fixed commitments only; action items live in Tasks (AGENTS.md rule 7).
- **Header-pill rooms (`Health`, `Records`, `Settings`):** use frosted `.thread-hdr` pill titles sitting directly on the bold horizontal header stroke.
- **Editorial-heading rooms (`spine`, `horizon`, `ambient`, `sidebar`, `atlas`):** use clean sculpted `.page-title` headings so frosted pills never float over bare background.
- **Atlas:** dedicated page with a horizontal progressive mind map down to Institution → Semester → Class → Files; `‹`/`›` pan, `+ Upload`, breadcrumbs (no redundant root "Ariadne").

## 4. Copy rules (strict)

- **No AI filler and no technical provenance in the UI.** Examples to never ship: "Mirrors to Ariadne / Records / Journal / 2026 Journal", "Ariadne · Awake", "Ariadne" next to the A or next to "Atlas", explanatory taglines under obvious buttons, or a `"Play with Thread"` chip.
- Labels are short, human, and literal ("Home", "Quick Hub", "Done", "Log Mood", "Review", "Leave by 5:15 PM").
- No personal data in code or demo content (AGENTS.md rule 1). Demo data must stay generic ("Course 101", "Evening Shift").

## 5. Typography

- Direction: **Warm Sculpted Sans**, humanist and slightly calligraphic (`Outfit` display/clock + `Plus Jakarta Sans` body).
- Use `font-feature-settings: "kern"` and tune `letter-spacing` per size.

## 6. Echo Show 5 (`public/bedside.html`, 960×480)

- **Night Dim (default):** true black, a huge non-robotic clock in dim antique gold, the double-wave Thread beneath. Tap anywhere to wake.
- **Awake:** huge clock + large date, weather, sleep/readiness, *Tomorrow / Up next* + leave-by, buttons for `Nightly Check-In` and `Log Mood`, abstract background swoosh. It returns to Night Dim after inactivity.
- Keep it a single self-contained file, light on CPU (Silk browser).

## 7. Accessibility

- WCAG AA contrast (≥ 4.5:1 body text) in both modes; gold-on-navy text only at ≥ 14px semibold.
- 44px minimum touch targets. Visible focus rings (gold, 2px offset).
- Modals: native `<dialog>` (or equivalent) with focus trap, Esc to close, focus restored to the trigger.
- Playground surface supports `Escape` and a ≥44px **`Done`** pill button to return to Home `"A"`.

## 8. Don'ts (and approaches already tried and rejected)

- No literal cloth/organza/satin physics simulation, fake-3D twisting ribbon, WebGL ribbon, sparkle particles, or swallowtail ribbon ends (tried in v1–v4 and the ribbon lab, all rejected). Soft internal satin-champagne gradient sheen on the 2D Canvas stroke is approved in v5.2.
- No neon gradients, purple/pink SaaS glows, heavy black shadows.
- No `"Play with Thread"` button/chip inside Quick Hub.
- No auto-delete controls for Drive files (AGENTS.md rule 3).

## Open Decisions (Nick decides — agents must not pick these silently)

1. **Finances room:** whether to add one (Monarch / Tiller / CSV). Separate exploration.
2. **App icon finals:** which logo render becomes the PWA / iOS icon set.
