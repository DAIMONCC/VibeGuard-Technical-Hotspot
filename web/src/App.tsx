import { startTransition, useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { NavLink, Navigate, Route, Routes } from 'react-router-dom'

import { api, type DashboardData } from './api'
import { Spotlight } from './components/ui/spotlight'
import './App.css'

const initialDashboard: DashboardData = {
  configStatus: {
    openRouterReady: false,
    openRouterMode: 'missing',
    openRouterMessage: null,
    openRouterLastCheckedAt: null,
    smtpReady: false,
    twitterReady: false,
  },
  unreadSiteNotifications: 0,
  watchKeywords: [],
  recentItems: [],
  recentRuns: [],
}

type ScanReportItem = DashboardData['recentItems'][number]
type HotToastItem = {
  id: string
  item: DashboardData['recentItems'][number]
}

function formatTime(value: string | null) {
  if (!value) {
    return '未执行'
  }

  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
}

function normalizeCardText(value: string | null | undefined) {
  return (value || '').replace(/\s+/g, ' ').trim()
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function formatHotTitle(title: string, source: string) {
  const normalizedTitle = normalizeCardText(title)
  const normalizedSource = normalizeCardText(source)

  if (!normalizedTitle) {
    return '未命名热点'
  }

  let compactTitle = normalizedTitle

  if (normalizedSource) {
    const sourcePattern = escapeRegExp(normalizedSource)
    compactTitle = compactTitle
      .replace(new RegExp(`^${sourcePattern}\\s*[-|｜:：]\\s*`, 'i'), '')
      .replace(new RegExp(`\\s*[-|｜:：]\\s*${sourcePattern}$`, 'i'), '')
  }

  const segments = compactTitle
    .split(/\s+[|｜]\s+|\s+-\s+|\s+—\s+|\s+–\s+/)
    .map((segment) => segment.trim())
    .filter(Boolean)

  if (segments.length > 1) {
    const primarySegment = segments.find((segment) => segment.length >= 12) || segments[0]
    compactTitle = primarySegment
  }

  return compactTitle.replace(/[\s,.，。:：;；-]+$/, '')
}

function formatHotSummary(summary: string, snippet: string) {
  const primary = normalizeCardText(summary)
  const secondary = normalizeCardText(snippet)

  if (!primary && !secondary) {
    return '暂无摘要'
  }

  if (!primary) {
    return secondary
  }

  if (!secondary || primary.includes(secondary)) {
    return primary
  }

  if (secondary.includes(primary)) {
    return secondary
  }

  const clauses = [primary, secondary]
  const result: string[] = []

  for (const clause of clauses) {
    const duplicated = result.some((existing) => existing.includes(clause) || clause.includes(existing))
    if (duplicated) {
      continue
    }

    const nextText = [...result, clause].join(' ')
    if (nextText.length > 138 && result.length > 0) {
      break
    }

    result.push(clause)
  }

  return result.join(' ')
}

function runStateText(status: string) {
  return status === 'success' ? '正常' : '失败'
}

function BellIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 fill-none stroke-current stroke-[1.8]">
      <path d="M12 3.5a4 4 0 0 0-4 4v1.1c0 1.4-.4 2.8-1.2 3.9l-1.3 1.9c-.5.7 0 1.6.9 1.6h11.2c.9 0 1.4-.9.9-1.6l-1.3-1.9A6.83 6.83 0 0 1 16 8.6V7.5a4 4 0 0 0-4-4Z" />
      <path d="M9.8 18.5a2.5 2.5 0 0 0 4.4 0" />
    </svg>
  )
}

type WatchKeywordItem = DashboardData['watchKeywords'][number]
type FeedSortKey = 'importance' | 'socialHeat' | 'publishedTime' | 'createdTime' | 'authenticity' | 'relevance'
type FeedSortDirection = 'asc' | 'desc'
type FeedTimeRange = 'all' | '24h' | '3d' | '7d'

type FeedFilterState = {
  source: string
  queryLabel: string
  timeRange: FeedTimeRange
  minRelevance: number
  minAuthenticity: number
  minUrgency: number
}

const defaultFeedFilters: FeedFilterState = {
  source: 'all',
  queryLabel: 'all',
  timeRange: 'all',
  minRelevance: 0,
  minAuthenticity: 0,
  minUrgency: 0,
}

const relevanceThresholdOptions = [0, 70, 80, 90]
const authenticityThresholdOptions = [0, 70, 80, 90]
const urgencyThresholdOptions = [0, 50, 60, 70, 80, 90]

const sourceImportanceWeights: Record<string, number> = {
  'Official Blogs': 16,
  'Google News': 14,
  'Bing News': 12,
  Twitter: 10,
  'Hacker News': 9,
  Reddit: 7,
  YouTube: 5,
  Bilibili: 4,
  Weibo: 4,
  Sogou: 2,
}

function getTimestamp(value: string | null | undefined) {
  if (!value) {
    return 0
  }

  const timestamp = new Date(value).getTime()
  return Number.isNaN(timestamp) ? 0 : timestamp
}

function getImportanceScore(item: DashboardData['recentItems'][number]) {
  const sourceWeight = sourceImportanceWeights[item.source] || 0
  const socialBonus = Math.min(item.socialHeatScore, 100) * 0.08
  return Math.round(
    item.authenticityScore * 0.34
    + item.urgency * 0.3
    + item.relevanceScore * 0.22
    + item.confidence * 0.1
    + sourceWeight
    + socialBonus,
  )
}

function getPublishedTimestamp(item: DashboardData['recentItems'][number]) {
  const timestamp = getTimestamp(item.publishedAt)
  return timestamp > 0 ? timestamp : null
}

function matchesTimeRange(item: DashboardData['recentItems'][number], timeRange: FeedTimeRange) {
  if (timeRange === 'all') {
    return true
  }

  const timestamp = getPublishedTimestamp(item)
  if (timestamp === null) {
    return false
  }

  const hourMap: Record<Exclude<FeedTimeRange, 'all'>, number> = {
    '24h': 24,
    '3d': 24 * 3,
    '7d': 24 * 7,
  }

  return Date.now() - timestamp <= hourMap[timeRange] * 3_600_000
}

