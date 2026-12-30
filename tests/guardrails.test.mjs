import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { execFileSync } from 'node:child_process'
import { REPO_ROOT, loadTs } from './helpers/load-ts.mjs'

function walkFiles(dir, exts) {
  const out = []
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (['node_modules', 'dist', '.git', '.agents'].includes(entry.name)) continue
      out.push(...walkFiles(full, exts))
    } else if (!exts || exts.some((e) => entry.name.endsWith(e))) {
      out.push(full)
    }
  }
  return out
}

test('guardrail: .clasp.json is not tracked by git', () => {
  const tracked = execFileSync('git', ['ls-files', '*clasp*'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  }).trim()
  assert.equal(tracked, '', `clasp config must stay untracked, found: ${tracked}`)
})

test('guardrail: no hardcoded live Apps Script deployment URLs in repo files', () => {
  const liveGasRe = new RegExp(
    'https://(?:script\\.google\\.com|script\\.googleusercontent\\.com)(?:/a/[^/]+)?/macros/s/' +
      'AKfycb' +
      '[A-Za-z0-9_-]{10,}',
    'i',
  )
  const scanRoots = ['src', 'public', 'gas', 'scripts', '.github', 'tests']
  const singleFiles = ['index.html', 'vite.config.ts', 'README.md', 'AGENTS.md', 'REBUILD_PLAN.md', 'CHANGELOG.md', 'package.json']
  const files = [
    ...scanRoots.flatMap((d) => walkFiles(path.join(REPO_ROOT, d), ['.ts', '.tsx', '.js', '.mjs', '.html', '.sh', '.py', '.yml', '.yaml', '.json', '.md'])),
    ...singleFiles.map((f) => path.join(REPO_ROOT, f)).filter((p) => fs.existsSync(p)),
  ]
  const hits = []
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8')
    if (liveGasRe.test(text)) hits.push(path.relative(REPO_ROOT, f))
  }
  assert.deepEqual(hits, [], `found hardcoded live deployment URL in: ${hits.join(', ')}`)
})

