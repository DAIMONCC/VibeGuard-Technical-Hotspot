export interface DashboardData {
  configStatus: {
    openRouterReady: boolean
    openRouterMode: 'missing' | 'ready' | 'degraded'
    openRouterMessage: string | null
    openRouterLastCheckedAt: string | null
    smtpReady: boolean
    twitterReady: boolean
  }
  unreadSiteNotifications: number
  watchKeywords: Array<{
    id: number
    keyword: string
    intervalMinutes: number
    emailTo: string | null
    lastCheckedAt: string | null
    createdAt: string
  }>
  discoveryScopes: Array<{
    id: number
    name: string
    query: string
    intervalMinutes: number
    emailTo: string | null
    lastCheckedAt: string | null
    createdAt: string
  }>
  recentItems: Array<{
    id: number
    queryKind: 'watch' | 'scope'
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
    summary: string
    reason: string
    tags: string[]
    emailSentAt: string | null
    siteRead: boolean
    createdAt: string
  }>
  recentRuns: Array<{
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
  }>
}

async function request<T>(input: string, init?: RequestInit): Promise<T> {
  const response = await fetch(input, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    ...init,
  })

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { message?: string } | null
    throw new Error(payload?.message || `Request failed with ${response.status}`)
  }

  if (response.status === 204) {
    return undefined as T
  }

  return (await response.json()) as T
}

export const api = {
  getDashboard() {
    return request<DashboardData>('/api/dashboard')
  },
  createWatchKeyword(payload: { keyword: string; intervalMinutes: number; emailTo?: string }) {
    return request('/api/watch-keywords', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  deleteWatchKeyword(id: number) {
    return request(`/api/watch-keywords/${id}`, { method: 'DELETE' })
  },
  createDiscoveryScope(payload: { name: string; query: string; intervalMinutes: number; emailTo?: string }) {
    return request('/api/discovery-scopes', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  deleteDiscoveryScope(id: number) {
    return request(`/api/discovery-scopes/${id}`, { method: 'DELETE' })
  },
  runNow(kind: 'watch' | 'scope' | 'all' = 'all') {
    return request<{ ok: true; summary: { scannedTargets: number; results: number; inserted: number; notified: number; errors: string[] } }>('/api/jobs/run-now', {
      method: 'POST',
      body: JSON.stringify({ kind }),
    })
  },
  markAllRead() {
    return request('/api/notifications/read-all', { method: 'POST' })
  },
}