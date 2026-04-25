import fs from 'node:fs'
import path from 'node:path'

import Database from 'better-sqlite3'

import { config } from './config.js'
import {
  type DashboardData,
  type HotItemRecord,
  type MonitorTarget,
  type MonitorTargetKind,
  type RunRecord,
  type StoredHotItemRecord,
  type WatchKeyword,
} from './types.js'

const databaseDir = path.dirname(config.databasePath)
fs.mkdirSync(databaseDir, { recursive: true })

const database = new Database(config.databasePath)
database.pragma('journal_mode = WAL')
database.pragma('synchronous = NORMAL')

database.exec(`
  CREATE TABLE IF NOT EXISTS watch_keywords (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    keyword TEXT NOT NULL UNIQUE,
    interval_minutes INTEGER NOT NULL DEFAULT 15,
    email_to TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    last_checked_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS discovery_scopes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    query TEXT NOT NULL UNIQUE,
    interval_minutes INTEGER NOT NULL DEFAULT 30,
    email_to TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    last_checked_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS hot_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    query_kind TEXT NOT NULL,
    query_label TEXT NOT NULL,
    source TEXT NOT NULL,
    external_id TEXT NOT NULL,
    title TEXT NOT NULL,
    snippet TEXT NOT NULL,
    url TEXT NOT NULL,
    author TEXT,
    published_at TEXT,
    relevance_score REAL NOT NULL,
    authenticity_score REAL NOT NULL,
    urgency REAL NOT NULL,
    confidence REAL NOT NULL,
    summary TEXT NOT NULL,
    reason TEXT NOT NULL,
    tags TEXT NOT NULL,
    email_sent_at TEXT,
    site_read INTEGER NOT NULL DEFAULT 0,
    raw_payload TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(query_kind, query_label, source, external_id)
  );

  CREATE TABLE IF NOT EXISTS monitor_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    target_kind TEXT NOT NULL,
    target_label TEXT NOT NULL,
    status TEXT NOT NULL,
    result_count INTEGER NOT NULL DEFAULT 0,
    inserted_count INTEGER NOT NULL DEFAULT 0,
    notified_count INTEGER NOT NULL DEFAULT 0,
    started_at TEXT NOT NULL,
    completed_at TEXT,
    error TEXT
  );
`)

function mapWatchKeyword(row: Record<string, unknown>): WatchKeyword {
  return {
    id: Number(row.id),
    keyword: String(row.keyword),
    intervalMinutes: Number(row.interval_minutes),
    emailTo: row.email_to ? String(row.email_to) : null,
    enabled: Number(row.enabled) === 1,
    lastCheckedAt: row.last_checked_at ? String(row.last_checked_at) : null,
    createdAt: String(row.created_at),
  }
}

function readNestedValue(root: unknown, path: string[]): unknown {
  let current = root

  for (const key of path) {
    if (!current || typeof current !== 'object' || !(key in current)) {
      return null
    }
    current = (current as Record<string, unknown>)[key]
  }

  return current
}

function parseMetricNumber(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0
  }

  if (typeof value !== 'string') {
    return 0
  }

  const normalized = value.replace(/,/g, '').trim().toLowerCase()
  if (!normalized) {
    return 0
  }

  const matched = normalized.match(/([\d.]+)\s*([kmb]|万|亿)?/i)
  if (!matched) {
    return 0
  }

  const base = Number(matched[1])
  if (Number.isNaN(base)) {
    return 0
  }

  const unit = matched[2]
  if (unit === 'k') {
    return base * 1_000
  }
  if (unit === 'm') {
    return base * 1_000_000
  }
  if (unit === 'b') {
    return base * 1_000_000_000
  }
  if (unit === '万') {
    return base * 10_000
  }
  if (unit === '亿') {
    return base * 100_000_000
  }

  return base
}

