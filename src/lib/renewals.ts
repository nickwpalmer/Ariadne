import { addDays, daysUntil, fmtShort, fromKey, detroitYear } from './dates'
import type { Task } from './types'

export type UpcomingPolicy = {
  issuer?: string | null
  details?: string | null
  effective_on: string
  expires_on?: string | null
  link?: string | null
  copy_link?: string | null
  notes?: string | null
}

export type RenewalRecord = {
  id: string
  name: string
  category?: string
  issuer?: string | null
  details?: string | null
  link?: string | null
  copy_link?: string | null
  notes?: string | null
  expires_on: string | null
  renews?: boolean
  auto_renew?: boolean
  upcoming_policy?: UpcomingPolicy | null
  asset_id?: string | null
}

export const RENEWAL_SOON_DAYS = 30
export type RenewalState = 'none' | 'ok' | 'auto_soon' | 'soon' | 'auto_recent' | 'expired'

export function normalizeUpcomingPolicy(raw: unknown): UpcomingPolicy | null {
  if (!raw) return null
  let obj: unknown = raw
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return null
    try {
      obj = JSON.parse(trimmed)
    } catch {
      return null
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null
  const r = obj as Record<string, unknown>
  const eff = typeof r.effective_on === 'string' ? r.effective_on.trim().slice(0, 10) : ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eff)) return null
  const cleanStr = (v: unknown): string | null => {
    if (typeof v !== 'string') return null
    const t = v.trim()
    return t || null
  }
  const expRaw = cleanStr(r.expires_on)
  const exp = expRaw && /^\d{4}-\d{2}-\d{2}/.test(expRaw) ? expRaw.slice(0, 10) : null
  return {
    effective_on: eff,
    expires_on: exp,
    issuer: cleanStr(r.issuer),
    details: cleanStr(r.details),
    link: cleanStr(r.link),
    copy_link: cleanStr(r.copy_link),
    notes: cleanStr(r.notes),
  }
}

export function isUpcomingEffective(rec: Pick<RenewalRecord, 'upcoming_policy'>, todayKey: string): boolean {
  const up = normalizeUpcomingPolicy(rec.upcoming_policy)
  if (!up) return false
  return up.effective_on <= todayKey
}

/** Patch object that promotes an effective upcoming policy onto the current record and clears upcoming_policy. */
export function promoteUpcomingPolicy(rec: RenewalRecord): Partial<RenewalRecord> | null {
  const up = normalizeUpcomingPolicy(rec.upcoming_policy)
  if (!up) return null
  return {
    issuer: up.issuer ?? rec.issuer ?? null,
    details: up.details ?? rec.details ?? null,
    expires_on: up.expires_on ?? rec.expires_on ?? null,
    link: up.link ?? rec.link ?? null,
    copy_link: up.copy_link ?? rec.copy_link ?? null,
    notes: up.notes ?? rec.notes ?? null,
    upcoming_policy: null,
  }
}

export function renewalState(rec: Pick<RenewalRecord, 'expires_on' | 'auto_renew'>, todayKey?: string): RenewalState {
  if (!rec.expires_on) return 'none'
  const n = todayKey
    ? Math.round((fromKey(rec.expires_on).getTime() - fromKey(todayKey).getTime()) / 864e5)
    : daysUntil(rec.expires_on)
  if (rec.auto_renew) {
    if (n < -RENEWAL_SOON_DAYS) return 'expired'
    if (n < 0) return 'auto_recent'
    if (n <= RENEWAL_SOON_DAYS) return 'auto_soon'
    return 'ok'
  }
  if (n < 0) return 'expired'
  if (n <= RENEWAL_SOON_DAYS) return 'soon'
  return 'ok'
}

export function renewalText(
  rec: Pick<RenewalRecord, 'expires_on' | 'renews' | 'auto_renew'>,
  todayKey?: string,
): string {
  if (!rec.expires_on) return ''
  const n = todayKey
    ? Math.round((fromKey(rec.expires_on).getTime() - fromKey(todayKey).getTime()) / 864e5)
    : daysUntil(rec.expires_on)
  const d = fmtShort(rec.expires_on)
  const refYear = todayKey ? fromKey(todayKey).getFullYear() : detroitYear()
  const yr = fromKey(rec.expires_on).getFullYear() !== refYear ? `, ${fromKey(rec.expires_on).getFullYear()}` : ''
  if (rec.auto_renew) {
    if (n < -RENEWAL_SOON_DAYS) return `Renewal check overdue · ${d}${yr}`
    if (n < 0) return `Auto-renewed · verify docs`
    if (n === 0) return `Auto-renews today · ${d}`
    if (n === 1) return `Auto-renews tomorrow · ${d}`
    if (n <= RENEWAL_SOON_DAYS) return `Auto-renews in ${n}d · ${d}`
    return `Auto-renews ${d}${yr}`
  }
  if (n < 0) return `${rec.renews ? 'Renewal overdue' : 'Expired'} · ${d}${yr}`
  if (n === 0) return 'Expires today'
  if (n === 1) return 'Expires tomorrow'
  if (n <= RENEWAL_SOON_DAYS) return `Expires in ${n}d · ${d}`
  return `${rec.renews ? 'Renews' : 'Good until'} ${d}${yr}`
}

