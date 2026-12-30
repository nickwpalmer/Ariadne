import { useEffect } from 'preact/hooks'
import { NAV } from '../app'
import { usePrefs, phaseNow } from '../lib/prefs'
import { setState, useStore } from '../lib/store'
import { setThreadMenuFocusY } from '../thread/store'
import { Icon } from '../ui/icons'
import { haptic } from '../ui/kit'

/**
 * Full-screen Menu View (#/menu):
 * - Enlarged Soft Crest Signature A sits at top inside #ariadne-menu-a-slot (no "Ariadne" caption).
 * - Tapping A returns to Home (#/home).
 * - Compact Quick Log strip + right-balanced room chips spaced along the lower-left vertical ribbon tail.
 */
export function MenuView() {
  const prefs = usePrefs()
  const inbox = useStore((s) => s.tasks.filter((t) => t.status === 'inbox').length)
  const driveInbox = useStore((s) => s.drive?.inbox_count ?? 0)
  const phase = phaseNow(prefs)
  const checkinHref = phase === 'night' ? '#/checkin/night' : '#/checkin/morning'
  const checkinLabel = phase === 'night' ? 'Nightly' : 'Morning'
  const checkinIcon = phase === 'night' ? 'moon' : 'sun'

  useEffect(() => {
    return () => setThreadMenuFocusY(null)
  }, [])

  const engageItem = (el: EventTarget | null) => {
    if (!(el instanceof HTMLElement)) return
    const r = el.getBoundingClientRect()
    if (r.height > 8) setThreadMenuFocusY(r.top + r.height * 0.5)
  }

  const rooms = NAV.filter((n) => n.r !== 'home')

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

        <nav class="menu-view-nav" aria-label="Rooms">
          {rooms.map((n) => {
            const count = n.r === 'tasks' ? inbox : n.r === 'atlas' ? driveInbox : 0
            return (
              <a
                key={n.r}
                href={`#/${n.r}`}
                class="menu-view-item"
                onPointerEnter={(e) => engageItem(e.currentTarget)}
                onPointerDown={(e) => engageItem(e.currentTarget)}
                onFocus={(e) => engageItem(e.currentTarget)}
                onClick={(e) => {
                  engageItem(e.currentTarget)
                  haptic()
                }}
              >
                <span class="mvi-ico">
                  <Icon name={n.icon} size={18} />
                </span>
                <span class="mvi-label">{n.label}</span>
                {count > 0 && <span class="badge">{count}</span>}
              </a>
            )
          })}
        </nav>
      </div>
    </div>
  )
}
