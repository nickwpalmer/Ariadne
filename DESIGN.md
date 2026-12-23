---
name: Ariadne Design System
version: 5.0
modes:
  - light
  - dark
colors:
  brand:
    gold: '#E8B84B'
    goldBright: '#F6D57E'
    goldDeep: '#C48A20'
    goldLightMode: '#C4841D'
    goldLightHover: '#A66C10'
  light:
    background: '#F6F1E7'
    backgroundAlt: '#EFE8DA'
    surface: '#FFFDF9'
    surfaceElevated: '#FBF8F2'
    surfaceMuted: '#EDE5D5'
    border: '#DED4C2'
    borderSubtle: '#EAE2D2'
    textPrimary: '#141B29'
    textSecondary: '#4B5568'
    textMuted: '#788092'
    accentPrimary: '{colors.brand.goldLightMode}'
    accentOnPrimary: '#FFFDF9'
    accentSoft: '#F8ECD3'
    mazeStroke: '#E2D8C5'
    navGlass: 'rgba(255, 253, 249, 0.88)'
  dark:
    background: '#091120'
    backgroundAlt: '#0C1629'
    surface: '#121F38'
    surfaceElevated: '#182847'
    surfaceMuted: '#1E3256'
    border: '#243B63'
    borderSubtle: '#1A2D4F'
    textPrimary: '#F4F1EA'
    textSecondary: '#A8B5CC'
    textMuted: '#7282A1'
    accentPrimary: '{colors.brand.gold}'
    accentOnPrimary: '#0C1629'
    accentSoft: 'rgba(232, 184, 75, 0.14)'
    mazeStroke: '#1A2C4D'
    navGlass: 'rgba(12, 22, 41, 0.88)'
  semantic:
    success: '#2E9E75'
    successDark: '#52D1A0'
    warning: '#D98A1F'
    warningDark: '#F2B84B'
    danger: '#C94444'
    dangerDark: '#F07575'
    info: '#2B6CB0'
    infoDark: '#7CB7F2'
typography:
  fontFamily:
    display: "'Plus Jakarta Sans', 'Inter', system-ui, sans-serif"
    body: "'DM Sans', 'Inter', system-ui, sans-serif"
    mono: "'JetBrains Mono', ui-monospace, monospace"
  scale:
    display: { size: '30px', weight: 700, lineHeight: 1.15, letterSpacing: '-0.025em' }
    h1: { size: '24px', weight: 700, lineHeight: 1.2, letterSpacing: '-0.02em' }
    h2: { size: '18px', weight: 600, lineHeight: 1.3, letterSpacing: '-0.01em' }
    h3: { size: '15px', weight: 600, lineHeight: 1.35 }
    body: { size: '14px', weight: 400, lineHeight: 1.55 }
    caption: { size: '12px', weight: 500, lineHeight: 1.4, letterSpacing: '0.01em' }
    eyebrow: { size: '11px', weight: 600, lineHeight: 1.2, letterSpacing: '0.08em' }
spacing:
  unit: '4px'
  cardPadding: '20px'
  cardPaddingCompact: '14px'
  sectionGap: '20px'
  gridGap: '16px'
  sidebarWidth: '248px'
  bottomNavHeight: '64px'
radii:
  card: '20px'
  cardSm: '14px'
  button: '12px'
  pill: '9999px'
  input: '12px'
motion:
  fast: '140ms'
  standard: '260ms'
  threadMorph: '420ms'
  easing: 'cubic-bezier(0.22, 1, 0.36, 1)'
---

# Ariadne Design System

Ariadne is a calm, personal life operating system and Google Workspace archive viewer. Its visual language is inspired by the myth of Ariadne's golden thread guiding the way out of the Cretan labyrinth: **deep architectural clarity, quiet stone/navy surfaces, and a single luminous golden thread that connects every screen, task, record, and memory.**

## Brand Identity & Visual Motif

- **Logo Mark:** A rounded-square carved labyrinth tile traversed by **one single continuous unbroken golden ribbon** that winds through the corridors and sweeps to form a central capital **"A"**.
- **Day & Night Pairing:**
  - **Daylight (*Aegean Marble & Sunlit Gold*):** Warm carved alabaster (`{colors.light.background}`), crisp paper-white cards (`{colors.light.surface}`), deep midnight ink (`{colors.light.textPrimary}`), and sunlit burnished gold (`{colors.light.accentPrimary}`) accents. Designed for calm daytime focus, journaling, and document browsing.
  - **Night (*Midnight & Burnished Gold*):** Deep celestial navy (`{colors.dark.background}`), elevated slate-navy cards (`{colors.dark.surface}`), warm ivory text (`{colors.dark.textPrimary}`), and luminous brushed gold (`{colors.dark.accentPrimary}`). Designed for evening check-ins, focus sessions, and the Echo Show 5 bedside display.
- **The Subtle Labyrinth:** Background surfaces carry an ultra-subtle geometric orthogonal maze hairline pattern (`{colors.light.mazeStroke}` at 25% opacity in light mode; `{colors.dark.mazeStroke}` at 35% opacity in dark mode). It must never compete with text or cards—it reads like faintly engraved architectural paper or carved dark stone.
- **The Continuous Golden Thread:** A refined 2px–3px golden silk path (`{colors.brand.gold}` with subtle `{colors.brand.goldBright}` glint) appears as a cohesive motif across every page:
  - Highlights the active navigation state in the desktop sidebar and mobile bottom bar.
  - Traces a subtle horizon or rail connector across page headers and transitions smoothly from one screen to another on route navigation (implemented in code via shared SVG + CSS View Transitions).
  - Connects active nodes in the **Atlas** nested mind-map archive viewer.

