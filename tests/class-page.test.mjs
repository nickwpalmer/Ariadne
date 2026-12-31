import test from 'node:test'
import assert from 'node:assert/strict'
import { installBrowserStubs, loadTs } from './helpers/load-ts.mjs'

installBrowserStubs?.()
const m = await loadTs('src/views/education/courseSchedule.ts')

test('class page: parseMeets reads days, times and room', () => {
  const p = m.parseMeets('Tue/Thu 4:30-6:10 PM · Hall 201')
  assert.deepEqual(p.map((x) => x.dow), [2, 4])
  assert.equal(p[0].start, '16:30')
  assert.equal(p[0].end, '18:10')
  assert.equal(p[0].room, 'Hall 201')
})

test('class page: parseMeets handles morning ranges and bad input', () => {
  assert.equal(m.parseMeets('Mon 8:30-10:50 AM')[0].start, '08:30')
  assert.equal(m.parseMeets('Mon 11-1 PM')[0].start, '11:00')
  assert.deepEqual(m.parseMeets('Arranged'), [])
  assert.deepEqual(m.parseMeets(null), [])
})

test('class page: nextMeeting respects term start and end', () => {
  const pats = m.parseMeets('Mon 12:30-2:10 PM')
  const before = new Date('2027-01-04T12:00:00Z')
  assert.equal(m.nextMeeting(pats, '2027-01-11', '2027-05-04', before).day, '2027-01-11')
  assert.equal(m.nextMeeting(pats, '2027-01-11', '2027-01-05', before), null)
  assert.equal(m.nextMeeting([], null, null), null)
})

test('class page: shared portal links are labelled honestly', () => {
  assert.equal(m.isPortalUrl('https://canvas.example.edu/'), true)
  assert.equal(m.isPortalUrl('https://canvas.example.edu/courses/123'), false)
  assert.equal(m.linkLabels({ canvas_url: 'https://canvas.example.edu/' }).canvas.label, 'Canvas (all courses)')
  assert.equal(m.linkLabels({ canvas_url: 'https://canvas.example.edu/courses/9' }).canvas.label, 'Canvas')
  assert.equal(m.safeHref('javascript:alert(1)').startsWith('https://'), true)
})

test('class page: termSpan is null without both dates', () => {
  assert.equal(m.termSpan(null, '2027-05-04'), null)
  assert.ok(m.termSpan('2027-01-11', '2027-05-04').weeks > 10)
})
