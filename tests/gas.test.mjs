import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import crypto from 'node:crypto'
import { REPO_ROOT } from './helpers/load-ts.mjs'

const GAS_SOURCE = fs.readFileSync(path.join(REPO_ROOT, 'gas', 'Code.js'), 'utf8')

/**
 * Formats a Date in the requested IANA timezone for the subset of SimpleDateFormat
 * tokens used in gas/Code.js (`yyyy-MM-dd`, `HH:mm`, `H`, `yyyy-MM-dd'T'00:00:00'Z'`, `yyyy-MM-dd'_'HHmmss`).
 */
function formatDateStub(date, tz, pattern) {
  const d = date instanceof Date ? date : new Date(date)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz || 'America/Detroit',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(d)
  const get = (t) => parts.find((p) => p.type === t)?.value ?? ''
  const hhRaw = get('hour')
  const hh = hhRaw === '24' ? '00' : hhRaw
  const yyyy = get('year')
  const MM = get('month')
  const dd = get('day')
  const mm = get('minute')
  const ss = get('second')

  if (pattern === 'yyyy-MM-dd') return `${yyyy}-${MM}-${dd}`
  if (pattern === 'HH:mm') return `${hh}:${mm}`
  if (pattern === 'H') return String(Number(hh))
  if (pattern === 'yyyy') return yyyy
  if (pattern === "yyyy-MM-dd'T'00:00:00'Z'") return `${yyyy}-${MM}-${dd}T00:00:00Z`
  if (pattern === "yyyy-MM-dd'_'HHmmss") return `${yyyy}-${MM}-${dd}_${hh}${mm}${ss}`
  return `${yyyy}-${MM}-${dd} ${hh}:${mm}:${ss}`
}

function createFakeSheet(name, rows = []) {
  const data = rows.map((r) => [...r])
  const formats = new Map()
  return {
    getName: () => name,
    getLastRow: () => data.length,
    getLastColumn: () => data.reduce((m, r) => Math.max(m, r.length), 0),
    getMaxRows: () => Math.max(100, data.length + 10),
    getMaxColumns: () => Math.max(30, data.reduce((m, r) => Math.max(m, r.length), 0) + 5),
    insertRowsAfter: () => {},
    insertColumnsAfter: () => {},
    setFrozenRows: () => {},
    getDataRange: () => ({
      getValues: () => data.map((r) => [...r]),
    }),
    getRange: (row, col, numRows = 1, numCols = 1) => {
      const api = {
        getValues: () => {
          const out = []
          for (let r = 0; r < numRows; r++) {
            const line = []
            for (let c = 0; c < numCols; c++) {
              line.push(data[row - 1 + r]?.[col - 1 + c] ?? '')
            }
            out.push(line)
          }
          return out
        },
        setValues: (vals) => {
          for (let r = 0; r < vals.length; r++) {
            while (data.length <= row - 1 + r) data.push([])
            for (let c = 0; c < vals[r].length; c++) {
              data[row - 1 + r][col - 1 + c] = vals[r][c]
            }
          }
          return api
        },
        setValue: (v) => api.setValues([[v]]),
        setFontWeight: () => api,
        setNumberFormat: (fmt) => {
          formats.set(`${row},${col}`, fmt)
          return api
        },
      }
      return api
    },
    deleteRow: (rowIdx1) => {
      data.splice(rowIdx1 - 1, 1)
    },
    _data: data,
    _formats: formats,
  }
}

