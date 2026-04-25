import { repository } from '../db.js'
import { analyzeCandidate } from './openrouter.js'
import { sendEmailNotification } from './notifier.js'
import { fetchCandidates } from './sources.js'
import { type CandidateItem, type MonitorRunSummary, type MonitorTarget } from '../types.js'

const sourceBaseWeights: Record<string, number> = {
  'Google News': 45,
  'Bing News': 40,
  'Official Blogs': 40,
  'Hacker News': 35,
  Twitter: 28,
  Reddit: 25,
  YouTube: 18,
  Google: 16,
  Sogou: 12,
  DuckDuckGo: 10,
  Weibo: 10,
  Bilibili: 8,
}

const PRE_LLM_CANDIDATE_LIMIT = 30
const STRICT_FRESHNESS_SOURCES = new Set(['Twitter', 'Google News', 'Bing News', 'Official Blogs', 'Hacker News', 'Reddit', 'YouTube', 'Bilibili', 'Sogou', 'Weibo'])
const CONVERSATIONAL_SOURCES = new Set(['Twitter', 'Reddit', 'Weibo', 'Bilibili'])
const MIN_CONVERSATIONAL_URGENCY = 35

function normalizeSimilarityText(value: string): string {
  return value
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}

function buildSimilarityTokens(value: string): string[] {
  const normalized = normalizeSimilarityText(value)
  if (!normalized) {
    return []
  }

  if (/[\u3400-\u9fff\uf900-\ufaff]/.test(normalized)) {
    const compact = normalized.replace(/\s+/g, '')
    if (compact.length <= 3) {
      return [compact]
    }

    const grams = new Set<string>()
    for (let index = 0; index <= compact.length - 3; index += 1) {
      grams.add(compact.slice(index, index + 3))
    }
    return [...grams]
  }

  return [...new Set(normalized.split(' ').filter((token) => token.length >= 3))]
}

function computeJaccardSimilarity(left: string[], right: string[]): number {
  if (left.length === 0 || right.length === 0) {
    return 0
  }

  const leftSet = new Set(left)
  const rightSet = new Set(right)
  let intersection = 0

  for (const token of leftSet) {
    if (rightSet.has(token)) {
      intersection += 1
    }
  }

  const union = new Set([...leftSet, ...rightSet]).size
  return union === 0 ? 0 : intersection / union
}

function isNearDuplicateCandidate(left: CandidateItem, right: CandidateItem): boolean {
  if (left.url && right.url && left.url === right.url) {
    return true
  }

  const leftTitleTokens = buildSimilarityTokens(left.title)
  const rightTitleTokens = buildSimilarityTokens(right.title)
  const leftBodyTokens = buildSimilarityTokens(`${left.title} ${left.snippet}`)
  const rightBodyTokens = buildSimilarityTokens(`${right.title} ${right.snippet}`)

  const titleSimilarity = computeJaccardSimilarity(leftTitleTokens, rightTitleTokens)
  const bodySimilarity = computeJaccardSimilarity(leftBodyTokens, rightBodyTokens)

  return titleSimilarity >= 0.82 || (titleSimilarity >= 0.6 && bodySimilarity >= 0.72)
}

function dedupeRankedCandidates(
  rankedCandidates: Array<{ candidate: CandidateItem; score: number }>,
): Array<{ candidate: CandidateItem; score: number }> {
  const selected: Array<{ candidate: CandidateItem; score: number }> = []

  for (const entry of rankedCandidates) {
    const duplicated = selected.some((kept) => isNearDuplicateCandidate(kept.candidate, entry.candidate))
    if (!duplicated) {
      selected.push(entry)
    }
  }

  return selected
}

function getAgeHours(publishedAt: string | null): number | null {
  if (!publishedAt) {
    return null
  }

  const timestamp = new Date(publishedAt).getTime()
  if (Number.isNaN(timestamp)) {
    return null
  }

  return (Date.now() - timestamp) / 3_600_000
}

function getFreshnessWindowHours(source: string): number {
  if (source === 'Twitter') {
    return 72
  }

  if (source === 'Google News' || source === 'Bing News' || source === 'Official Blogs') {
    return 24 * 7
  }

  if (source === 'Reddit' || source === 'Hacker News' || source === 'YouTube' || source === 'Bilibili' || source === 'Weibo') {
    return 24 * 10
  }

  return 24 * 7
}

function getFreshnessScore(source: string, publishedAt: string | null): number {
  const ageHours = getAgeHours(publishedAt)
  if (ageHours === null) {
    return 4
  }

  const freshnessWindowHours = getFreshnessWindowHours(source)
  if (ageHours > freshnessWindowHours) {
    return -80
  }

  if (source === 'Twitter') {
    if (ageHours <= 6) {
      return 22
    }
    if (ageHours <= 24) {
      return 14
    }
    return 6
  }

  if (ageHours <= 24) {
    return 16
  }
  if (ageHours <= 72) {
    return 10
  }
  return 4
}

