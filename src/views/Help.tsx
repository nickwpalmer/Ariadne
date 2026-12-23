import { useEffect, useState } from 'preact/hooks'
import { Icon } from '../ui/icons'
import { PageHead } from '../ui/kit'

/** Only the questions that come up regularly. */
const QA: [string, string, string?][] = [
  ['How do I log how I’m feeling?', 'Tap + and then Feeling. Rate any of mood, energy, stress and focus from 1 to 10, as often as you like. Each one is saved with its time, so the app can line it up against sleep, classes and work. “Earlier today” lists what you’ve logged, with an × to take one back.'],
  ['How do I add tasks fast?', 'Type it the way you’d say it. “calc hw fri 5pm !! #edu” sets Friday at 5 PM, high priority. “#edu” files it in an area, and any other #word puts it on a list, like “#shopping”. “gym every mon”, “daily”, “weekdays”, “weekly”, “monthly” and “yearly” make it repeat. The line under the box shows what it understood.'],
  ['How do repeating tasks work?', 'Check one off and it comes back open on its next day, with a fresh checklist. The finished one stays in Done. Open a task and pick Repeat to change or stop it.'],
  ['What are Lists and steps?', 'Lists are #words, like #shopping. They have their own tab in Tasks. For a bigger task, open it and use “+ Add a step”: each step is its own task you can check off.'],
  ['I did a check-in by mistake. How do I undo it?', 'Open the check-in from Home and tap Clear at the top. It removes the check-in and the journal entry it wrote.'],
  ['The ring stopped syncing', 'First open the Ultrahuman app on your phone: the ring only uploads when its app syncs. Then tap Sync on the Ring card or Sync now. If it still fails, regenerate your token at vision.ultrahuman.com (Developer › Personal API Tokens) and update ULTRAHUMAN_TOKEN in your Apps Script Project Settings › Script Properties.', 'ring'],
  ['How does Google Calendar stay updated?', 'Apps Script reads your 3 active Google Calendars (Main, Classes, and Connecteam-Shelby Township, MI) live on every refresh. Action items and renewal reminders live in Google Tasks & Ariadne DB rather than Calendar.'],
  ['How does Atlas connect to Google Drive?', 'Open Records › Atlas to explore My Drive › Ariadne in a nested Mind Map or mobile Tree view. You can search, upload PDFs/photos straight into Records folders, create reference Google Docs, and triage Inbox items. Every change updates Ariadne / System & Admin / System Index.md automatically — nothing is ever auto-deleted.'],
  ['Does the app update itself?', 'Yes. When a new version is deployed to GitHub Pages, the app picks it up automatically on reload or when you tap Sync now. The version you’re on is in Settings › Connections › This device.'],
  ['How do I connect another device or Echo Show 5?', 'Open Ariadne on your device and enter your API_TOKEN once — it validates against Apps Script and stores locally in browser storage. For your Echo Show 5, point Fully Kiosk Browser at https://nickwpalmer.github.io/Ariadne/bedside.html and enter your API_TOKEN once.'],
  ['I changed the icon. Why is the old one on my Home Screen?', 'iPhone saves the icon when you add the app. Press and hold Ariadne, remove it from the Home Screen (nothing is lost), then add it again from Safari with Share › Add to Home Screen.'],
  ['Keyboard shortcuts on desktop', 'N opens capture from anywhere. ⌘K / Ctrl+K opens global search. 1 to 6 jump to Home, Tasks, Calendar, Education, Daily log and Journal. Esc closes a sheet.'],
]

export function Help({ section }: { section?: string }) {
  const [open, setOpen] = useState<number | null>(() => {
    const i = QA.findIndex((q) => q[2] && q[2] === section)
    return i >= 0 ? i : null
  })
  useEffect(() => {
    if (open != null) setTimeout(() => document.getElementById(`faq${open}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 250)
  }, [])
  return (
    <>
      <PageHead title="Help" sub="The things that come up" back="#/more" icon="help" color="var(--sky)" />
      <section class="card">
        {QA.map(([q, a], i) => (
          <div class="faq" id={`faq${i}`}>
            <button type="button" class="row between" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}>
              <span>{q}</span>
              <span class={`g-chev ${open === i ? 'on' : ''}`}>
                <Icon name="chev" size={16} />
              </span>
            </button>
            {open === i && <p class="muted small">{a}</p>}
          </div>
        ))}
      </section>
      <p class="faint small" style="text-align:center">
        Anything else, just ask Gemini.
      </p>
    </>
  )
}
