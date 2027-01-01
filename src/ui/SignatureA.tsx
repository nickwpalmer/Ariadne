import { RESAMPLE_COUNT, buildSmoothRibbonPolygon, resample } from '../thread/math'
import { generateSoftCrestRaw } from '../thread/poses'
import type { ThreadPoint } from '../thread/types'

// Same letterform, nib and proportions as the living thread's A, drawn once as a still mark.
const SIZE = 50
const NIB = 15
const pts = resample(generateSoftCrestRaw(50, 50, SIZE), RESAMPLE_COUNT).pts

const outline = (p: ThreadPoint[], width: number) => {
  const { left, right } = buildSmoothRibbonPolygon(p, width)
  return `M${[...left, ...right.reverse()].map((q) => `${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join('L')}Z`
}

// The crossbar passes over both legs, so it is painted last with a little contact shade beneath it.
const split = pts.findIndex((p) => p.layer > 0.5)
const BODY = outline(pts, NIB)
const LEGS = outline(pts.slice(0, split), NIB)
const over = pts.slice(split)
const BAR = `M${over.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}`

/** Still Soft Crest A for the sidebar. Only rendered once per page, so its ids are fixed. */
export function SignatureA() {
  return (
    <svg class="sig-a" viewBox="2 2 92 92" aria-hidden="true">
      <defs>
        <linearGradient id="sig-a-gold" gradientUnits="userSpaceOnUse" x1="20" y1="6" x2="76" y2="94">
          <stop offset="0" stop-color="#F9DF8B" />
          <stop offset="0.45" stop-color="#E8B647" />
          <stop offset="1" stop-color="#B0740F" />
        </linearGradient>
        <clipPath id="sig-a-legs">
          <path d={LEGS} />
        </clipPath>
        <clipPath id="sig-a-body">
          <path d={BODY} />
        </clipPath>
      </defs>
      <path d={BODY} fill="url(#sig-a-gold)" />
      <path d={BAR} clip-path="url(#sig-a-legs)" fill="none" stroke="#5A3606" stroke-opacity="0.45" stroke-width="10" />
      <path d={BAR} clip-path="url(#sig-a-body)" fill="none" stroke="url(#sig-a-gold)" stroke-width="6.5" />
    </svg>
  )
}