function App() {
  const [dashboard, setDashboard] = useState(initialDashboard)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [scanReportItems, setScanReportItems] = useState<ScanReportItem[]>([])
  const [hotToasts, setHotToasts] = useState<HotToastItem[]>([])
  const [feedFilters, setFeedFilters] = useState<FeedFilterState>(defaultFeedFilters)
  const [feedSort, setFeedSort] = useState<FeedSortKey>('importance')
  const [feedSortDirection, setFeedSortDirection] = useState<FeedSortDirection>('desc')
  const [notificationOpen, setNotificationOpen] = useState(false)
  const [keywordForm, setKeywordForm] = useState({ keyword: '', intervalMinutes: 15, emailTo: '' })
  const notificationAnchorRef = useRef<HTMLDivElement | null>(null)
  const seenRecentItemIdsRef = useRef<Set<number>>(new Set())
  const dashboardHydratedRef = useRef(false)

  const filteredItems = useMemo(() => {
    return dashboard.recentItems.filter((item) => {
      if (feedFilters.source !== 'all' && item.source !== feedFilters.source) {
        return false
      }

      if (feedFilters.queryLabel !== 'all' && item.queryLabel !== feedFilters.queryLabel) {
        return false
      }

      if (!matchesTimeRange(item, feedFilters.timeRange)) {
        return false
      }

      if (item.relevanceScore < feedFilters.minRelevance) {
        return false
      }

      if (item.authenticityScore < feedFilters.minAuthenticity) {
        return false
      }

      if (item.urgency < feedFilters.minUrgency) {
        return false
      }

      return true
    })
  }, [dashboard.recentItems, feedFilters])

  const sortedFilteredItems = useMemo(() => {
    const scoreAccessor: Record<FeedSortKey, (item: DashboardData['recentItems'][number]) => number> = {
      importance: (item) => getImportanceScore(item),
      socialHeat: (item) => item.socialHeatScore,
      publishedTime: (item) => getPublishedTimestamp(item) ?? 0,
      createdTime: (item) => getTimestamp(item.createdAt),
      authenticity: (item) => item.authenticityScore,
      relevance: (item) => item.relevanceScore,
    }

    const getScore = scoreAccessor[feedSort]
    const directionFactor = feedSortDirection === 'desc' ? -1 : 1

    return [...filteredItems].sort((left, right) => {
      if (feedSort === 'publishedTime') {
        const leftPublished = getPublishedTimestamp(left)
        const rightPublished = getPublishedTimestamp(right)

        if (leftPublished === null && rightPublished !== null) {
          return 1
        }

        if (leftPublished !== null && rightPublished === null) {
          return -1
        }
      }

      const scoreGap = (getScore(left) - getScore(right)) * directionFactor
      if (scoreGap !== 0) {
        return scoreGap
      }

      return getTimestamp(right.createdAt) - getTimestamp(left.createdAt)
    })
  }, [feedSort, feedSortDirection, filteredItems])

  const urgentItems = useMemo(
    () => dashboard.recentItems.filter((item) => item.urgency >= 85),
    [dashboard.recentItems],
  )
  const unreadNotifications = useMemo(
    () => dashboard.recentItems.filter((item) => !item.siteRead),
    [dashboard.recentItems],
  )
  const todayNewCount = useMemo(() => {
    const today = new Date()
    const year = today.getFullYear()
    const month = today.getMonth()
    const date = today.getDate()

    return dashboard.recentItems.filter((item) => {
      const createdAt = new Date(item.createdAt)
      return (
        createdAt.getFullYear() === year &&
        createdAt.getMonth() === month &&
        createdAt.getDate() === date
      )
    }).length
  }, [dashboard.recentItems])
  const activeWatchKeywords = useMemo(
    () => dashboard.watchKeywords.filter((item) => item.enabled),
    [dashboard.watchKeywords],
  )

  async function refreshDashboard(showBusy = false) {
    if (showBusy) {
      setBusy(true)
    }

    try {
      const data = await api.getDashboard()
      startTransition(() => {
        setDashboard(data)
      })
      return data
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '加载面板失败')
      return null
    } finally {
      setLoading(false)
      if (showBusy) {
        setBusy(false)
      }
    }
  }

  useEffect(() => {
    const initialLoad = window.setTimeout(() => {
      void refreshDashboard()
    }, 0)

    const timer = window.setInterval(() => {
      void refreshDashboard()
    }, 20_000)

    return () => {
      window.clearTimeout(initialLoad)
      window.clearInterval(timer)
    }
  }, [])

  useEffect(() => {
    if (!dashboardHydratedRef.current) {
      seenRecentItemIdsRef.current = new Set(dashboard.recentItems.map((item) => item.id))
      dashboardHydratedRef.current = true
      return
    }

    const seenIds = seenRecentItemIdsRef.current
    const newItems = dashboard.recentItems.filter((item) => {
      if (seenIds.has(item.id)) {
        return false
      }

      return Date.now() - new Date(item.createdAt).getTime() <= 5 * 60_000
    })

    if (newItems.length > 0) {
      setHotToasts((current) => {
        const existingIds = new Set(current.map((toast) => toast.item.id))
        const additions = newItems
          .filter((item) => !existingIds.has(item.id))
          .slice(0, 6)
          .map((item) => ({
            id: `hot-toast-${item.id}-${Date.now()}`,
            item,
          }))

        return [...additions, ...current].slice(0, 6)
      })
    }

    seenRecentItemIdsRef.current = new Set(dashboard.recentItems.map((item) => item.id))
  }, [dashboard.recentItems])

  useEffect(() => {
    if (hotToasts.length === 0) {
      return
    }

    const timers = hotToasts.map((toast, index) => window.setTimeout(() => {
      setHotToasts((current) => current.filter((item) => item.id !== toast.id))
    }, 4200 + index * 450))

    return () => {
      timers.forEach((timer) => window.clearTimeout(timer))
    }
  }, [hotToasts])

  useEffect(() => {
    if (!notificationOpen) {
      return
    }

    function handlePointerDown(event: PointerEvent) {
      if (!notificationAnchorRef.current?.contains(event.target as Node)) {
        setNotificationOpen(false)
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setNotificationOpen(false)
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [notificationOpen])

  async function handleCreateKeyword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setMessage('')
    setScanReportItems([])
    try {
      await api.createWatchKeyword(keywordForm)
      setKeywordForm({ keyword: '', intervalMinutes: 15, emailTo: '' })
      setMessage('监控关键词已添加。')
      await refreshDashboard()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '添加关键词失败')
    } finally {
      setBusy(false)
    }
  }

  async function handleRunNow() {
    setBusy(true)
    setMessage('')
    setScanReportItems([])
    try {
      const scanStartedAt = Date.now()
      const result = await api.runNow('all')
      const refreshed = await refreshDashboard()
      const recentInsertedItems = refreshed
        ? refreshed.recentItems
          .filter((item) => new Date(item.createdAt).getTime() >= scanStartedAt - 90_000)
          .slice(0, result.summary.inserted)
        : []

      setScanReportItems(recentInsertedItems)
      setMessage(`本次扫描 ${result.summary.scannedTargets} 个目标，候选 ${result.summary.results} 条，入库 ${result.summary.inserted} 条。`)
    } catch (error) {
      setScanReportItems([])
      setMessage(error instanceof Error ? error.message : '手动扫描失败')
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteKeyword(id: number) {
    setBusy(true)
    try {
      await api.deleteWatchKeyword(id)
      await refreshDashboard()
    } finally {
      setBusy(false)
    }
  }

  async function handleToggleKeyword(id: number, enabled: boolean) {
    setBusy(true)
    try {
      await api.setWatchKeywordEnabled(id, enabled)
      await refreshDashboard()
    } finally {
      setBusy(false)
    }
  }

  async function handleMarkAllRead() {
    setBusy(true)
    try {
      await api.markAllRead()
      setNotificationOpen(false)
      await refreshDashboard()
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="app-shell pb-10 text-[var(--text-soft)]">
      {hotToasts.length > 0 ? (
        <div className="hot-toast-stack pointer-events-none fixed right-4 top-24 z-40 flex w-[min(26rem,calc(100vw-2rem))] flex-col gap-3">
          {hotToasts.map((toast) => (
            <motion.article
              key={toast.id}
              initial={{ opacity: 0, x: 24, y: -8 }}
              animate={{ opacity: 1, x: 0, y: 0 }}
              exit={{ opacity: 0, x: 18, y: -6 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              className="hot-toast pointer-events-auto rounded-[22px] p-4"
            >
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-dim)]">
                <span className="source-chip rounded-full px-3 py-1.5 text-[11px] text-[var(--text-strong)]">{toast.item.source}</span>
                <span className="kind-chip rounded-full px-3 py-1.5 text-[11px] text-[var(--text-soft)]">{toast.item.queryLabel}</span>
                <span className="ml-auto">刚刚入库</span>
              </div>
              <div className="mt-3 text-sm font-semibold leading-6 text-[var(--text-strong)]">{formatHotTitle(toast.item.title, toast.item.source)}</div>
              <p className="mt-2 text-sm leading-6 text-[var(--text-soft)]">{formatHotSummary(toast.item.summary, toast.item.snippet)}</p>
            </motion.article>
          ))}
        </div>
      ) : null}

      <section className="hero-monitor border-b border-white/8">
        <Spotlight className="hidden md:block" />
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <div className="hero-topbar mb-8 flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div className="hero-brand flex items-center gap-3">
              <div className="brand-mark">
                <span className="brand-mark-icon" aria-hidden="true">
                  <span className="brand-mark-icon-core" />
                </span>
                <div className="brand-mark-copy">
                  <span className="brand-mark-kicker">AI SIGNAL SYSTEM</span>
                  <p className="brand-mark-title">VibeGuard</p>
                  <p className="brand-mark-subtitle">Technical Hotspot Traceability Assistant</p>
                </div>
              </div>
            </div>

            <div className="hero-toolbar flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-end">
              <div className="topbar-shell flex flex-wrap items-center gap-2 rounded-full border border-white/8 bg-white/[0.03] p-2 backdrop-blur">
                <NavLink
                  to="/"
                  end
                  className={({ isActive }) => `nav-pill rounded-full px-4 py-2 text-sm ${isActive ? 'active' : ''}`}
                >
                  热点监控
                </NavLink>
                <NavLink
                  to="/keywords"
                  className={({ isActive }) => `nav-pill rounded-full px-4 py-2 text-sm ${isActive ? 'active' : ''}`}
                >
                  关键词告警
                </NavLink>
                <NavLink
                  to="/tasks"
                  className={({ isActive }) => `nav-pill rounded-full px-4 py-2 text-sm ${isActive ? 'active' : ''}`}
                >
                  最近任务
                </NavLink>
              </div>

              <div className="hero-actions flex items-center gap-2 self-start xl:self-auto">
                <div ref={notificationAnchorRef} className="notification-anchor relative">
                  <button
                    className="notification-trigger relative inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/10 text-[var(--text-strong)] transition hover:-translate-y-0.5"
                    onClick={() => setNotificationOpen((current) => !current)}
                    aria-label="查看站内通知"
                    type="button"
                  >
                    <BellIcon />
                    {dashboard.unreadSiteNotifications > 0 ? (
                      <span className="notification-badge absolute -right-1 -top-1 min-w-5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none">
                        {dashboard.unreadSiteNotifications}
                      </span>
                    ) : null}
                  </button>

                  {notificationOpen ? (
                    <motion.div
                      initial={{ opacity: 0, y: -10, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{ duration: 0.18, ease: 'easeOut' }}
                      className="notification-panel rounded-[28px] p-5"
                    >
                      <div className="notification-panel-header flex items-start justify-between gap-3">
                        <div>
                          <h2>站内通知</h2>
                        </div>
                        <button
                          className="notification-action rounded-full px-3 py-2 text-xs text-[var(--text-strong)] transition disabled:opacity-60"
                          onClick={handleMarkAllRead}
                          disabled={busy || dashboard.unreadSiteNotifications === 0}
                          type="button"
                        >
                          全部已读
                        </button>
                      </div>

                      <div className="notification-panel-body mt-4 space-y-3">
                        {unreadNotifications.length > 0 ? (
                          unreadNotifications.map((item) => (
                            <article key={item.id} className="notification-item rounded-[22px] p-4">
                              <div className="notification-item-glow" aria-hidden="true" />
                              <div className="notification-item-head flex items-center gap-2 text-xs text-[var(--text-dim)]">
                                <span className="notification-unread-dot" aria-hidden="true" />
                                <span className="source-chip rounded-full px-3 py-1.5 text-[11px] text-[var(--text-strong)]">{item.source}</span>
                                <span className="notification-time">{formatTime(item.createdAt)}</span>
                              </div>
                              <div className="mt-3 text-sm font-semibold leading-6 text-[var(--text-strong)]">{item.title}</div>
                              <p className="mt-2 text-sm leading-6 text-[var(--text-soft)]">{item.summary}</p>
                              <a href={item.url} target="_blank" rel="noreferrer" className="notification-link mt-3 inline-flex items-center gap-2 text-sm">
                                查看原文
                              </a>
                            </article>
                          ))
                        ) : (
                          <div className="empty-state rounded-[22px] p-4 text-sm text-[var(--text-soft)]">暂无通知</div>
                        )}
                      </div>
                    </motion.div>
                  ) : null}
                </div>

                <button
                  className="action-primary rounded-full px-5 py-2.5 text-sm font-semibold transition hover:-translate-y-0.5 disabled:opacity-60"
                  onClick={handleRunNow}
                  disabled={busy || loading}
                >
                  {busy ? '扫描中...' : '立即扫描'}
                </button>
              </div>
            </div>
          </div>

          <div className="grid items-center gap-6 lg:grid-cols-[1.15fr_0.85fr] lg:gap-10">
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, ease: 'easeOut' }}
              className="relative"
            >
              <div className="hero-copy-shell rounded-[32px] p-6 md:p-8">
                <div className="hero-title-wrap mt-5">
                  <h1 className="hero-title max-w-none">
                    <span className="hero-title-line block">重要热点</span>
                    <span className="hero-title-line hero-title-emphasis block">直接提上来</span>
                  </h1>
                </div>
              </div>

              {message ? (
                <div className="scan-report mt-4 rounded-2xl border border-[rgba(110,255,230,0.18)] bg-[rgba(110,255,230,0.08)] px-4 py-3 text-sm text-[var(--text-strong)]">
                  {scanReportItems.length > 0 ? (
                    <div className="scan-report-list mb-3 space-y-3">
                      {scanReportItems.map((item) => (
                        <article key={`scan-report-${item.id}`} className="scan-report-item rounded-2xl p-3">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-dim)]">
                            <span className="source-chip rounded-full px-3 py-1.5 text-[11px] text-[var(--text-strong)]">{item.source}</span>
                            <span className="kind-chip rounded-full px-3 py-1.5 text-[11px] text-[var(--text-soft)]">{item.queryLabel}</span>
                            <span className="ml-auto">{formatTime(item.createdAt)}</span>
                          </div>
                          <div className="mt-3 text-sm font-semibold leading-6 text-[var(--text-strong)]">{formatHotTitle(item.title, item.source)}</div>
                          <p className="mt-2 text-sm leading-6 text-[var(--text-soft)]">{formatHotSummary(item.summary, item.snippet)}</p>
                        </article>
                      ))}
                    </div>
                  ) : null}
                  <div className="scan-report-summary text-sm text-[var(--text-strong)]">{message}</div>
                </div>
              ) : null}
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.65, ease: 'easeOut', delay: 0.05 }}
              className="panel-surface hero-radar rounded-[32px] p-6"
            >
              <div className="hero-grid" />
              <div className="hero-scanline" />
              <div className="relative z-10 flex h-full flex-col justify-between">
                <div className="relative mt-6 h-56">
                  <div className="signal-trace left-[18%] top-[36%] w-[42%] rotate-[18deg]" />
                  <div className="signal-trace left-[28%] top-[48%] w-[34%] -rotate-[12deg]" />
                  <div className="signal-trace left-[42%] top-[62%] w-[22%] -rotate-[42deg]" />
                  <div className="signal-node left-[16%] top-[34%]" />
                  <div className="signal-node warm left-[58%] top-[46%]" />
                  <div className="signal-node left-[46%] top-[66%]" />
                  <div className="signal-node warm left-[68%] top-[24%]" />
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl border border-white/10 bg-black/20 p-3">
                    <div className="text-xs text-[var(--text-dim)]">未读站内通知</div>
                    <div className="mono-metric mt-2 text-2xl text-[var(--text-strong)]">{dashboard.unreadSiteNotifications}</div>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-black/20 p-3">
                    <div className="text-xs text-[var(--text-dim)]">启用中的监控词</div>
                    <div className="mono-metric mt-2 text-2xl text-[var(--text-strong)]">{activeWatchKeywords.length}</div>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      <Routes>
        <Route
          path="/"
          element={
            <HomePage
              dashboard={dashboard}
              loading={loading}
              filteredItems={sortedFilteredItems}
              feedFilters={feedFilters}
              setFeedFilters={setFeedFilters}
              feedSort={feedSort}
              setFeedSort={setFeedSort}
              feedSortDirection={feedSortDirection}
              setFeedSortDirection={setFeedSortDirection}
              todayNewCount={todayNewCount}
              urgentItemCount={urgentItems.length}
            />
          }
        />
        <Route
          path="/keywords"
          element={
            <KeywordsPage
              dashboard={dashboard}
              loading={loading}
              busy={busy}
              keywordForm={keywordForm}
              setKeywordForm={setKeywordForm}
              handleCreateKeyword={handleCreateKeyword}
              handleDeleteKeyword={handleDeleteKeyword}
              handleToggleKeyword={handleToggleKeyword}
            />
          }
        />
        <Route path="/tasks" element={<TasksPage dashboard={dashboard} loading={loading} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </main>
  )
}

