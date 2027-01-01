import { askAssistant, canAsk, type AskReply } from '../lib/assistant'
import { useState, useRef } from 'preact/hooks'
import { useStore, setState } from '../lib/store'
import { answer } from '../lib/guidance'
import { isStudyQuestion, studyAdvice } from '../lib/study'
import { useRows } from '../lib/rows'
import { useAcademicWork } from './education/work'
import { nextMeeting } from './education/schedule'
import type { Course } from './education/types'
import { Icon } from '../ui/icons'
import { Sheet } from '../ui/kit'

/** Mounted only for study questions, so Home does not load course tables until asked. */
function StudyAnswer({ question }: { question: string }) {
  const tasks = useStore((s) => s.tasks)
  const goals = useStore((s) => s.goals)
  const events = useStore((s) => s.events)
  const courses = useRows<Course>('courses')
  const work = useAcademicWork()
  if (work.loading) return <p>Looking through your records…</p>
  const advice = studyAdvice(question, {
    courseCodes: (courses ?? []).map(c => c.code),
    work: work.items, complete: work.complete, tasks, goals, meeting: nextMeeting(courses ?? [], events),
  })
  return (
    <>
      <span class="eyebrow">{advice.label}</span>
      {advice.lines.map((line) => <p>{line}</p>)}
      <a class="btn primary" href={advice.href}>
        {advice.href.startsWith('#/plan/one') ? 'Focus on this' : advice.href.startsWith('#/school') ? 'Open class' : 'Open Plan'} →
      </a>
    </>
  )
}

/** The assistant's answer, with a link to each record it cited. */
function AssistantReply({ reply }: { reply: AskReply }) {
  const sources = reply.sources ?? []
  return (
    <>
      {(reply.text ?? '').split(/\n+/).filter(Boolean).map((line) => <p>{line}</p>)}
      {reply.notice && <p class="small muted">{reply.notice}</p>}
      {sources.length > 0 && (
        <nav class="ask-sources" aria-label="From your records">
          {sources.map((s, i) =>
            typeof s === 'string' ? (
              <span class="small">[{i + 1}] {s}</span>
            ) : (
              <a class="small" href={s.href}>{s.n ? `[${s.n}] ` : ''}{s.label}</a>
            ),
          )}
        </nav>
      )}
      {reply.provider && <small>{reply.provider === 'Ariadne' ? 'Answered inside Ariadne' : `Answered by ${reply.provider}`}</small>}
    </>
  )
}

export function Start() {
  const [text, setText] = useState('')
  const [mode, setMode] = useState('Capture')
  const [asked, setAsked] = useState('')
  const [reply, setReply] = useState<AskReply | null>(null)
  const [pending, wait] = useState(false)
  const [failed, fail] = useState('')
  const generation = useRef(0)
  async function ask(q: string, beyondLocal = false) {
    const id = ++generation.current
    setAsked(q.trim() || ' ')
    setReply(null)
    fail('')
    wait(false)
    // A study question gets the local answer at once and the assistant's as well, when it arrives.
    // Other questions Ariadne can answer itself stay free unless the assistant is asked for.
    if (!canAsk() || !q.trim() || (!beyondLocal && !isStudyQuestion(q) && answer(q, tasks, goals, events))) return
    wait(true)
    try {
      const res = await askAssistant(q.trim())
      if (id === generation.current) {
        if (res.text) setReply(res)
        else fail(res.message || 'The assistant didn’t answer.')
      }
    } catch {
      if (id === generation.current) fail('The assistant didn’t answer.')
    } finally {
      if (id === generation.current) wait(false)
    }
  }
  const tasks = useStore((s) => s.tasks),
    goals = useStore((s) => s.goals),
    events = useStore((s) => s.events)
  const study = !!asked && isStudyQuestion(asked)
  const result = !asked || study ? null : answer(asked, tasks, goals, events)
  function run(q: string) {
    if (mode === 'Ask') {
      void ask(q)
      return
    }
    setState(mode === 'Search' ? { searchOpen: true, seed: q } : { capture: true, seed: q })
    setText('')
  }
  return (
    <section class="home-v52-deck start-dock">
      <form
        class="entry-field"
        onSubmit={(e) => {
          e.preventDefault()
          run(text)
        }}
      >
        <Icon name={mode === 'Capture' ? 'plus' : mode === 'Search' ? 'search' : 'chat'} size={21} />
        <input
          aria-label={mode}
          value={text}
          placeholder={
            mode === 'Ask' ? 'What’s due tomorrow?' : mode === 'Search' ? 'Find something…' : 'What’s on your mind?'
          }
          onInput={(e) => setText(e.currentTarget.value)}
        />
        <button aria-label={'Open ' + mode} type="submit">
          <Icon name="arrow" size={22} />
        </button>
      </form>
      <div class="entry-modes">
        {['Capture', 'Ask', 'Search'].map((m) => (
          <button aria-pressed={mode === m} onClick={() => setMode(m)}>
            {m}
          </button>
        ))}
      </div>
      <nav class="entry-nav">
        {[
          ['plan', 'Plan', 'compass'],
          ['atlas', 'Atlas', 'branch'],
          ['journal', 'Journal', 'book'],
        ].map(([key, name, icon]) => (
          <a href={'#/' + key}>
            <Icon name={icon} size={18} />
            {name}
          </a>
        ))}
      </nav>
      <Sheet open={!!asked} onClose={() => setAsked('')} title={asked.trim() || 'Ask Ariadne'}>
        <div class="guide-stack">
          {study ? (
            <>
              <StudyAnswer question={asked} />
              {pending && <p class="small">Asking the assistant…</p>}
              {reply && <AssistantReply reply={reply} />}
              {failed && <p class="small">{failed} This is from your own records.</p>}
            </>
          ) : pending ? (
            <p>Looking through your records…</p>
          ) : reply ? (
            <AssistantReply reply={reply} />
          ) : result ? (
            <>
              <span class="eyebrow">{result.label}</span>
              {result.lines.length ? (
                result.lines.map((line) => <p>{line}</p>)
              ) : (
                <p>No matching items in the current data.</p>
              )}
              <a class="btn primary" href={result.href}>
                {result.href.endsWith('?quiet=1')
                  ? 'Take a moment'
                  : result.href.startsWith('#/plan/one')
                    ? 'Focus on this'
                    : 'Open ' + result.href.slice(2)}{' '}
                →
              </a>
              {failed && <p class="small">{failed}</p>}
              {canAsk() && !result.href.endsWith('?quiet=1') && (
                <button class="btn ghost" onClick={() => ask(asked, true)}>Ask the assistant</button>
              )}
            </>
          ) : (
            <>
              <p>
                {failed ? `${failed} You can still try one of these, or search.` : 'Try a question about your plans.'}
              </p>
              {[
                'Where did I leave off?',
                'Give me one thing',
                'I have 25 minutes before class. What should I start and why?',
                'I need a moment',
                'What’s due today?',
                'What can I do in 15 minutes?',
                'What’s on my calendar tomorrow?',
                'What are my goals?',
              ].map((q) => (
                <button class="btn ghost" onClick={() => ask(q)}>
                  {q}
                </button>
              ))}
              {asked.trim() && (
                <button
                  class="btn primary"
                  onClick={() => {
                    setAsked('')
                    setState({ searchOpen: true, seed: asked })
                  }}
                >
                  Search instead
                </button>
              )}
            </>
          )}
        </div>
      </Sheet>
    </section>
  )
}
