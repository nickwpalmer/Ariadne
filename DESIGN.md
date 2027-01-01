---
name: Ariadne Design System
version: 5.7
status: locked-visual-direction   # v5.7 updated 2026-12-30 (iPhone Ribbon Glass Vessels & Mobile Cohesion)
modes:
  - dark    # "Night" (Default) — Midnight Navy & Gold
  - light   # "Daylight" — Aegean Marble & Gold
  - echo    # Echo Show 5 bedside — Night Dim / Awake
colors:
  dark:
    background: '#08101F'
    surface: '#101E38'
    surfaceGlass: 'rgba(13, 25, 48, 0.80)'
    well: 'rgba(7, 14, 28, 0.64)'
    border: 'rgba(238, 194, 92, 0.34)'
    borderSoft: 'rgba(155, 180, 224, 0.14)'
    textPrimary: '#F7F3EB'
    textSecondary: '#A8B9D6'
    textMuted: '#93A4C2'
    gold: '#ECC058'
    goldSoft: 'rgba(236, 192, 88, 0.16)'
    onGold: '#091120'
    maze: 'rgba(126, 158, 214, 0.075)'
    scrim: 'rgba(8, 16, 31, 0.58)'
    nav: 'rgba(10, 19, 36, 0.90)'
    shadowModal: '0 28px 68px -20px rgba(2, 6, 16, 0.72)'
    shadowPill: '0 8px 22px -12px rgba(2, 6, 16, 0.45)'
    ringHi: '#FFF3C4'
    ringLo: '#A86C10'
  light:
    background: '#F6F1E7'
    surface: '#FFFDF9'
    surfaceGlass: 'rgba(255, 253, 249, 0.86)'
    well: 'rgba(234, 224, 205, 0.56)'
    border: 'rgba(184, 121, 20, 0.34)'
    borderSoft: 'rgba(24, 34, 56, 0.10)'
    textPrimary: '#141C2D'
    textSecondary: '#4B5870'
    textMuted: '#556175'
    gold: '#B87914'
    goldSoft: 'rgba(184, 121, 20, 0.14)'
    onGold: '#FFFDF9'
    maze: 'rgba(132, 108, 72, 0.095)'
    scrim: 'rgba(246, 241, 231, 0.58)'
    nav: 'rgba(255, 253, 249, 0.90)'
    shadowModal: '0 24px 58px -20px rgba(20, 28, 45, 0.24), 0 2px 8px rgba(20, 28, 45, 0.08)'
    shadowPill: '0 8px 20px -12px rgba(20, 28, 45, 0.18)'
    ringHi: '#F3D277'
    ringLo: '#824F06'
  echoNight:
    background: '#000000'
    surface: '#0A0F1A'
    textPrimary: '#C9A155'
    textSecondary: '#8F723D'
    gold: '#AD853A'
  semantic:
    success: '#2E9E75'
    successDark: '#52D1A0'
    warning: '#D98A1F'
    warningDark: '#F2B84B'
    danger: '#C94444'
    dangerDark: '#F07575'
ribbon:
  inkNight: ['#FFF8DC', '#F9DF8B', '#E8B647', '#C28218', '#8F580A']
  inkDay:   ['#FAE596', '#E8B642', '#CA8B1A', '#A86B0E', '#824F06']
  glow: '#EBC052'
  viewportWidthScales:
    full: 1.40
    mac: 1.55
    ipad: 1.55
    iphone: 1.00
  lockedCraft:
    endStyle: 'pinched'
    nibProfile: 'hairline'
    texture: 'liquid'
    sheenStyle: 'dual'
    sheenIntensity: 0.45
    sheenSpeed: 0.20
    auraStyle: 'halo'
    auraIntensity: 0.60
    idleMode: 'calm'
    transitionStyle: 'unspool'
    transitionSpeedMs: 700
    pointerBreeze: 0
typography:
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

# Ariadne Design System (v5.5 — v9 Continuous Golden Ribbon Sign-Off)

Ariadne is a calm personal life OS and Google Workspace archive. Its signature element is **one continuous, hand-drawn liquid-gold calligraphic ribbon** ("the Ribbon") rendered purely on Canvas 2D across every screen.

## 1. Core Architectural Rules

