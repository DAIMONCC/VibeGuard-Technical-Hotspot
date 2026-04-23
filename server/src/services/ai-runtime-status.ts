export type OpenRouterMode = 'missing' | 'ready' | 'degraded'

interface OpenRouterRuntimeStatus {
  mode: OpenRouterMode
  message: string | null
  lastCheckedAt: string | null
}

const runtimeStatus: OpenRouterRuntimeStatus = {
  mode: 'missing',
  message: '未配置 OpenRouter API Key。',
  lastCheckedAt: null,
}

export function initializeOpenRouterRuntime(hasKey: boolean) {
  runtimeStatus.mode = hasKey ? 'ready' : 'missing'
  runtimeStatus.message = hasKey
    ? 'OpenRouter 已配置，等待首次调用验证。'
    : '未配置 OpenRouter API Key。'
  runtimeStatus.lastCheckedAt = null
}

export function markOpenRouterReady() {
  runtimeStatus.mode = 'ready'
  runtimeStatus.message = 'OpenRouter 调用正常。'
  runtimeStatus.lastCheckedAt = new Date().toISOString()
}

export function markOpenRouterDegraded(message: string) {
  runtimeStatus.mode = 'degraded'
  runtimeStatus.message = message
  runtimeStatus.lastCheckedAt = new Date().toISOString()
}

export function getOpenRouterRuntimeStatus() {
  return {
    ...runtimeStatus,
  }
}