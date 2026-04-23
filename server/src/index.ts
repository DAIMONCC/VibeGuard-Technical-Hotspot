import cors from 'cors'
import express, { type Request, type Response } from 'express'
import cron from 'node-cron'

import { config, getConfigStatus } from './config.js'
import { repository } from './db.js'
import { runMonitor } from './services/monitor.js'

const app = express()

app.use(cors())
app.use(express.json())

function sendError(response: Response, error: unknown, status = 500) {
  const message = error instanceof Error ? error.message : 'Unexpected error'
  response.status(status).json({ ok: false, message })
}

app.get('/api/health', (_request, response) => {
  response.json({
    ok: true,
    service: 'yd-hot-monitor-server',
    now: new Date().toISOString(),
    databasePath: config.databasePath,
    configStatus: getConfigStatus(),
  })
})

app.get('/api/dashboard', (_request, response) => {
  response.json(repository.getDashboard(getConfigStatus()))
})

app.post('/api/watch-keywords', (request: Request, response: Response) => {
  try {
    const keyword = String(request.body.keyword || '').trim()
    const intervalMinutes = Math.max(5, Number(request.body.intervalMinutes || 15))
    const emailTo = request.body.emailTo ? String(request.body.emailTo) : null
    if (!keyword) {
      response.status(400).json({ ok: false, message: 'keyword is required' })
      return
    }
    const record = repository.createWatchKeyword(keyword, intervalMinutes, emailTo)
    response.status(201).json({ ok: true, record })
  } catch (error) {
    sendError(response, error, 400)
  }
})

app.delete('/api/watch-keywords/:id', (request, response) => {
  repository.deleteWatchKeyword(Number(request.params.id))
  response.status(204).send()
})

app.post('/api/discovery-scopes', (request: Request, response: Response) => {
  try {
    const name = String(request.body.name || '').trim()
    const query = String(request.body.query || '').trim()
    const intervalMinutes = Math.max(10, Number(request.body.intervalMinutes || 30))
    const emailTo = request.body.emailTo ? String(request.body.emailTo) : null
    if (!name || !query) {
      response.status(400).json({ ok: false, message: 'name and query are required' })
      return
    }
    const record = repository.createDiscoveryScope(name, query, intervalMinutes, emailTo)
    response.status(201).json({ ok: true, record })
  } catch (error) {
    sendError(response, error, 400)
  }
})

app.delete('/api/discovery-scopes/:id', (request, response) => {
  repository.deleteDiscoveryScope(Number(request.params.id))
  response.status(204).send()
})

app.post('/api/jobs/run-now', async (request, response) => {
  try {
    const kind = (request.body.kind as 'watch' | 'scope' | 'all' | undefined) || 'all'
    const id = request.body.id ? Number(request.body.id) : undefined
    const summary = await runMonitor({ kind, id, dueOnly: false })
    response.json({ ok: true, summary })
  } catch (error) {
    sendError(response, error)
  }
})

app.post('/api/notifications/read-all', (_request, response) => {
  repository.markAllSiteRead()
  response.status(204).send()
})

cron.schedule('*/5 * * * *', async () => {
  try {
    await runMonitor({ kind: 'all', dueOnly: true })
  } catch (error) {
    console.error('Scheduled monitor run failed', error)
  }
})

app.listen(config.port, () => {
  console.log(`Hot monitor server listening on http://localhost:${config.port}`)
})