import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { dedupeCandidates } from './shared/dedupe.mjs'
import { rankCandidates } from './shared/rank.mjs'
import { createId, ensureDataFiles, readRuns, readWatches, writeRuns, writeWatches, getCachePath } from './shared/storage.mjs'

function parseArgs(argv) {
  const args = { _: [] }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (!value.startsWith('--')) {
      args._.push(value)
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

function isDue(item) {
  if (!item.enabled) {
    return false
  }
  if (!item.lastCheckedAt) {
    return true
  }
  const ageMinutes = (Date.now() - new Date(item.lastCheckedAt).getTime()) / 60000
  return ageMinutes >= item.intervalMinutes
}

function fetchCandidates(query, sources) {
  const fetchSourcesPath = fileURLToPath(new URL('./fetch-sources.mjs', import.meta.url))
  const result = spawnSync(process.execPath, [
    fetchSourcesPath,
    '--query',
    query,
    '--sources',
    sources,
  ], {
    encoding: 'utf8',
  })

  if (result.status !== 0) {
    throw new Error(result.stderr || 'fetch-sources failed')
  }

  return JSON.parse(result.stdout)
}

ensureDataFiles()

const args = parseArgs(process.argv.slice(2))
const limit = Math.max(3, Number(args.limit || 12))
const sourceList = String(args.sources || 'google-news,bing-news,duckduckgo,hacker-news,twitter')
const watches = readWatches()
const runs = readRuns()

let targets = []
if (args.query) {
  targets = [{ id: null, query: String(args.query), intervalMinutes: 0, enabled: true }]
} else if (args['watch-id']) {
  const target = watches.items.find((item) => item.id === String(args['watch-id']))
  if (!target) {
    console.error('watch not found')
    process.exit(1)
  }
  targets = [target]
} else if (args['all-due']) {
  targets = watches.items.filter(isDue)
} else {
  console.error('use --query, --watch-id, or --all-due')
  process.exit(1)
}

const runOutputs = []

for (const target of targets) {
  const query = target.query
  const fetchedPayload = fetchCandidates(query, sourceList)
  const fetched = fetchedPayload.candidates || []
  const deduped = dedupeCandidates(fetched)
  const ranked = rankCandidates(query, deduped)
  const selected = ranked.slice(0, limit)
  const runId = createId('run')
  const startedAt = new Date().toISOString()
  const analysisTemplatePath = getCachePath(`analysis-${runId}.json`)
  const analysisPromptPath = getCachePath(`analysis-${runId}.md`)
  const runRecord = {
    id: runId,
    query,
    watchId: target.id,
    status: 'pending_analysis',
    startedAt,
    completedAt: null,
    candidateCount: fetched.length,
    selectedCount: selected.length,
    summary: null,
    errors: fetchedPayload.errors || [],
    sourceStats: fetchedPayload.sourceStats || [],
    skippedSources: fetchedPayload.skippedSources || [],
    analysisTemplatePath,
    analysisPromptPath,
    candidates: selected,
  }

  fs.writeFileSync(analysisTemplatePath, JSON.stringify({
    summary: '',
    items: selected.map((candidate) => ({
      externalId: candidate.externalId,
      source: candidate.source,
      title: candidate.title,
      url: candidate.url,
      isRelevant: false,
      isAuthentic: false,
      shouldNotify: false,
      urgency: 50,
      confidence: 50,
      relevanceScore: 50,
      authenticityScore: 50,
      summary: '',
      reason: '',
      tags: [],
    })),
  }, null, 2))

  fs.writeFileSync(analysisPromptPath, [
    `# Analyze Run ${runId}`,
    '',
    `Query: ${query}`,
    '',
    'Task:',
    '- Review the staged candidates.',
    '- Keep only items that are genuinely relevant to the query.',
    '- Score urgency, confidence, relevance, and authenticity conservatively.',
    '- Use the JSON template file next to this prompt and fill it in.',
    '',
    'Output rules:',
    '- `summary` should describe the run at a high level.',
    '- Weakly related or indirect items should usually have `shouldNotify: false`.',
    '- If Twitter was skipped, do not treat that as a failure.',
    '',
    'Candidates:',
    JSON.stringify(selected, null, 2),
    '',
  ].join('\n'))

  runs.items.unshift(runRecord)
  runOutputs.push({
    runId,
    query,
    candidateCount: fetched.length,
    selectedCount: selected.length,
    errors: fetchedPayload.errors || [],
    sourceStats: fetchedPayload.sourceStats || [],
    skippedSources: fetchedPayload.skippedSources || [],
    candidates: selected,
    analysisInstructions: {
      nextStep: 'Analyze the staged candidates in chat, save a commit payload JSON file, then run commit-analysis.mjs.',
      commitSchemaReference: 'references/data-model.md',
      suggestedTemplateFile: analysisTemplatePath,
      suggestedPromptFile: analysisPromptPath,
    },
  })

  if (target.id) {
    const watch = watches.items.find((item) => item.id === target.id)
    if (watch) {
      watch.lastCheckedAt = startedAt
    }
  }
}

writeRuns(runs)
writeWatches(watches)

console.log(JSON.stringify({
  ok: true,
  runs: runOutputs,
}, null, 2))