function createFakeFolder(name) {
  const folders = new Map()
  const files = []
  const trashed = []
  const folder = {
    getName: () => name,
    getId: () => `folder-${name}`,
    getUrl: () => `https://drive.google.com/drive/folders/${encodeURIComponent(name)}`,
    isTrashed: () => false,
    getFoldersByName: (n) => {
      const hit = folders.get(n)
      let done = false
      return {
        hasNext: () => Boolean(hit && !done),
        next: () => {
          done = true
          return hit
        },
      }
    },
    createFolder: (n) => {
      const child = createFakeFolder(n)
      folders.set(n, child)
      return child
    },
    getFilesByName: () => ({ hasNext: () => false, next: () => null }),
    getFiles: () => {
      let i = 0
      return { hasNext: () => i < files.length, next: () => files[i++] }
    },
    createFile: (fname, content, mimeType) => {
      const f = {
        getId: () => `file-${files.length + 1}`,
        getName: () => fname,
        getUrl: () => `https://drive.google.com/file/d/file-${files.length + 1}/view`,
        getContent: () => content,
        getMimeType: () => mimeType,
        setTrashed: (v) => {
          trashed.push({ fname, v })
        },
      }
      files.push(f)
      return f
    },
    _folders: folders,
    _files: files,
    _trashed: trashed,
  }
  return folder
}

function createGasContext(opts = {}) {
  const props = { API_TOKEN: 'secret-test-token-123456', ...(opts.props ?? {}) }
  const sheets = new Map()
  if (opts.sheets) {
    for (const [k, rows] of Object.entries(opts.sheets)) {
      sheets.set(k, createFakeSheet(k, rows))
    }
  }
  const rootFolder = createFakeFolder('MyDrive')
  const ariadneFolder = rootFolder.createFolder('Ariadne')
  const cache = new Map()
  let lockShouldAcquire = opts.lockAcquired !== false
  let lockReleases = 0

  const calendars = opts.calendars ?? [
    {
      getName: () => 'Main',
      getId: () => 'primary',
      isMyPrimaryCalendar: () => true,
      isOwnedByMe: () => true,
      getEvents: () => [],
    },
  ]

  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    RegExp,
    Error,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Set,
    Map,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    encodeURIComponent,
    decodeURIComponent,
    MimeType: { PLAIN_TEXT: 'text/plain', GOOGLE_DOCS: 'application/vnd.google-apps.document' },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate: formatDateStub,
      sleep: () => {},
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (k in props ? props[k] : null),
        setProperty: (k, v) => { props[k] = String(v) },
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => cache.get(k) ?? null,
        put: (k, v) => { cache.set(k, v) },
        remove: (k) => { cache.delete(k) },
      }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (str) => ({
        _text: str,
        setMimeType() { return this },
        getContent() { return str },
      }),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => lockShouldAcquire,
        releaseLock: () => { lockReleases++ },
      }),
    },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getName: () => 'Ariadne DB',
        getSheets: () => Array.from(sheets.values()),
        getSheetByName: (n) => sheets.get(n) ?? null,
        insertSheet: (n) => {
          const sh = createFakeSheet(n)
          sheets.set(n, sh)
          return sh
        },
      }),
    },
    DriveApp: {
      getRootFolder: () => rootFolder,
      getFoldersByName: (n) => {
        const hit = n === 'Ariadne' ? ariadneFolder : null
        let done = false
        return {
          hasNext: () => Boolean(hit && !done),
          next: () => { done = true; return hit },
        }
      },
      getFolderById: () => ariadneFolder,
    },
    CalendarApp: {
      getAllCalendars: () => calendars,
      getDefaultCalendar: () => calendars[0],
    },
    DocumentApp: {},
    Tasks: { Tasklists: { list: () => ({ items: [] }) } },
    UrlFetchApp: { fetch: () => { throw new Error('unexpected network call in unit test') } },
    ScriptApp: { getProjectTriggers: () => [], newTrigger: () => ({}) },
    Maps: {},
  }

  vm.createContext(sandbox)
  vm.runInContext(GAS_SOURCE, sandbox, { filename: 'gas/Code.js' })

  return {
    ctx: sandbox,
    sheets,
    ariadneFolder,
    setLockAcquired: (v) => { lockShouldAcquire = v },
    getLockReleases: () => lockReleases,
    run(expr) {
      return vm.runInContext(expr, sandbox)
    },
  }
}

