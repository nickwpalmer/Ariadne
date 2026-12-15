import { setState, useStore } from '../lib/store'
import { useRows } from '../lib/rows'
import { usePrefs } from '../lib/prefs'
import { nextCommuteAlert } from '../lib/commute'
import { assessReadiness } from '../lib/readiness'
import { daysBetween, daysUntil, fmtShort, fmtTime, today } from '../lib/dates'
import { Icon } from '../ui/icons'
import { ThemeToggle } from '../ui/kit'
import type { RingDay } from './Ring'

type RecLite = {
  id: string
  name: string
  expires_on?: string | null
}
type AssetLite = { id: string; name: string; kind: string; tag: string | null }
type AssetLogLite = { id: string; asset_id: string; what: string; done_on: string; miles?: number | null }

/** Top-right actions inside Today's greeting header: global search shortcut + light/dark toggle. */
export function HomeHeaderTools() {
  return (
    <div class="row" style="gap:8px;flex-shrink:0">
      <button
        type="button"
        class="btn ghost sm"
        aria-label="Search life system (Ctrl+K)"
        onClick={() => setState({ searchOpen: true })}
      >
        <Icon name="search" size={16} />
        <span class="hide-sm">Search</span>
        <kbd class="kbd hide-sm">⌘K</kbd>
      </button>
      <ThemeToggle />
    </div>
  )
}

/**
 * Home Hero strip:
 * 1) Smart weather- & traffic-aware Commute Alert (appears when leaving within 10 hours).
 * 2) Clinical, baseline-compared Ultrahuman Physiology Readiness card.
 */
