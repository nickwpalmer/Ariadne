import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { NAV } from '../app'
import { useStore } from '../lib/store'
import { Icon } from '../ui/icons'
import { haptic } from '../ui/kit'

import './Rooms.css'

type RoomPlace = { group: number; hash: string; y: number }

const groups = [
  { title: 'Organize', hint: 'Plan · Class', lead: 'school', caption: 'Classes & deadlines', rooms: ['plan', 'tasks', 'calendar', 'goals', 'school'] },
  { title: 'Reflect', hint: 'Journal', lead: 'journal', caption: 'Write about today', rooms: ['journal', 'log', 'health', 'habits', 'review'] },
  { title: 'Explore', hint: 'Records', lead: 'records', caption: 'Documents & renewals', rooms: ['atlas', 'people', 'reading', 'notes', 'records'] },
]
// Keep your place between visits to the two menus, without storing a history.
let lastGroup = 0
export function Rooms({ close, engage }: { close?: () => void; engage?: (el: HTMLElement) => void }) {
  const nav = useRef<HTMLElement>(null)
  // The full menu is a route. The Quick Hub is an overlay with its own scroll.
  const [place] = useState<RoomPlace | undefined>(() => close ? undefined : history.state?.roomPlace)
  const [selected, select] = useState<number>(() => place && groups[place.group] ? place.group : lastGroup)
  const group = groups[selected]

  useLayoutEffect(() => {
    if (!place) {
      // Entering from the keyboard should skip the rest of the sidebar and quick log.
      if (!close && document.activeElement?.matches('a[href="#/menu"]:focus-visible')) {
        nav.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus()
      }
      return
    }
    lastGroup = selected
    window.scrollTo(0, place.y)
    const links = nav.current?.querySelectorAll<HTMLAnchorElement>('a')
    Array.from(links ?? []).find(a => a.hash === place.hash)?.focus({ preventScroll: true })
  }, [place])

  const inbox = useStore((s) => s.tasks.filter((t) => t.status === 'inbox').length)
  const drive = useStore((s) => s.drive?.inbox_count ?? 0)
  function link(key: string) {
    const n = NAV.find((item) => item.r === key)!
    const count = key === 'tasks' ? inbox : key === 'atlas' ? drive : 0
    return (
      <a
        key={key}
        href={'#/' + key}
        class={close ? 'qh-room' : 'menu-view-item'}
        onPointerEnter={(e) => engage?.(e.currentTarget)}
        onPointerDown={(e) => engage?.(e.currentTarget)}
        onFocus={(e) => engage?.(e.currentTarget)}
        data-room={key}
        data-lead={key === group.lead || undefined}
        aria-label={key === group.lead ? n.label : undefined}
        onClick={(e) => {
          if (!close && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
            const roomPlace = { group: selected, hash: e.currentTarget.hash, y: window.scrollY }
            history.replaceState({ ...history.state, roomPlace }, '')
          }
          haptic()
          close?.()
        }}
      >
        <span class="mvi-ico">
          <Icon name={n.icon} size={18} />
        </span>
        <span class="mvi-label">
          {n.label}
          {!close && key === group.lead && <small>{group.caption}</small>}
        </span>
        {count > 0 && <span class={close ? 'qh-badge' : 'badge'}>{count}</span>}
      </a>
    )
  }
  return (
    <nav ref={nav} class="room-index" data-group={group.title} aria-label="Rooms">
      <div class="room-switch">
        {groups.map(({ title, hint }, i) => (
          <button
            key={title}
            aria-pressed={selected === i}
            onClick={() => {
              lastGroup = i
              select(i)
              if (engage) requestAnimationFrame(() => {
                const lead = nav.current?.querySelector<HTMLElement>('[data-lead]')
                if (lead) engage(lead)
              })
              haptic()
            }}
          >
            {title}
            <small aria-hidden="true">{hint}</small>
          </button>
        ))}
      </div>
      {groups.map(({ title, rooms }, i) => (
        <div key={title} hidden={selected !== i} class={close ? 'quick-hub-rooms' : 'menu-view-nav'}>
          {rooms.map(link)}
        </div>
      ))}
      <div class="room-tools">{['settings', 'help'].map(link)}</div>
    </nav>
  )
}