test('GAS: DEFAULT_SHEET_HEADERS parity matches live Ariadne DB and Tasks extensions', () => {
  const { run } = createGasContext()
  const headers = JSON.parse(run('JSON.stringify(DEFAULT_SHEET_HEADERS)'))
  const tableMap = JSON.parse(run('JSON.stringify(TABLE_SHEETS)'))

  // Every TABLE_SHEETS target must exist in DEFAULT_SHEET_HEADERS
  for (const [table, sheet] of Object.entries(tableMap)) {
    assert.ok(Array.isArray(headers[sheet]), `missing DEFAULT_SHEET_HEADERS entry for ${table} -> ${sheet}`)
  }

  // Reconciled columns
  assert.ok(headers.Tasks.includes('estimate_min'))
  assert.ok(headers.Tasks.includes('external_id'))
  assert.deepEqual(
    ['grp', 'code', 'term', 'grade'].every((c) => headers.Degree_Reqs.includes(c)),
    true,
  )
  assert.deepEqual(
    ['started', 'ended', 'credential', 'honors', 'credits'].every((c) => headers.Edu_Schools.includes(c)),
    true,
  )
  assert.deepEqual(
    ['sponsor', 'amount_note', 'requirements', 'renewable'].every((c) => headers.Scholarships.includes(c)),
    true,
  )
  assert.deepEqual(
    ['course', 'area_key', 'source'].every((c) => headers.Key_Dates.includes(c)),
    true,
  )
  assert.ok(headers.Edu_Courses.includes('note'))
  assert.ok(headers.Books.includes('cover_url') && headers.Books.includes('isbn'))
  assert.ok(headers.Checkins.includes('created_at') && headers.Checkins.includes('updated_at'))
  assert.ok(headers.Goals.includes('suggested') && headers.Goals.includes('created_at'))
  assert.ok(headers.Metrics.includes('icon'))
})

test('GAS: constTimeEq_, isFormulaRisk_, and serializeCell_ (no double-JSON)', () => {
  const { ctx } = createGasContext()

  assert.equal(ctx.constTimeEq_('abc', 'abc'), true)
  assert.equal(ctx.constTimeEq_('abc', 'abd'), false)
  assert.equal(ctx.constTimeEq_('abc', 'abcd'), false)
  assert.equal(ctx.constTimeEq_('', ''), true)
  assert.equal(ctx.constTimeEq_(null, ''), true)

  assert.equal(ctx.isFormulaRisk_('=SUM(A1:A2)'), true)
  assert.equal(ctx.isFormulaRisk_('  +1+1'), true)
  assert.equal(ctx.isFormulaRisk_('-cmd'), true)
  assert.equal(ctx.isFormulaRisk_('@SUM(1,2)'), true)
  assert.equal(ctx.isFormulaRisk_('\t=IMPORTXML()'), true)
  assert.equal(ctx.isFormulaRisk_('|cmd'), true)
  assert.equal(ctx.isFormulaRisk_(' |cmd'), true)
  assert.equal(ctx.isFormulaRisk_("|'/C calc'!A0"), true)
  assert.equal(ctx.isFormulaRisk_('%cmd'), true)
  assert.equal(ctx.isFormulaRisk_(' %20=cmd'), true)
  assert.equal(ctx.isFormulaRisk_('-42'), false)
  assert.equal(ctx.isFormulaRisk_('-3.14'), false)
  assert.equal(ctx.isFormulaRisk_('hello world'), false)

  // serializeCell_ avoids double-stringifying valid JSON strings in JSON_COLS and formats Date without quotes
  const alreadyJson = '{"color":"gold","term":"Fall"}'
  assert.equal(ctx.serializeCell_('meta', alreadyJson), alreadyJson)
  assert.equal(ctx.serializeCell_('tags', '["a","b"]'), '["a","b"]')
  assert.equal(ctx.serializeCell_('meta', { a: 1 }), '{"a":1}')
  assert.equal(ctx.serializeCell_('meta', 'plain text'), '"plain text"')
  assert.equal(ctx.serializeCell_('title', null), '')
  assert.equal(ctx.serializeCell_('occurred_at', new Date('2026-06-15T12:00:00.000Z')), '2026-06-15T12:00:00.000Z')
  assert.equal(ctx.serializeCell_('due_date', new Date('2026-06-15T12:00:00.000Z')), '2026-06-15')
  assert.equal(ctx.serializeCell_('due_time', new Date('2026-06-15T18:00:00.000Z')), '14:00')
})

