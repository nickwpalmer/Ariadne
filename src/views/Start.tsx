import { PRIVATE, gasCall } from '../lib/gas'
import { useState, useRef } from 'preact/hooks'
import { useStore, setState } from '../lib/store'
import { answer } from '../lib/guidance'
import { Icon } from '../ui/icons'
import { Sheet } from '../ui/kit'

export function Start() {
  const [text, setText] = useState('')
  const [mode, setMode] = useState('Capture')
  const [asked, setAsked] = useState('')
  const [reply, setReply] = useState<{ text: string; provider: string; sources: string[] } | null>(null)
  const [pending, wait] = useState(false)
  const [failed, fail] = useState(false)
  const generation = useRef(0)
  async function ask(q: string) {
    const id = ++generation.current
    setAsked(q.trim() || ' ')
    setReply(null)
    fail(false)
    wait(false)
    if (!PRIVATE || !q.trim() || answer(q, tasks, goals, events)) return
    wait(true)
    try {
      const res = await gasCall<{ text: string; provider: string; sources: string[] }>('ask', { question: q })
      if (id === generation.current) {
        if (res.text) setReply(res)
        else fail(true)
      }
    } catch {
      if (id === generation.current) fail(true)
    } finally {
      if (id === generation.current) wait(false)
    }
  }
  const tasks = useStore((s) => s.tasks),
    goals = useStore((s) => s.goals),
    events = useStore((s) => s.events)
  const result = asked ? answer(asked, tasks, goals, events) : null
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
          {pending ? (
            <p>Looking through your records…</p>
          ) : reply ? (
            <>
              <p>{reply.text}</p>
              <small>
                {reply.provider} · {reply.sources.map((s, i) => '[' + (i + 1) + '] ' + s).join(' · ')}
              </small>
            </>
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
            </>
          ) : (
            <>
              <p>
                {failed
                  ? 'No assistant answer available. Try a local question or search.'
                  : 'Try a question about your plans.'}
              </p>
              {[
                'Where did I leave off?',
                'Give me one thing',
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
