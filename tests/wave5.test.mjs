import test from 'node:test'
import assert from 'node:assert/strict'
import { loadTs } from './helpers/load-ts.mjs'

test('renewals: auto_renew shows calm states and labels', async () => {
  const r = await loadTs('src/lib/renewals.ts')
  assert.equal(r.renewalState({ expires_on: '2027-01-14', auto_renew: true }, '2026-12-29'), 'auto_soon')
  assert.match(r.renewalText({ expires_on: '2027-01-14', renews: true, auto_renew: true }, '2026-12-29'), /^Auto-renews in 16d/)
  assert.equal(r.needsRenewalAttention({ expires_on: '2027-01-14', auto_renew: true }, '2026-12-29'), false)

  assert.equal(r.renewalState({ expires_on: '2026-12-20', auto_renew: true }, '2026-12-29'), 'auto_recent')
  assert.match(r.renewalText({ expires_on: '2026-12-20', renews: true, auto_renew: true }, '2026-12-29'), /Auto-renewed/)

  assert.equal(r.renewalState({ expires_on: '2026-11-01', auto_renew: true }, '2026-12-29'), 'expired')
  assert.equal(r.renewalState({ expires_on: '2027-01-14', auto_renew: false }, '2026-12-29'), 'soon')
  assert.equal(r.needsRenewalAttention({ expires_on: '2027-01-14', auto_renew: false }, '2026-12-29'), true)
})

test('renewals: upcoming_policy normalization and auto-promotion', async () => {
  const r = await loadTs('src/lib/renewals.ts')
  const up = r.normalizeUpcomingPolicy(JSON.stringify({ effective_on: '2026-12-29', expires_on: '2027-06-29', issuer: 'Next Mutual' }))
  assert.equal(up.effective_on, '2026-12-29')
  assert.equal(r.isUpcomingEffective({ upcoming_policy: up }, '2026-12-29'), true)
  assert.equal(r.isUpcomingEffective({ upcoming_policy: up }, '2026-12-28'), false)

  const patch = r.promoteUpcomingPolicy({
    id: 'r1',
    name: 'Car insurance',
    expires_on: '2026-12-28',
    issuer: 'Old Mutual',
    upcoming_policy: up,
  })
  assert.equal(patch.issuer, 'Next Mutual')
  assert.equal(patch.expires_on, '2027-06-29')
  assert.equal(patch.upcoming_policy, null)
})

test('renewals: missing check task & completion follow-up lifecycle', async () => {
  const r = await loadTs('src/lib/renewals.ts')
  const rec = { id: 'car-ins', name: 'Car insurance', expires_on: '2027-01-14', renews: true, auto_renew: true, asset_id: 'as1' }
  const planned = r.planMissingRenewalTasks([rec], [], '2026-12-29', new Map([['as1', 'car']]))
  assert.equal(planned.length, 1)
  assert.equal(planned[0].external_id, 'renewal:car-ins:2027-01-14')
  assert.equal(planned[0].due_date, '2027-01-07')
  assert.deepEqual(planned[0].tags, ['renewal', 'car'])

  // Deduplicated once created
  assert.equal(r.planMissingRenewalTasks([rec], planned, '2026-12-29').length, 0)

  // Completed without updating record -> spawns follow-up
  const follow = r.planRenewalCompletionFollowup(planned[0], [rec], planned, '2026-12-29')
  assert.ok(follow)
  assert.equal(follow.external_id, 'renewal-followup:car-ins:2027-01-14')
  assert.equal(follow.due_date, '2027-01-13')

  // Completed WITH updated expires_on -> finishes cleanly (null)
  const updatedRec = { ...rec, expires_on: '2027-07-14' }
  assert.equal(r.planRenewalCompletionFollowup(planned[0], [updatedRec], planned, '2026-12-29'), null)

  // Completed WITH upcoming_policy -> finishes cleanly (null)
  const withUpcoming = { ...rec, upcoming_policy: { effective_on: '2027-01-14', expires_on: '2027-07-14' } }
  assert.equal(r.planRenewalCompletionFollowup(planned[0], [withUpcoming], planned, '2026-12-29'), null)
})

test('qr: encodeQrMatrix generates valid square boolean matrix and SVG path', async () => {
  const { encodeQrMatrix, qrSvgPath } = await loadTs('src/lib/qr.ts')
  const url = 'https://example.github.io/Ariadne/bedside.html#url=https%3A%2F%2Fscript.google.com%2Fmacros%2Fs%2Fdemo%2Fexec&token=demo-token-123'
  const matrix = encodeQrMatrix(url)
  assert.ok(Array.isArray(matrix) && matrix.length >= 21)
  assert.equal(matrix.length, matrix[0].length)
  // Top-left finder pattern corner modules are dark
  assert.equal(matrix[0][0], true)
  assert.equal(matrix[0][6], true)
  assert.equal(matrix[6][0], true)
  const d = qrSvgPath(matrix)
  assert.match(d, /^M\d+,\d+h1v1h-1z/)
})
