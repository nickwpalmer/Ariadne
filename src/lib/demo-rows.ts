/**
 * Centralized synthetic demo row generators for all 16 RowTable tables.
 * Loaded during `?demo` boot (before Home mounts) so Home pills, Ring readiness,
 * expiring Records, and Command Palette courses are populated on cold load.
 * Zero personal data — generic synthetic placeholders only (AGENTS.md Rule 1).
 */
import { inDays } from './dates'
import { demoHabits, demoHabitLogs } from './habits'
import { registerDemo } from './rows'

let registered = false

export function registerAllDemoRows() {
  if (registered) return
  registered = true

  registerDemo('key_dates', () => [
    { id: 'k1', day: inDays(2), title: 'Lab report', course: 'ENGR 110', kind: 'deadline', area_key: 'education', done: false },
    { id: 'k2', day: inDays(6), title: 'Common final, 10:15 AM', course: 'MATH 101', kind: 'exam', area_key: 'education', done: false },
    { id: 'k3', day: inDays(1), title: 'Last day of classes', course: null, kind: 'term', area_key: 'education', done: false },
    { id: 'k4', day: inDays(3), title: 'Finals start', course: null, kind: 'term', area_key: 'education', done: false },
    { id: 'k5', day: inDays(9), title: 'Finals end', course: null, kind: 'term', area_key: 'education', done: false },
    { id: 'k6', day: inDays(28), title: 'Winter classes start', course: null, kind: 'term', area_key: 'education', done: false },
  ])

  registerDemo('books', () => [
    { id: 'b1', title: 'Frankenstein', author: 'Mary Shelley', status: 'reading', pages: 280, current_page: 112, cover_url: null, started_on: null, finished_on: null, notes: null, sort: 1 },
    { id: 'b2', title: 'Walden', author: 'Henry David Thoreau', status: 'reading', pages: 352, current_page: 40, cover_url: null, started_on: null, finished_on: null, notes: null, sort: 2 },
    { id: 'b3', title: 'The Odyssey', author: 'Homer', status: 'to_read', pages: null, current_page: null, cover_url: null, started_on: null, finished_on: null, notes: null, sort: 3 },
    { id: 'b4', title: 'Pride and Prejudice', author: 'Jane Austen', status: 'to_read', pages: null, current_page: null, cover_url: null, started_on: null, finished_on: null, notes: null, sort: 4 },
  ])

  registerDemo('ring_days', () =>
    Array.from({ length: 30 }, (_, i) => {
      const w = Math.sin(i / 2.6)
      const sl = +(7.2 + w * 0.9).toFixed(2)
      return {
        id: `rd${i}`,
        day: inDays(-i),
        fetched_at: new Date(Date.now() - i * 3600e3).toISOString(),
        vals: {
          sleep_hours: sl,
          time_in_bed_h: +(sl + 0.55).toFixed(2),
          sleep_score: 79 + Math.round(w * 9),
          hrv: 124 + Math.round(w * 12),
          resting_hr: 53 - Math.round(w * 3),
          sleep_hr: 61 - Math.round(w * 2),
          hr_avg: 69 + Math.round(w * 4),
          steps: 5200 + Math.round(Math.cos(i) * 1900),
          active_minutes: Math.max(0, 12 + Math.round(Math.cos(i) * 12)),
          recovery_index: 76 + Math.round(w * 12),
          movement_index: 66 + Math.round(Math.cos(i) * 12),
          vo2_max: 53,
          deep_h: +(1.35 + w * 0.2).toFixed(2),
          rem_h: +(1.7 + w * 0.25).toFixed(2),
          light_h: +Math.max(1.8, sl - 3.05).toFixed(2),
          sleep_efficiency: 90 + Math.round(w * 4),
          temp_deviation: Math.round(w * 30) / 100,
          spo2: 96,
        },
      }
    }),
  )

  registerDemo('records', () => [
    {
      id: 'r1', name: 'Health insurance', category: 'insurance', issuer: 'Sample Health Plan',
      details: 'Bronze HSA-eligible plan. Effective Jan 1.',
      location: 'Records / Health & Medical / Health Insurance',
      link: 'https://drive.google.com/drive/folders/demo-hins',
      copy_link: 'https://drive.google.com/file/d/demo-hins-card/view',
      login_hint: 'Member portal', expires_on: inDays(365), renews: true, auto_renew: false, upcoming_policy: null,
      notes: 'Plan summary PDF saved.', pinned: true,
    },
    {
      id: 'r2', name: 'Campus Parking Pass', category: 'permit', issuer: 'University Parking',
      details: 'Semester Structure Pass.',
      location: 'Records / Home & Auto / Vehicle',
      link: 'https://drive.google.com/file/d/demo-pass/view',
      copy_link: 'https://example.edu/printable-permit-demo',
      login_hint: 'Campus parking portal', expires_on: inDays(135), renews: false, auto_renew: false, upcoming_policy: null,
      notes: 'Receipt archived in Vehicle folder.', pinned: true, asset_id: 'as1',
    },
    {
      id: 'r3', name: 'Car insurance', category: 'insurance', issuer: 'Auto Mutual',
      details: '6-month auto policy.',
      location: 'Records / Home & Auto / Vehicle',
      link: 'https://drive.google.com/drive/folders/demo-veh',
      copy_link: 'https://drive.google.com/file/d/demo-auto-card/view',
      login_hint: null, expires_on: inDays(16), renews: true, auto_renew: true,
      upcoming_policy: {
        effective_on: inDays(16),
        expires_on: inDays(198),
        issuer: 'Auto Mutual',
        details: 'Renewal term confirmed — autopay scheduled.',
        copy_link: 'https://drive.google.com/file/d/demo-auto-next/view',
      },
      notes: 'Renews every 6 months.', pinned: false, asset_id: 'as1',
    },
    {
      id: 'r4', name: 'Renters insurance', category: 'insurance', issuer: 'Home Shield',
      details: 'Annual renters policy.',
      location: 'Records / Home & Auto / Housing / Renters Insurance',
      link: 'https://drive.google.com/drive/folders/demo-housing',
      copy_link: null,
      login_hint: null, expires_on: inDays(280), renews: true, auto_renew: true, upcoming_policy: null,
      notes: 'Annual renewal.', pinned: false, asset_id: 'as2',
    },
    {
      id: 'r5', name: 'Driver’s license', category: 'identity', issuer: 'State DMV',
      details: null,
      location: 'Records / Identity & Legal / Credentials',
      link: 'https://drive.google.com/drive/folders/demo-cred',
      copy_link: null,
      login_hint: null, expires_on: inDays(-3), renews: true, auto_renew: false, upcoming_policy: null,
      notes: null, pinned: false,
    },
  ])

  registerDemo('file_redundancies', () => [
    {
      id: 'dup-demo-1',
      logged_at: new Date().toISOString(),
      source_location: 'My Mac / Downloads',
      source_name: 'Payment Receipt.pdf',
      source_url: 'https://drive.google.com/file/d/demo-orig/view',
      copy_location: 'Records / Home & Auto / Vehicle',
      copy_name: 'Parking Pass Receipt.pdf',
      copy_url: 'https://drive.google.com/file/d/demo-pass/view',
      category: 'permit',
      status: 'pending_review',
      notes: 'Original kept untouched; filed copy linked in Records.',
    },
  ])

  registerDemo('feedback', () => [
    {
      id: 'fb-demo-open',
      status: 'open',
      kind: 'polish',
      route: '#/home',
      context: { page: 'Home', device: 'iPhone', pwa: true, theme: 'dark' },
      message: 'Tighten card spacing slightly on compact phone screens.',
      resolution: null,
      created_at: new Date(Date.now() - 86400e3).toISOString(),
      updated_at: new Date(Date.now() - 86400e3).toISOString(),
    },
    {
      id: 'fb-demo-1',
      status: 'done',
      kind: 'feature',
      route: '#/calendar',
      context: { page: 'Calendar', mode: 'Week timeline' },
      message: 'Show drive time buffers before campus classes on the Timeline view.',
      resolution: 'Added weather-adjusted drive buffer blocks.',
      created_at: new Date(Date.now() - 86400e3 * 2).toISOString(),
      updated_at: new Date().toISOString(),
    },
  ])

  registerDemo('inventory_items', () => [
    { id: 'i1', list: 'Electronics', name: 'Microcontroller board', qty: 3, category: 'Boards', location: 'Parts bin A', value: 12, acquired_on: null, notes: null },
    { id: 'i2', list: 'Electronics', name: 'Jumper wires', qty: 1, category: 'Wiring', location: 'Parts bin B', value: null, acquired_on: null, notes: 'Mixed lengths' },
  ])

  registerDemo('assets', () => [
    {
      id: 'as1',
      name: '2018 Compact Hybrid',
      kind: 'vehicle',
      tag: 'car',
      details: 'Commuter hatchback; keep routine oil & tire logs here.',
      inventory_list: null,
      notes: null,
      sort: 1,
      meta: { year: '2018', make: 'Sample', model: 'Hybrid', plate: 'ABC123', vin: '1SAMPLE0000000000', registration_expires: inDays(42), color: null, trim: null },
    },
    { id: 'as2', name: 'Main Apartment', kind: 'home', tag: 'apartment', details: '2BR apartment lease & utility records.', inventory_list: 'Apartment', notes: null, sort: 2, meta: null },
  ])

  registerDemo('asset_logs', () => [
    { id: 'al1', asset_id: 'as1', done_on: inDays(-60), what: 'Oil change', miles: 112400, cost: 54, where_done: 'Quick lube', notes: null },
    { id: 'al2', asset_id: 'as1', done_on: inDays(-220), what: 'New front tires', miles: 108200, cost: 260, where_done: null, notes: null },
  ])

  registerDemo('habits', () => demoHabits() as unknown as ({ id: string } & Record<string, unknown>)[])
  registerDemo('habit_logs', () => demoHabitLogs() as unknown as ({ id: string } & Record<string, unknown>)[])

  registerDemo('courses', () => [
    {
      id: 'c0',
      code: 'MATH 101',
      name: 'Calculus I',
      term: 'Fall 2026',
      credits: 4,
      instructor: 'Dr. K. Patel',
      meets: 'Tue/Thu 4:30-6:10 PM · Hall 201',
      starts_on: '2026-08-31',
      ends_on: '2026-12-23',
      status: 'done',
      grade: 'A-',
      sort: 1,
    },
    {
      id: 'c1',
      code: 'ENGR 110',
      name: 'Intro to Engineering',
      term: 'Fall 2026',
      credits: 3,
      instructor: 'Prof. A. Brooks',
      meets: 'Tue/Thu 8:30-10:50 AM · Lab 104',
      starts_on: '2026-08-31',
      ends_on: '2026-12-23',
      status: 'done',
      grade: 'A',
      sort: 2,
    },
    {
      id: 'c2',
      code: 'MATH 102',
      name: 'Calculus II',
      term: 'Winter 2027',
      credits: 4,
      instructor: 'Prof. L. Chen',
      meets: 'Mon/Wed 12:30-2:10 PM · Hall 201',
      starts_on: '2027-01-11',
      ends_on: '2027-05-04',
      status: 'upcoming',
      grade: null,
      sort: 3,
      meta: {
        color: 'var(--sky)',
        room: 'Hall 201',
        building: 'Main Academic Hall',
        section: '002',
        campusNote: 'Give yourself 10 minutes between lecture and lab on Mondays.',
        whyItMatters: 'Core sequence for upper-division modeling and physics coursework.',
        sessions: [
          { day: 'Mon', start: '12:30', end: '14:10', type: 'Lecture', room: 'Hall 201' },
          { day: 'Wed', start: '12:30', end: '14:10', type: 'Lecture', room: 'Hall 201' },
        ],
        prepChecklist: [
          { id: 'm102-p1', text: 'Confirm textbook access and syllabus schedule', done: false },
          { id: 'm102-p2', text: 'Review integration techniques from Term 1', done: true },
        ],
        modules: [
          { id: 'm102-1', title: 'Integration Techniques & Applications', weeks: 'Wk 1–4', done: false },
          { id: 'm102-2', title: 'Sequences, Series & Convergence', weeks: 'Wk 5–9', done: false },
          { id: 'm102-3', title: 'Parametric Curves & Polar Coordinates', weeks: 'Wk 10–14', done: false },
        ],
        deliverables: [
          { id: 'm102-d1', name: 'Exam 1 — Integration', kind: 'Exam', status: 'upcoming' },
          { id: 'm102-d2', name: 'Exam 2 — Series', kind: 'Exam', status: 'upcoming' },
        ],
      },
    },
    {
      id: 'c3',
      code: 'PHYS 101',
      name: 'University Physics I',
      term: 'Winter 2027',
      credits: 4,
      instructor: 'Dr. N. Shah',
      meets: 'Tue/Thu 5:30-6:45 PM · Science 110',
      starts_on: '2027-01-11',
      ends_on: '2027-05-04',
      status: 'upcoming',
      grade: null,
      sort: 4,
      meta: {
        color: 'var(--gold)',
        room: 'Science 110',
        building: 'Science Center',
        section: '010',
        campusNote: 'Pack a snack for afternoon-to-evening lab transitions.',
        whyItMatters: 'Calculus-based mechanics powering future circuits and statics courses.',
        sessions: [
          { day: 'Tue', start: '15:30', end: '17:20', type: 'Lab', room: 'Lab 15' },
          { day: 'Tue', start: '17:30', end: '18:45', type: 'Lecture', room: 'Science 110' },
          { day: 'Thu', start: '17:30', end: '18:45', type: 'Lecture', room: 'Science 110' },
        ],
        prepChecklist: [
          { id: 'p101-p1', text: 'Check homework platform setup', done: false },
          { id: 'p101-p2', text: 'Refresh 2D/3D vectors and kinematics', done: false },
        ],
        modules: [
          { id: 'p101-1', title: 'Vectors & Kinematics', weeks: 'Wk 1–3', done: false },
          { id: 'p101-2', title: "Newton's Laws & Energy", weeks: 'Wk 4–8', done: false },
          { id: 'p101-3', title: 'Momentum, Rotation & Oscillations', weeks: 'Wk 9–15', done: false },
        ],
        deliverables: [
          { id: 'p101-d1', name: 'Lab Notebook Check 1', kind: 'Lab', status: 'upcoming' },
          { id: 'p101-d2', name: 'Midterm Exam', kind: 'Exam', status: 'upcoming' },
        ],
      },
    },
    {
      id: 'c4',
      code: 'CHEM 120',
      name: 'Materials Lab',
      term: 'Winter 2027',
      credits: 1,
      instructor: 'Dr. R. Diaz',
      meets: 'Mon 3:00-5:50 PM · Lab 308',
      starts_on: '2027-01-11',
      ends_on: '2027-05-04',
      status: 'upcoming',
      grade: null,
      sort: 5,
      meta: {
        color: 'var(--mint)',
        room: 'Lab 308',
        sessions: [{ day: 'Mon', start: '15:00', end: '17:50', type: 'Lab', room: 'Lab 308' }],
        prepChecklist: [{ id: 'ch120-p1', text: 'Confirm safety glasses and lab notebook', done: false }],
      },
    },
    {
      id: 'c5',
      code: 'SEM 200',
      name: 'Foundations Seminar',
      term: 'Winter 2027',
      credits: 3,
      instructor: 'Dr. M. Ellis',
      meets: 'Tue/Thu 1:00-2:15 PM · Room 320',
      starts_on: '2027-01-11',
      ends_on: '2027-05-04',
      status: 'upcoming',
      grade: null,
      sort: 6,
      meta: {
        color: 'var(--lilac)',
        room: 'Room 320',
        linkedBooks: ['Sample Reading'],
        sessions: [
          { day: 'Tue', start: '13:00', end: '14:15', type: 'Seminar', room: 'Room 320' },
          { day: 'Thu', start: '13:00', end: '14:15', type: 'Seminar', room: 'Room 320' },
        ],
      },
    },
  ])

  registerDemo('degree_reqs', () => [
    ...([
      ['Math', 'MATH 101', 'Calculus I', 4, 'done'],
      ['Math', 'MATH 102', 'Calculus II', 4, 'planned'],
      ['Math', 'MATH 201', 'Calculus III', 4, 'needed'],
      ['Basic science', 'CHEM 101', 'General Chemistry I', 4, 'pending'],
      ['Basic science', 'PHYS 101', 'Physics I', 4, 'planned'],
      ['Major core', 'SEM 100', 'First-year Seminar', 1, 'done'],
      ['Major core', 'ENGR 300', 'Transport', 3, 'needed'],
      ['Major core', 'ENGR 330', 'Intro to Circuits', 4, 'needed'],
      ['Writing and gen ed', 'WRIT 101', 'College Writing', 3, 'done'],
      ['Transfer credit', null, 'Transfer electives', 40, 'done'],
      ['Open items', null, 'Choose a concentration', 0, 'open'],
    ] as const).map(([grp, code, title, credits, status], i) => ({
      id: `r${i}`,
      program: 'B.S. Engineering',
      grp,
      code,
      title,
      credits,
      status,
      term: status === 'planned' ? 'Winter 2027' : status === 'done' ? 'Fall 2026' : null,
      grade: null,
      notes: null,
      sort: i,
    })),
    { id: 're1', program: 'Minor', grp: 'Core', code: 'PHYS 201', title: 'Circuits I', credits: 4, status: 'planned', term: 'Winter 2027', grade: null, notes: null, sort: 100 },
    { id: 're2', program: 'Minor', grp: 'Core', code: 'ENGR 330', title: 'Intro to Circuits', credits: 4, status: 'needed', term: 'Fall 2028', grade: null, notes: 'Shared with major', sort: 101 },
  ])

  registerDemo('scholarships', () => [
    { id: 's1', name: 'Transfer award', sponsor: 'University', amount: 4000, amount_note: '$2,000/semester', deadline: null, decision_on: null, url: null, requirements: null, notes: 'Verify renewal GPA after Winter', renewable: true, status: 'awarded' },
    { id: 's2', name: 'Engineering society scholarship', sponsor: null, amount: 1500, amount_note: null, deadline: '2027-02-01', decision_on: null, url: 'https://example.org', requirements: 'Essay + transcript', notes: null, renewable: false, status: 'to_apply' },
  ])

  registerDemo('edu_schools', () => [
    { id: 'h1', name: 'High school', kind: 'high_school', started: '2016', ended: '2020', credential: 'Diploma', honors: null, gpa: 3.1, credits: 24, notes: null, sort: 0 },
    { id: 'h2', name: 'Community college', kind: 'community_college', started: '2020', ended: '2024', credential: 'A.S., General Studies', honors: 'Honors', gpa: 3.5, credits: 60, notes: null, sort: 1 },
    { id: 'h3', name: 'State University', kind: 'university', started: 'Fall 2026', ended: null, credential: 'B.S. Engineering', honors: null, gpa: null, credits: null, notes: 'Minor planned', sort: 2 },
  ])

  registerDemo('edu_courses', () => {
    const g = ['C', 'B', 'D', 'C', 'B', 'A', 'B', 'A', 'A-', 'A', 'B+', 'A']
    return g.map((gr, i) => ({
      id: `e${i}`,
      school_id: i < 6 ? 'h1' : 'h2',
      term: i < 6 ? `Year ${Math.floor(i / 2) + 1}` : `Term ${i - 5}`,
      term_order: i < 6 ? Math.floor(i / 2) : i,
      code: null,
      title: `Course ${i + 1}`,
      credits: i < 6 ? 0.5 : 3,
      grade: gr,
      note: null,
    }))
  })
}
