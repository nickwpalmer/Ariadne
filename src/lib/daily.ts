/**
 * Daily Log intake vocabulary (pure, no DOM): the lightweight default trackers,
 * 5-step <-> 10-point mapping that keeps historical 1–10 rows in Ariadne DB comparable,
 * tempo labels, and 1-tap context tags stored as a comma list on a `context` text log.
 */
import type { Metric } from './types'

/** Trackers that live in their own rooms or sync automatically, never in the Daily Log intake. */
export const SYNCED_KEYS = new Set(['sleep_score', 'sleep_hours', 'hrv', 'resting_hr', 'steps'])
export const ROOM_KEYS = new Set(['reading', 'books', 'pages_read'])
export const CORE_KEYS = new Set(['mood', 'tempo', 'anxiety', 'energy', 'focus', 'context'])

export const isSyncedMetric = (m: Pick<Metric, 'key'>) => SYNCED_KEYS.has(m.key)
/** Habits move to #/habits, Reading to #/reading, vitals come from the ring. */
export const belongsElsewhere = (m: Pick<Metric, 'key' | 'role'>) => m.role === 'habit' || m.role === 'vice' || ROOM_KEYS.has(m.key) || SYNCED_KEYS.has(m.key)

/** Metric definitions created on first tap (idempotent by key). */
export const TEMPO_DEF = { key: 'tempo', name: 'Tempo', kind: 'scale', role: 'track', higher_is_better: null } as const
export const CONTEXT_DEF = { key: 'context', name: 'Context', kind: 'text', role: 'track', higher_is_better: null } as const

export const TEMPO_LABELS = ['Slow', 'Easy', 'Steady', 'Quick', 'Wired'] as const
export const tempoLabel = (v: number | null | undefined) => (v == null ? null : TEMPO_LABELS[Math.max(0, Math.min(4, Math.round(v) - 1))])

/** 1–10 stored value -> 1–5 step, and back (2,4,6,8,10) so old and new rows average together. */
export const toStep5 = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? null : Math.max(1, Math.min(5, Math.round(v / 2))))
export const fromStep5 = (s: number) => Math.max(1, Math.min(5, Math.round(s))) * 2

export const CONTEXT_TAGS = ['Sunlight', 'Social', 'Deep work', 'Movement', 'Creative spark', 'Late caffeine', 'Late screen', 'Stretched thin'] as const

export function parseTags(text: string | null | undefined): string[] {
  if (!text) return []
  return [...new Set(String(text).split(/[,;|]/).map((s) => s.trim()).filter(Boolean))]
}
export const joinTags = (tags: string[]) => (tags.length ? [...new Set(tags)].join(', ') : null)
export const toggleTag = (tags: string[], tag: string) => (tags.includes(tag) ? tags.filter((t) => t !== tag) : [...tags, tag])
