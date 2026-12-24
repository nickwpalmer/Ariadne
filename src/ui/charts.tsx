import { useState } from 'preact/hooks'
import { fromKey, fmtShort } from '../lib/dates'

type Series = { label: string; color: string; values: (number | null)[] }

const W = 320, H = 130, PAD = { l: 24, r: 8, t: 10, b: 18 }
let chartUid = 0

function smoothPath(pts: [number, number][]) {
  if (pts.length < 2) return pts.length ? `M${pts[0][0]},${pts[0][1]}` : ''
  let d = `M${pts[0][0]},${pts[0][1]}`
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]
    const cx = (x0 + x1) / 2
    d += ` C${cx},${y0} ${cx},${y1} ${x1},${y1}`
  }
  return d
}

const fmtNum = (v: number) => String(Math.round(v * 10) / 10)
const fmtAxis = (v: number) => (Math.abs(v) >= 1000 ? `${Math.round((v / 1000) * 10) / 10}k` : fmtNum(v))

/** Smooth line chart; gaps (null) split a line into segments. Supports tap/drag scrubbing per day. */
export function LineChart({
  days,
  series,
  min = 0,
  max,
  marks = [],
  hideAxis,
  interactive = true,
  rawValues,
  formatValue,
  ariaLabel,
}: {
  days: string[]
  series: Series[]
  min?: number | 'auto'
  max?: number
  marks?: { color: string; days: Set<string> }[]
  hideAxis?: boolean
  interactive?: boolean
  rawValues?: (number | null)[][]
  formatValue?: (v: number, seriesIdx: number) => string
  ariaLabel?: string
}) {
  const [uid] = useState(() => `ch${++chartUid}`)
  const [sel, setSel] = useState<number | null>(null)
  const HH = H + marks.length * 11 + (marks.length ? 4 : 0)
  const all = series.flatMap((s) => s.values.filter((v): v is number => v != null))
  let baseMin = typeof min === 'number' ? min : 0
  let hi = max ?? Math.max(1, ...all)
  if (min === 'auto') {
    if (all.length) {
      const rawLo = Math.min(...all)
      const rawHi = Math.max(...all)
      const span = rawHi - rawLo
      const pad = span > 0 ? span * 0.16 : Math.max(2, Math.abs(rawLo) * 0.1)
      baseMin = Math.floor(rawLo - pad)
      hi = max ?? Math.ceil(rawHi + pad)
      if (hi === baseMin) hi = baseMin + 2
    } else {
      baseMin = 0
      hi = max ?? 10
    }
  }
  const ticks = [baseMin, (baseMin + hi) / 2, hi]
  const maxTickChars = hideAxis ? 0 : Math.max(...ticks.map((t) => fmtAxis(t).length))
  const padL = hideAxis ? 8 : Math.max(PAD.l, Math.ceil(maxTickChars * 5.8) + 8)
  const x = (i: number) => padL + (i * (W - padL - PAD.r)) / Math.max(1, days.length - 1)
  const y = (v: number) => PAD.t + (1 - (v - baseMin) / (hi - baseMin || 1)) * (H - PAD.t - PAD.b)
  const pick = (e: PointerEvent) => {
    if (!interactive || !days.length) return
    const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect()
    if (!rect.width) return
    const vx = ((e.clientX - rect.left) / rect.width) * W
    const rel = (vx - padL) / Math.max(1, W - padL - PAD.r)
    const idx = Math.round(Math.max(0, Math.min(1, rel)) * (days.length - 1))
    setSel(idx)
  }
  const activeIdx = sel != null && sel < days.length ? sel : null

  return (
    <div class="chart-wrap">
      <svg
        class="chart"
        viewBox={`0 0 ${W} ${HH}`}
        role="img"
        aria-label={ariaLabel ?? (series.map((s) => s.label).join(', ') || 'Trend chart')}
        onPointerDown={interactive ? pick : undefined}
        onPointerMove={interactive ? (e) => { if (e.pointerType === 'mouse' || e.buttons > 0) pick(e) } : undefined}
        onPointerLeave={interactive ? (e) => { if (e.pointerType === 'mouse') setSel(null) } : undefined}
      >
        <defs>
          {series.map((s, i) => (
            <linearGradient id={`${uid}-fill${i}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color={s.color} stop-opacity="0.25" />
              <stop offset="1" stop-color={s.color} stop-opacity="0" />
            </linearGradient>
          ))}
        </defs>
        {ticks.map((t) => (
          <g>
            <line x1={padL} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="var(--line)" />
            {!hideAxis && <text x={padL - 5} y={y(t) + 3} text-anchor="end">{fmtAxis(t)}</text>}
          </g>
        ))}
        {days.length > 0 && [0, Math.floor((days.length - 1) / 2), days.length - 1].map((i) => (
          <text x={x(i)} y={H - 4} text-anchor={i === 0 ? 'start' : i === days.length - 1 ? 'end' : 'middle'}>
            {fromKey(days[i]).toLocaleDateString([], { month: 'short', day: 'numeric' })}
          </text>
        ))}
        {activeIdx != null && (
          <line x1={x(activeIdx)} x2={x(activeIdx)} y1={PAD.t} y2={H - PAD.b} stroke="var(--line-2)" stroke-dasharray="2 3" />
        )}
        {series.map((s, si) => {
          const segs: [number, number][][] = []
          let cur: [number, number][] = []
          s.values.forEach((v, i) => {
            if (v == null) { if (cur.length) segs.push(cur); cur = [] } else cur.push([x(i), y(v)])
          })
          if (cur.length) segs.push(cur)
          const selVal = activeIdx != null ? s.values[activeIdx] : null
          return (
            <g>
              {segs.map((pts) => (
                <>
                  {pts.length > 1 && <path d={`${smoothPath(pts)} L${pts[pts.length - 1][0]},${H - PAD.b} L${pts[0][0]},${H - PAD.b} Z`} fill={`url(#${uid}-fill${si})`} />}
                  <path class="line" d={smoothPath(pts)} stroke={s.color} style={`animation-delay:${si * 0.15}s`} />
                  {pts.length === 1 && <circle cx={pts[0][0]} cy={pts[0][1]} r="3" fill={s.color} />}
                </>
              ))}
              {activeIdx != null && selVal != null && (
                <circle cx={x(activeIdx)} cy={y(selVal)} r="4.2" fill={s.color} stroke="var(--bg)" stroke-width="1.5" />
              )}
            </g>
          )
        })}
        {marks.map((m, mi) => days.map((d, di) => m.days.has(d) && <circle cx={x(di)} cy={H + 6 + mi * 11} r="3.2" fill={m.color} />))}
      </svg>
      {interactive && days.length > 0 && (
        <div class="chart-readout" aria-live="polite">
          {activeIdx != null ? (
            <>
              <b>{fmtShort(days[activeIdx])}</b>
              {series.map((s, si) => {
                const v = (rawValues?.[si]?.[activeIdx] ?? s.values[activeIdx])
                return (
                  <span>
                    <i class="dot" style={`background:${s.color}`} />
                    {s.label}: {v != null ? (formatValue ? formatValue(v, si) : fmtNum(v)) : '–'}
                  </span>
                )
              })}
            </>
          ) : (
            <span class="faint">Tap or drag chart to inspect a day</span>
          )}
        </div>
      )}
    </div>
  )
}