1. **Organic Calligraphic Gesture Over Rigid UI Geometry:** Never wrap sharp rectangular card corners, chase live-resizing modals, or connect UI dots with mechanical pipes. Place UI cards and milestones in generous proximity zones alongside or inside the ribbon.
2. **Dynamic Nib Scaling Tied to Path Intricacy (No Post-Arrival Pop-Widen):** Broad hero sweeps use full viewport-scaled width (`1.40×` full desktop, `1.55×` Mac PWA & iPad, `1.00×` iPhone). Intricate cursive (`"Atlas"`) writes at slender `0.40×` nib width and smoothly swells to `1.0×` during camera pan. Widths always interpolate continuously during flight.
3. **Persistent Signature Identity + Active Spatial Variety:** Soft Crest Signature **A** anchors Home and Menu View. Across inner rooms, deploy the full repertoire (`home`, `menu`, `frame`, `tasks`, `spine`, `horizon`, `atlas`, `header`, `ambient`, `playground`) so the interface feels alive and varied.
4. **In-Theme Milestone Markers:** Interactive nodes and markers on `spine` and `horizon` stay strictly in-theme (high-contrast gold-ringed deep navy on Night; warm bronze-ringed ivory on Daylight; filled gold/amber for `.current`).

## 2. Rendering Engine (Pure Canvas 2D)

- **Zero** WebGL, `ctx.filter`, `ctx.shadowBlur`, sparkle particles, 3D/cloth meshes, or swallowtail ends.
- **Variable-Width Polygon:** Resampled densely (`RESAMPLE_COUNT = 168`) using **centripetal Catmull-Rom** ($\alpha = 0.5$), 5-point smoothed tangent normals, and curvature-aware inner-offset clamping (`<= 0.82 * localRadiusOfCurvature`).
- **4-Pass Crisp-Core Layering:**
  1. **Ambient Halo Aura (`0.60×`):** 5 concentric low-alpha `#EBC052` polygons strictly **behind** the ribbon body.
  2. **Lifted Drop Shadow + Liquid-Gold Body:** 2 offset dark shadow passes beneath the orbiting 5-stop liquid-gold gradient polygon (smoothly lerped `darkMix` 0↔1 over `280ms` with a `0.4` shimmer pulse on theme toggle).
  3. **Clipped Organic Dual-Wave Sheen (`0.45`, speed `0.20`):** Incommensurate smooth radial luminance waves clipped to the body polygon. Also hosts the **Loading Shimmer** traveling comet during active sync/writes and the **Global Completion Shimmer** simultaneous luminous swell across the entire ribbon upon completion.
  4. **Crisp Specular Crest:** Subtle `#FFFEF4` highlight polygon along the ridge.
- **Second-Order Dynamics Motion:** Pose morphs, live anchor glides, tip-first arrival settle, Home A press-charge, ribbon width, and Backyard Playground motion use pole-clamped `(f, ζ, r)` second-order ODEs (`src/thread/dynamics.ts`) paired with the Playground's rigid non-stretching tube constraints.
- **Calm Idle & Zero Pointer Breeze:** Gentle normal-direction breathing (`pointerBreeze: 0` everywhere outside Playground). `ResizeObserver` keeps canvas sizing synchronously aligned with viewport and sidebar changes.
- **Motion & Accessibility:** `prefers-reduced-motion` and Settings Pause Motion freeze transitions cleanly; DPR capped at 2; `rAF` pauses when hidden.

## 3. Spatial Poses by Room