test('GAS: insertRow_ UUID generation, idempotency, and secret blocking', () => {
  const { ctx, sheets } = createGasContext({
    sheets: {
      Tasks: [['id', 'title', 'status', 'created_at', 'updated_at']],
      Notes: [['id', 'title', 'body', 'created_at', 'updated_at']],
    },
  })

  const r1 = ctx.insertRow_('tasks', { id: '  ', title: 'Blank ID task', status: 'open' })
  assert.equal(r1.ok, true)
  assert.ok(r1.row.id && r1.row.id.trim().length >= 8)

  const r2 = ctx.insertRow_('tasks', { id: 'fixed-id-1', title: 'First', status: 'open' })
  assert.equal(r2.ok, true)
  assert.equal(r2.deduped, undefined)

  // Repeating same id is idempotent
  const r3 = ctx.insertRow_('tasks', { id: 'fixed-id-1', title: 'Duplicate attempt', status: 'open' })
  assert.equal(r3.ok, true)
  assert.equal(r3.deduped, true)
  assert.equal(r3.row.title, 'First')
  assert.equal(sheets.get('Tasks')._data.length, 3) // header + 2 unique rows

  // Unknown table throws
  assert.throws(() => ctx.insertRow_('nope', { title: 'x' }), /Unknown table/)

  // Private key block hard-rejected
  const fakeKey = '-----BEGIN ' + 'RSA PRIVATE KEY-----'
  assert.throws(() => ctx.insertRow_('notes', { title: 'bad', body: fakeKey }), /private key/i)
})

test('GAS: auth rejects query-param tokens unconditionally and protects config/file_redundancies deletes', () => {
  const { ctx } = createGasContext({
    sheets: {
      Config: [['id', 'display_name', 'timezone', 'settings'], ['default', 'Owner', 'America/Detroit', '{}']],
      File_Redundancies: [['id', 'notes'], ['fr-1', 'review copy']],
    },
  })

  const getRes = JSON.parse(ctx.doGet({ parameter: { token: 'secret-test-token-123456' } }).getContent())
  assert.equal(getRes.ok, false)
  assert.equal(getRes.status, 401)

  const postQueryToken = JSON.parse(
    ctx.doPost({ parameter: { token: 'secret-test-token-123456' }, postData: { contents: '{"action":"health"}' } }).getContent(),
  )
  assert.equal(postQueryToken.ok, false)
  assert.equal(postQueryToken.status, 401)

  // Query-param token rejected even when body.token is valid
  const postBothToken = JSON.parse(
    ctx.doPost({
      parameter: { token: 'secret-test-token-123456' },
      postData: { contents: JSON.stringify({ token: 'secret-test-token-123456', action: 'health' }) },
    }).getContent(),
  )
  assert.equal(postBothToken.ok, false)
  assert.equal(postBothToken.status, 401)

  // String "false" must NOT bypass protected delete guard
  const bypass = JSON.parse(
    ctx.doPost({
      postData: {
        contents: JSON.stringify({
          token: 'secret-test-token-123456',
          action: 'delete',
          table: 'config',
          id: 'default',
          force: 'false',
        }),
      },
    }).getContent(),
  )
  assert.equal(bypass.ok, false)
  assert.match(bypass.error, /protected table/i)

  // Direct deleteRow_ enforces strict force === true
  for (const badForce of ['false', 'true', 1, {}, false, undefined]) {
    assert.throws(() => ctx.deleteRow_('file_redundancies', 'fr-1', badForce), /protected table/i)
  }

  // Blank id is safe no-op for non-protected table
  assert.equal(ctx.deleteRow_('tasks', '').ok, true)
  assert.equal(ctx.deleteRow_('tasks', null).ok, true)

  // force: true allows explicit override
  const forced = JSON.parse(
    ctx.doPost({
      postData: {
        contents: JSON.stringify({
          token: 'secret-test-token-123456',
          action: 'delete',
          table: 'file_redundancies',
          id: 'fr-1',
          force: true,
        }),
      },
    }).getContent(),
  )
  assert.equal(forced.ok, true)
})

