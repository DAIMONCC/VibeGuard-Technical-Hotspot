import path from 'node:path'
import { fileURLToPath } from 'node:url'

import dotenv from 'dotenv'

import { getOpenRouterRuntimeStatus, initializeOpenRouterRuntime } from './services/ai-runtime-status.js'

const serverRoot = fileURLToPath(new URL('..', import.meta.url))
const workspaceRoot = path.resolve(serverRoot, '..')
const envPath = path.join(workspaceRoot, '.env')

dotenv.config({ path: envPath })
initializeOpenRouterRuntime(Boolean(process.env.OPENROUTER_API_KEY?.trim()))

function resolveDatabasePath(rawValue: string | undefined): string {
  const value = rawValue?.trim()
  if (!value) {
    return path.join(workspaceRoot, 'data', 'hot-monitor.sqlite')
  }

  if (value.startsWith('file:')) {
    const relativePath = value.slice('file:'.length)
    return path.resolve(workspaceRoot, relativePath)
  }

  return path.isAbsolute(value) ? value : path.resolve(workspaceRoot, value)
}

export const config = {
  workspaceRoot,
  envPath,
  databasePath: resolveDatabasePath(process.env.DATABASE_PATH),
  port: Number(process.env.PORT ?? 8787),
  openRouterApiKey: process.env.OPENROUTER_API_KEY?.trim() ?? '',
  openRouterModel: process.env.OPENROUTER_MODEL?.trim() || 'openai/gpt-4.1-mini',
  openRouterSiteUrl: process.env.OPENROUTER_SITE_URL?.trim() || 'http://localhost:5173',
  openRouterTitle: process.env.OPENROUTER_TITLE?.trim() || 'VibeGuard Technical Hotspot Traceability Assistant',
  smtpHost: process.env.SMTP_HOST?.trim() ?? '',
  smtpPort: Number(process.env.SMTP_PORT ?? 587),
  smtpSecure: process.env.SMTP_SECURE === 'true',
  smtpUser: process.env.SMTP_USER?.trim() ?? '',
  smtpPass: process.env.SMTP_PASS?.trim() ?? '',
  smtpFrom: process.env.SMTP_FROM?.trim() ?? '',
  defaultAlertEmailTo: process.env.ALERT_EMAIL_TO?.trim() ?? '',
  twitterApiKey:
    process.env.TWITTERAPI_IO_API_KEY?.trim() ||
    process.env.TWITTER_API_IO_API_KEY?.trim() ||
    process.env.TWITTER_BEARER_TOKEN?.trim() ||
    '',
}

export function getConfigStatus() {
  const openRouterRuntime = getOpenRouterRuntimeStatus()

  return {
    openRouterReady: Boolean(config.openRouterApiKey),
    openRouterMode: openRouterRuntime.mode,
    openRouterMessage: openRouterRuntime.message,
    openRouterLastCheckedAt: openRouterRuntime.lastCheckedAt,
    smtpReady: Boolean(config.smtpHost && config.smtpUser && config.smtpPass && config.smtpFrom),
    twitterReady: Boolean(config.twitterApiKey),
  }
}