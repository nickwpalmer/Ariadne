import { readFileSync } from 'node:fs'
import { database, migrate, importEmpty } from './data.mjs'

const [, , file, mode] = process.argv
if (!file || !['--check', '--import-empty'].includes(mode))
  throw Error('Pass snapshot path and --check or --import-empty')
const data = migrate(JSON.parse(readFileSync(file, 'utf8')))
const db = await database(mode === '--check' ? 'memory://' : null)
try {
  await importEmpty(db, data)
  console.log(
    mode === '--check' ? 'Dry run only' : 'Imported into empty destination',
    Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v.length])),
  )
} finally {
  await db.close()
}