function getYouTubeText(value: unknown): string {
  if (typeof value === 'string') {
    return value
  }

  if (!value || typeof value !== 'object') {
    return ''
  }

  const record = value as {
    simpleText?: unknown
    runs?: Array<{ text?: unknown }>
  }

  if (typeof record.simpleText === 'string') {
    return record.simpleText
  }

  if (Array.isArray(record.runs)) {
    return record.runs
      .map((item) => (typeof item.text === 'string' ? item.text : ''))
      .join(' ')
      .trim()
  }

  return ''
}

function computeSocialHeatScore(source: string, rawPayloadText: string): number {
  let payload: Record<string, unknown>

  try {
    payload = JSON.parse(rawPayloadText) as Record<string, unknown>
  } catch {
    return 0
  }

  const normalize = (value: number) => Math.log10(Math.max(value, 1)) * 20

  if (source === 'Twitter') {
    const likes = parseMetricNumber(payload.likeCount)
    const reposts = parseMetricNumber(payload.retweetCount)
    const replies = parseMetricNumber(payload.replyCount)
    const quotes = parseMetricNumber(payload.quoteCount)
    const views = parseMetricNumber(payload.viewCount)
    return Math.round(
      normalize(likes) * 0.28
      + normalize(reposts) * 0.24
      + normalize(replies) * 0.16
      + normalize(quotes) * 0.14
      + normalize(views) * 0.18,
    )
  }

  if (source === 'Reddit') {
    const score = parseMetricNumber(payload.score)
    const comments = parseMetricNumber(payload.num_comments)
    return Math.round(normalize(score) * 0.62 + normalize(comments) * 0.38)
  }

  if (source === 'Bilibili') {
    const plays = parseMetricNumber(payload.play)
    return Math.round(normalize(plays))
  }

  if (source === 'YouTube') {
    const viewText = getYouTubeText(readNestedValue(payload, ['viewCountText']))
    return Math.round(normalize(parseMetricNumber(viewText)))
  }

  return 0
}

function mapHotItem(row: Record<string, unknown>): HotItemRecord {
  const rawPayloadText = String(row.raw_payload || '{}')

  const clampScore = (value: unknown) => {
    const numeric = Number(value)
    if (Number.isNaN(numeric)) {
      return 0
    }

    return Math.max(0, Math.min(100, numeric))
  }

  return {
    id: Number(row.id),
    queryKind: row.query_kind as MonitorTargetKind,
    queryLabel: String(row.query_label),
    source: String(row.source),
    title: String(row.title),
    snippet: String(row.snippet),
    url: String(row.url),
    author: row.author ? String(row.author) : null,
    publishedAt: row.published_at ? String(row.published_at) : null,
    relevanceScore: clampScore(row.relevance_score),
    authenticityScore: clampScore(row.authenticity_score),
    urgency: clampScore(row.urgency),
    confidence: clampScore(row.confidence),
    socialHeatScore: computeSocialHeatScore(String(row.source), rawPayloadText),
    summary: String(row.summary),
    reason: String(row.reason),
    tags: JSON.parse(String(row.tags)) as string[],
    emailSentAt: row.email_sent_at ? String(row.email_sent_at) : null,
    siteRead: Number(row.site_read) === 1,
    createdAt: String(row.created_at),
  }
}

function mapStoredHotItem(row: Record<string, unknown>): StoredHotItemRecord {
  const base = mapHotItem(row)

  let rawPayload: Record<string, unknown> = {}
  try {
    rawPayload = JSON.parse(String(row.raw_payload || '{}')) as Record<string, unknown>
  } catch {
    rawPayload = {}
  }

  return {
    ...base,
    externalId: String(row.external_id),
    rawPayload,
  }
}
function mapRun(row: Record<string, unknown>): RunRecord {
  return {
    id: Number(row.id),
    targetKind: String(row.target_kind),
    targetLabel: String(row.target_label),
    status: String(row.status),
    resultCount: Number(row.result_count),
    insertedCount: Number(row.inserted_count),
    notifiedCount: Number(row.notified_count),
    startedAt: String(row.started_at),
    completedAt: row.completed_at ? String(row.completed_at) : null,
    error: row.error ? String(row.error) : null,
  }
}

