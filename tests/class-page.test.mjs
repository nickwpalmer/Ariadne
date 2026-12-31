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

test('class page: mergeCourseMeta saves Canvas, folder and syllabus links while preserving other metadata', () => {
  const existing = {
    building: 'Main Hall',
    section: '002',
    crn: '12345',
    canvasUrl: 'https://canvas.example.edu/',
    campusNote: 'Arrive early',
    whyItMatters: 'Core sequence',
    sessions: [{ day: 'Mon', start: '12:30', end: '14:10', type: 'Lecture', room: 'Hall 201' }],
    prepChecklist: [{ id: 'p1', text: 'Read syllabus', done: true }],
    modules: [{ id: 'm1', title: 'Unit 1', done: false }],
    deliverables: [{ id: 'd1', name: 'Midterm', kind: 'Exam' }],
    linkedBooks: ['Sample Book'],
  }
  const merged = m.mergeCourseMeta(existing, {
    room: ' Hall 202 ',
    canvas_url: ' https://canvas.example.edu/courses/42 ',
    driveUrl: ' https://drive.google.com/drive/folders/abc ',
    syllabus_url: ' https://example.edu/syllabus.pdf ',
    links: [
      { label: ' Office hours ', url: ' https://example.edu/oh ' },
      { label: ' ', url: 'https://example.edu/ignored' },
    ],
  })
  assert.equal(merged.room, 'Hall 202')
  assert.equal(merged.canvas_url, 'https://canvas.example.edu/courses/42')
  assert.equal(merged.canvasUrl, undefined)
  assert.equal(merged.driveUrl, 'https://drive.google.com/drive/folders/abc')
  assert.equal(merged.syllabus_url, 'https://example.edu/syllabus.pdf')
  assert.deepEqual(merged.links, [{ label: ' Office hours ', url: ' https://example.edu/oh ' }])
  assert.equal(merged.building, 'Main Hall')
  assert.equal(merged.section, '002')
  assert.equal(merged.crn, '12345')
  assert.equal(merged.campusNote, 'Arrive early')
  assert.equal(merged.whyItMatters, 'Core sequence')
  assert.deepEqual(merged.sessions, existing.sessions)
  assert.deepEqual(merged.prepChecklist, existing.prepChecklist)
  assert.deepEqual(merged.modules, existing.modules)
  assert.deepEqual(merged.deliverables, existing.deliverables)
  assert.deepEqual(merged.linkedBooks, existing.linkedBooks)
})

test('class page: mergeCourseMeta returns null when clearing all fields', () => {
  assert.equal(m.mergeCourseMeta({ canvasUrl: 'https://canvas.example.edu/', driveUrl: 'https://drive.google.com/x' }, { canvas_url: '  ', driveUrl: '' }), null)
})