## Color & Surface Hierarchy

- **Three-tier surface elevation (no harsh black shadows):**
  1. **Canvas (`background`):** Carries the faint labyrinth hairline pattern.
  2. **Primary Card (`surface`):** Solid crisp card with a 1px hairline border (`border`) and soft ambient shadow.
  3. **Nested / Interactive Well (`surfaceMuted` / `surfaceElevated`):** Used for inputs, filter chips, nested list rows, and Drive file preview strips.
- **Gold discipline:** Gold is the **single hero accent**—reserve it for primary CTAs, active nav indicators, the golden thread motif, active mind-map paths, and key status highlights. Do not splash gold over every icon or border; let navy/marble breathing room make the gold feel precious.
- **Semantic colors:** Keep green (`success`), amber (`warning`), crimson (`danger`), and slate-blue (`info`) muted and refined so they harmonize with navy and gold without looking neon or toy-like.

## Typography

- **Display & Headings (`Plus Jakarta Sans`):** Confident geometric sans with tight tracking (`-0.02em`), giving section titles and KPIs architectural poise.
- **Body & Controls (`DM Sans`):** Warm, legible geometric humanist sans for tasks, journal prose, and file lists.
- **Metadata & Counts (`JetBrains Mono`):** Used sparingly for dates, ISO timestamps, file sizes, course codes, and numeric metrics (`tabular-nums`).

## Components

- **Navigation Shell:**
  - **Desktop (`>= 1024px`):** Fixed 248px frosted glass sidebar (`navGlass`) displaying the Ariadne labyrinth-A emblem at top, grouped navigation (`Today`, `Tasks`, `Calendar`, `Journal`, `Records / Atlas`, `Education`, `Health`, `Settings`), Inbox triage badge, and a clean Day/Night toggle. Active item gets an `accentSoft` pill and a crisp 3px vertical golden thread indicator along its left edge.
  - **Mobile (`< 1024px`):** Compact top bar with Ariadne mark + quick search/capture button, plus a 5-item frosted bottom tab bar (`Today`, `Tasks`, `Calendar`, `Atlas`, `Journal`) with a single continuous golden indicator line sliding beneath the active tab.
- **Cards (`radius: 20px`, `padding: 20px`):** Hairline 1px border, clean header row with optional uppercase eyebrow (`11px`, `0.08em` tracking), generous whitespace, subtle hover border shift toward gold on clickable cards.
- **Primary Buttons (`radius: 12px`, `py: 10px`, `px: 16px`):** Solid gold fill (`accentPrimary`) with high-contrast ink (`accentOnPrimary`), subtle sheen on hover.
- **Secondary / Ghost Buttons:** `surfaceMuted` fill or transparent with 1px `border`; hover tints border toward gold.
- **Badges & Pills (`radius: 9999px`):** Compact `12px` medium labels; Inbox triage count uses `accentSoft` background with gold text/dot.
- **Atlas Mind-Map Nodes:** Rounded `14px` cards arranged left-to-right from `Ariadne` root into `Inbox`, `Records`, `Libraries`, and `System & Admin`, linked by smooth cubic Bezier curves. Selected path lights up in `{colors.brand.gold}`; inactive branches use muted hairline `border` strokes.

## Platform Targets & Responsive Constraints

- **Desktop Web (1280px–1440px):** Two-column or 3-column bento layouts on `Today`; split canvas + slide-over folder inspector on `Atlas`.
- **Mobile PWA (390px–430px):** Single-column stack, thumb-reachable primary capture button, accessible Tree toggle for `Atlas` mind map, 44px minimum touch targets.
- **Echo Show 5 Bedside View (960×480 landscape, fixed Night mode):** Ultra-high-contrast Midnight & Burnished Gold layout—large tabular clock, next calendar block (`Main` / `Classes` / `Connecteam`), 2–3 priority tasks, morning/night check-in status, and a thin static golden horizon line (no heavy animations to stay smooth on Silk browser).

## Motion & Accessibility

- Use smooth, calm deceleration (`{motion.easing}`)—never bouncy or cartoonish.
- The persistent golden thread glides smoothly across route changes (`{motion.threadMorph}`) and pulses gently on sync completion.
- Strictly honor `prefers-reduced-motion: reduce`: disable thread travel/glint animations and switch to instant opacity crossfades.
- Maintain WCAG AA contrast (`>= 4.5:1`) for all body text in both Daylight Marble and Midnight Navy modes.

## Do's and Don'ts

- **Do:** Keep generous whitespace so the golden thread and typography feel editorial and serene.
- **Do:** Maintain strict parity between Daylight (Aegean Marble) and Night (Midnight Navy) surfaces.
- **Do:** Surface Drive links, Inbox triage counts, and Calendar vs. Tasks separation clearly (Calendar = fixed time-bound events; Tasks = action items & renewals).
- **Don't:** Use neon gradients, purple/pink SaaS glows, or heavy drop shadows.
- **Don't:** Overcrowd cards with decorative icons or make the labyrinth background texture so dark/bright that it hurts readability.
- **Don't:** Include any destructive auto-delete controls for Drive files (triage is move/organize only).
