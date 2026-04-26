import fs from 'node:fs'

import { createId, ensureDataFiles, readResults, readRuns, writeResults, writeRuns } from './shared/storage.mjs'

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

function clamp(value, fallback = 50) {
  const numeric = Number(value)
  if (Number.isNaN(numeric)) {
    return fallback
  }
  return Math.max(0, Math.min(100, numeric))
}

ensureDataFiles()

const args = parseArgs(process.argv.slice(2))
const runId = String(args['run-id'] || '').trim()
const inputPath = String(args.input || '').trim()

if (!runId || !inputPath) {
  console.error('usage: commit-analysis.mjs --run-id <id> --input <file>')
  process.exit(1)
}

const runs = readRuns()
const results = readResults()
const run = runs.items.find((item) => item.id === runId)
if (!run) {
  console.error('run not found')
  process.exit(1)
}

const payload = JSON.parse(fs.readFileSync(inputPath, 'utf8'))
const stagedCandidates = run.candidates || []
const nextItems = []

for (const item of payload.items || []) {
  const matched = stagedCandidates.find((candidate) => candidate.externalId === item.externalId || candidate.url === item.url)
  if (!matched) {
    continue
  }

  nextItems.push({
    id: createId('result'),
    runId,
    query: run.query,
    source: matched.source,
    title: matched.title,
    url: matched.url,
    summary: String(item.summary || matched.title),
    reason: String(item.reason || ''),
    tags: Array.isArray(item.tags) ? item.tags.map((tag) => String(tag)) : [],
    urgency: clamp(item.urgency),
    confidence: clamp(item.confidence),
    relevanceScore: clamp(item.relevanceScore),
    authenticityScore: clamp(item.authenticityScore),
    isRelevant: Boolean(item.isRelevant),
    isAuthentic: Boolean(item.isAuthentic),
    shouldNotify: Boolean(item.shouldNotify),
    analysisMode: 'claude-native',
    createdAt: new Date().toISOString(),
  })
}

results.items = [...nextItems, ...results.items]
run.status = 'completed'
run.completedAt = new Date().toISOString()
run.summary = String(payload.summary || '')

writeResults(results)
writeRuns(runs)

console.log(JSON.stringify({
  ok: true,
  runId,
  saved: nextItems.length,
  summary: run.summary,
}, null, 2))
