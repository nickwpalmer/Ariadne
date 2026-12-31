import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
export const tabs =
  'Config Areas Metrics Tasks Checkins Goals Journal Notes Records Assets Asset_Logs Books People Inventories Courses Degree_Reqs Scholarships Key_Dates Edu_Schools Edu_Courses Ring_Days Logs Feedback File_Redundancies Habits Habit_Logs'.split(
    ' ',
  )
const key = (name) => (name === 'Inventories' ? 'inventory_items' : name.toLowerCase())
export const tables = tabs.map(key)
export function migrate(snapshot) {
  if (snapshot.schema !== 'ariadne-db-snapshot-v1' || Object.keys(snapshot.tabs).length !== snapshot.tab_count)
    throw Error('Unexpected snapshot')
  const output = {}
  let count = 0
  for (const [name, rows] of Object.entries(snapshot.tabs)) {
    if (!tabs.includes(name) || !Array.isArray(rows)) throw Error('Unmapped tab or bad rows')
    if (name === 'Ring_Days') {
      const latest = new Map(),
        history = []
      for (const r of rows) {
        if (!r.id || !r.day || !Number.isFinite(Date.parse(r.fetched_at))) throw Error('Incomplete Ring version')
        const prev = latest.get(r.id)
        if (prev) {
          const diff = Date.parse(r.fetched_at) - Date.parse(prev.fetched_at)
          if (prev.day !== r.day || !diff) throw Error('Ambiguous Ring version')
          const old = diff > 0 ? prev : r
          history.push({ ...old, original_id: old.id, id: old.id + '@' + old.fetched_at })
          if (diff < 0) continue
        }
        latest.set(r.id, r)
      }
      if (new Set([...latest.values()].map((r) => r.day)).size !== latest.size)
        throw Error('Duplicate day with different Ring IDs')
      output.ring_days = [...latest.values()]
      output.ring_history = history
      count += rows.length
      continue
    }
    const seen = new Set()
    output[key(name)] = rows.map((r, i) => {
      const id = String(r.id ?? '').trim()
      if (!id || seen.has(id)) throw Error('Missing or duplicate ID in ' + name + ' row ' + (i + 2))
      seen.add(id)
      count++
      return { ...r, id }
    })
  }
  if (count !== snapshot.total_rows || output.config?.length !== 1 || !output.tasks || !output.goals)
    throw Error('Check snapshot counts and required tables')
  for (const t of output.tasks) {
    if (t.goal_id && !output.goals.some((g) => g.id === String(t.goal_id))) throw Error('Unresolved task goal')
  }
  return output
}
export async function database(path) {
  if (path) {
    const { PGlite } = await import('@electric-sql/pglite')
    const db = new PGlite(path)
    await db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'))
    return db
  }
  if (!process.env.DATABASE_URL) throw Error('Missing private Postgres connection')
  const sql = (await import('postgres')).default(process.env.DATABASE_URL, {
    ssl: 'verify-full',
    prepare: false,
    max: 4,
  })
  const adapt = (s) => ({ query: async (q, p = []) => ({ rows: await s.unsafe(q, p) }) })
  return { ...adapt(sql), transaction: (f) => sql.begin((s) => f(adapt(s))), close: () => sql.end() }
}
const select = 'select data from ariadne.items where collection=$1 and not archived order by changed_at desc,id'
async function list(db, t) {
  return (await db.query(select, [t])).rows.map((x) => x.data)
}
export async function importEmpty(db, data) {
  return db.transaction(async (tx) => {
    await tx.query('lock table ariadne.items in exclusive mode')
    if ((await tx.query('select 1 from ariadne.items limit 1')).rows.length) throw Error('Destination is not empty')
    for (const [table, rows] of Object.entries(data)) {
      if (!rows.length) continue
      await tx.query(
        "insert into ariadne.items(collection,id,data) select $1,item->>'id',item from jsonb_array_elements($2::jsonb) item",
        [table, JSON.stringify(rows)],
      )
      if ((await list(tx, table)).length !== rows.length) throw Error('Count mismatch: ' + table)
    }
  })
}
export async function request(db, body, stage = false) {
  let { action, table, row, id, patch } = body
  if (action === 'bootstrap') {
    const out = { ok: true, synced_at: new Date().toISOString() }
    for (const t of ['areas', 'metrics', 'tasks', 'logs', 'checkins', 'goals', 'people', 'journal', 'notes'])
      out[t] = await list(db, t)
    out.profile = (await list(db, 'config'))[0]
    if (stage) Object.assign(out, (await list(db, 'context'))[0], { events: await list(db, 'events') })
    return out
  }
  if (action === 'upsert_checkin') table = 'checkins'
  if (table === 'profiles') table = 'config'
  if (table === 'journal_entries') table = 'journal'
  if (stage && ['create_event', 'update_event', 'delete_event'].includes(action)) {
    table = 'events'
    if (action === 'create_event') {
      const { calendar, title, starts_at, ends_at, location, description, all_day } = body
      row = {
        id: randomUUID(),
        calendar_name: calendar,
        title,
        starts_at,
        ends_at,
        location,
        description,
        all_day,
        writable: true,
      }
    }
    action = { create_event: 'insert', update_event: 'update', delete_event: 'delete' }[action]
  } else if (!tables.includes(table)) throw Error('Unsupported operation')
  if (action === 'rows') return { ok: true, rows: await list(db, table) }
  return db.transaction(async (tx) => {
    if (action === 'upsert_checkin') {
      await tx.query('select pg_advisory_xact_lock(50234)')
      if (!row.kind || !row.day) throw Error('Invalid check-in')
      const existing = (await list(tx, table)).find((r) => r.kind === row.kind && r.day === row.day)
      id = existing?.id
      patch = row
      action = existing ? 'update' : 'insert'
    }
    id = String(action === 'insert' ? row.id || randomUUID() : id || '')
    if (!id) throw Error('ID required')
    const now = new Date().toISOString()
    if (action === 'insert') {
      if (table === 'config') throw Error('Protected collection')
      await tx.query(
        'insert into ariadne.items(collection,id,data) values ($1,$2,$3::jsonb) on conflict (collection,id) do update set archived=false where ariadne.items.archived',
        [table, id, JSON.stringify({ ...row, id, updated_at: now })],
      )
    } else if (action === 'update') {
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw Error('Invalid patch')
      const changed = await tx.query(
        'update ariadne.items set data=data||$3::jsonb,changed_at=now(),revision=revision+1 where collection=$1 and id=$2 and not archived returning id',
        [table, id, JSON.stringify({ ...patch, id, updated_at: now })],
      )
      if (!changed.rows.length) throw Error('Unknown item')
    } else if (action === 'delete') {
      if (['config', 'file_redundancies'].includes(table)) throw Error('Protected collection')
      await tx.query(
        'update ariadne.items set archived=true,revision=revision+1,changed_at=now() where collection=$1 and id=$2',
        [table, id],
      )
      return { ok: true }
    } else throw Error('Unsupported operation')
    const saved = (await tx.query('select data from ariadne.items where collection=$1 and id=$2', [table, id])).rows[0]
      .data
    return { ok: true, row: saved, ...(table === 'events' ? { event: saved } : {}) }
  })
}
