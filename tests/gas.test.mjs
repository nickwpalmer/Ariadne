import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import crypto from 'node:crypto'
import { REPO_ROOT, loadTs } from './helpers/load-ts.mjs'

// Apps Script runs every file in gas/ in one scope.
const GAS_SOURCE = ['Code.js', 'AI.js'].map((f) => fs.readFileSync(path.join(REPO_ROOT, 'gas', f), 'utf8')).join('\n')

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
  const driveCalls = []
  const driveItems = opts.driveItems ?? []
  const folderRegistry = opts.folderRegistry ?? new Map()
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

  function evalDriveList(req = {}) {
    driveCalls.push(req)
    const q = String(req.q || '')
    const parentMatches = [...q.matchAll(/'((?:\\'|[^'])+)'\s+in\s+parents/g)].map((m) => m[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\'))
    const excludeFolder = /mimeType\s*!=\s*'application\/vnd\.google-apps\.folder'/.test(q)
    const requireNotTrashed = /trashed\s*=\s*false/.test(q)

    const matched = driveItems.filter((item) => {
      if (requireNotTrashed && item.trashed) return false
      if (excludeFolder && item.mimeType === 'application/vnd.google-apps.folder') return false
      if (parentMatches.length > 0) {
        const parents = Array.isArray(item.parents) ? item.parents : []
        if (!parents.some((p) => parentMatches.includes(p))) return false
      }
      return true
    })

    const pageSize = req.pageSize || 100
    const start = req.pageToken ? Number(req.pageToken) : 0
    const slice = matched.slice(start, start + pageSize)
    const nextIdx = start + pageSize
    return {
      files: slice.map((it) => ({ ...it })),
      ...(nextIdx < matched.length ? { nextPageToken: String(nextIdx) } : {}),
    }
  }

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
      DigestAlgorithm: {SHA_256:"sha256"},
      computeDigest: (alg,key)=>crypto.createHash(alg).update(key).digest(),
      base64Encode: bytes=>bytes.toString("base64"),
      getUuid: () => crypto.randomUUID(),
      formatDate: formatDateStub,
      sleep: () => {},
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (k in props ? props[k] : null),
        setProperty: (k, v) => { props[k] = String(v) },
        deleteProperty: k=>delete props[k],
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => cache.get(k) ?? null,
        getAll: (keys) => {
          const out = {}
          for (const k of keys) {
            if (cache.has(k)) out[k] = cache.get(k)
          }
          return out
        },
        put: (k, v) => { cache.set(k, String(v)) },
        putAll: (map) => {
          for (const [k, v] of Object.entries(map)) cache.set(k, String(v))
        },
        remove: (k) => { cache.delete(k) },
        removeAll: (keys) => {
          for (const k of keys) cache.delete(k)
        },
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
      getFolderById: (id) => folderRegistry.get(id) ?? ariadneFolder,
    },
    Drive: {
      Files: {
        list: evalDriveList,
      },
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
    cache,
    driveCalls,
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

test('GAS: buildDriveTree_ batches Drive v3 calls, rolls up counts, and round-trips compact + chunked CacheService', () => {
  const F = 'application/vnd.google-apps.folder'
  const PDF = 'application/pdf'
  const DOC = 'application/vnd.google-apps.document'
  const rootId = 'folder-Ariadne'
  const driveItems = [
    // Level 0 children under Ariadne
    { id: 'f-root-db', name: 'Ariadne DB', mimeType: 'application/vnd.google-apps.spreadsheet', parents: [rootId], modifiedTime: '2026-12-20T10:00:00Z' },
    { id: 'd-inbox', name: 'Inbox', mimeType: F, parents: [rootId] },
    { id: 'd-records', name: 'Records', mimeType: F, parents: [rootId] },
    { id: 'd-sys', name: 'System & Admin', mimeType: F, parents: [rootId] },
    // Level 1 children
    { id: 'f-in-1', name: 'Older.pdf', mimeType: PDF, parents: ['d-inbox'], size: '1200', modifiedTime: '2026-12-18T10:00:00Z' },
    { id: 'f-in-2', name: 'Newer.pdf', mimeType: PDF, parents: ['d-inbox'], size: '2400', modifiedTime: '2026-12-22T10:00:00Z' },
    { id: 'f-idx', name: 'System Index.md', mimeType: 'text/plain', parents: ['d-sys'], size: '512', modifiedTime: '2026-12-23T08:00:00Z' },
    { id: 'd-edu', name: 'Education', mimeType: F, parents: ['d-records'] },
    // Level 2..4 nested under Records -> Education -> University -> Fall -> Course 101
    { id: 'd-uni', name: 'University', mimeType: F, parents: ['d-edu'] },
    { id: 'd-fall', name: 'Fall', mimeType: F, parents: ['d-uni'] },
    { id: 'd-c101', name: 'Course 101', mimeType: F, parents: ['d-fall'] },
    { id: 'f-syl', name: 'Syllabus.pdf', mimeType: PDF, parents: ['d-c101'], size: '9000', modifiedTime: '2026-12-15T12:00:00Z' },
    { id: 'f-notes', name: 'Notes', mimeType: DOC, parents: ['d-c101'], modifiedTime: '2026-12-16T12:00:00Z' },
    { id: 'f-trashed', name: 'Ignored.pdf', mimeType: PDF, parents: ['d-c101'], trashed: true },
  ]

  const env = createGasContext({ driveItems })
  const built = env.ctx.buildDriveTree_(true)

  assert.equal(built.ok, true)
  assert.equal(built.tree.name, 'Ariadne')
  assert.equal(built.root_files.length, 1)
  assert.equal(built.total_inbox_count, 2)
  assert.equal(built.inbox_files[0].name, 'Newer.pdf')
  assert.equal(built.index.name, 'System Index.md')
  assert.equal(built.tree.total_files, 6) // 1 root + 2 inbox + 1 index + 2 course
  assert.equal(built.tree.total_folders, 7) // Inbox, Records, System & Admin, Education, University, Fall, Course 101

  // All 5 levels fetched via batched Drive.Files.list (pageSize=1000) — never N+1 per folder
  assert.ok(env.driveCalls.length <= 6, `expected batched Drive v3 calls, got ${env.driveCalls.length}`)
  for (const call of env.driveCalls) {
    assert.equal(call.pageSize, 1000)
  }

  // Subsequent non-force call hits CacheService with zero Drive.Files.list calls and rehydrates paths/urls
  const callsBeforeCacheHit = env.driveCalls.length
  const cached = env.ctx.buildDriveTree_(false)
  assert.equal(env.driveCalls.length, callsBeforeCacheHit)
  assert.equal(cached.tree.children[1].children[0].path, 'Ariadne / Records / Education')
  assert.equal(cached.tree.children[1].children[0].depth, 2)
  assert.equal(cached.tree.children[1].total_files, 2)

  // Chunked cache round-trip for payloads exceeding 60 KB + invalidateDriveCaches_ cleanup
  const bigStr = JSON.stringify({ ok: true, blob: 'x'.repeat(130000) })
  assert.equal(env.ctx.writeChunkedCache_('ariadne_drive_tree_v5', bigStr, 600), true)
  const manifest = JSON.parse(env.cache.get('ariadne_drive_tree_v5'))
  assert.equal(manifest.__chunks, 3)
  assert.equal(env.ctx.readChunkedCache_('ariadne_drive_tree_v5'), bigStr)

  env.ctx.invalidateDriveCaches_()
  assert.equal(env.cache.has('ariadne_drive_tree_v5'), false)
  assert.equal(env.cache.has('ariadne_drive_tree_v5_0'), false)
  assert.equal(env.cache.has('ariadne_drive_tree_v5_2'), false)
})

test('GAS: listDriveFolder_ uses 2 batched Drive.Files.list calls without N+1 countDirectFiles_ loops', () => {
  const F = 'application/vnd.google-apps.folder'
  const PDF = 'application/pdf'
  const rootId = 'folder-Ariadne'
  const recFolder = {
    getId: () => 'd-records',
    getName: () => 'Records',
    getUrl: () => 'https://drive.google.com/drive/folders/d-records',
    getParents: () => {
      let done = false
      return { hasNext: () => !done, next: () => { done = true; return { getId: () => rootId, getName: () => 'Ariadne', getParents: () => ({ hasNext: () => false }) } } }
    },
    getFolders: () => { throw new Error('must not walk subfolders with DriveApp') },
    getFiles: () => { throw new Error('must not count files with DriveApp countDirectFiles_') },
  }
  const driveItems = [
    { id: 'd-edu', name: 'Education', mimeType: F, parents: ['d-records'], modifiedTime: '2026-12-20T00:00:00Z' },
    { id: 'd-health', name: 'Health', mimeType: F, parents: ['d-records'], modifiedTime: '2026-12-21T00:00:00Z' },
    { id: 'f-top', name: 'Overview.pdf', mimeType: PDF, parents: ['d-records'], size: '100', modifiedTime: '2026-12-22T00:00:00Z' },
    { id: 'f-e1', name: 'Edu1.pdf', mimeType: PDF, parents: ['d-edu'] },
    { id: 'f-e2', name: 'Edu2.pdf', mimeType: PDF, parents: ['d-edu'] },
    { id: 'd-e-sub', name: 'Nested', mimeType: F, parents: ['d-edu'] },
    { id: 'f-h1', name: 'Med1.pdf', mimeType: PDF, parents: ['d-health'] },
  ]
  const folderRegistry = new Map([['d-records', recFolder]])
  const env = createGasContext({ driveItems, folderRegistry })

  const listing = env.ctx.listDriveFolder_('d-records', null)
  assert.equal(listing.ok, true)
  assert.equal(env.driveCalls.length, 2)
  assert.equal(listing.folder.path, 'Ariadne / Records')
  assert.equal(listing.files.length, 1)
  assert.equal(listing.files[0].name, 'Overview.pdf')
  assert.deepEqual(
    Array.from(listing.folders, (f) => ({ id: f.id, direct_files: f.direct_files })),
    [
      { id: 'd-edu', direct_files: 2 }, // nested folder excluded from direct_files
      { id: 'd-health', direct_files: 1 },
    ],
  )

  // Security boundary: folder outside Ariadne is still rejected
  const outsideFolder = {
    getId: () => 'd-outside',
    getName: () => 'Other',
    getUrl: () => 'https://drive.google.com/drive/folders/d-outside',
    getParents: () => ({ hasNext: () => false }),
  }
  folderRegistry.set('d-outside', outsideFolder)
  assert.throws(() => env.ctx.listDriveFolder_('d-outside', null), /outside the Ariadne archive/i)
})

test('gas: Habits and Habit_Logs tables are registered in TABLE_SHEETS and DEFAULT_SHEET_HEADERS', () => {
  assert.match(GAS_SOURCE, /habits:\s*'Habits'/)
  assert.match(GAS_SOURCE, /habit_logs:\s*'Habit_Logs'/)
  assert.match(GAS_SOURCE, /Habits:\s*\['id',\s*'name',\s*'mode'/)
  assert.match(GAS_SOURCE, /Habit_Logs:\s*\['id',\s*'habit_id',\s*'day',\s*'status'/)
  assert.match(GAS_SOURCE, /'days_of_week',\s*'milestones'/)
})


test('Echo link expires, works once, scopes access and revokes',()=>{
 const {ctx}=createGasContext()
 const code='a'.repeat(64),device='b'.repeat(64),owner='secret-test-token-123456'
 function post(action,token,extra={}){
  return JSON.parse(ctx.doPost({postData:{contents:JSON.stringify({action,token,...extra})}}).getContent())
 }
 assert.equal(post('echo_pair',owner,{code}).ok,true)
 const props=ctx.PropertiesService.getScriptProperties()
 props.setProperty('ECHO_PAIR', JSON.stringify({until:0,hash:ctx.echoDigest_(code)}))
 assert.equal(post('echo_claim','',{code,device}).ok,false)
 assert.equal(post('echo_pair',owner,{code}).ok,true)
 assert.equal(post('echo_claim','',{code,device}).ok,true)
 assert.equal(post('echo_claim','',{code,device}).ok,false)
 ctx.buildBedsideView_=()=>({events:[{title:'Private',location:'Private',start:'2099-01-01',end:'2099-01-02'}],prefs:{},tasks:[{title:'Private'}]})
 const result=post('bedside_view',device)
 assert.equal(result.ok,true)
 assert.equal(result.events.length,1)
 assert.ok(!JSON.stringify(result).includes('Private'))
 for(const action of ['bootstrap','rows','insert','update','delete','bedside_checkin','echo_pair','echo_revoke','workspace_context'])assert.equal(post(action,device).ok,false)
 assert.equal(post('echo_revoke',owner).ok,true)
 assert.equal(post('bedside_view',device).ok,false)
})

test('GAS: class link edits and clears persist without dropping other course meta (#17)', async () => {
  const { mergeCourseMeta } = await loadTs('src/views/education/courseSchedule.ts')
  const stored = {
    sessions: [{ day: 'Mon', start: '12:30', end: '14:10' }],
    prepChecklist: [{ id: 'p1', text: 'Read syllabus', done: true }],
    modules: [{ id: 'm1', title: 'Unit 1' }],
    deliverables: [{ id: 'd1', name: 'Midterm', status: 'done' }],
    driveUrl: 'https://drive.google.com/drive/folders/synthetic',
    section: '002', crn: '00000', building: 'Main Hall', campusNote: 'Arrive early',
    someFutureKey: { kept: true },
  }
  const headers = ['id', 'code', 'name', 'term', 'credits', 'instructor', 'meets', 'status', 'grade', 'starts_on', 'ends_on', 'sort', 'meta']
  const row = headers.map((h) => (h === 'id' ? 'c1' : h === 'meta' ? JSON.stringify(stored) : ''))
  const { ctx, sheets } = createGasContext({ sheets: { Courses: [headers, row] } })
  const persisted = () => JSON.parse(sheets.get('Courses')._data[1][headers.indexOf('meta')])
  const save = (edit) => {
    const meta = persisted()
    // The same draft the sheet builds: everything stored, plus what was typed.
    ctx.updateRow_('courses', 'c1', { meta: mergeCourseMeta(meta, { ...meta, ...edit }) })
  }

  for (const syllabus of ['https://example.edu/a.pdf', 'https://example.edu/b.pdf', '']) {
    save({ syllabus_url: syllabus })
    const { syllabus_url, ...rest } = persisted()
    assert.equal(syllabus_url, syllabus || undefined)
    assert.deepEqual(rest, stored)
  }
})

// ---------- AI.js: Ask and Capture. Every record is synthetic and every provider reply is mocked. ----------

const AI_SHEETS = () => ({
  Config: [['id', 'display_name', 'timezone', 'settings'], ['default', 'Robin Example', 'America/Detroit', '{}']],
  Areas: [['id', 'key', 'name', 'archived'], ['a-edu', 'education', 'Education', ''], ['a-home', 'home', 'Home', '']],
  People: [['id', 'name', 'relation'], ['p1', 'Dana Sample', 'friend'], ['p2', 'May Tester', 'friend']],
  Assets: [['id', 'name', 'kind', 'tag'], ['as1', '2018 Sample Hybrid', 'vehicle', 'car'], ['as2', 'Sample Lake Flats', 'home', 'apartment']],
  Courses: [['id', 'code', 'name', 'status'], ['c1', 'PHYS 101', 'Physics', 'current']],
  Tasks: [
    ['id', 'title', 'status', 'due_date', 'notes', 'updated_at'],
    ['t1', 'PHYS 101 ch 3 homework', 'open', '2099-01-04', 'private task note', '2027-01-01T00:00:00Z'],
    ['t2', 'Old thing', 'done', '2020-01-01', '', ''],
  ],
  Records: [['id', 'name', 'category', 'issuer', 'details', 'expires_on'], ['r1', 'Car insurance', 'insurance', 'Sample Mutual', 'Policy QX-99887766', '2099-06-01']],
  Journal: [['id', 'title', 'body', 'occurred_at'], ['j1', '', 'Dinner with Dana about the robotics club', '2027-01-01T12:00:00Z']],
})

function aiContext(reply, opts = {}) {
  const sent = []
  const gas = createGasContext({ sheets: AI_SHEETS(), props: { AI_API_KEY: 'synthetic-ai-key', ...(opts.props ?? {}) } })
  gas.ctx.UrlFetchApp = {
    fetch: (url, o) => {
      sent.push({ url, headers: o.headers, body: JSON.parse(o.payload), raw: o.payload })
      if (opts.throws) throw new Error('timeout')
      const text = typeof reply === 'function' ? reply(JSON.parse(o.payload)) : reply
      return {
        getResponseCode: () => opts.code ?? 200,
        getContentText: () => JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'hidden thinking', thought: true }, { text: typeof text === 'string' ? text : JSON.stringify(text) }] } }],
          usageMetadata: { promptTokenCount: 2000, candidatesTokenCount: 100, thoughtsTokenCount: 100 },
        }),
      }
    },
  }
  const post = (body) => JSON.parse(gas.ctx.doPost({ postData: { contents: JSON.stringify({ token: 'secret-test-token-123456', ...body }) } }).getContent())
  return { ...gas, sent, post }
}
const item = (over) => ({ type: 'task', quote: 'x', title: 'x', details: null, ref: null, area: 'none', course: null, date: null, time: null, end_time: null, minutes: null, priority: 0, done: false, miles: null, cost: null, place: null, ...over })

