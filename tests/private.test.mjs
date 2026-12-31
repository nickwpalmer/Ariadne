import test from 'node:test'
import assert from 'node:assert/strict'
import { database, importEmpty, migrate, request, tables } from '../server/data.mjs'
import { relevant, ask } from '../server/ask.mjs'
import { loadTs } from './helpers/load-ts.mjs'

test('private database preserves all demo collections, applies updates and protects config', async () => {
  const db = await database('memory://')
  try {
    const data = (await loadTs('server/seed.ts')).seed(tables)
    await importEmpty(db, data)
    await assert.rejects(importEmpty(db, data), /not empty/)
    for (const table of tables)
      assert.equal((await request(db, { action: 'rows', table })).rows.length, data[table].length)
    const post = (action, body) => request(db, { action, table: 'tasks', ...body })
    const row = { id: 'new', title: 'Prototype workshop', status: 'open' }
    await post('insert', { row })
    await post('insert', { row })
    await post('update', { id: 'new', patch: { id: 'other', resume: 'Check print bed' } })
    const boot = await post('bootstrap')
    assert.equal(boot.tasks.filter((t) => t.id === 'new').length, 1)
    assert.equal(boot.tasks.find((t) => t.id === 'new').resume, 'Check print bed')
    await post('delete', { id: 'new' })
    assert.ok(!(await post('bootstrap')).tasks.some((t) => t.id === 'new'))
    await assert.rejects(post('delete', { id: 'demo', table: 'config' }))
    await assert.rejects(post('rows', { table: 'arbitrary' }))
    await assert.rejects(post('update', { id: 'missing', patch: {} }))
  } finally {
    await db.close()
  }
})
test('snapshot checks reject duplicate IDs, broken relationships and unknown collections', () => {
  const snapshot = {
    schema: 'ariadne-db-snapshot-v1',
    tabs: { Config: [{ id: 'one' }], Goals: [{ id: 'g' }], Tasks: [{ id: 'a', goal_id: 'g' }] },
    total_rows: 3,
    tab_count: 3,
  }
  assert.equal(migrate(snapshot).tasks[0].id, 'a')
  assert.throws(
    () => migrate({ ...snapshot, tabs: { ...snapshot.tabs, Tasks: [{ id: 'a' }, { id: 'a' }] } }),
    /duplicate/,
  )
  assert.throws(() => migrate({ ...snapshot, tabs: { ...snapshot.tabs, Goals: [] }, total_rows: 2 }), /goal/)
  assert.throws(() => migrate({ ...snapshot, tabs: { ...snapshot.tabs, Unmapped: [] }, tab_count: 4 }), /Unmapped/)
})
test('guidance respects explicit times, future starts, finished tasks and first rule', async () => {
  const { ordered, ruleFor } = await loadTs('src/lib/guidance.ts')
  const base = { id: 'a', estimate_min: 10, status: 'open' }
  assert.deepEqual(
    ordered(
      [
        base,
        { ...base, id: 'b', scheduled_for: '2032-01-01' },
        { ...base, status: 'done' },
        { ...base, estimate_min: 0 },
      ],
      [],
      '2031-01-01',
      10,
    ),
    [base],
  )
  assert.equal(ruleFor('Print part', [{ match: 'print' }, { match: 'part' }]).match, 'print')
})
test('provider sees only matching allowlisted fields and no private journal, keys or file URLs', async () => {
  const data = {
    records: [{ name: 'Workshop', link: 'sensitive', notes: 'sensitive' }],
    journal: [{ title: 'Workshop sensitive' }],
  }
  assert.deepEqual(relevant('Workshop', data), [{ kind: 'records', name: 'Workshop' }])
  const db = { query: async (_, args) => ({ rows: (data[args[0]] || []).map((data) => ({ data })) }) }
  assert.equal((await ask('Workshop', db, {})).offline, true)
  const res = await ask('Workshop', db, { GEMINI_API_KEY: 'test-key' }, async (url, opts) => {
    assert.ok(!url.includes('test-key') && !opts.body.includes('sensitive'))
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'Example [1]' }] } }] }) }
  })
  assert.equal(res.text, 'Example [1]')
})

test('Ring migration keeps older versions out of active statistics without losing source rows', () => {
  const old = { id: 'r1', day: '2026-01-02', fetched_at: '2026-01-03T01:00:00Z', vals: { hours: 5 } }
  const latest = { ...old, fetched_at: '2026-01-03T06:00:00Z', vals: { hours: 6 } }
  const snapshot = {
    schema: 'ariadne-db-snapshot-v1',
    tab_count: 4,
    total_rows: 3,
    tabs: { Config: [{ id: 'cfg' }], Tasks: [], Goals: [], Ring_Days: [latest, old] },
  }
  const out = migrate(snapshot)
  assert.deepEqual(out.ring_days, [latest])
  assert.equal(out.ring_history[0].original_id, old.id)
  assert.deepEqual(out.ring_history[0].vals, old.vals)
  assert.throws(() => migrate({ ...snapshot, tabs: { ...snapshot.tabs, Ring_Days: [old, old] } }), /Ambiguous/)
})

test('check-in edits replace a single day and calendar mutations stay in staging', async () => {
  const db = await database('memory://')
  try {
    const row = { id: 'one', kind: 'morning', day: '2026-01-02', energy: 4 }
    await request(db, { action: 'upsert_checkin', row })
    await request(db, { action: 'upsert_checkin', row: { ...row, id: 'two', energy: 7 } })
    const { rows } = await request(db, { action: 'rows', table: 'checkins' })
    assert.equal(rows.length, 1)
    assert.equal(rows[0].id, 'one')
    assert.equal(rows[0].energy, 7)
    const event = { action: 'create_event', calendar: 'Main', title: 'Workshop' }
    await assert.rejects(request(db, event))
    const saved = await request(db, event, true)
    assert.equal(saved.event.title, 'Workshop')
  } finally {
    await db.close()
  }
})