type HomePageProps = {
  dashboard: DashboardData
  loading: boolean
  filteredItems: DashboardData['recentItems']
  feedFilters: FeedFilterState
  setFeedFilters: React.Dispatch<React.SetStateAction<FeedFilterState>>
  feedSort: FeedSortKey
  setFeedSort: React.Dispatch<React.SetStateAction<FeedSortKey>>
  feedSortDirection: FeedSortDirection
  setFeedSortDirection: React.Dispatch<React.SetStateAction<FeedSortDirection>>
  todayNewCount: number
  urgentItemCount: number
}

function HomePage({
  dashboard,
  loading,
  filteredItems,
  feedFilters,
  setFeedFilters,
  feedSort,
  setFeedSort,
  feedSortDirection,
  setFeedSortDirection,
  todayNewCount,
  urgentItemCount,
}: HomePageProps) {
  const pageSize = 15
  const [currentPage, setCurrentPage] = useState(1)
  const [filtersExpanded, setFiltersExpanded] = useState(false)
  const sourceOptions = useMemo(
    () => ['all', ...new Set(dashboard.recentItems.map((item) => item.source))],
    [dashboard.recentItems],
  )
  const queryOptions = useMemo(
    () => ['all', ...new Set(dashboard.recentItems.map((item) => item.queryLabel))],
    [dashboard.recentItems],
  )
  const sortOptions: Array<{ key: FeedSortKey; label: string }> = [
    { key: 'importance', label: '按重要程度' },
    { key: 'socialHeat', label: '按社交热度' },
    { key: 'publishedTime', label: '按原始发布时间' },
    { key: 'createdTime', label: '按最新入库' },
    { key: 'authenticity', label: '按真实性' },
    { key: 'relevance', label: '按相关性' },
  ]
  const timeRangeOptions: Array<{ key: FeedTimeRange; label: string }> = [
    { key: 'all', label: '所有发布时间' },
    { key: '24h', label: '近 24 小时' },
    { key: '3d', label: '近 3 天' },
    { key: '7d', label: '近 7 天' },
  ]

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize))
  const safeCurrentPage = Math.min(currentPage, totalPages)
  const paginatedItems = useMemo(() => {
    const startIndex = (safeCurrentPage - 1) * pageSize
    return filteredItems.slice(startIndex, startIndex + pageSize)
  }, [filteredItems, safeCurrentPage])

  return (
    <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <section className="panel-surface rounded-[28px] p-5 lg:p-6">
        <div className="flex flex-col gap-3 border-b border-white/8 pb-5 md:flex-row md:items-end md:justify-between">
          <div>
            <h2>热点</h2>
          </div>
          <div className="score-pill rounded-[18px] px-4 py-3 text-center md:min-w-[140px]">
            <strong>{filteredItems.length}</strong>
            <span className="text-xs text-[var(--text-dim)]">当前可见</span>
          </div>
        </div>

        <div className="mt-5 rounded-[24px] border border-white/8 bg-white/[0.03] p-5 backdrop-blur-xl">
          <div className="hero-metric-grid mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <article className="hero-metric-card hero-metric-card-signal rounded-[22px] p-4">
              <p className="text-xs tracking-[0.18em] text-[var(--text-dim)]">总热点数量</p>
              <div className="mono-metric mt-3 text-3xl text-[var(--text-strong)]">{dashboard.recentItems.length}</div>
            </article>
            <article className="hero-metric-card hero-metric-card-accent rounded-[22px] p-4">
              <p className="text-xs tracking-[0.18em] text-[var(--text-dim)]">今日新增数量</p>
              <div className="mono-metric mt-3 text-3xl text-[var(--text-strong)]">{todayNewCount}</div>
            </article>
            <article className="hero-metric-card hero-metric-card-warm rounded-[22px] p-4">
              <p className="text-xs tracking-[0.18em] text-[var(--text-dim)]">紧急热点数量</p>
              <div className="mono-metric mt-3 text-3xl text-[var(--text-strong)]">{urgentItemCount}</div>
            </article>
            <article className="hero-metric-card hero-metric-card-neutral rounded-[22px] p-4">
              <p className="text-xs tracking-[0.18em] text-[var(--text-dim)]">监控词数量</p>
              <div className="mono-metric mt-3 text-3xl text-[var(--text-strong)]">{dashboard.watchKeywords.length}</div>
            </article>
          </div>
        </div>

        <div className="mt-5 space-y-4">
          <div className="rounded-[24px] border border-white/8 bg-white/[0.03] p-4 backdrop-blur">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="micro-label">排序方式</div>
              <button
                type="button"
                onClick={() => setFiltersExpanded((current) => !current)}
                className={`sort-chip rounded-full px-4 py-2 text-sm transition ${filtersExpanded ? 'active' : ''}`}
              >
                {filtersExpanded ? '收起筛选' : '展开筛选'}
              </button>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {sortOptions.map((option) => (
                <button
                  key={option.key}
                  type="button"
                  onClick={() => setFeedSort(option.key)}
                  className={`sort-chip rounded-full px-4 py-2 text-sm transition ${feedSort === option.key ? 'active' : ''}`}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setFeedSortDirection('desc')}
                className={`sort-chip rounded-full px-4 py-2 text-sm transition ${feedSortDirection === 'desc' ? 'active' : ''}`}
              >
                降序
              </button>
              <button
                type="button"
                onClick={() => setFeedSortDirection('asc')}
                className={`sort-chip rounded-full px-4 py-2 text-sm transition ${feedSortDirection === 'asc' ? 'active' : ''}`}
              >
                升序
              </button>
            </div>
          </div>

          {filtersExpanded ? (
            <div className="rounded-[24px] border border-white/8 bg-white/[0.03] p-4 backdrop-blur">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="micro-label block">筛选</label>
                <button
                  type="button"
                  onClick={() => setFeedFilters(defaultFeedFilters)}
                  className="sort-chip rounded-full px-3 py-1.5 text-xs transition"
                >
                  清空筛选
                </button>
              </div>

              <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                <select
                  className="field-shell rounded-2xl px-4 py-3 text-sm text-[var(--text-strong)] outline-none"
                  value={feedFilters.source}
                  onChange={(event) => setFeedFilters((current) => ({ ...current, source: event.target.value }))}
                >
                  <option value="all">全部来源</option>
                  {sourceOptions.filter((option) => option !== 'all').map((option) => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>

                <select
                  className="field-shell rounded-2xl px-4 py-3 text-sm text-[var(--text-strong)] outline-none"
                  value={feedFilters.queryLabel}
                  onChange={(event) => setFeedFilters((current) => ({ ...current, queryLabel: event.target.value }))}
                >
                  <option value="all">全部监控词</option>
                  {queryOptions.filter((option) => option !== 'all').map((option) => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>

                <select
                  className="field-shell rounded-2xl px-4 py-3 text-sm text-[var(--text-strong)] outline-none"
                  value={feedFilters.timeRange}
                  onChange={(event) => setFeedFilters((current) => ({ ...current, timeRange: event.target.value as FeedTimeRange }))}
                >
                  {timeRangeOptions.map((option) => (
                    <option key={option.key} value={option.key}>{option.label}</option>
                  ))}
                </select>
              </div>

              <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                <select
                  className="field-shell rounded-2xl px-4 py-3 text-sm text-[var(--text-strong)] outline-none"
                  value={String(feedFilters.minRelevance)}
                  onChange={(event) => setFeedFilters((current) => ({ ...current, minRelevance: Number(event.target.value) }))}
                >
                  {relevanceThresholdOptions.map((value) => (
                    <option key={`relevance-${value}`} value={value}>{value === 0 ? '相关不限' : `相关 ≥ ${value}`}</option>
                  ))}
                </select>

                <select
                  className="field-shell rounded-2xl px-4 py-3 text-sm text-[var(--text-strong)] outline-none"
                  value={String(feedFilters.minAuthenticity)}
                  onChange={(event) => setFeedFilters((current) => ({ ...current, minAuthenticity: Number(event.target.value) }))}
                >
                  {authenticityThresholdOptions.map((value) => (
                    <option key={`auth-${value}`} value={value}>{value === 0 ? '真实不限' : `真实 ≥ ${value}`}</option>
                  ))}
                </select>

                <select
                  className="field-shell rounded-2xl px-4 py-3 text-sm text-[var(--text-strong)] outline-none"
                  value={String(feedFilters.minUrgency)}
                  onChange={(event) => setFeedFilters((current) => ({ ...current, minUrgency: Number(event.target.value) }))}
                >
                  {urgencyThresholdOptions.map((value) => (
                    <option key={`urgency-${value}`} value={value}>紧急 ≥ {value}</option>
                  ))}
                </select>
              </div>
            </div>
          ) : null}
        </div>

        <div className="mt-5 space-y-4">
          {loading ? <div className="empty-state rounded-[24px] p-5 text-sm text-[var(--text-soft)]">加载中...</div> : null}

          {paginatedItems.map((item, index) => (
            <motion.article
              key={item.id}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.32, delay: Math.min(index * 0.04, 0.18) }}
              className={`feed-card rounded-[26px] p-5 ${item.siteRead ? '' : 'unread'}`}
            >
              <div className="relative z-10">
                {(() => {
                  const hotTitle = formatHotTitle(item.title, item.source)
                  const hotSummary = formatHotSummary(item.summary, item.snippet)

                  return (
                    <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="source-chip rounded-full px-3 py-1.5 text-xs font-medium text-[var(--text-strong)]">{item.source}</span>
                  <span className="kind-chip rounded-full px-3 py-1.5 text-xs text-[var(--text-soft)]">{item.queryLabel}</span>
                  <span className="ml-auto text-xs text-[var(--text-dim)]">{formatTime(item.createdAt)}</span>
                </div>

                <h3 className="mt-4 text-xl tracking-[-0.03em] text-[var(--text-strong)]">{hotTitle}</h3>
                <div className="mt-4 grid gap-2 sm:grid-cols-3">
                  <div className="score-pill rounded-[18px] px-3 py-2">
                    <div className="text-xs text-[var(--text-dim)]">相关</div>
                    <strong>{item.relevanceScore}</strong>
                  </div>
                  <div className="score-pill rounded-[18px] px-3 py-2">
                    <div className="text-xs text-[var(--text-dim)]">真实</div>
                    <strong>{item.authenticityScore}</strong>
                  </div>
                  <div className="score-pill rounded-[18px] px-3 py-2">
                    <div className="text-xs text-[var(--text-dim)]">紧急</div>
                    <strong>{item.urgency}</strong>
                  </div>
                </div>

                <p
                  className="mt-4 text-sm leading-7 text-[var(--text-soft)]"
                  style={{
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {hotSummary}
                </p>

                <div className="mt-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <div className="flex flex-wrap gap-2">
                    {item.tags.map((tag) => (
                      <span key={`${item.id}-${tag}`} className="signal-tag rounded-full px-3 py-1.5 text-xs text-[var(--text-soft)]">
                        #{tag}
                      </span>
                    ))}
                  </div>

                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center rounded-full border border-[rgba(110,255,230,0.2)] bg-[rgba(110,255,230,0.08)] px-4 py-2 text-sm font-medium text-[var(--text-strong)] transition hover:-translate-y-0.5"
                  >
                    查看原文
                  </a>
                </div>
                    </>
                  )
                })()}
              </div>
            </motion.article>
          ))}

          {!loading && filteredItems.length === 0 ? (
            <div className="empty-state rounded-[24px] p-5 text-sm text-[var(--text-soft)]">暂无结果</div>
          ) : null}

          {!loading && filteredItems.length > 0 && totalPages > 1 ? (
            <div className="flex flex-col gap-3 rounded-[24px] border border-white/8 bg-white/[0.03] p-4 backdrop-blur md:flex-row md:items-center md:justify-between">
              <div className="text-sm text-[var(--text-soft)]">
                第 {safeCurrentPage} / {totalPages} 页
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                  disabled={safeCurrentPage === 1}
                  className="sort-chip rounded-full px-4 py-2 text-sm transition disabled:cursor-not-allowed disabled:opacity-50"
                >
                  上一页
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                  disabled={safeCurrentPage === totalPages}
                  className="sort-chip rounded-full px-4 py-2 text-sm transition disabled:cursor-not-allowed disabled:opacity-50"
                >
                  下一页
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </section>
    </section>
  )
}

type KeywordsPageProps = {
  dashboard: DashboardData
  loading: boolean
  busy: boolean
  keywordForm: {
    keyword: string
    intervalMinutes: number
    emailTo: string
  }
  setKeywordForm: React.Dispatch<React.SetStateAction<{ keyword: string; intervalMinutes: number; emailTo: string }>>
  handleCreateKeyword: (event: React.FormEvent<HTMLFormElement>) => Promise<void>
  handleDeleteKeyword: (id: number) => Promise<void>
  handleToggleKeyword: (id: number, enabled: boolean) => Promise<void>
}

function KeywordsPage({
  dashboard,
  loading,
  busy,
  keywordForm,
  setKeywordForm,
  handleCreateKeyword,
  handleDeleteKeyword,
  handleToggleKeyword,
}: KeywordsPageProps) {
  const recommendedIntervals = [5, 15, 30, 60]
  const activeCount = dashboard.watchKeywords.filter((item) => item.enabled).length
  const pausedCount = dashboard.watchKeywords.length - activeCount

  return (
    <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="grid gap-6 xl:grid-cols-[minmax(0,0.95fr)_minmax(340px,0.75fr)]">
        <section className="panel-surface rounded-[28px] p-6">
          <div className="flex flex-col gap-3 border-b border-white/8 pb-5 md:flex-row md:items-end md:justify-between">
            <div>
              <h2>关键词告警</h2>
            </div>
            <div className="grid grid-cols-3 gap-3 md:min-w-[360px]">
              <div className="score-pill rounded-[18px] px-3 py-2 text-center">
                <strong>{dashboard.watchKeywords.length}</strong>
                <span className="text-xs text-[var(--text-dim)]">全部</span>
              </div>
              <div className="score-pill rounded-[18px] px-3 py-2 text-center">
                <strong>{activeCount}</strong>
                <span className="text-xs text-[var(--text-dim)]">启用</span>
              </div>
              <div className="score-pill rounded-[18px] px-3 py-2 text-center">
                <strong>{pausedCount}</strong>
                <span className="text-xs text-[var(--text-dim)]">暂停</span>
              </div>
            </div>
          </div>

          <form className="mt-6 space-y-5" onSubmit={handleCreateKeyword}>
            <div className="compact-card rounded-[24px] p-5">
              <h3 className="text-[var(--text-strong)]">关键词</h3>
              <label className="mt-4 grid gap-2 text-sm text-[var(--text-soft)]">
                关键词
                <input
                  className="field-shell rounded-2xl px-4 py-3 text-[var(--text-strong)] outline-none placeholder:text-[var(--text-dim)]"
                  value={keywordForm.keyword}
                  onChange={(event) => setKeywordForm((current) => ({ ...current, keyword: event.target.value }))}
                  placeholder="关键词"
                />
              </label>
            </div>

            <div className="compact-card rounded-[24px] p-5">
              <h3 className="text-[var(--text-strong)]">频率</h3>
              <div className="mt-4 flex flex-wrap gap-2">
                {recommendedIntervals.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={`rounded-full border px-4 py-2 text-sm transition ${keywordForm.intervalMinutes === value ? 'border-[rgba(110,255,230,0.3)] bg-[rgba(110,255,230,0.1)] text-[var(--text-strong)]' : 'border-white/10 bg-white/[0.03] text-[var(--text-soft)] hover:border-white/20 hover:text-[var(--text-strong)]'}`}
                    onClick={() => setKeywordForm((current) => ({ ...current, intervalMinutes: value }))}
                  >
                    每 {value} 分钟
                  </button>
                ))}
              </div>
              <label className="mt-4 grid gap-2 text-sm text-[var(--text-soft)]">
                分钟
                <input
                  className="field-shell rounded-2xl px-4 py-3 text-[var(--text-strong)] outline-none"
                  type="number"
                  min={5}
                  value={keywordForm.intervalMinutes}
                  onChange={(event) => setKeywordForm((current) => ({ ...current, intervalMinutes: Number(event.target.value) }))}
                />
              </label>
            </div>

            <div className="compact-card rounded-[24px] p-5">
              <h3 className="text-[var(--text-strong)]">邮件</h3>
              <label className="mt-4 grid gap-2 text-sm text-[var(--text-soft)]">
                邮箱（可选）
                <input
                  className="field-shell rounded-2xl px-4 py-3 text-[var(--text-strong)] outline-none placeholder:text-[var(--text-dim)]"
                  value={keywordForm.emailTo}
                  onChange={(event) => setKeywordForm((current) => ({ ...current, emailTo: event.target.value }))}
                  placeholder="邮箱"
                />
              </label>
            </div>

            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <button className="action-primary rounded-2xl px-5 py-3 text-sm font-semibold transition hover:-translate-y-0.5 disabled:opacity-60 md:ml-auto" disabled={busy}>
                添加关键词
              </button>
            </div>
          </form>
        </section>

        <aside className="space-y-6">
          <section className="panel-surface rounded-[28px] p-5">
            <h2>已配置关键词</h2>

            <div className="mt-5 space-y-3">
              {loading ? <div className="empty-state rounded-[22px] p-4 text-sm text-[var(--text-soft)]">加载中...</div> : null}

              {!loading && dashboard.watchKeywords.length === 0 ? (
                <div className="empty-state rounded-[22px] p-4 text-sm text-[var(--text-soft)]">暂无关键词</div>
              ) : null}

              {dashboard.watchKeywords.map((item) => (
                <KeywordCard
                  key={item.id}
                  item={item}
                  busy={busy}
                  onDelete={handleDeleteKeyword}
                  onToggle={handleToggleKeyword}
                />
              ))}
            </div>
          </section>
        </aside>
      </div>
    </section>
  )
}

function KeywordCard({
  item,
  busy,
  onDelete,
  onToggle,
}: {
  item: WatchKeywordItem
  busy: boolean
  onDelete: (id: number) => Promise<void>
  onToggle: (id: number, enabled: boolean) => Promise<void>
}) {
  return (
    <article className="compact-card rounded-[22px] p-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <strong className="block text-[var(--text-strong)]">{item.keyword}</strong>
            <span className={`rounded-full px-3 py-1 text-[11px] ${item.enabled ? 'border border-[rgba(110,255,230,0.24)] bg-[rgba(110,255,230,0.1)] text-[var(--text-strong)]' : 'border border-white/10 bg-white/[0.04] text-[var(--text-soft)]'}`}>
              {item.enabled ? '已启用' : '已暂停'}
            </span>
          </div>
          <div className="mt-3 grid gap-2 text-sm text-[var(--text-soft)] sm:grid-cols-2">
            <span>频率：每 {item.intervalMinutes} 分钟</span>
            <span>上次检查：{formatTime(item.lastCheckedAt)}</span>
            <span className="sm:col-span-2">邮件：{item.emailTo || '使用全局告警邮箱'}</span>
          </div>
        </div>

        <button
          type="button"
          aria-pressed={item.enabled}
          disabled={busy}
          onClick={() => void onToggle(item.id, !item.enabled)}
          className={`relative inline-flex h-8 w-14 items-center rounded-full border transition disabled:opacity-60 ${item.enabled ? 'border-[rgba(110,255,230,0.28)] bg-[rgba(110,255,230,0.14)]' : 'border-white/10 bg-white/[0.06]'}`}
        >
          <span
            className={`mx-1 h-6 w-6 rounded-full bg-[var(--text-strong)] shadow-[0_8px_20px_rgba(0,0,0,0.28)] transition-transform ${item.enabled ? 'translate-x-6' : 'translate-x-0'}`}
          />
        </button>
      </div>

      <div className="mt-4 flex justify-end">
        <button
          type="button"
          className="rounded-full border border-white/10 px-3 py-1.5 text-xs text-[var(--text-strong)] transition hover:border-[rgba(255,154,98,0.4)] disabled:opacity-60"
          disabled={busy}
          onClick={() => void onDelete(item.id)}
        >
          删除
        </button>
      </div>
    </article>
  )
}

function TasksPage({ dashboard, loading }: { dashboard: DashboardData; loading: boolean }) {
  return (
    <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="panel-surface rounded-[28px] p-6">
        <div className="flex flex-col gap-3 border-b border-white/8 pb-5 md:flex-row md:items-end md:justify-between">
          <div>
            <h2>最近任务</h2>
          </div>
          <div className="grid grid-cols-2 gap-3 md:min-w-[280px]">
            <div className="score-pill rounded-[18px] px-3 py-2 text-center">
              <strong>{dashboard.recentRuns.length}</strong>
              <span className="text-xs text-[var(--text-dim)]">最近任务</span>
            </div>
            <div className="score-pill rounded-[18px] px-3 py-2 text-center">
              <strong>{dashboard.recentRuns.filter((run) => run.status === 'success').length}</strong>
              <span className="text-xs text-[var(--text-dim)]">成功次数</span>
            </div>
          </div>
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {loading ? <div className="empty-state rounded-[24px] p-5 text-sm text-[var(--text-soft)]">加载中...</div> : null}

          {!loading && dashboard.recentRuns.length === 0 ? (
            <div className="empty-state rounded-[24px] p-5 text-sm text-[var(--text-soft)]">暂无任务</div>
          ) : null}

          {dashboard.recentRuns.map((run) => (
            <article key={run.id} className="run-card rounded-[24px] p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <strong className="block text-lg text-[var(--text-strong)]">{run.targetLabel}</strong>
                </div>
                <span className={`run-state rounded-full px-3 py-1.5 text-xs font-medium ${run.status}`}>
                  {runStateText(run.status)}
                </span>
              </div>

              <div className="mt-5 grid grid-cols-3 gap-2">
                <div className="score-pill rounded-[18px] px-3 py-2 text-center">
                  <strong>{run.resultCount}</strong>
                  <span className="text-[11px] text-[var(--text-dim)]">候选</span>
                </div>
                <div className="score-pill rounded-[18px] px-3 py-2 text-center">
                  <strong>{run.insertedCount}</strong>
                  <span className="text-[11px] text-[var(--text-dim)]">入库</span>
                </div>
                <div className="score-pill rounded-[18px] px-3 py-2 text-center">
                  <strong>{run.notifiedCount}</strong>
                  <span className="text-[11px] text-[var(--text-dim)]">通知</span>
                </div>
              </div>

              <div className="mt-5 rounded-[20px] border border-white/8 bg-white/[0.03] p-4 text-sm leading-6 text-[var(--text-soft)]">
                <div>开始时间：{formatTime(run.startedAt)}</div>
                <div className="mt-2">完成时间：{formatTime(run.completedAt)}</div>
                {run.error ? <div className="mt-3 text-[var(--danger)]">错误：{run.error}</div> : null}
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

export default App