export function CommuteReadinessStrip() {
  const events = useStore((s) => s.events)
  const commute = useStore((s) => s.commute)
  const prefs = usePrefs()
  const ringDays = useRows<RingDay>('ring_days')

  const alert = nextCommuteAlert(events, commute, prefs)
  const readiness = assessReadiness(ringDays ?? [])

  if (!alert && !readiness) return null

  const lvlColor =
    readiness?.level === 'high'
      ? 'var(--mint)'
      : readiness?.level === 'steady'
        ? 'var(--sky)'
        : 'var(--coral)'

  return (
    <div class="home-smart-stack">
      {alert && (
        <section class={`commute-card ${alert.isSnowOrIce ? 'snow' : ''}`}>
          <div class="commute-time">
            <b>{alert.leaveLabel}</b>
            <span>
              {alert.minsUntilLeave <= 0
                ? 'Head out'
                : alert.minsUntilLeave <= 90
                  ? `In ${alert.minsUntilLeave}m`
                  : 'Leave by'}
            </span>
          </div>
          <div class="grow" style="min-width:0">
            <div class="row wrap" style="gap:6px">
              <b class="ellipsis" style="font-size:15px">
                {alert.event.title}
              </b>
              {(alert.leg.weather_extra_min > 0 || alert.isSnowOrIce) && (
                <span class="pill" style="--c:var(--sky)">
                  <Icon name="snowflake" size={12} /> +{alert.leg.weather_extra_min}m · {alert.leg.reason}
                </span>
              )}
            </div>
            <div class="faint tiny" style="margin-top:3px">
              Starts {fmtTime(alert.event.starts_at)} · {alert.leg.total_min}m total ({alert.leg.base_min}m drive
              {alert.leg.buffer_min ? ` + ${alert.leg.buffer_min}m buffer` : ''})
              {alert.leg.distance_mi ? ` · ${alert.leg.distance_mi} mi` : ''}
            </div>
          </div>
          <a
            class="btn sm primary"
            href={alert.mapsHref}
            target="_blank"
            rel="noopener noreferrer"
            style="flex-shrink:0"
          >
            <Icon name="mapPin" size={14} /> Route
          </a>
        </section>
      )}

      {readiness && (
        <a href="#/health" class={`readiness-card ${readiness.level} tap`} style="text-decoration:none;color:inherit;display:block">
          <div class="row between wrap" style="gap:8px">
            <div class="row" style="gap:8px">
              <span class="pill" style={`--c:${lvlColor}`}>{readiness.badge}</span>
              <span style="font-weight:700;font-size:15px">{readiness.headline}</span>
            </div>
            <span class="faint tiny">
              {readiness.recovery != null ? `Recovery ${readiness.recovery} · ` : ''}
              {readiness.daysOld === 0 ? 'Today' : fmtShort(readiness.latestDay)}
            </span>
          </div>
          <p class="muted small" style="margin:6px 0 0;line-height:1.45">
            {readiness.actionTip}
          </p>
          {readiness.pills.length > 0 && (
            <div class="readiness-pills">
              {readiness.pills.map((p) => (
                <div class="rpill">
                  <b style={p.tone !== 'neutral' ? `color:var(--${p.tone})` : undefined}>{p.value}</b>
                  <span>
                    {p.label}
                    {p.delta ? ` · ${p.delta}` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </a>
      )}
    </div>
  )
}

/**
 * Proactive Alerts (#22):
 * - Documents / IDs / Insurance expiring within 30 days.
 * - Vehicle oil change / maintenance overdue (> 180 days since last logged oil/service on C-Max).
 */
export function ProactiveAlertsCard() {
  const records = useRows<RecLite>('records')
  const assets = useRows<AssetLite>('assets')
  const logs = useRows<AssetLogLite>('asset_logs')
  const t0 = today()

  const expiringDocs = (records ?? []).filter((r) => r.expires_on && daysUntil(r.expires_on) <= 30)

  const carAlerts: { asset: AssetLite; msg: string }[] = []
  for (const a of (assets ?? []).filter((x) => x.kind === 'vehicle')) {
    const myLogs = (logs ?? [])
      .filter((l) => l.asset_id === a.id)
      .sort((x, y) => y.done_on.localeCompare(x.done_on))
    const latestOil = myLogs.find((l) => /oil|service|maint/i.test(l.what)) ?? myLogs[0]
    if (!latestOil) {
      carAlerts.push({ asset: a, msg: 'No maintenance logged yet — add your last oil change & mileage.' })
    } else {
      const ageDays = daysBetween(latestOil.done_on, t0)
      if (ageDays >= 180) {
        carAlerts.push({
          asset: a,
          msg: `Last ${latestOil.what.toLowerCase()} was ${Math.round(ageDays / 30)} months ago (${fmtShort(latestOil.done_on)}).`,
        })
      }
    }
  }

  if (!expiringDocs.length && !carAlerts.length) return null

  return (
    <section class="card soft" style="margin-bottom:14px">
      <div class="card-h">
        <span class="dot" style="background:var(--gold)" />
        <h2>Needs a look soon</h2>
        <span class="faint tiny" style="margin-left:auto">
          Proactive alerts
        </span>
      </div>
      <div style="display:grid;gap:8px">
        {expiringDocs.slice(0, 3).map((r) => {
          const left = daysUntil(r.expires_on!)
          return (
            <a href="#/records" class="alert-banner" style="margin-bottom:0;text-decoration:none;color:inherit">
              <Icon name="layers" size={16} />
              <span class="grow">
                <b>{r.name}</b> {left < 0 ? `expired ${Math.abs(left)}d ago` : left === 0 ? 'expires today' : `expires in ${left}d`}
              </span>
              <span class="faint tiny">Docs</span>
            </a>
          )
        })}
        {carAlerts.map(({ asset, msg }) => (
          <a href={`#/records/${asset.tag || asset.id}`} class="alert-banner" style="margin-bottom:0;text-decoration:none;color:inherit">
            <Icon name="car" size={16} />
            <span class="grow">
              <b>{asset.name}:</b> {msg}
            </span>
            <span class="faint tiny">Log</span>
          </a>
        ))}
      </div>
    </section>
  )
}
