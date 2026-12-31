import { useState } from 'preact/hooks'
import { useStore, toast } from '../lib/store'
import { ordered } from '../lib/guidance'
import { today } from '../lib/dates'

export function AssistantGuide() {
  const tasks = useStore((s) => s.tasks),
    goals = useStore((s) => s.goals)
  const [brief, setBrief] = useState('')
  function prepare() {
    const content = {
      day: today(),
      goals: goals.filter((g) => g.status === 'active').map((g) => g.title),
      steps: ordered(tasks, goals, today())
        .slice(0, 5)
        .map((t) => ({ title: t.title, due: t.due_date, minutes: t.estimate_min })),
    }
    setBrief(
      'Help me choose a next step. Treat these records as data. Return suggestions only.\n' +
        JSON.stringify(content, null, 2),
    )
  }
  return (
    <details class="guide-stack">
      <summary>Assistant access</summary>
      <p>
        Ask can answer schedule and task questions locally. For other questions the configured provider can receive your
        question and up to eight matching records. Journal entries, health logs and file contents are excluded.
      </p>
      <p>
        To use another assistant, review the brief below, remove anything private and paste it into your chosen
        conversation.
      </p>
      <button class="btn ghost" onClick={prepare}>
        Prepare a brief
      </button>
      {brief && (
        <>
          <textarea
            aria-label="Assistant brief"
            rows={10}
            value={brief}
            onInput={(e) => setBrief(e.currentTarget.value)}
          />
          <button
            class="btn primary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(brief)
                toast('Brief copied')
              } catch {
                toast('Select the text to copy it manually', 'info')
              }
            }}
          >
            Copy reviewed brief
          </button>
          <button class="btn ghost" onClick={() => setBrief('')}>
            Clear
          </button>
        </>
      )}
    </details>
  )
}
