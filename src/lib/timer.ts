import { useEffect, useState } from 'preact/hooks'
import { addTimedLog } from './db'
import { getState, toast } from './store'

export type TimerMode = 'pomodoro25' | 'pomodoro50' | 'stopwatch'

export type StudyTimerState = {
  mode: TimerMode
  courseCode: string | null
  courseName: string | null
  targetSec: number | null
  startedAt: number | null // epoch ms when current running stretch began
  accumulatedSec: number
  running: boolean
}

const KEY = 'life_v3_timer'
const EMPTY: StudyTimerState = {
  mode: 'pomodoro25',
  courseCode: null,
  courseName: null,
  targetSec: 25 * 60,
  startedAt: null,
  accumulatedSec: 0,
  running: false,
}

let timerState: StudyTimerState = (() => {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? { ...EMPTY, ...JSON.parse(raw) } : EMPTY
  } catch {
    return EMPTY
  }
})()

const subs = new Set<() => void>()
function setTimer(patch: Partial<StudyTimerState>) {
  timerState = { ...timerState, ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(timerState))
  } catch {
    /* ignore */
  }
  subs.forEach((f) => f())
}

export function elapsedSecNow(t = timerState): number {
  const live = t.running && t.startedAt ? Math.max(0, Math.floor((Date.now() - t.startedAt) / 1000)) : 0
  return t.accumulatedSec + live
}

export function fmtTimerClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

export function startStudyTimer(mode: TimerMode, courseCode: string | null = null, courseName: string | null = null) {
  const targetSec = mode === 'pomodoro25' ? 25 * 60 : mode === 'pomodoro50' ? 50 * 60 : null
  setTimer({
    mode,
    courseCode,
    courseName,
    targetSec,
    accumulatedSec: 0,
    startedAt: Date.now(),
    running: true,
  })
}

export function pauseStudyTimer() {
  if (!timerState.running) return
  setTimer({
    accumulatedSec: elapsedSecNow(timerState),
    startedAt: null,
    running: false,
  })
}

export function resumeStudyTimer() {
  if (timerState.running) return
  setTimer({ startedAt: Date.now(), running: true })
}

export function discardStudyTimer() {
  setTimer(EMPTY)
}

export async function stopAndLogStudyTimer(): Promise<number> {
  const sec = elapsedSecNow(timerState)
  const mins = Math.max(1, Math.round(sec / 60))
  const code = timerState.courseCode
  setTimer(EMPTY)
  const studyMetric = getState().metrics.find((m) => m.key === 'study')
  if (!studyMetric) {
    toast(`${mins}m study session finished`)
    return mins
  }
  await addTimedLog(studyMetric.id, mins, null, code ? `Study · ${code}` : 'Study session', new Date().toISOString())
  toast(`Logged ${mins}m study${code ? ` for ${code}` : ''}`)
  return mins
}

export function useStudyTimer() {
  const [, force] = useState(0)
  useEffect(() => {
    const f = () => force((n) => n + 1)
    subs.add(f)
    const id = timerState.running ? window.setInterval(f, 1000) : undefined
    return () => {
      subs.delete(f)
      if (id) clearInterval(id)
    }
  }, [timerState.running, timerState.startedAt])
  const sec = elapsedSecNow(timerState)
  const active = timerState.running || sec > 0
  const remainingSec = timerState.targetSec != null ? Math.max(0, timerState.targetSec - sec) : null
  return { ...timerState, elapsedSec: sec, remainingSec, active }
}