test('GAS: journal doPost insert returns doc_synced and doc_error contract', () => {
  const { ctx } = createGasContext({
    sheets: {
      Journal: [['id', 'title', 'body', 'author', 'occurred_at', 'created_at', 'updated_at']],
    },
  })

  // Case 1: doc sync succeeds
  ctx.appendJournalEntryToDoc_ = () => ({ ok: true, deduped: false })
  const okRes = JSON.parse(
    ctx.doPost({
      postData: {
        contents: JSON.stringify({
          token: 'secret-test-token-123456',
          action: 'insert',
          table: 'journal_entries',
          row: { id: 'j-1', body: 'Entry 1', author: 'nick', occurred_at: '2026-06-15T16:00:00Z' },
        }),
      },
    }).getContent(),
  )
  assert.equal(okRes.ok, true)
  assert.equal(okRes.doc_synced, true)
  assert.equal(okRes.doc_error, undefined)

  // Case 2: doc sync throws -> row saved, doc_synced: false + doc_error returned
  ctx.appendJournalEntryToDoc_ = () => { throw new Error('Doc permission missing') }
  const errRes = JSON.parse(
    ctx.doPost({
      postData: {
        contents: JSON.stringify({
          token: 'secret-test-token-123456',
          action: 'insert',
          table: 'journal_entries',
          row: { id: 'j-2', body: 'Entry 2', author: 'nick', occurred_at: '2026-06-15T16:05:00Z' },
        }),
      },
    }).getContent(),
  )
  assert.equal(errRes.ok, true)
  assert.equal(errRes.doc_synced, false)
  assert.match(errRes.doc_error, /Doc permission missing/)
})

test('GAS: withScriptLock_ returns BUSY on contention and handles re-entrancy/errors', () => {
  const env = createGasContext()
  env.setLockAcquired(false)
  const busy = env.ctx.withScriptLock_(() => ({ ok: true }))
  assert.deepEqual({ ...busy }, { ok: false, error: 'BUSY: retry shortly' })

  env.setLockAcquired(true)
  const nested = env.ctx.withScriptLock_(() => env.ctx.withScriptLock_(() => 42))
  assert.equal(nested, 42)
  assert.equal(env.getLockReleases(), 1)

  assert.throws(() => env.ctx.withScriptLock_(() => { throw new Error('boom') }), /boom/)
  assert.equal(env.getLockReleases(), 2)
})

test('GAS: findCalendarForRole_, parseAllDayDate_, and formatCalEvent_ Detroit dates', () => {
  const { ctx } = createGasContext({
    calendars: [
      { getName: () => 'Main', getId: () => 'primary', isMyPrimaryCalendar: () => true, isOwnedByMe: () => true },
      { getName: () => 'Classes', getId: () => 'cal-classes', isMyPrimaryCalendar: () => false, isOwnedByMe: () => true },
    ],
  })

  assert.equal(ctx.findCalendarForRole_('Classes').role, 'Classes')
  assert.throws(() => ctx.findCalendarForRole_('NonExistent'), /Writable calendar not found/)

  const parsed = ctx.parseAllDayDate_('2027-01-01')
  assert.equal(formatDateStub(parsed, 'America/Detroit', 'yyyy-MM-dd'), '2027-01-01')

  const ev = {
    getId: () => 'ev-1',
    getStartTime: () => new Date('2027-01-01T05:00:00Z'),
    getEndTime: () => new Date('2027-01-02T05:00:00Z'),
    getAllDayStartDate: () => parsed,
    getAllDayEndDate: () => ctx.parseAllDayDate_('2027-01-02'),
    getTitle: () => 'New Year Day',
    isAllDayEvent: () => true,
    getLocation: () => '',
    getDescription: () => '',
  }
  const formatted = ctx.formatCalEvent_(ev, 'Main', true)
  assert.equal(formatted.starts_at, '2027-01-01T00:00:00Z')
  assert.equal(formatted.ends_at, '2027-01-02T00:00:00Z')
})

