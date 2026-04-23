import { startTransition, useDeferredValue, useEffect, useMemo, useState } from 'react'

import { api, type DashboardData } from './api'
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
  discoveryScopes: [],
  recentItems: [],
  recentRuns: [],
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

function App() {
  const [dashboard, setDashboard] = useState(initialDashboard)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [feedFilter, setFeedFilter] = useState('')
  const [keywordForm, setKeywordForm] = useState({ keyword: '', intervalMinutes: 15, emailTo: '' })
  const [scopeForm, setScopeForm] = useState({ name: '', query: '', intervalMinutes: 30, emailTo: '' })
  const deferredFilter = useDeferredValue(feedFilter)

  const filteredItems = useMemo(() => {
    const keyword = deferredFilter.trim().toLowerCase()
    if (!keyword) {
      return dashboard.recentItems
    }

    return dashboard.recentItems.filter((item) =>
      [item.title, item.summary, item.queryLabel, item.source, item.reason]
        .join(' ')
        .toLowerCase()
        .includes(keyword),
    )
  }, [dashboard.recentItems, deferredFilter])

  async function refreshDashboard(showBusy = false) {
    if (showBusy) {
      setBusy(true)
    }

    try {
      const data = await api.getDashboard()
      startTransition(() => {
        setDashboard(data)
      })
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '加载面板失败')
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

  async function handleCreateKeyword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setMessage('')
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

  async function handleCreateScope(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setMessage('')
    try {
      await api.createDiscoveryScope(scopeForm)
      setScopeForm({ name: '', query: '', intervalMinutes: 30, emailTo: '' })
      setMessage('热点范围已添加。')
      await refreshDashboard()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '添加范围失败')
    } finally {
      setBusy(false)
    }
  }

  async function handleRunNow() {
    setBusy(true)
    setMessage('')
    try {
      const result = await api.runNow('all')
      setMessage(`本次扫描 ${result.summary.scannedTargets} 个目标，候选 ${result.summary.results} 条，入库 ${result.summary.inserted} 条。`)
      await refreshDashboard()
    } catch (error) {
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

  async function handleDeleteScope(id: number) {
    setBusy(true)
    try {
      await api.deleteDiscoveryScope(id)
      await refreshDashboard()
    } finally {
      setBusy(false)
    }
  }

  async function handleMarkAllRead() {
    setBusy(true)
    try {
      await api.markAllRead()
      await refreshDashboard()
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="app-shell">
      <section className="hero-panel">
        <div className="hero-copy">
          <p className="eyebrow">YD HOT MONITOR / 信号台</p>
          <h1>让热点自己来找你，不再靠手搜吃瓜。</h1>
          <p className="hero-text">
            系统会从网页搜索、Google News、Hacker News 和 Twitter 多源搜集候选内容，交给 OpenRouter 进行真伪和相关性判定，再把值得看的信号推到你的监控台和邮箱。
          </p>
        </div>

        <div className="hero-metrics">
          <div className="metric-card accent">
            <span>未读站内提醒</span>
            <strong>{dashboard.unreadSiteNotifications}</strong>
          </div>
          <div className="metric-card">
            <span>关键词监控</span>
            <strong>{dashboard.watchKeywords.length}</strong>
          </div>
          <div className="metric-card">
            <span>热点范围</span>
            <strong>{dashboard.discoveryScopes.length}</strong>
          </div>
        </div>
      </section>

      <section className="status-ribbon">
        <div className={`status-pill ${dashboard.configStatus.openRouterMode}`}>
          AI 识别 {dashboard.configStatus.openRouterMode === 'ready' ? '可用' : dashboard.configStatus.openRouterMode === 'degraded' ? '降级中' : '待配置'}
        </div>
        <div className={`status-pill ${dashboard.configStatus.smtpReady ? 'ready' : 'missing'}`}>
          邮件通知 {dashboard.configStatus.smtpReady ? '已接通' : '待配置'}
        </div>
        <div className={`status-pill ${dashboard.configStatus.twitterReady ? 'ready' : 'warning'}`}>
          Twitter {dashboard.configStatus.twitterReady ? '已接通' : '未配置，仍会使用其他来源'}
        </div>
        <button className="ghost-button" onClick={handleRunNow} disabled={busy || loading}>
          {busy ? '扫描中...' : '立即扫描'}
        </button>
        <button className="ghost-button" onClick={handleMarkAllRead} disabled={busy || loading}>
          标记全部已读
        </button>
      </section>

      {dashboard.configStatus.openRouterMessage ? (
        <div className={`message-bar ${dashboard.configStatus.openRouterMode === 'degraded' ? 'warning' : ''}`}>
          {dashboard.configStatus.openRouterMessage}
        </div>
      ) : null}

      {message ? <div className="message-bar">{message}</div> : null}

      <section className="control-grid">
        <aside className="panel control-panel">
          <div className="panel-header">
            <p className="panel-kicker">精准监控</p>
            <h2>关键词告警</h2>
          </div>
          <form className="stack-form" onSubmit={handleCreateKeyword}>
            <label>
              关键词
              <input
                value={keywordForm.keyword}
                onChange={(event) => setKeywordForm((current) => ({ ...current, keyword: event.target.value }))}
                placeholder="比如：GPT-5、Claude Code、Cursor"
              />
            </label>
            <label>
              扫描频率（分钟）
              <input
                type="number"
                min={5}
                value={keywordForm.intervalMinutes}
                onChange={(event) =>
                  setKeywordForm((current) => ({ ...current, intervalMinutes: Number(event.target.value) }))
                }
              />
            </label>
            <label>
              邮件接收人（可选）
              <input
                value={keywordForm.emailTo}
                onChange={(event) => setKeywordForm((current) => ({ ...current, emailTo: event.target.value }))}
                placeholder="为空则使用全局 ALERT_EMAIL_TO"
              />
            </label>
            <button className="primary-button" disabled={busy}>添加关键词</button>
          </form>

          <div className="mini-list">
            {dashboard.watchKeywords.map((item) => (
              <article key={item.id} className="mini-card">
                <div>
                  <strong>{item.keyword}</strong>
                  <span>{item.intervalMinutes} 分钟一次</span>
                </div>
                <button className="text-button" onClick={() => void handleDeleteKeyword(item.id)}>
                  删除
                </button>
              </article>
            ))}
            {dashboard.watchKeywords.length === 0 ? <p className="empty-copy">先添加你最怕错过的专属关键词。</p> : null}
          </div>
        </aside>

        <section className="panel feed-panel">
          <div className="panel-header inline">
            <div>
              <p className="panel-kicker">热点主航道</p>
              <h2>AI 过滤后的信号流</h2>
            </div>
            <input
              className="feed-filter"
              value={feedFilter}
              onChange={(event) => setFeedFilter(event.target.value)}
              placeholder="过滤标题、来源、摘要"
            />
          </div>

          {loading ? <p className="empty-copy">正在加载监控台...</p> : null}

          <div className="feed-list">
            {filteredItems.map((item) => (
              <article key={item.id} className={`feed-card ${item.siteRead ? '' : 'unread'}`}>
                <div className="feed-topline">
                  <span className="source-badge">{item.source}</span>
                  <span className="query-chip">{item.queryKind === 'watch' ? '关键词' : '范围'} / {item.queryLabel}</span>
                  <span className="timestamp">{formatTime(item.publishedAt || item.createdAt)}</span>
                </div>
                <h3>{item.title}</h3>
                <p className="summary">{item.summary}</p>
                <p className="snippet">{item.snippet}</p>
                <div className="score-row">
                  <span>相关 {item.relevanceScore}</span>
                  <span>真实 {item.authenticityScore}</span>
                  <span>紧急 {item.urgency}</span>
                  <span>置信 {item.confidence}</span>
                </div>
                <p className="reason">{item.reason}</p>
                <div className="feed-actions">
                  <div className="tag-row">
                    {item.tags.map((tag) => (
                      <span key={`${item.id}-${tag}`} className="tag">#{tag}</span>
                    ))}
                  </div>
                  <a href={item.url} target="_blank" rel="noreferrer">
                    查看原文
                  </a>
                </div>
              </article>
            ))}
            {!loading && filteredItems.length === 0 ? <p className="empty-copy">还没有命中的热点信号。先添加监控词或手动触发一次扫描。</p> : null}
          </div>
        </section>

        <aside className="panel side-panel">
          <div className="panel-header">
            <p className="panel-kicker">探索模式</p>
            <h2>热点范围发现</h2>
          </div>
          <form className="stack-form" onSubmit={handleCreateScope}>
            <label>
              范围名称
              <input
                value={scopeForm.name}
                onChange={(event) => setScopeForm((current) => ({ ...current, name: event.target.value }))}
                placeholder="比如：AI 编程"
              />
            </label>
            <label>
              搜索表达式
              <input
                value={scopeForm.query}
                onChange={(event) => setScopeForm((current) => ({ ...current, query: event.target.value }))}
                placeholder="比如：AI coding tools OR coding agent"
              />
            </label>
            <label>
              扫描频率（分钟）
              <input
                type="number"
                min={10}
                value={scopeForm.intervalMinutes}
                onChange={(event) =>
                  setScopeForm((current) => ({ ...current, intervalMinutes: Number(event.target.value) }))
                }
              />
            </label>
            <label>
              邮件接收人（可选）
              <input
                value={scopeForm.emailTo}
                onChange={(event) => setScopeForm((current) => ({ ...current, emailTo: event.target.value }))}
                placeholder="可为单独范围定向发送"
              />
            </label>
            <button className="primary-button" disabled={busy}>添加范围</button>
          </form>

          <div className="mini-list compact">
            {dashboard.discoveryScopes.map((item) => (
              <article key={item.id} className="mini-card vertical">
                <div>
                  <strong>{item.name}</strong>
                  <span>{item.query}</span>
                  <small>上次检查：{formatTime(item.lastCheckedAt)}</small>
                </div>
                <button className="text-button" onClick={() => void handleDeleteScope(item.id)}>
                  删除
                </button>
              </article>
            ))}
            {dashboard.discoveryScopes.length === 0 ? <p className="empty-copy">给系统一个主题范围，它会自动搜集同类热点。</p> : null}
          </div>

          <div className="run-history">
            <div className="panel-header small-gap">
              <p className="panel-kicker">运行轨迹</p>
              <h2>最近任务</h2>
            </div>
            {dashboard.recentRuns.map((run) => (
              <article key={run.id} className="run-card">
                <div className="run-head">
                  <strong>{run.targetLabel}</strong>
                  <span className={`run-state ${run.status}`}>{run.status}</span>
                </div>
                <p>{run.resultCount} 候选 / {run.insertedCount} 入库 / {run.notifiedCount} 邮件</p>
                <small>{formatTime(run.startedAt)} {run.error ? `· ${run.error}` : ''}</small>
              </article>
            ))}
          </div>
        </aside>
      </section>
    </main>
  )
}

export default App
