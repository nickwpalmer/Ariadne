import { useEffect } from 'preact/hooks'
import { Rooms } from './Rooms'
import { usePrefs, phaseNow } from '../lib/prefs'
import { setState } from '../lib/store'
import { refreshThreadAnchors, setThreadMenuFocusY } from '../thread/store'
import { Icon } from '../ui/icons'
import { haptic } from '../ui/kit'

/**
 * Full-screen Menu View (#/menu):
 * - Enlarged Soft Crest Signature A sits at top inside #ariadne-menu-a-slot (no "Ariadne" caption).
 * - Tapping A returns to Home (#/home).
 * - On phones the A's lower-left tail runs beside the room chips. On desktop and iPad the A floats above them on its own.
 */
export function MenuView() {
  const prefs = usePrefs()
  const phase = phaseNow(prefs)
  const checkinHref = phase === 'night' ? '#/checkin/night' : '#/checkin/morning'
  const checkinLabel = phase === 'night' ? 'Nightly' : 'Morning'
  const checkinIcon = phase === 'night' ? 'moon' : 'sun'

  useEffect(() => {
    // This view loads lazily, so the thread may have been posed before its A slot existed.
    refreshThreadAnchors()
    return () => setThreadMenuFocusY(null)
  }, [])

  const engageItem = (el: EventTarget | null) => {
    if (!(el instanceof HTMLElement)) return
    const r = el.getBoundingClientRect()
    if (r.height > 8) setThreadMenuFocusY(r.top + r.height * 0.5)
  }

  return (
    <div class="menu-view" aria-label="Menu">
      <div class="menu-view-top">
        <button
          id="ariadne-menu-a-slot"
          type="button"
          class="menu-a-hit"
          aria-label="Return home"
          onClick={() => {
            haptic()
            location.hash = '#/home'
          }}
        />
      </div>

      <div class="menu-view-body">
        <button
          type="button"
          class="menu-search-btn"
          aria-label="Search"
          onClick={() => {
            haptic()
            setState({ searchOpen: true })
          }}
        >
          <Icon name="search" size={17} />
          <span>Search tasks, classes, notes…</span>
        </button>

        <section class="menu-quick-log" aria-label="Quick log">
          <button
            type="button"
            class="mq-btn"
            onClick={() => {
              haptic()
              setState({ capture: 'task' })
            }}
          >
            <Icon name="tasks" size={16} />
            <span>Task</span>
          </button>
          <button
            type="button"
            class="mq-btn"
            onClick={() => {
              haptic()
              setState({ feel: true })
            }}
          >
            <Icon name="smile" size={16} />
            <span>Mood</span>
          </button>
          <button
            type="button"
            class="mq-btn"
            onClick={() => {
              haptic()
              setState({ capture: 'journal' })
            }}
          >
            <Icon name="book" size={16} />
            <span>Journal</span>
          </button>
          <button
            type="button"
            class="mq-btn"
            onClick={() => {
              haptic()
              setState({ capture: 'note' })
            }}
          >
            <Icon name="note" size={16} />
            <span>Note</span>
          </button>
          <a
            href={checkinHref}
            class="mq-btn"
            onClick={() => haptic()}
          >
            <Icon name={checkinIcon} size={16} />
            <span>{checkinLabel}</span>
          </a>
        </section>

        <Rooms engage={engageItem} />
      </div>
    </div>
  )
}