test('GAS: backupAriadneDbSnapshot creates non-destructive JSON snapshot in System & Admin / Backups', () => {
  const { ctx, ariadneFolder } = createGasContext({
    sheets: {
      Tasks: [
        ['id', 'title', 'status'],
        ['t-1', 'Test task', 'open'],
      ],
      Areas: [
        ['id', 'key', 'name'],
        ['a-1', 'health', 'Health'],
      ],
    },
  })

  const snap1 = ctx.backupAriadneDbSnapshot()
  const snap2 = ctx.backupAriadneDbSnapshot()
  assert.equal(snap1.ok, true)
  assert.equal(snap1.tab_count, 2)
  assert.equal(snap1.total_rows, 2)
  assert.match(snap1.name, /^ariadne-db-snapshot-\d{4}-\d{2}-\d{2}_\d{6}\.json$/)

  const sysAdmin = ariadneFolder._folders.get('System & Admin')
  const backups = sysAdmin._folders.get('Backups')
  assert.equal(backups._files.length, 2, 'must keep previous snapshots without deleting')
  assert.equal(backups._trashed.length, 0, 'must never trash snapshots')

  const parsed = JSON.parse(backups._files[0].getContent())
  assert.equal(parsed.schema, 'ariadne-db-snapshot-v1')
  assert.equal(parsed.timezone, 'America/Detroit')
  assert.equal(parsed.tabs.Tasks[0].title, 'Test task')
  assert.ok(snap2.ok)
})

test('GAS: updateRow_ preserves Config.settings on null; Drive path/upload/escMd_ harden edge cases', () => {
  const initialSettings = JSON.stringify({ prefs: { theme: 'dark', echo: { nightStart: 22 } } })
  const { ctx, sheets } = createGasContext({
    sheets: {
      Config: [
        ['id', 'display_name', 'timezone', 'settings', 'updated_at'],
        ['default', 'Owner', 'America/Detroit', initialSettings, '2026-06-01T00:00:00.000Z'],
      ],
    },
  })

  // Config.settings: null must preserve existing settings JSON instead of wiping to ""
  const updRes = ctx.updateRow_('profiles', 'default', { settings: null })
  assert.equal(updRes.ok, true)
  const afterNull = sheets.get('Config')._data[1][3]
  assert.equal(afterNull, initialSettings)

  // resolveDrivePath_ rejects backslash traversal
  assert.throws(() => ctx.resolveDrivePath_('Records\\..\\Secret', false), /path separator/i)
  assert.throws(() => ctx.resolveDrivePath_('..\\Secret', false), /path separator/i)

  // uploadDriveFile_ rejects '.', '..', slashes, backslashes
  for (const badName of ['', '.', '..', 'a/b.txt', 'a\\b.txt']) {
    assert.throws(() => ctx.uploadDriveFile_(null, 'Records', badName, 'text/plain', 'SGVsbG8='), /Invalid filename/)
  }

  // escMd_ replaces CR/LF with spaces so table rows / headings cannot be injected
  const escaped = ctx.escMd_('foo\n## Injected\r\n| col | [x]')
  assert.ok(!/[\r\n]/.test(escaped), `unexpected newline in escMd_: ${JSON.stringify(escaped)}`)
  assert.equal(escaped, 'foo ## Injected \\| col \\| \\[x\\]')
})

