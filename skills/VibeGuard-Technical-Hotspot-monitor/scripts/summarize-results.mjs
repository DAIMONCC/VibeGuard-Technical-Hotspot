import { ensureDataFiles, readResults } from './shared/storage.mjs'

function parseArgs(argv) {
  const args = {}
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (!value.startsWith('--')) {
      continue
    }
    const key = value.slice(2)
    const next = argv[index + 1]
    if (!next || next.startsWith('--')) {
      args[key] = true
      continue
    }
    args[key] = next
    index += 1
  }
  return args
}

ensureDataFiles()

const args = parseArgs(process.argv.slice(2))
const limit = Math.max(1, Number(args.limit || 5))
const query = String(args.query || '').trim().toLowerCase()
const includeWeak = Boolean(args['include-weak'])

const results = readResults().items
  .filter((item) => (!query || String(item.query || '').toLowerCase().includes(query)) && (includeWeak || item.isRelevant !== false))
  .sort((left, right) => {
    const leftScore = (left.shouldNotify ? 20 : 0) + left.urgency * 0.5 + left.relevanceScore * 0.3 + left.authenticityScore * 0.2
    const rightScore = (right.shouldNotify ? 20 : 0) + right.urgency * 0.5 + right.relevanceScore * 0.3 + right.authenticityScore * 0.2
    return rightScore - leftScore
  })
  .slice(0, limit)

console.log(JSON.stringify({
  ok: true,
  total: results.length,
  items: results,
}, null, 2))
