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

test('guardrail: no hardcoded email or coordinate literals in bedside.html / gas/Code.js', () => {
  const emailRe = /[A-Za-z0-9._%+-]+@(?:gmail\.com|wayne\.edu)/i
  const coordRe = /\b42\.\d{2,}\b|\b-83\.\d{2,}\b/
  for (const rel of ['public/bedside.html', 'gas/Code.js']) {
    const text = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8')
    assert.equal(emailRe.test(text), false, `${rel} must not hardcode personal/school email`)
    assert.equal(coordRe.test(text), false, `${rel} must not hardcode GPS coordinates`)
  }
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

