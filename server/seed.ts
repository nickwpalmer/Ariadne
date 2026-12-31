import { demoData } from '../src/lib/demo'
import { registerAllDemoRows } from '../src/lib/demo-rows'
import { setState } from '../src/lib/store'
import { peekRows, type RowTable } from '../src/lib/rows'
export function seed(names: string[]) {
  setState({ demo: true })
  registerAllDemoRows()
  const { profile, drive, commute, reviews, synced_at, ...data } = demoData()
  if (profile) profile.settings.prefs = { ...(profile.settings.prefs as object), tabs: ['plan', 'atlas', 'journal'] }
  return {
    ...Object.fromEntries(names.map((k) => [k, peekRows(k as RowTable) || []])),
    ...data,
    config: [profile],
    context: [{ id: 'sample', drive, commute }],
  }
}