export const repository = {
  cleanupExpiredHotItems(trigger = 'unknown'): number {
    const result = database
      .prepare("DELETE FROM hot_items WHERE julianday(created_at) <= julianday('now', '-5 days')")
      .run()

    if (result.changes > 0) {
      console.log('[cleanup]', JSON.stringify({
        target: 'hot_items',
        trigger,
        expiredDays: 5,
        deleted: result.changes,
      }))
    }

    return result.changes
  },

  listWatchKeywords(): WatchKeyword[] {
    const rows = database.prepare('SELECT * FROM watch_keywords ORDER BY created_at DESC').all() as Record<string, unknown>[]
    return rows.map(mapWatchKeyword)
  },

  createWatchKeyword(keyword: string, intervalMinutes: number, emailTo?: string | null): WatchKeyword {
    const result = database
      .prepare(
        'INSERT INTO watch_keywords (keyword, interval_minutes, email_to) VALUES (?, ?, ?)',
      )
      .run(keyword.trim(), intervalMinutes, emailTo?.trim() || null)
    const row = database.prepare('SELECT * FROM watch_keywords WHERE id = ?').get(result.lastInsertRowid) as Record<string, unknown>
    return mapWatchKeyword(row)
  },

  deleteWatchKeyword(id: number): void {
    database.prepare('DELETE FROM watch_keywords WHERE id = ?').run(id)
  },

  setWatchKeywordEnabled(id: number, enabled: boolean): WatchKeyword {
    database
      .prepare('UPDATE watch_keywords SET enabled = ? WHERE id = ?')
      .run(enabled ? 1 : 0, id)
    const row = database.prepare('SELECT * FROM watch_keywords WHERE id = ?').get(id) as Record<string, unknown> | undefined
    if (!row) {
      throw new Error('watch keyword not found')
    }
    return mapWatchKeyword(row)
  },

  listTargets(): MonitorTarget[] {
    const watchTargets = this.listWatchKeywords().filter((item) => item.enabled).map((item) => ({
      kind: 'watch' as const,
      id: item.id,
      label: item.keyword,
      query: item.keyword,
      intervalMinutes: item.intervalMinutes,
      emailTo: item.emailTo,
      lastCheckedAt: item.lastCheckedAt,
    }))

    return watchTargets
  },

  listStoredHotItems(): StoredHotItemRecord[] {
    const rows = database
      .prepare('SELECT * FROM hot_items ORDER BY created_at DESC')
      .all() as Record<string, unknown>[]

    return rows.map(mapStoredHotItem)
  },

  upsertHotItem(input: {
    queryKind: MonitorTargetKind
    queryLabel: string
    source: string
    externalId: string
    title: string
    snippet: string
    url: string
    author: string | null
    publishedAt: string | null
    relevanceScore: number
    authenticityScore: number
    urgency: number
    confidence: number
    summary: string
    reason: string
    tags: string[]
    rawPayload: Record<string, unknown>
  }): { item: HotItemRecord; inserted: boolean } {
    const relevanceScore = Math.max(0, Math.min(100, input.relevanceScore))
    const authenticityScore = Math.max(0, Math.min(100, input.authenticityScore))
    const urgency = Math.max(0, Math.min(100, input.urgency))
    const confidence = Math.max(0, Math.min(100, input.confidence))

    const existing = database
      .prepare(
        'SELECT id FROM hot_items WHERE query_kind = ? AND query_label = ? AND source = ? AND external_id = ?',
      )
      .get(input.queryKind, input.queryLabel, input.source, input.externalId) as Record<string, unknown> | undefined

    if (existing) {
      database
        .prepare(
          `UPDATE hot_items
           SET title = ?, snippet = ?, url = ?, author = ?, published_at = ?,
               relevance_score = ?, authenticity_score = ?, urgency = ?, confidence = ?,
               summary = ?, reason = ?, tags = ?, raw_payload = ?
           WHERE id = ?`,
        )
        .run(
          input.title,
          input.snippet,
          input.url,
          input.author,
          input.publishedAt,
          relevanceScore,
          authenticityScore,
          urgency,
          confidence,
          input.summary,
          input.reason,
          JSON.stringify(input.tags),
          JSON.stringify(input.rawPayload),
          existing.id,
        )
      const row = database.prepare('SELECT * FROM hot_items WHERE id = ?').get(existing.id) as Record<string, unknown>
      return { item: mapHotItem(row), inserted: false }
    }

    const result = database
      .prepare(
        `INSERT INTO hot_items (
          query_kind, query_label, source, external_id, title, snippet, url, author,
          published_at, relevance_score, authenticity_score, urgency, confidence,
          summary, reason, tags, raw_payload
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.queryKind,
        input.queryLabel,
        input.source,
        input.externalId,
        input.title,
        input.snippet,
        input.url,
        input.author,
        input.publishedAt,
        relevanceScore,
        authenticityScore,
        urgency,
        confidence,
        input.summary,
        input.reason,
        JSON.stringify(input.tags),
        JSON.stringify(input.rawPayload),
      )
    const row = database.prepare('SELECT * FROM hot_items WHERE id = ?').get(result.lastInsertRowid) as Record<string, unknown>
    return { item: mapHotItem(row), inserted: true }
  },

  markEmailSent(id: number, sentAt: string): void {
    database.prepare('UPDATE hot_items SET email_sent_at = ? WHERE id = ?').run(sentAt, id)
  },

  deleteHotItem(id: number): void {
    database.prepare('DELETE FROM hot_items WHERE id = ?').run(id)
  },

  markAllSiteRead(): void {
    database.prepare('UPDATE hot_items SET site_read = 1 WHERE site_read = 0').run()
  },

  updateTargetCheckedAt(target: MonitorTarget): void {
    const table = target.kind === 'watch' ? 'watch_keywords' : 'discovery_scopes'
    database.prepare(`UPDATE ${table} SET last_checked_at = ? WHERE id = ?`).run(new Date().toISOString(), target.id)
  },

  createRun(targetKind: string, targetLabel: string): number {
    const result = database
      .prepare(
        'INSERT INTO monitor_runs (target_kind, target_label, status, started_at) VALUES (?, ?, ?, ?)',
      )
      .run(targetKind, targetLabel, 'running', new Date().toISOString())
    return Number(result.lastInsertRowid)
  },

  finishRun(id: number, status: string, resultCount: number, insertedCount: number, notifiedCount: number, error?: string): void {
    database
      .prepare(
        `UPDATE monitor_runs
         SET status = ?, result_count = ?, inserted_count = ?, notified_count = ?, completed_at = ?, error = ?
         WHERE id = ?`,
      )
      .run(status, resultCount, insertedCount, notifiedCount, new Date().toISOString(), error || null, id)
  },

  getDashboard(configStatus: DashboardData['configStatus']): DashboardData {
    this.cleanupExpiredHotItems('dashboard-read')

    const recentItemRows = database
      .prepare('SELECT * FROM hot_items ORDER BY created_at DESC')
      .all() as Record<string, unknown>[]
    const recentRunRows = database
      .prepare('SELECT * FROM monitor_runs ORDER BY started_at DESC LIMIT 10')
      .all() as Record<string, unknown>[]
    const unreadRow = database
      .prepare('SELECT COUNT(*) AS count FROM hot_items WHERE site_read = 0')
      .get() as Record<string, unknown>

    return {
      configStatus,
      watchKeywords: this.listWatchKeywords(),
      recentItems: recentItemRows.map(mapHotItem),
      recentRuns: recentRunRows.map(mapRun),
      unreadSiteNotifications: Number(unreadRow.count),
    }
  },
}