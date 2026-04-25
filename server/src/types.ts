export type MonitorTargetKind = 'watch' | 'scope'

export interface WatchKeyword {
  id: number
  keyword: string
  intervalMinutes: number
  emailTo: string | null
  enabled: boolean
  lastCheckedAt: string | null
  createdAt: string
}

export interface DiscoveryScope {
  id: number
  name: string
  query: string
  intervalMinutes: number
  emailTo: string | null
  enabled: boolean
  lastCheckedAt: string | null
  createdAt: string
}

export interface CandidateItem {
  source: string
  externalId: string
  title: string
  snippet: string
  url: string
  publishedAt: string | null
  author: string | null
  rawPayload: Record<string, unknown>
}

export interface AnalysisResult {
  isRelevant: boolean
  isAuthentic: boolean
  shouldNotify: boolean
  urgency: number
  confidence: number
  relevanceScore: number
  authenticityScore: number
  summary: string
  reason: string
  tags: string[]
}

export interface MonitorTarget {
  kind: MonitorTargetKind
  id: number
  label: string
  query: string
  intervalMinutes: number
  emailTo: string | null
  lastCheckedAt: string | null
}

export interface HotItemRecord {
  id: number
  queryKind: MonitorTargetKind
  queryLabel: string
  source: string
  title: string
  snippet: string
  url: string
  author: string | null
  publishedAt: string | null
  relevanceScore: number
  authenticityScore: number
  urgency: number
  confidence: number
  socialHeatScore: number
  summary: string
  reason: string
  tags: string[]
  emailSentAt: string | null
  siteRead: boolean
  createdAt: string
}

export interface StoredHotItemRecord extends HotItemRecord {
  externalId: string
  rawPayload: Record<string, unknown>
}
export interface RunRecord {
  id: number
  targetKind: string
  targetLabel: string
  status: string
  resultCount: number
  insertedCount: number
  notifiedCount: number
  startedAt: string
  completedAt: string | null
  error: string | null
}

export interface DashboardData {
  configStatus: {
    openRouterReady: boolean
    openRouterMode: 'missing' | 'ready' | 'degraded'
    openRouterMessage: string | null
    openRouterLastCheckedAt: string | null
    smtpReady: boolean
    twitterReady: boolean
  }
  watchKeywords: WatchKeyword[]
  recentItems: HotItemRecord[]
  recentRuns: RunRecord[]
  unreadSiteNotifications: number
}

export interface MonitorRunSummary {
  scannedTargets: number
  results: number
  inserted: number
  notified: number
  errors: string[]
}