function scoreCandidate(query: string, candidate: CandidateItem): number {
  const tokens = query
    .toLowerCase()
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean)
  const content = `${candidate.title} ${candidate.snippet}`.toLowerCase()
  const matches = tokens.filter((token) => content.includes(token)).length
  const baseScore = matches * 25 + Math.min(candidate.title.length / 3, 20)
  const sourceWeight = sourceBaseWeights[candidate.source] || 0
  const freshnessScore = getFreshnessScore(candidate.source, candidate.publishedAt)
  const twitterQuality = (() => {
    if (candidate.source !== 'Twitter') {
      return 0
    }

    const quality = (candidate.rawPayload.sourceQuality || {}) as {
      priorityScore?: unknown
      isPriorityAuthor?: unknown
    }

    const priorityScore = typeof quality.priorityScore === 'number' ? quality.priorityScore : 0
    const priorityAuthorBoost = quality.isPriorityAuthor === true ? 25 : 0
    return Math.min(priorityScore, 160) + priorityAuthorBoost
  })()
  const redditQuality = (() => {
    if (candidate.source !== 'Reddit') {
      return 0
    }

    const score = typeof candidate.rawPayload.score === 'number' ? candidate.rawPayload.score : 0
    const comments = typeof candidate.rawPayload.num_comments === 'number' ? candidate.rawPayload.num_comments : 0
    return Math.min(score, 30) + Math.min(comments * 2, 20)
  })()

  return baseScore + sourceWeight + freshnessScore + twitterQuality + redditQuality
}

function isFreshCandidate(candidate: CandidateItem): boolean {
  if (!candidate.publishedAt) {
    return !STRICT_FRESHNESS_SOURCES.has(candidate.source)
  }

  const ageHours = getAgeHours(candidate.publishedAt)
  if (ageHours === null) {
    return true
  }

  return ageHours <= getFreshnessWindowHours(candidate.source)
}

function shouldPersistCandidate(candidate: CandidateItem, analysis: {
  isRelevant: boolean
  isAuthentic: boolean
  shouldNotify: boolean
  urgency: number
}): boolean {
  if (!analysis.isRelevant || !analysis.isAuthentic) {
    return false
  }

  if (
    CONVERSATIONAL_SOURCES.has(candidate.source)
    && !analysis.shouldNotify
    && analysis.urgency < MIN_CONVERSATIONAL_URGENCY
  ) {
    return false
  }

  return true
}

function isDue(lastCheckedAt: string | null, intervalMinutes: number): boolean {
  if (!lastCheckedAt) {
    return true
  }
  const elapsed = Date.now() - new Date(lastCheckedAt).getTime()
  return elapsed >= intervalMinutes * 60_000
}

function logMonitor(message: string, details?: Record<string, unknown>) {
  const prefix = '[monitor]'
  if (!details) {
    console.log(prefix, message)
    return
  }

  console.log(prefix, message, JSON.stringify(details))
}

function countCandidatesBySource(candidates: Array<{ candidate: { source: string } }> | Array<{ source: string }>) {
  return candidates.reduce<Record<string, number>>((accumulator, current) => {
    const source = 'candidate' in current ? current.candidate.source : current.source
    accumulator[source] = (accumulator[source] || 0) + 1
    return accumulator
  }, {})
}

