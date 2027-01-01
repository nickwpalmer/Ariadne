// Home's next-action line (#21). Every record here is synthetic.
import test from 'node:test'
import assert from 'node:assert/strict'
import { loadTs } from './helpers/load-ts.mjs'

const { nextUp } = await loadTs('src/lib/guidance.ts')
const task = (id, extra = {}) => ({ id, title: id, status: 'open', priority: 0, due_date: null, created_at: '2027-01-01', ...extra })
const pick = (tasks) => nextUp(tasks, [], '2027-03-01')

test('a saved place comes before a deadline', () => {
  const next = pick([task('due', { due_date: '2027-03-01' }), task('paused', { resume: 'page 4' })])
  assert.equal(next.task.id, 'paused')
  assert.equal(next.saved, true)
})

test('otherwise the first step, and nothing more than 30 days late', () => {
  const next = pick([task('stale', { due_date: '2027-01-29', resume: 'old' }), task('late', { due_date: '2027-01-30' })])
  assert.equal(next.task.id, 'late') // 30 days late still counts; 31 does not
  assert.equal(next.saved, false)
})

test('nothing open means no line', () => {
  assert.equal(pick([task('done', { status: 'done' })]), null)
})
