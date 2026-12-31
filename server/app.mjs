import { createServer } from 'node:http'
import { readFileSync, statSync, createReadStream } from 'node:fs'
import { resolve, extname, sep } from 'node:path'
import { timingSafeEqual } from 'node:crypto'
import { database, importEmpty, request, tables } from './data.mjs'
import { ask } from './ask.mjs'

const stage = process.argv.includes('--stage')
const env = process.env
const root = resolve(stage ? 'dist-stage' : 'dist-private')
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.css': 'text/css',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
}
if (!stage && (!env.OWNER_PASSWORD || env.OWNER_PASSWORD.length < 32)) throw Error('Set a high entropy owner password')
if (!readFileSync(root + '/index.html', 'utf8').includes('Ariadne')) throw Error('Build app first')
const db = await database(stage ? './.stage-db' : null)
if (stage && !(await db.query('select 1 from ariadne.items limit 1')).rows.length) {
  const { loadTs } = await import('../tests/helpers/load-ts.mjs')
  await importEmpty(db, (await loadTs('server/seed.ts')).seed(tables))
}
const bridgeActions = new Set([
  'drive_tree',
  'drive_folder',
  'drive_search',
  'drive_read_index',
  'drive_rebuild_index',
  'drive_create_doc',
  'drive_upload',
  'drive_move_file',
  'journal_doc_info',
  'create_event',
  'update_event',
  'delete_event',
  'echo_pair',
  'echo_revoke',
])
async function bridge(action, data = {}) {
  if (!env.GAS_URL || !env.GAS_TOKEN || !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(env.GAS_URL))
    throw Error('No Google bridge')
  const res = await fetch(env.GAS_URL, {
    method: 'POST',
    body: JSON.stringify({ ...data, action, token: env.GAS_TOKEN }),
    signal: AbortSignal.timeout(24000),
  })
  const result = await res.json()
  if (!res.ok || !result.ok) throw Error('Google integration unavailable')
  return result
}
let lastQuestions = []
async function rpc(body) {
  if (body.action === 'ask') {
    lastQuestions = lastQuestions.filter((t) => Date.now() - t < 60000)
    if (lastQuestions.length >= 12) throw Error('Too many questions')
    lastQuestions.push(Date.now())
    return ask(body.question, db)
  }
  if (!stage && body.action === 'echo_pair') {
    if (!env.ECHO_URL || !/^https:\/\/[^?#]+\/bedside\.html$/.test(env.ECHO_URL)) throw Error('Configure display host')
    return { ...(await bridge(body.action, { code: body.code })), url: env.GAS_URL, display: env.ECHO_URL }
  }
  if (!stage && bridgeActions.has(body.action)) return bridge(body.action, body)
  const result = await request(db, body, stage)
  if (!stage && body.action === 'bootstrap')
    Object.assign(result, await bridge('workspace_context', { prefs: result.profile?.settings?.prefs || {} }))
  return result
}
function allowed(req) {
  if (stage) return true // Synthetic instance behind the owner-only Cloud HTTP portal.
  const expected = Buffer.from('Basic ' + Buffer.from('owner:' + env.OWNER_PASSWORD).toString('base64'))
  const actual = Buffer.from(req.headers.authorization || '')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}
createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
  if (!allowed(req)) {
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Ariadne"' })
    return res.end()
  }
  const path = new URL(req.url, 'http://localhost').pathname
  if (path === '/Ariadne/api') {
    res.setHeader('Content-Type', 'application/json')
    if (req.method !== 'POST' || req.headers['x-ariadne'] !== '1' || req.headers['sec-fetch-site'] === 'cross-site') {
      res.writeHead(403)
      return res.end()
    }
    try {
      let raw = ''
      req.setEncoding('utf8')
      for await (const part of req) {
        raw += part
        if (raw.length > (stage ? 250000 : 14000000)) throw Error('Payload too large')
      }
      const out = await rpc(JSON.parse(raw))
      res.end(JSON.stringify(out))
    } catch {
      res.writeHead(400)
      res.end(JSON.stringify({ ok: false, error: 'Request could not be completed. Check the connection or item.' }))
    }
    return
  }
  if (path === '/' || path === '/Ariadne') {
    res.writeHead(302, { Location: '/Ariadne/' })
    return res.end()
  }
  const file = resolve(root, path === '/Ariadne/' ? 'index.html' : path.slice(9))
  if (
    !path.startsWith('/Ariadne/') ||
    !file.startsWith(root + sep) ||
    !mime[extname(file)] ||
    !statSync(file, { throwIfNoEntry: false })?.isFile()
  ) {
    res.writeHead(404)
    return res.end()
  }
  res.setHeader('Content-Type', mime[extname(file)])
  createReadStream(file).pipe(res)
}).listen(stage ? 3000 : Number(env.PORT || 4000), stage ? '0.0.0.0' : '127.0.0.1')
