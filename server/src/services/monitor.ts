import { repository } from '../db.js'
import { analyzeCandidate } from './openrouter.js'
import { sendEmailNotification } from './notifier.js'
import { fetchCandidates } from './sources.js'
import { type MonitorRunSummary, type MonitorTarget } from '../types.js'

function scoreCandidate(query: string, title: string, snippet: string): number {
  const tokens = query
    .toLowerCase()
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean)
  const content = `${title} ${snippet}`.toLowerCase()
  const matches = tokens.filter((token) => content.includes(token)).length
  return matches * 25 + Math.min(title.length / 3, 20)
}

function isFreshCandidate(publishedAt: string | null): boolean {
  if (!publishedAt) {
    return true
  }

  const timestamp = new Date(publishedAt).getTime()
  if (Number.isNaN(timestamp)) {
    return true
  }

  return Date.now() - timestamp <= 1000 * 60 * 60 * 24 * 30
}

function isDue(lastCheckedAt: string | null, intervalMinutes: number): boolean {
  if (!lastCheckedAt) {
    return true
  }
  const elapsed = Date.now() - new Date(lastCheckedAt).getTime()
  return elapsed >= intervalMinutes * 60_000
}

export async function runTarget(target: MonitorTarget): Promise<{ results: number; inserted: number; notified: number }> {
  const runId = repository.createRun(target.kind, target.label)

  try {
    const candidates = await fetchCandidates(target.query)
    const rankedCandidates = candidates
      .filter((candidate) => isFreshCandidate(candidate.publishedAt))
      .map((candidate) => ({
        candidate,
        score: scoreCandidate(target.query, candidate.title, candidate.snippet),
      }))
      .sort((left, right) => right.score - left.score)
      .slice(0, 8)

    let inserted = 0
    let notified = 0

    for (const { candidate } of rankedCandidates) {
      const analysis = await analyzeCandidate(target, candidate)
      if (!analysis.isRelevant || !analysis.isAuthentic) {
        continue
      }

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
    repository.finishRun(runId, 'success', rankedCandidates.length, inserted, notified)
    return { results: rankedCandidates.length, inserted, notified }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown monitor error'
    repository.finishRun(runId, 'failed', 0, 0, 0, message)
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

  return summary
}