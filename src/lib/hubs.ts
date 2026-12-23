import type { Hub } from '../ui/kit'

/** Pages that were merged. Each keeps its old address, which now opens the right view here. */
export const healthHub = (on: string): Hub => ({
  title: 'Health',
  icon: 'heart',
  color: 'var(--mint)',
  on,
  items: [
    ['body', 'Body', '#/health'],
    ['mind', 'Mind', '#/health/mind'],
    ['habits', 'Habits', '#/health/habits'],
  ],
})
export const reviewHub = (on: string): Hub => ({
  title: 'Review',
  icon: 'review',
  color: 'var(--lilac)',
  on,
  items: [
    ['week', 'This week', '#/review'],
    ['patterns', 'Patterns', '#/review/patterns'],
  ],
})
export const educationHub = (on: string): Hub => ({
  title: 'Education',
  icon: 'school',
  color: 'var(--lilac)',
  on,
  items: [
    ['overview', 'This term', '#/school'],
    ['degree', 'Degree', '#/school/degree'],
    ['money', 'Aid', '#/school/money'],
    ['history', 'History', '#/school/history'],
  ],
})
export const recordsHub = (on: string): Hub => ({
  title: 'Records',
  icon: 'layers',
  color: 'var(--peach)',
  on,
  items: [
    ['docs', 'Documents', '#/records'],
    ['atlas', 'Atlas', '#/records/atlas'],
    ['things', 'Your things', '#/records/things'],
  ],
})

/** Old page addresses and the view each one is now. */
export const MOVED: Record<string, string> = {
  substances: 'health',
  money: 'today',
  changes: 'settings',
  insights: 'review/patterns',
  things: 'records/things',
  atlas: 'records/atlas',
  archive: 'records/atlas',
  'area/health': 'health',
  'area/mental': 'health/mind',
  'area/education': 'school',
}
