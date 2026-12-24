import { useEffect, useState } from 'preact/hooks'
import { useStore, toast } from '../lib/store'
import { syncAll, syncGoogleTasks, syncRing, sourceTimes, type Times } from '../lib/sync'
import { retryFailedWrite, clearFailedWrites } from '../lib/queue'
import { rebuildDriveIndex } from '../lib/drive'
import { lastLoadedAt } from '../lib/db'
import { relTime, daysBetween, today, fmtShort } from '../lib/dates'
import { Icon } from '../ui/icons'
import { Card } from '../ui/kit'

/** "Today 11:23 PM" or "Tue 4:05 PM", plus how long ago. */
export function when(iso: string | null) {
  if (!iso) return 'Never'
  const d = new Date(iso)
  const day = d.toDateString() === new Date().toDateString() ? 'Today' : d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })
  return `${day} ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · ${relTime(iso)}`
}

/**
 * Sync Health: Ariadne DB + Google Drive System Index + live Google Calendar + Google Tasks + Ultrahuman Ring.
 */
export function SyncStatus() {
  const synced = useStore((s) => s.synced_at)
  const drive = useStore((s) => s.drive)
  const demo = useStore((s) => s.demo)
  const failedWrites = useStore((s) => s.failedWrites)
  const [t, setT] = useState<Times | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const load = () => sourceTimes().then(setT).catch(() => {})
  useEffect(() => {
    load()
  }, [demo, synced])

  const all = async () => {
    setBusy('all')
    await syncAll().catch(() => {})
    await load()
    setBusy(null)
  }
  const ring = async () => {
    setBusy('ring')
    const [, line] = await syncRing().catch(() => ['fail', 'Couldn’t reach the ring sync'] as const)
    toast(line)
    await load()
    setBusy(null)
  }
  const gtasks = async () => {
    setBusy('tasks')
    const [, line] = await syncGoogleTasks().catch(() => ['fail', 'Couldn’t reach Google Tasks sync'] as const)
    toast(line)
    await load()
    setBusy(null)
  }
  const reindex = async () => {
    setBusy('index')
    try {
      const res = await rebuildDriveIndex()
      toast(`Index refreshed (${res.inbox_count} in Inbox)`)
    } catch (e) {
      toast((e as Error).message || 'Could not rebuild index', 'error')
    } finally {
      setBusy(null)
    }
  }
  const behind = t?.ringDay ? daysBetween(t.ringDay, today()) : null
  const pulled = lastLoadedAt() || (demo ? Date.now() : 0)

  const row = (name: string, icon: string, state: 'ok' | 'warn' | 'off', last: string | null, how: string, btn?: preact.ComponentChildren) => (
    <div class="srow">
      <span class="m-ico">
        <Icon name={icon} size={18} />
      </span>
      <span class="grow" style="min-width:0">
        <div class="row" style="gap:8px">
          <b class="w5">{name}</b>
          <i class={`cstat ${state}`} />
        </div>
        <div class="small">{when(last)}</div>
        <div class="faint tiny">{how}</div>
      </span>
      {btn}
    </div>
  )

  return (
    <Card
      title="Sync health"
      icon="history"
      accent="var(--sky)"
      action={
        <button type="button" class={`btn sm ${busy === 'all' ? 'busy' : ''}`} disabled={!!busy} onClick={all}>
          <Icon name="history" size={16} />
          {busy === 'all' ? 'Syncing…' : 'Sync now'}
        </button>
      }
    >
      {row('Google Sheet (Ariadne DB)', 'layers', pulled ? 'ok' : 'off', pulled ? new Date(pulled).toISOString() : null, 'Pulled on open, every 5 minutes while active, and on Sync now.')}
      {row(
        'Google Drive Archive',
        'folder',
        drive?.index_updated_at ? 'ok' : drive ? 'warn' : 'off',
        drive?.index_updated_at ?? null,
        `Index stays in sync on file changes.${drive ? ` Inbox: ${drive.inbox_count} item${drive.inbox_count === 1 ? '' : 's'}.` : ''}`,
        <button type="button" class="btn ghost sm" disabled={!!busy} onClick={reindex}>
          {busy === 'index' ? 'Indexing…' : 'Rebuild'}
        </button>,
      )}
      {row('Google Calendar', 'cal', synced ? 'ok' : 'off', synced, 'Live from Google Calendar on every refresh (Main, Classes, Work shifts).')}
      {row(
        'Google Tasks (“Ariadne”)',
        'tasks',
        synced ? 'ok' : 'off',
        synced,
        'Two-way sync for phone lock/home-screen widgets (auto-syncs every 15 min via Apps Script).',
        <button type="button" class="btn ghost sm" disabled={!!busy} onClick={gtasks}>
          {busy === 'tasks' ? 'Syncing…' : 'Sync'}
        </button>,
      )}
      {row(
        'Ultrahuman ring',
        'pulse',
        behind == null ? 'off' : behind <= 1 ? 'ok' : 'warn',
        t?.ringAt ?? null,
        `Apps Script pulls it on schedule or on demand.${t?.ringDay ? ` Newest night: ${fmtShort(t.ringDay)}.` : ''}`,
        <button type="button" class="btn ghost sm" disabled={!!busy} onClick={ring}>
          {busy === 'ring' ? 'Syncing…' : 'Sync'}
        </button>,
      )}

      {failedWrites.length > 0 && (
        <div class="alert-banner" style="margin:12px 0 0;flex-direction:column;align-items:stretch;gap:8px;border-color:color-mix(in srgb, var(--danger) 45%, transparent);background:color-mix(in srgb, var(--danger) 10%, var(--surface))">
          <div class="row between wrap" style="gap:8px">
            <b class="small" style="color:var(--danger)">
              {failedWrites.length} change{failedWrites.length === 1 ? '' : 's'} couldn’t sync
            </b>
            <button type="button" class="btn ghost sm" onClick={() => clearFailedWrites()}>
              Dismiss all
            </button>
          </div>
          {failedWrites.map((fw) => (
            <div key={fw.id} class="row between" style="gap:8px;padding-top:6px;border-top:1px solid var(--line)">
              <div class="grow" style="min-width:0">
                <div class="small ellipsis"><b>{fw.action}</b> · {relTime(fw.failed_at)}</div>
                <div class="tiny faint ellipsis">{fw.error}</div>
              </div>
              <button
                type="button"
                class="btn sm"
                disabled={!!busy}
                onClick={async () => {
                  setBusy(`fw-${fw.id}`)
                  try {
                    await retryFailedWrite(fw.id)
                  } catch (e) {
                    toast((e as Error).message || 'Retry failed', 'error')
                  } finally {
                    setBusy(null)
                  }
                }}
              >
                {busy === `fw-${fw.id}` ? 'Retrying…' : 'Retry'}
              </button>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}