| Room | Role | Spatial Form |
|---|---|---|
| **Home** (`#/home`) | `home` | Stationary centered **Soft Crest A** (`100dvh`, TabBar hidden on mobile). iPhone short tap → **Menu View**; Desktop click → **Quick Hub**; 420ms press-and-hold → **Backyard Playground**. |
| **Menu View** (`#/menu`) | `menu` | Enlarged Soft Crest A (no `"Ariadne"` label). On iPhone its **lower-left tail** extends downward beside right-balanced nav chips, with a Quick Log strip. On desktop and iPad the A floats above the room list with no tail. |
| **Floating Frame** (Quick Hub, Search, Feedback, Capture) | `frame` | Sculpted frosted glass vessel (`var(--surface-glass)`, `border-radius: 26px`, `var(--shadow-modal)`) over frosted scrim (`z-index: 40`), framed outside its perimeter by an **open Organic Oval** (~338° arc, pinched ends, `z-index: 41`, dialog `z-index: 42`). Tracks `--vv-h`/`--vv-top` on iOS keyboard open. Tall editors (`FeelSheet`, `JournalEditor`, `ChangelogModal`, `TaskSheet`, `CourseSheet`, `RecordEditor`) remain clean scrollable cards/bottom sheets. |
| **Tasks, Inbox** (`#/tasks`, `#/inbox`) | `tasks` | Dedicated **Stream** pose sweeping behind the view tabs (subtly inflecting toward the active tab) and curving organically down beside Quick Add and the priority queue. |
| **Atlas** (`#/atlas`) | `atlas` | **Editorial Italic** single-stroke cursive `"Atlas"` write-in (`0.40×` nib) panning seamlessly into the horizontal (Desktop/iPad) or vertical (iPhone) tree while swelling to `1.0×`. Dynamically lands paused & unexpanded on the active semester folder under `Records / Education`. |
| **Daily Log, Journal, Habits, Review, Check-In** | `spine` | Artist-drawn vertical S-gesture along the left editorial margin (no awkward top fold). |
| **Calendar, Education, Goals, Area** | `horizon` | Sweeping unobstructed horizontal gesture framing timelines and terms. |
| **Health, Records, Settings** | `header` | Upgraded grand sweeping double-crest wave visibly arcing behind and around the rigid frosted title pill + CTA. |
| **Reading, People, Notes, Help** | `ambient` | Each room has a familiar mark beside the title. Reading opens like a book, People joins two loops, Notes ends in a handwritten flourish, and Help curls into a trefoil. Reserve space so the thread stays clear of actions. |
| **One thing** (`#/plan/one`) | `ambient` | A loose loop over a single task folds into a bookmark when the user saves a place and opens into a check when they finish. In landscape it sits beside the text. |
| **Take a moment** (`#/plan/one?quiet=1`) | `ambient` | A low curve expands for four seconds and settles for six. The user chooses when to return. No timer, prompts to keep up, or visible task details. |
| **Backyard Playground** *(hold Home A)* | `playground` | Day/Night fenced backyard with 4 trees, sandbox, play structure, spinning pinwheel, DE-APPLER reset robot, red & Golden Apples (max 4), enlarged grey corrugated metal crawl-tube with rigid non-stretching PBD full-chain collision, always-on blinking eyes, and obstacle-aware continuously flowing 5s idle flourish. |

### How the thread responds in the staging build

A gesture should answer something the person did. Keep the same silhouette while they read or type. Reuse the existing canvas and provide the same information in words with motion turned off.

| Moment | Response | What stays under the user's control |
|---|---|---|
| Capture | Light gathers from both ends of the thread. On Home the A makes a small nod. | The existing save message shows where the item went. The gesture acknowledges local acceptance, including queued writes. |
| Deliberate focus | Plan lifts toward the selected control. In Journal and check-ins, the margin follows the selected field. | Scrolling releases the anchor. Cursor movement alone never drives it. |
| Save a place | The thread settles around the user's own next step. | A bookmark uses the existing task's `resume` field. Saving it leaves task status, schedule and priority alone. |
| Return | Ask “Where did I leave off?” for the most recently updated open or in-progress task with a bookmark. Plan → Saved places offers the full list. | The local answer shows the note verbatim. The user chooses whether to resume. |
| Completion | A small lift moves along the thread. One thing leaves the finished step on screen with Undo. | Never advance to another task automatically. A repeating task starts its next occurrence without the previous note. |
| Evening | Night check-in slows the thread into a softer resting pose. | Quiet mode is available by choice. Do not infer a person's feelings from their task list. |

## 4. Anti-Patterns (Strictly Forbidden)

- No two-line superimposed strokes or aura blurring over the crisp golden core.
- No pointer breeze / cursor-repulsion distortion on UI pages.
- No sharp rectangular ribbon borders around modals or live-resizing Search frames.
- No flying narrow and pop-widening after arrival.
- No repeating/blocky sheen textures or multicolor rainbow dots on `spine`/`horizon` markers.
- No thread running into, behind or beside the desktop/iPad sidebar menu. A still Soft Crest A floats on the open page above the menu card, and hovering the sidebar leaves the page's thread in place.
- No `"Ariadne"` label beneath the Menu View A logo.
- No `"Play with Thread"` chip copy in Quick Hub or Menu View.
- No personal data or hardcoded institution/semester names in the repo (AGENTS.md Rule 1).
