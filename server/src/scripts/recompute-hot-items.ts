import { repository } from '../db.js'
import { analyzeCandidate } from '../services/openrouter.js'
import { shouldPersistCandidate } from '../services/monitor.js'
import { type CandidateItem, type MonitorTarget, type StoredHotItemRecord } from '../types.js'

function buildTargetFromHotItem(item: StoredHotItemRecord): MonitorTarget {
  return {
    kind: item.queryKind,
    id: 0,
    label: item.queryLabel,
    query: item.queryLabel,
    intervalMinutes: 60,
    emailTo: null,
    lastCheckedAt: null,
  }
}

function buildCandidateFromHotItem(item: StoredHotItemRecord): CandidateItem {
  return {
    source: item.source,
    externalId: item.externalId,
    title: item.title,
    snippet: item.snippet,
    url: item.url,
    publishedAt: item.publishedAt,
    author: item.author,
    rawPayload: item.rawPayload,
  }
}

async function main() {
  repository.cleanupExpiredHotItems('recompute-hot-items')

  const items = repository.listStoredHotItems()
  let updated = 0
  let deleted = 0
  let kept = 0
  let rejectedNotRelevant = 0
  let rejectedNotAuthentic = 0
  let rejectedLowSignal = 0

  for (const item of items) {
    const target = buildTargetFromHotItem(item)
    const candidate = buildCandidateFromHotItem(item)
    const analysis = await analyzeCandidate(target, candidate)

    if (!analysis.isRelevant || !analysis.isAuthentic) {
      if (!analysis.isRelevant) {
        rejectedNotRelevant += 1
      }
      if (!analysis.isAuthentic) {
        rejectedNotAuthentic += 1
      }

      repository.deleteHotItem(item.id)
      deleted += 1
      continue
    }

    if (!shouldPersistCandidate(candidate, analysis)) {
      rejectedLowSignal += 1
      repository.deleteHotItem(item.id)
      deleted += 1
      continue
    }

    repository.upsertHotItem({
      queryKind: item.queryKind,
      queryLabel: item.queryLabel,
      source: item.source,
      externalId: item.externalId,
      title: item.title,
      snippet: item.snippet,
      url: item.url,
      author: item.author,
      publishedAt: item.publishedAt,
      relevanceScore: analysis.relevanceScore,
      authenticityScore: analysis.authenticityScore,
      urgency: analysis.urgency,
      confidence: analysis.confidence,
      summary: analysis.summary,
      reason: analysis.reason,
      tags: analysis.tags,
      rawPayload: item.rawPayload,
    })

    updated += 1
    kept += 1
  }

  const remaining = repository.listStoredHotItems().length

  console.log(JSON.stringify({
    scanned: items.length,
    updated,
    kept,
    deleted,
    rejectedNotRelevant,
    rejectedNotAuthentic,
    rejectedLowSignal,
    remaining,
  }, null, 2))
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})