export async function runTarget(target: MonitorTarget): Promise<{ results: number; inserted: number; notified: number }> {
  const runId = repository.createRun(target.kind, target.label)

  try {
    repository.cleanupExpiredHotItems('monitor-run')

    logMonitor('scan started', {
      targetKind: target.kind,
      targetLabel: target.label,
      query: target.query,
      intervalMinutes: target.intervalMinutes,
    })

    const candidates = await fetchCandidates(target.query)
    const freshCandidates = candidates.filter((candidate) => isFreshCandidate(candidate))
    const rankedCandidates = freshCandidates
      .map((candidate) => ({
        candidate,
        score: scoreCandidate(target.query, candidate),
      }))
      .sort((left, right) => right.score - left.score)
    const dedupedRankedCandidatesAll = dedupeRankedCandidates(rankedCandidates)
    const dedupedRankedCandidates = dedupedRankedCandidatesAll
      .slice(0, PRE_LLM_CANDIDATE_LIMIT)

    const rankedBySource = countCandidatesBySource(dedupedRankedCandidates)

    logMonitor('candidates staged', {
      targetLabel: target.label,
      fetched: candidates.length,
      freshnessDropped: candidates.length - freshCandidates.length,
      fresh: freshCandidates.length,
      dedupedAway: rankedCandidates.length - dedupedRankedCandidatesAll.length,
      keptAfterDedup: dedupedRankedCandidatesAll.length,
      trimmedByLimit: Math.max(0, dedupedRankedCandidatesAll.length - dedupedRankedCandidates.length),
      ranked: dedupedRankedCandidates.length,
      bySource: rankedBySource,
    })

    let inserted = 0
    let updated = 0
    let notified = 0
    let accepted = 0
    let analyzed = 0
    let rejectedNotRelevant = 0
    let rejectedNotAuthentic = 0
    let rejectedBoth = 0
    let rejectedLowSignal = 0
    const acceptedBySource: Record<string, number> = {}

    for (const { candidate } of dedupedRankedCandidates) {
      analyzed += 1
      const analysis = await analyzeCandidate(target, candidate)
      if (!analysis.isRelevant || !analysis.isAuthentic) {
        if (!analysis.isRelevant && !analysis.isAuthentic) {
          rejectedBoth += 1
        } else if (!analysis.isRelevant) {
          rejectedNotRelevant += 1
        } else {
          rejectedNotAuthentic += 1
        }
        continue
      }

      if (!shouldPersistCandidate(candidate, analysis)) {
        rejectedLowSignal += 1
        continue
      }

      accepted += 1
      acceptedBySource[candidate.source] = (acceptedBySource[candidate.source] || 0) + 1

      const upserted = repository.upsertHotItem({
        queryKind: target.kind,
        queryLabel: target.label,
        source: candidate.source,
        externalId: candidate.externalId,
        title: candidate.title,
        snippet: candidate.snippet,
        url: candidate.url,
        author: candidate.author,
        publishedAt: candidate.publishedAt,
        relevanceScore: analysis.relevanceScore,
        authenticityScore: analysis.authenticityScore,
        urgency: analysis.urgency,
        confidence: analysis.confidence,
        summary: analysis.summary,
        reason: analysis.reason,
        tags: analysis.tags,
        rawPayload: candidate.rawPayload,
      })

      if (upserted.inserted) {
        inserted += 1
      } else {
        updated += 1
      }

      if (analysis.shouldNotify && !upserted.item.emailSentAt) {
        const emailSent = await sendEmailNotification(upserted.item, target.emailTo)
        if (emailSent) {
          repository.markEmailSent(upserted.item.id, new Date().toISOString())
          notified += 1
        }
      }
    }

    repository.updateTargetCheckedAt(target)
    repository.finishRun(runId, 'success', dedupedRankedCandidates.length, inserted, notified)
    logMonitor('candidates analyzed', {
      targetLabel: target.label,
      analyzed,
      rejectedNotRelevant,
      rejectedNotAuthentic,
      rejectedBoth,
      rejectedLowSignal,
      accepted,
    })
    logMonitor('scan finished', {
      targetLabel: target.label,
      ranked: dedupedRankedCandidates.length,
      accepted,
      acceptedBySource,
      inserted,
      updated,
      notified,
    })
    return { results: rankedCandidates.length, inserted, notified }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown monitor error'
    repository.finishRun(runId, 'failed', 0, 0, 0, message)
    logMonitor('scan failed', {
      targetLabel: target.label,
      error: message,
    })
    throw error
  }
}

export async function runMonitor(options?: {
  kind?: MonitorTarget['kind'] | 'all'
  id?: number
  dueOnly?: boolean
}): Promise<MonitorRunSummary> {
  const targets = repository.listTargets().filter((target) => {
    if (options?.kind && options.kind !== 'all' && target.kind !== options.kind) {
      return false
    }
    if (options?.id && target.id !== options.id) {
      return false
    }
    if (options?.dueOnly) {
      return isDue(target.lastCheckedAt, target.intervalMinutes)
    }
    return true
  })

  const summary: MonitorRunSummary = {
    scannedTargets: targets.length,
    results: 0,
    inserted: 0,
    notified: 0,
    errors: [],
  }

  logMonitor('monitor run started', {
    requestedKind: options?.kind || 'all',
    dueOnly: Boolean(options?.dueOnly),
    targetCount: targets.length,
  })

  for (const target of targets) {
    try {
      const result = await runTarget(target)
      summary.results += result.results
      summary.inserted += result.inserted
      summary.notified += result.notified
    } catch (error) {
      summary.errors.push(error instanceof Error ? `${target.label}: ${error.message}` : `${target.label}: unknown error`)
    }
  }

  logMonitor('monitor run finished', {
    scannedTargets: summary.scannedTargets,
    results: summary.results,
    inserted: summary.inserted,
    notified: summary.notified,
    errors: summary.errors,
  })

  return summary
}