export function BarChart({
  days,
  values,
  color = 'var(--gold)',
  target,
  interactive = true,
  unit,
  targetLabel,
  formatValue,
  ariaLabel,
}: {
  days: string[]
  values: (number | null)[]
  color?: string
  target?: number | null
  interactive?: boolean
  unit?: string
  targetLabel?: string
  formatValue?: (v: number) => string
  ariaLabel?: string
}) {
  const [sel, setSel] = useState<number | null>(null)
  const hi = Math.max(1, target ?? 0, ...values.map((v) => v ?? 0))
  const hiTxt = fmtAxis(hi)
  const padL = Math.max(PAD.l, Math.ceil(hiTxt.length * 5.8) + 8)
  const padR = target != null && targetLabel ? Math.max(PAD.r, Math.ceil(targetLabel.length * 6.2) + 10) : PAD.r
  const n = days.length
  const bw = (W - padL - padR) / Math.max(1, n)
  const y = (v: number) => PAD.t + (1 - v / hi) * (H - PAD.t - PAD.b)
  const pick = (e: PointerEvent) => {
    if (!interactive || !n) return
    const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect()
    if (!rect.width) return
    const vx = ((e.clientX - rect.left) / rect.width) * W
    const rel = (vx - padL) / Math.max(1, W - padL - padR)
    const idx = Math.floor(Math.max(0, Math.min(0.9999, rel)) * n)
    setSel(idx)
  }
  const activeIdx = sel != null && sel < n ? sel : null
  const selVal = activeIdx != null ? values[activeIdx] : null
  const fmt = (v: number) => (formatValue ? formatValue(v) : `${fmtNum(v)}${unit ? ` ${unit}` : ''}`)

  return (
    <div class="chart-wrap">
      <svg
        class="chart"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={ariaLabel ?? 'Daily bar chart'}
        onPointerDown={interactive ? pick : undefined}
        onPointerMove={interactive ? (e) => { if (e.pointerType === 'mouse' || e.buttons > 0) pick(e) } : undefined}
        onPointerLeave={interactive ? (e) => { if (e.pointerType === 'mouse') setSel(null) } : undefined}
      >
        <line x1={padL} x2={W - padR} y1={H - PAD.b} y2={H - PAD.b} stroke="var(--line)" />
        <text x={padL - 5} y={y(hi) + 3} text-anchor="end">{hiTxt}</text>
        {target != null && (
          <>
            <line x1={padL} x2={W - padR} y1={y(target)} y2={y(target)} stroke="var(--gold-text, var(--gold))" stroke-dasharray="3 4" opacity="0.7" />
            {targetLabel && (
              <text x={W - padR + 4} y={Math.max(PAD.t + 6, y(target) + 3)} text-anchor="start" fill="var(--gold-text, var(--gold))">
                {targetLabel}
              </text>
            )}
          </>
        )}
        {values.map((v, i) => v ? (
          <rect
            class="bar"
            x={padL + i * bw + bw * 0.18}
            y={y(v)}
            width={bw * 0.64}
            height={H - PAD.b - y(v)}
            rx={Math.min(4, bw * 0.3)}
            fill={color}
            opacity={activeIdx != null && activeIdx !== i ? 0.45 : 1}
            style={`animation-delay:${i * 0.02}s`}
          />
        ) : null)}
        {n > 0 && [0, n - 1].map((i) => (
          <text x={padL + i * bw + (i === 0 ? 0 : bw)} y={H - 4} text-anchor={i === 0 ? 'start' : 'end'}>
            {fromKey(days[i]).toLocaleDateString([], { month: 'short', day: 'numeric' })}
          </text>
        ))}
      </svg>
      {interactive && n > 0 && (
        <div class="chart-readout" aria-live="polite">
          {activeIdx != null ? (
            <>
              <b>{fmtShort(days[activeIdx])}</b>
              <span>{selVal != null ? fmt(selVal) : 'No entry'}</span>
            </>
          ) : (
            <span class="faint">Tap or drag chart to inspect a day</span>
          )}
        </div>
      )}
    </div>
  )
}

/** One square per day, brighter = more. */
export function Heat({ values, color = 'var(--gold)' }: { values: (number | null)[]; color?: string }) {
  const hi = Math.max(1, ...values.map((v) => v ?? 0))
  return (
    <div class="heat">
      {values.map((v, i) => (
        <i style={`${v ? `background:${color};opacity:${0.25 + 0.75 * (v / hi)};` : ''}animation-delay:${i * 0.01}s`} title={v ? String(v) : ''} />
      ))}
    </div>
  )
}
