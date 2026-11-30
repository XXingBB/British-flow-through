import { ensureSeed, seedWords } from '../server/src/seed.js'
import { wordsCount } from '../server/src/db.js'

const force = process.argv.includes('--force')
const r = force ? seedWords({ force: true }) : ensureSeed()
console.log('[seed]', JSON.stringify(r), 'words in db =', wordsCount())
