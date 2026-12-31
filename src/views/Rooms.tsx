import { useState } from 'preact/hooks'
import { NAV } from '../app'
import { useStore } from '../lib/store'
import { Icon } from '../ui/icons'
import { haptic } from '../ui/kit'

const groups = [
  { title: 'Organize', rooms: ['plan', 'tasks', 'calendar', 'goals', 'school'] },
  { title: 'Reflect', rooms: ['journal', 'log', 'health', 'habits', 'review'] },
  { title: 'Explore', rooms: ['atlas', 'people', 'reading', 'notes', 'records'] },
]
// Keep your place between visits to the two menus, without storing a history.
let lastGroup = 0
export function Rooms({ close, engage }: { close?: () => void; engage?: (el: HTMLElement) => void }) {
  const [selected, select] = useState(lastGroup)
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
        onClick={() => {
          haptic()
          close?.()
        }}
      >
        <span class="mvi-ico">
          <Icon name={n.icon} size={18} />
        </span>
        <span class="mvi-label">{n.label}</span>
        {count > 0 && <span class={close ? 'qh-badge' : 'badge'}>{count}</span>}
      </a>
    )
  }
  return (
    <nav class="room-index" aria-label="Rooms">
      <div class="room-switch">
        {groups.map(({ title }, i) => (
          <button
            key={title}
            aria-pressed={selected === i}
            onClick={(e) => {
              lastGroup = i
              select(i)
              engage?.(e.currentTarget)
              haptic()
            }}
          >
            {title}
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