test('AI: Ask sends masked records, links its citations and drops invented ones', () => {
  const { post, sent } = aiContext((req) => {
    const text = req.contents[0].parts[0].text
    const n = text.match(/\[(\d+)\] \{"kind":"journal"/)[1]
    return `You saw Person1 [${n}] about the club [99].`
  })
  const res = post({ action: 'ask', question: 'What did I write about the robotics club with Dana Sample?' })
  assert.equal(res.text, 'You saw Dana Sample [1] about the club.')
  assert.deepEqual(res.sources.map((s) => [s.n, s.href]), [[1, '#/journal']])
  assert.equal(sent.length, 1)
  assert.equal(sent[0].body.store, false)
  assert.ok(!sent[0].url.includes('synthetic-ai-key') && !sent[0].raw.includes('synthetic-ai-key'))
  assert.doesNotMatch(sent[0].raw, /Dana|private task note|QX-99887766|Sample Mutual|Car insurance|Old thing/)
})

test('AI: questions about documents are answered from Records without a call', () => {
  const { post, sent } = aiContext('unused')
  const res = post({ action: 'ask', question: 'When does my car insurance expire?' })
  assert.match(res.text, /Car insurance expires 2099-06-01/)
  assert.match(res.notice, /aren’t sent/)
  assert.equal(sent.length, 0)
})

test('AI: secrets, a missing key and a missing token never reach the provider', () => {
  const { post, sent } = aiContext('unused')
  for (const action of ['ask', 'ai_capture']) {
    const res = post({ action, question: 'my ssn is 123-45-6789', text: 'card 4111 1111 1111 1111' })
    assert.equal(res.reason, 'secret')
    assert.equal(post({ action, question: 'hi', text: 'hi', token: 'wrong' }).ok, false)
  }
  assert.equal(sent.length, 0)
  const off = aiContext('unused', { props: { AI_API_KEY: '' } })
  assert.equal(off.post({ action: 'ask', question: 'What next?' }).reason, 'setup')
  assert.equal(off.post({ action: 'ai_status' }).configured, false)
  assert.equal(off.sent.length, 0)
})

test('AI: the mask hides identifying details, keeps dates and course codes, and round-trips', () => {
  const { ctx } = createGasContext()
  const m = ctx.aiMasker_(['Dana Sample', 'May Tester'], 'Robin Example', ['Sample Lake Flats'])
  const text = 'Dana and dana sample: robin@example.test, (555) 010-4477, 12 North Elm Street, policy AB-12345, plate ABC123, Sample Lake Flats, https://example.test/x'
  const out = m.mask(text)
  assert.doesNotMatch(out, /Dana|dana|robin|010|Elm|12345|ABC123|Lake|https/)
  assert.equal(m.idNumbers(), 2)
  assert.equal(m.unmask(out).toLowerCase(), text.toLowerCase().replace('dana and', 'dana sample and'))
  const plain = 'PHYS 101 and MATH2010 due May 5, 2027-01-05 10:30, $62 at 114,000 miles, renew license by 2027-03-01, problems 3-12'
  assert.equal(m.mask(plain), plain)
})

test('AI: Capture returns rows in the real columns and never writes', () => {
  const note = 'move phys 101 ch 3 hw to thursday, spent $62 oil change on the car at 114k miles, check renewal in march, slept terrible, dentist jan 12 at 3pm'
  const { post, sent, sheets, run } = aiContext({ items: [
    item({ type: 'change', title: 'hw', ref: 1, date: '2027-01-07' }),
    item({ type: 'log', title: 'Oil change', ref: 1, miles: 114000, cost: 62 }),
    item({ title: 'Check renewal', date: '2027-03-01', course: 'phys101', minutes: 45, priority: 9 }),
    item({ type: 'journal', quote: 'slept terrible', title: 'Slept badly' }),
    item({ type: 'event', title: 'Dentist', date: '2027-01-12', time: '15:00' }),
    item({ type: 'log', title: 'Rotate tires', ref: 9, cost: 80 }),
    item({ type: 'change', title: 'Unknown task', ref: 42, date: '2027-02-31' }),
  ] })
  const before = JSON.stringify([...sheets].map(([k, s]) => [k, s._data]))
  const { items } = post({ action: 'ai_capture', text: note })
  assert.deepEqual(items.map((i) => i.type), ['change', 'log', 'task', 'journal', 'event', 'note', 'task'])
  assert.deepEqual(items[0].data, { id: 't1', title: 'PHYS 101 ch 3 homework', was: '2099-01-04', done: false, patch: { due_date: '2027-01-07' } })
  assert.equal(items[1].data.miles, 114000)
  assert.equal(items[1].data.cost, 62)
  const logCols = JSON.parse(run('JSON.stringify(DEFAULT_SHEET_HEADERS.Asset_Logs)'))
  for (const k of Object.keys(items[1].data).filter((k) => k !== 'asset')) assert.ok(logCols.includes(k), k)
  // The 45 minutes were never in the note, the priority was out of range and the course is a known one.
  assert.deepEqual([items[2].data.estimate_min, items[2].data.priority, items[2].data.tags, items[2].data.area_id], [null, 0, ['PHYS-101'], 'a-edu'])
  assert.equal(items[3].data.body, 'slept terrible')
  assert.ok(items[5].warning && items[6].warning)
  assert.equal(items[6].data.due_date, null, 'an impossible date is dropped')
  assert.equal(JSON.stringify([...sheets].map(([k, s]) => [k, s._data])), before)
  assert.doesNotMatch(sent[0].raw, /Sample Lake Flats|private task note/)
})

test('AI: Capture hides an ID number, puts it back and says so', () => {
  const { post, sent } = aiContext({ items: [item({ title: 'Call about policy Number1', quote: 'call about policy QX-998877' })] })
  const res = post({ action: 'ai_capture', text: 'call about policy QX-998877' })
  assert.doesNotMatch(sent[0].raw, /QX-998877/)
  assert.equal(res.items[0].data.title, 'Call about policy QX-998877')
  assert.match(res.notice, /hidden from the assistant/)
})

test('AI: spending is counted at the real cost and both limits stop calls before they are made', () => {
  const a = aiContext('Fine.')
  a.post({ action: 'ask', question: 'What next?' })
  const s = a.post({ action: 'ai_status' })
  assert.ok(Math.abs(s.month_usd - (2000 * 0.3 + 200 * 2.5) / 1e6) < 1e-9, String(s.month_usd))
  assert.equal(s.calls, 1)
  for (const [props, reason] of [[{ AI_DAILY_CAP_USD: '0.0001' }, 'day'], [{ AI_MONTHLY_CAP_USD: '0' }, 'month']]) {
    const b = aiContext('unused', { props })
    assert.equal(b.post({ action: 'ask', question: 'What next?' }).reason, reason)
    assert.equal(b.sent.length, 0)
  }
  // A refused call costs nothing; one that timed out may have been billed, so it stays counted.
  const refused = aiContext('x', { code: 429 })
  assert.equal(refused.post({ action: 'ask', question: 'What next?' }).reason, 'busy')
  assert.ok(refused.post({ action: 'ai_status' }).month_usd < 1e-9)
  const lost = aiContext('x', { throws: true })
  assert.equal(lost.post({ action: 'ask', question: 'What next?' }).reason, 'unavailable')
  assert.ok(lost.post({ action: 'ai_status' }).month_usd > 0)
})
