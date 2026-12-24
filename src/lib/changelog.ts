/**
 * App version & automatic "What's New" changelog shown once after updates.
 */
export const APP_VERSION = 'v5.0'
const SEEN_KEY = 'ariadne_seen_version'

export type ChangelogRelease = {
  version: string
  date: string
  headline: string
  sections: { title: string; items: string[] }[]
}

export const CHANGELOG: ChangelogRelease[] = [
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
          'Calendars streamlined to Main, Classes, and live read-only Connecteam shifts across web, mobile, and Echo Show 5 bedside.',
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
          'BSBME Honors + ECE Minor degree tracker, key-date editor, GPA trajectory chart, and scholarship pipeline.',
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