test('guardrail: no native confirm(), alert(), or prompt() calls in src/', () => {
  const nativeDialogRe = /(?:^|[^.\w$])(?:(?:window|globalThis|self)\s*\.\s*)?(?:confirm|alert|prompt)\s*\(/
  const stripCommentsAndStrings = (code) =>
    code
      .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
      .replace(/\/\/[^\n]*/g, '')
      .replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"/g, "''")
  const files = walkFiles(path.join(REPO_ROOT, 'src'), ['.ts', '.tsx'])
  const hits = []
  for (const f of files) {
    const cleaned = stripCommentsAndStrings(fs.readFileSync(f, 'utf8'))
    cleaned.split('\n').forEach((line, idx) => {
      if (nativeDialogRe.test(line)) {
        hits.push(`${path.relative(REPO_ROOT, f)}:${idx + 1}`)
      }
    })
  }
  assert.deepEqual(hits, [], `avoid native browser dialogs in src/: ${hits.join(', ')}`)
})

test('guardrail: no ctx.filter / octx.filter blur assignments in Thread engine or bedside.html', () => {
  const filterAssignRe = /\.filter\s*=/
  for (const rel of ['src/thread/engine.ts', 'public/bedside.html']) {
    const text = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8')
    assert.equal(filterAssignRe.test(text), false, `${rel} must not assign canvas .filter`)
  }
})

test('guardrail: gas/Code.js avoids appendRow() and Drive delete/trash calls', () => {
  const code = fs.readFileSync(path.join(REPO_ROOT, 'gas', 'Code.js'), 'utf8')
  assert.equal(/\.appendRow\s*\(/.test(code), false, 'gas/Code.js must use batched setValues instead of appendRow')
  const driveDeleteRe = /\b(?:setTrashed|removeFile|removeFolder)\s*\(|\bDrive\s*\.\s*Files\s*(?:\.\s*(?:remove|trash)\s*\(|\[\s*['"](?:remove|trash)['"]\s*\])/
  assert.equal(driveDeleteRe.test(code), false, 'gas/Code.js must never auto-delete or trash Drive files')
})

test('guardrail: no hardcoded personal/non-placeholder email or coordinate literals in repo', () => {
  const emailRe = /[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/gi
  const allowedDomains = new Set(['example.com', 'example.org', 'example.edu', 'university.edu', 'placeholder.local'])
  const coordRe = /\b42\.\d{2,}\b|\b-83\.\d{2,}\b/
  const files = [
    ...['src', 'public', 'gas', 'tests'].flatMap((d) =>
      walkFiles(path.join(REPO_ROOT, d), ['.ts', '.tsx', '.js', '.mjs', '.html', '.py']),
    ),
  ]
  const hits = []
  for (const f of files) {
    const rel = path.relative(REPO_ROOT, f)
    const text = fs.readFileSync(f, 'utf8')
    for (const m of text.matchAll(emailRe)) {
      const dom = m[1].toLowerCase()
      if (dom === 'gmail.com' || (dom.endsWith('.edu') && !allowedDomains.has(dom))) {
        hits.push(`${rel}: disallowed email domain ${dom}`)
      }
    }
    if (coordRe.test(text)) hits.push(`${rel}: hardcoded coordinate literal`)
  }
  assert.deepEqual(hits, [], `privacy guardrail violations:\n${hits.join('\n')}`)
})

test('guardrail: public/bedside.html inline script parses cleanly', () => {
  const html = fs.readFileSync(path.join(REPO_ROOT, 'public', 'bedside.html'), 'utf8')
  const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
  assert.ok(scripts.length > 0, 'expected inline <script> in public/bedside.html')
  for (let i = 0; i < scripts.length; i++) {
    assert.doesNotThrow(
      () => new vm.Script(scripts[i][1], { filename: `public/bedside.html#script-${i}` }),
      `inline script #${i} in public/bedside.html failed to parse`,
    )
  }
})

test('guardrail: src/lib/changelog.ts exports valid unique versions synced with CHANGELOG.md', async () => {
  const mod = await loadTs('src/lib/changelog.ts')
  assert.equal(typeof mod.APP_VERSION, 'string')
  assert.match(mod.APP_VERSION, /^v\d+\.\d+/)
  assert.ok(Array.isArray(mod.CHANGELOG) && mod.CHANGELOG.length > 0)
  const seen = new Set()
  const tsVersions = []
  for (const rel of mod.CHANGELOG) {
    assert.equal(typeof rel.version, 'string')
    assert.equal(seen.has(rel.version), false, `duplicate changelog version key: ${rel.version}`)
    seen.add(rel.version)
    tsVersions.push(rel.version)
    assert.ok(rel.date && typeof rel.date === 'string')
    assert.ok(rel.headline && typeof rel.headline === 'string')
    assert.ok(Array.isArray(rel.sections) && rel.sections.length > 0)
    for (const sec of rel.sections) {
      assert.ok(sec.title && Array.isArray(sec.items) && sec.items.length > 0)
    }
  }
  const md = fs.readFileSync(path.join(REPO_ROOT, 'CHANGELOG.md'), 'utf8')
  const mdVersions = [...md.matchAll(/^##\s+(v\d+\.\d+(?:\.\d+)?)\b/gm)].map((m) => m[1])
  assert.deepEqual(tsVersions, mdVersions, 'src/lib/changelog.ts versions must match CHANGELOG.md headings')
})

test('guardrail: package.json test and gas:push scripts align with scripts/gas-setup.sh', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'))
  const setup = fs.readFileSync(path.join(REPO_ROOT, 'scripts', 'gas-setup.sh'), 'utf8')
  assert.equal(pkg.scripts.test, 'node --test tests/*.test.mjs')
  assert.match(pkg.scripts['gas:push'], /\s-P\s+gas\b/)
  assert.match(setup, /GAS_DIR\/\.clasp\.json/)
})

test('guardrail: gas/appsscript.json declares Drive v3 and Tasks v1 enabledAdvancedServices', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'gas', 'appsscript.json'), 'utf8'))
  const svcs = manifest?.dependencies?.enabledAdvancedServices
  assert.ok(Array.isArray(svcs), 'enabledAdvancedServices must be an array')
  assert.ok(
    svcs.some((s) => s.userSymbol === 'Tasks' && s.version === 'v1' && s.serviceId === 'tasks'),
    'expected Tasks v1 advanced service in gas/appsscript.json',
  )
  assert.ok(
    svcs.some((s) => s.userSymbol === 'Drive' && s.version === 'v3' && s.serviceId === 'drive'),
    'expected Drive v3 advanced service in gas/appsscript.json',
  )
})

test('guardrail: no "Play with Thread" chip copy in src/', () => {
  const files = walkFiles(path.join(REPO_ROOT, 'src'), ['.ts', '.tsx'])
  const hits = []
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8')
    if (/play\s+with\s+thread/i.test(text)) hits.push(path.relative(REPO_ROOT, f))
  }
  assert.deepEqual(hits, [], `must not include "Play with Thread" chip in: ${hits.join(', ')}`)
})

test('guardrail: PWA update strategy is consistent and app.tsx installs vite:preloadError recovery', () => {
  const viteCfg = fs.readFileSync(path.join(REPO_ROOT, 'vite.config.ts'), 'utf8')
  assert.match(viteCfg, /registerType:\s*'prompt'/)
  assert.match(viteCfg, /skipWaiting:\s*false/)
  assert.match(viteCfg, /clientsClaim:\s*false/)
  const appTsx = fs.readFileSync(path.join(REPO_ROOT, 'src', 'app.tsx'), 'utf8')
  assert.match(appTsx, /vite:preloadError/)
})

test('guardrail: haptics proxy is marked and kb-open gates on isKeyboardTextElement', () => {
  const haptics = fs.readFileSync(path.join(REPO_ROOT, 'src', 'lib', 'haptics.ts'), 'utf8')
  assert.match(haptics, /hapticProxy\s*=\s*'true'/)
  const appTsx = fs.readFileSync(path.join(REPO_ROOT, 'src', 'app.tsx'), 'utf8')
  assert.match(appTsx, /isKeyboardTextElement\s*\(/)
})

test('guardrail: nav.ts uses canonical menu route with no more fallback', () => {
  const nav = fs.readFileSync(path.join(REPO_ROOT, 'src', 'lib', 'nav.ts'), 'utf8')
  assert.match(nav, /'menu'/)
  assert.equal(/'#\/more'|'more'/.test(nav), false, 'src/lib/nav.ts must use menu instead of more')
})

test('guardrail: demo-rows.ts registers every RowTable declared in src/lib/rows.ts', () => {
  const rowsTs = fs.readFileSync(path.join(REPO_ROOT, 'src', 'lib', 'rows.ts'), 'utf8')
  const demoRows = fs.readFileSync(path.join(REPO_ROOT, 'src', 'lib', 'demo-rows.ts'), 'utf8')
  const block = rowsTs.match(/export type RowTable\s*=([\s\S]*?)\n\n/)
  assert.ok(block, 'RowTable union not found in src/lib/rows.ts')
  const expected = [...block[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1])
  const actual = new Set([...demoRows.matchAll(/registerDemo\('([a-z_]+)'/g)].map((m) => m[1]))
  const missing = expected.filter((k) => !actual.has(k))
  assert.deepEqual(missing, [], `missing demo-rows.ts registrations: ${missing.join(', ')}`)
})

test('guardrail: exact 26-tab schema parity between gas/Code.js and AGENTS.md', () => {
  const gasCode = fs.readFileSync(path.join(REPO_ROOT, 'gas', 'Code.js'), 'utf8')
  const hdrBlock = gasCode.match(/const DEFAULT_SHEET_HEADERS = \{([\s\S]*?)\n\};/)
  assert.ok(hdrBlock, 'DEFAULT_SHEET_HEADERS not found in gas/Code.js')
  const expected = JSON.parse(JSON.stringify(vm.runInNewContext(`({${hdrBlock[1]}})`)))
  const agents = fs.readFileSync(path.join(REPO_ROOT, 'AGENTS.md'), 'utf8')
  const actual = {}
  for (const line of agents.split('\n')) {
    const m = line.match(/^\|\s*`([^`]+)`\s*\|\s*([^|]+)\|/)
    if (m && m[1] !== 'Tab') actual[m[1]] = [...m[2].matchAll(/`([^`]+)`/g)].map((x) => x[1])
  }
  assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort())
  for (const tab of Object.keys(expected)) {
    assert.deepEqual(actual[tab], expected[tab], `header mismatch on tab ${tab}`)
  }
})

test('guardrail: version parity across package.json, changelog.ts, DESIGN.md, AGENTS.md, and README.md', async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'))
  const majorMinor = pkg.version.split('.').slice(0, 2).join('.')
  const cl = await loadTs('src/lib/changelog.ts')
  assert.equal(cl.APP_VERSION, `v${pkg.version}`)
  const design = fs.readFileSync(path.join(REPO_ROOT, 'DESIGN.md'), 'utf8')
  assert.match(design, new RegExp(`^version:\\s*${majorMinor.replace('.', '\\.')}\\b`, 'm'))
  const agents = fs.readFileSync(path.join(REPO_ROOT, 'AGENTS.md'), 'utf8')
  assert.match(agents, new RegExp(`\\(v${majorMinor.replace('.', '\\.')}\\)`))
  const readme = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8')
  assert.match(readme, new RegExp(`v${majorMinor.replace('.', '\\.')}\\b`))
})

test('guardrail: no inline font-size < 16px on input/textarea/select elements in src/views/', () => {
  const files = walkFiles(path.join(REPO_ROOT, 'src', 'views'), ['.tsx'])
  const hits = []
  const tagRe = /<(input|textarea|select)\b[^>]*style\s*=\s*(?:"([^"]*)"|'([^']*)')/gi
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8')
    for (const m of text.matchAll(tagRe)) {
      const style = m[2] || m[3] || ''
      const fsMatch = style.match(/font-size\s*:\s*([0-9]+(?:\.[0-9]+)?)px/i)
      if (fsMatch && Number(fsMatch[1]) < 16) {
        hits.push(`${path.relative(REPO_ROOT, f)}: <${m[1]}> font-size:${fsMatch[1]}px`)
      }
    }
  }
  assert.deepEqual(hits, [], `sub-16px inline form controls trigger iOS auto-zoom:\n${hits.join('\n')}`)
})