export function needsRenewalAttention(rec: Pick<RenewalRecord, 'expires_on' | 'auto_renew'>, todayKey?: string): boolean {
  const st = renewalState(rec, todayKey)
  return st === 'expired' || st === 'soon'
}

export const renewalCycleKey = (recordId: string, expiresOn: string) => `renewal:${recordId}:${expiresOn}`
export const renewalFollowupKey = (recordId: string, expiresOn: string) => `renewal-followup:${recordId}:${expiresOn}`

export function parseRenewalExternalId(externalId: string | null | undefined): { recordId: string; expiresOn: string } | null {
  if (!externalId || !externalId.startsWith('renewal:')) return null
  const parts = externalId.split(':')
  if (parts.length !== 3) return null
  const [, recordId, expiresOn] = parts
  if (!recordId || !/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) return null
  return { recordId, expiresOn }
}

function addDaysKey(dateKeyStr: string, delta: number): string {
  const d = addDays(fromKey(dateKeyStr), delta)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export type PlannedRenewalTask = {
  title: string
  due_date: string
  tags: string[]
  external_id: string
  notes: string
  priority: number
  status: 'open'
}

/**
 * Pure planner: returns renewal check tasks to create for records expiring within 30 days
 * (without an upcoming_policy already entered) when no task with matching external_id exists.
 */
export function planMissingRenewalTasks(
  records: RenewalRecord[],
  tasks: Pick<Task, 'external_id' | 'status'>[],
  todayKey: string,
  assetTagById?: Map<string, string>,
): PlannedRenewalTask[] {
  const existingKeys = new Set(tasks.map((t) => t.external_id).filter((x): x is string => !!x))
  const out: PlannedRenewalTask[] = []

  for (const rec of records) {
    if (!rec.expires_on || !/^\d{4}-\d{2}-\d{2}$/.test(rec.expires_on)) continue
    if (!rec.renews && !rec.auto_renew) continue
    if (normalizeUpcomingPolicy(rec.upcoming_policy)) continue
    const n = Math.round((fromKey(rec.expires_on).getTime() - fromKey(todayKey).getTime()) / 864e5)
    if (n > RENEWAL_SOON_DAYS || n < -RENEWAL_SOON_DAYS) continue

    const key = renewalCycleKey(rec.id, rec.expires_on)
    if (existingKeys.has(key)) continue
    existingKeys.add(key)

    const targetDue = addDaysKey(rec.expires_on, -7)
    const due = targetDue < todayKey ? (rec.expires_on >= todayKey ? todayKey : rec.expires_on) : targetDue
    const assetTag = rec.asset_id ? assetTagById?.get(rec.asset_id) : undefined
    const tags = ['renewal', ...(assetTag ? [assetTag] : [])]

    out.push({
      title: rec.auto_renew ? `Confirm auto-renewal: ${rec.name}` : `Check renewal: ${rec.name}`,
      due_date: due,
      tags,
      external_id: key,
      notes: rec.auto_renew
        ? `Verify auto-renewal details for ${rec.name} (${rec.expires_on}) and enter the upcoming policy or updated renewal date in Records.`
        : `Review renewal options for ${rec.name} before ${rec.expires_on} and update the record.`,
      priority: rec.auto_renew ? 1 : 2,
      status: 'open',
    })
  }
  return out
}

/**
 * Pure planner: when a renewal check task is marked done, verify whether the record's
 * expires_on was pushed past the cycle date OR an upcoming_policy was entered.
 * If not, return a follow-up task closer to or shortly after the renewal date.
 */
export function planRenewalCompletionFollowup(
  completedTask: Pick<Task, 'external_id' | 'tags'>,
  records: RenewalRecord[],
  tasks: Pick<Task, 'external_id' | 'status'>[],
  todayKey: string,
): PlannedRenewalTask | null {
  const parsed = parseRenewalExternalId(completedTask.external_id)
  if (!parsed) return null

  const rec = records.find((r) => r.id === parsed.recordId)
  if (!rec) return null

  // If user already entered upcoming policy details or pushed expiry past this cycle, finish cleanly.
  if (normalizeUpcomingPolicy(rec.upcoming_policy)) return null
  if (rec.expires_on && rec.expires_on > parsed.expiresOn) return null

  const followKey = renewalFollowupKey(rec.id, parsed.expiresOn)
  if (tasks.some((t) => t.external_id === followKey)) return null

  // Schedule closer to renewal (2 days after expiry if already within 2 days, else 1 day before expiry).
  const oneBefore = addDaysKey(parsed.expiresOn, -1)
  const twoAfter = addDaysKey(parsed.expiresOn, 2)
  const nextDue = todayKey < oneBefore ? oneBefore : todayKey <= twoAfter ? twoAfter : addDaysKey(todayKey, 3)

  return {
    title: `Update ${rec.name} policy details`,
    due_date: nextDue,
    tags: Array.from(new Set([...(completedTask.tags ?? []), 'renewal'])),
    external_id: followKey,
    notes: `No new policy dates or upcoming policy were saved for ${rec.name} yet. Update its renewal date or upload the new policy copy in Records.`,
    priority: 1,
    status: 'open',
  }
}