test('bedside.html: rpcWith URL validation, sleep rounding, and #ckBody null target guard', async () => {
  const html = fs.readFileSync(path.join(REPO_ROOT, 'public', 'bedside.html'), 'utf8')
  const match = html.match(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/i)
  assert.ok(match, 'expected inline script in bedside.html')

  const elements = new Map()
  const makeEl = (id = '') => {
    const listeners = new Map()
    const classes = new Set()
    const el = {
      id,
      textContent: '',
      innerHTML: '',
      value: '',
      style: { display: '' },
      children: [],
      dataset: {},
      className: '',
      clientWidth: 960,
      scrollWidth: 400,
      parentNode: { clientWidth: 960 },
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c),
        toggle: (c, f) => {
          if (f === undefined) {
            if (classes.has(c)) classes.delete(c)
            else classes.add(c)
          } else if (f) classes.add(c)
          else classes.delete(c)
        },
      },
      setAttribute: () => {},
      getAttribute: () => null,
      addEventListener: (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, [])
        listeners.get(ev).push(fn)
      },
      focus: () => {},
      getContext: () =>
        new Proxy(
          {},
          {
            get: (_t, prop) => {
              if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
                return () => ({ addColorStop: () => {} })
              }
              return () => {}
            },
          },
        ),
      _listeners: listeners,
    }
    return el
  }

  const getEl = (id) => {
    if (!elements.has(id)) elements.set(id, makeEl(id))
    return elements.get(id)
  }

  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    URL,
    URLSearchParams,
    Promise,
    Error,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    isFinite,
    isNaN,
    encodeURIComponent,
    decodeURIComponent,
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    getComputedStyle: () => ({ fontSize: '48px' }),
    performance: { now: () => 0 },
    location: { search: '?demo=awake', href: 'https://example.org/bedside.html?demo=awake' },
    navigator: { onLine: true },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: () => Promise.reject(new Error('unexpected fetch')),
    matchMedia: () => ({ matches: true }),
    innerWidth: 960,
    innerHeight: 480,
    devicePixelRatio: 1,
    document: {
      hidden: false,
      body: makeEl('body'),
      documentElement: makeEl('html'),
      getElementById: getEl,
      querySelector: () => makeEl('qs'),
      querySelectorAll: () => [],
      addEventListener: () => {},
      activeElement: null,
    },
    addEventListener: () => {},
  }
  sandbox.window = sandbox
  vm.createContext(sandbox)
  vm.runInContext(match[1], sandbox, { filename: 'public/bedside.html#script-0' })

  // rpcWith rejects credentials-in-URL and malformed https:// URLs
  await assert.rejects(
    () => sandbox.rpcWith('https://user:pass@script.google.com/macros/s/abc/exec', 'tok', 'bedside_view', {}),
    /credentials/i,
  )
  await assert.rejects(
    () => sandbox.rpcWith('https://not a valid url', 'tok', 'bedside_view', {}),
    /valid https/i,
  )
  await assert.rejects(
    () => sandbox.rpcWith('http://script.google.com/macros/s/abc/exec', 'tok', 'bedside_view', {}),
    /https:\/\//i,
  )

  // render() rounds 7.999h to '8h 0m slept' (never '7h 60m slept')
  sandbox.render({
    day: '2026-12-24',
    events: [],
    checkins: { morning: false, night: false },
    readiness: { sleep_hours: 7.999, recovery_index: 80 },
  })
  assert.equal(getEl('ready').textContent, '8h 0m slept · 80% ready')

  // #ckBody click handler safely ignores null target or object without closest()
  const ckClickHandlers = getEl('ckBody')._listeners.get('click') || []
  assert.ok(ckClickHandlers.length > 0)
  for (const fn of ckClickHandlers) {
    assert.doesNotThrow(() => fn({ target: null }))
    assert.doesNotThrow(() => fn({ target: {} }))
  }
})
