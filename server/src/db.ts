import fs from 'node:fs'
import path from 'node:path'

import Database from 'better-sqlite3'

import { config } from './config.js'
import {
  type DashboardData,
  type DiscoveryScope,
  type HotItemRecord,
  type MonitorTarget,
  type MonitorTargetKind,
  type RunRecord,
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

function mapDiscoveryScope(row: Record<string, unknown>): DiscoveryScope {
  return {
    id: Number(row.id),
    name: String(row.name),
    query: String(row.query),
    intervalMinutes: Number(row.interval_minutes),
    emailTo: row.email_to ? String(row.email_to) : null,
    enabled: Number(row.enabled) === 1,
    lastCheckedAt: row.last_checked_at ? String(row.last_checked_at) : null,
    createdAt: String(row.created_at),
  }
}

function mapHotItem(row: Record<string, unknown>): HotItemRecord {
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
    relevanceScore: Number(row.relevance_score),
    authenticityScore: Number(row.authenticity_score),
    urgency: Number(row.urgency),
    confidence: Number(row.confidence),
    summary: String(row.summary),
    reason: String(row.reason),
    tags: JSON.parse(String(row.tags)) as string[],
    emailSentAt: row.email_sent_at ? String(row.email_sent_at) : null,
    siteRead: Number(row.site_read) === 1,
    createdAt: String(row.created_at),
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

  listDiscoveryScopes(): DiscoveryScope[] {
    const rows = database.prepare('SELECT * FROM discovery_scopes ORDER BY created_at DESC').all() as Record<string, unknown>[]
    return rows.map(mapDiscoveryScope)
  },

  createDiscoveryScope(name: string, query: string, intervalMinutes: number, emailTo?: string | null): DiscoveryScope {
    const result = database
      .prepare(
        'INSERT INTO discovery_scopes (name, query, interval_minutes, email_to) VALUES (?, ?, ?, ?)',
      )
      .run(name.trim(), query.trim(), intervalMinutes, emailTo?.trim() || null)
    const row = database.prepare('SELECT * FROM discovery_scopes WHERE id = ?').get(result.lastInsertRowid) as Record<string, unknown>
    return mapDiscoveryScope(row)
  },

  deleteDiscoveryScope(id: number): void {
    database.prepare('DELETE FROM discovery_scopes WHERE id = ?').run(id)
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

    const scopeTargets = this.listDiscoveryScopes().filter((item) => item.enabled).map((item) => ({
      kind: 'scope' as const,
      id: item.id,
      label: item.name,
      query: item.query,
      intervalMinutes: item.intervalMinutes,
      emailTo: item.emailTo,
      lastCheckedAt: item.lastCheckedAt,
    }))

    return [...watchTargets, ...scopeTargets]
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
          input.relevanceScore,
          input.authenticityScore,
          input.urgency,
          input.confidence,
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
        input.relevanceScore,
        input.authenticityScore,
        input.urgency,
        input.confidence,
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
    const recentItemRows = database
      .prepare('SELECT * FROM hot_items ORDER BY created_at DESC LIMIT 30')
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
      discoveryScopes: this.listDiscoveryScopes(),
      recentItems: recentItemRows.map(mapHotItem),
      recentRuns: recentRunRows.map(mapRun),
      unreadSiteNotifications: Number(unreadRow.count),
    }
  },
}