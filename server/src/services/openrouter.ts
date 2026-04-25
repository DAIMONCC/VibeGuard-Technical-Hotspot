import { config } from '../config.js'
import { markOpenRouterDegraded, markOpenRouterReady } from './ai-runtime-status.js'
import { countMatchedQueryTerms } from './query-match.js'
import { type AnalysisResult, type CandidateItem, type MonitorTarget } from '../types.js'

function clampScore(value: unknown, fallback: number): number {
  const numeric = Number(value)
  if (Number.isNaN(numeric)) {
    return fallback
  }
  return Math.max(0, Math.min(100, numeric))
}

function extractJson(text: string): Record<string, unknown> {
  const match = text.match(/\{[\s\S]*\}/)
  if (!match) {
    throw new Error('Model response did not contain JSON')
  }
  return JSON.parse(match[0]) as Record<string, unknown>
}

function getAgeHours(publishedAt: string | null): number | null {
  if (!publishedAt) {
    return null
  }

  const timestamp = new Date(publishedAt).getTime()
  if (Number.isNaN(timestamp)) {
    return null
  }

  return (Date.now() - timestamp) / 3_600_000
}

function fallbackAnalysis(target: MonitorTarget, candidate: CandidateItem): AnalysisResult {
  const content = `${candidate.title} ${candidate.snippet}`
  const { totalTerms, matchedTerms } = countMatchedQueryTerms(target.query, content)
  const overlap = totalTerms === 0 ? 0 : matchedTerms / totalTerms
  const ageHours = getAgeHours(candidate.publishedAt)
  const freshnessBoost =
    ageHours === null
      ? 10
      : ageHours <= 24
        ? 28
        : ageHours <= 72
          ? 20
          : ageHours <= 168
            ? 10
            : ageHours <= 720
              ? 0
              : -35
  const freshnessUrgencyScore =
    ageHours === null
      ? 55
      : ageHours <= 24
        ? 90
        : ageHours <= 72
          ? 78
          : ageHours <= 168
            ? 62
            : ageHours <= 720
              ? 40
              : 10
  const sourceBoost = candidate.source === 'Twitter' ? 20 : candidate.source === 'Google News' ? 15 : 10
  const relevanceScore = Math.max(0, Math.min(100, Math.round(overlap * 70 + sourceBoost + freshnessBoost)))
  const authenticityScore = Math.max(0, Math.min(90, 55 + sourceBoost))
  const urgency = clampScore(
    Math.round(relevanceScore * 0.45 + authenticityScore * 0.2 + freshnessUrgencyScore * 0.35),
    50,
  )
  const confidence = Math.min(100, 50 + sourceBoost)
  const tooOld = ageHours !== null && ageHours > 24 * 30

  return {
    isRelevant: relevanceScore >= 55 && !tooOld,
    isAuthentic: authenticityScore >= 60,
    shouldNotify: relevanceScore >= 65 && authenticityScore >= 60 && !tooOld,
    urgency,
    confidence,
    relevanceScore,
    authenticityScore,
    summary: candidate.title,
    reason: tooOld
      ? '候选内容发布时间过旧，已按非热点处理。建议配置 OpenRouter 获得更稳的真实性与时效性判断。'
      : 'OpenRouter 未配置时使用本地启发式规则进行初筛，建议尽快补充 API Key 以获得更稳的真伪识别。',
    tags: [target.kind, candidate.source.toLowerCase()],
  }
}

function fallbackAnalysisWithReason(
  target: MonitorTarget,
  candidate: CandidateItem,
  reason: string,
): AnalysisResult {
  const analysis = fallbackAnalysis(target, candidate)
  return {
    ...analysis,
    reason,
  }
}

export async function analyzeCandidate(target: MonitorTarget, candidate: CandidateItem): Promise<AnalysisResult> {
  if (!config.openRouterApiKey) {
    return fallbackAnalysis(target, candidate)
  }

  try {
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.openRouterApiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': config.openRouterSiteUrl,
        'X-OpenRouter-Title': config.openRouterTitle,
      },
      body: JSON.stringify({
        model: config.openRouterModel,
        response_format: { type: 'json_object' },
        temperature: 0.1,
        messages: [
          {
            role: 'system',
            content:
              '你是一个严格的热点监控判定器。目标是帮助 AI 编程博主尽快发现真实、重要、值得发通知的热点。你必须特别排除：假冒消息、旧闻翻炒、营销软文、与查询范围弱相关的信息、无法验证出处的内容。只输出 JSON。',
          },
          {
            role: 'user',
            content: JSON.stringify(
              {
                task: '根据监控目标判断候选内容是否真实、相关、足够热，是否值得立即提醒。',
                target,
                candidate,
                outputSchema: {
                  isRelevant: 'boolean',
                  isAuthentic: 'boolean',
                  shouldNotify: 'boolean',
                  urgency: '0-100 number',
                  confidence: '0-100 number',
                  relevanceScore: '0-100 number',
                  authenticityScore: '0-100 number',
                  summary: 'string, 40字以内中文摘要',
                  reason: 'string, 说明判断依据',
                  tags: 'string[]',
                },
              },
              null,
              2,
            ),
          },
        ],
      }),
    })

    if (!response.ok) {
      markOpenRouterDegraded(`OpenRouter 请求失败（${response.status}）。`) 
      return fallbackAnalysisWithReason(
        target,
        candidate,
        `OpenRouter 请求失败（${response.status}），已自动回退到本地启发式判定。请检查 API Key、账户额度或模型权限。`,
      )
    }

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>
    }

    const content = payload.choices?.[0]?.message?.content
    if (!content) {
      markOpenRouterDegraded('OpenRouter 返回空内容。')
      return fallbackAnalysisWithReason(
        target,
        candidate,
        'OpenRouter 返回空内容，已自动回退到本地启发式判定。',
      )
    }

    const parsed = extractJson(content)
    markOpenRouterReady()
    return {
      isRelevant: Boolean(parsed.isRelevant),
      isAuthentic: Boolean(parsed.isAuthentic),
      shouldNotify: Boolean(parsed.shouldNotify),
      urgency: clampScore(parsed.urgency, 50),
      confidence: clampScore(parsed.confidence, 50),
      relevanceScore: clampScore(parsed.relevanceScore, 50),
      authenticityScore: clampScore(parsed.authenticityScore, 50),
      summary: String(parsed.summary || candidate.title).slice(0, 80),
      reason: String(parsed.reason || '模型未返回原因'),
      tags: Array.isArray(parsed.tags) ? parsed.tags.map((item) => String(item)) : [],
    }
  } catch (error) {
    markOpenRouterDegraded(
      `OpenRouter 调用异常：${error instanceof Error ? error.message : 'unknown error'}`,
    )
    return fallbackAnalysisWithReason(
      target,
      candidate,
      `OpenRouter 调用异常，已自动回退到本地启发式判定：${error instanceof Error ? error.message : 'unknown error'}`,
    )
  }
}