import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import Parser from 'rss-parser'
import { load } from 'cheerio'

import { config } from '../config.js'
import { type CandidateItem } from '../types.js'

const rssParser = new Parser()
const execFileAsync = promisify(execFile)
const queryVariantCache = new Map<string, string[]>()
const requestHeaders = {
  'User-Agent': 'Mozilla/5.0 (compatible; YDHotMonitor/1.0; +https://localhost)',
}
const redditRequestHeaders = {
  ...requestHeaders,
  'User-Agent': 'windows:YDHotMonitor:v0.1 (by /u/yd_hot_monitor)',
  'Accept-Language': 'en-US,en;q=0.9',
}
const youtubeRequestHeaders = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
}

type HtmlSearchOptions = {
  source: string
  url: string
  titleSelector: string
  snippetSelector: string
  resultSelector: string
  directUrlSelector?: string
  maxItems?: number
  includeUrl?: (url: string) => boolean
}

type TwitterAuthor = {
  userName?: string
  name?: string
  isVerified?: boolean
  isBlueVerified?: boolean
  verifiedType?: string | null
  description?: string
  followers?: number
  createdAt?: string
  profile_bio?: {
    description?: string
  }
  isAutomated?: boolean
}

type TwitterTweet = {
  id?: string
  url?: string
  text?: string
  createdAt?: string
  retweetCount?: number
  replyCount?: number
  likeCount?: number
  quoteCount?: number
  viewCount?: number
  lang?: string
  isReply?: boolean
  author?: TwitterAuthor
}

type TwitterAdvancedSearchResponse = {
  tweets?: TwitterTweet[]
}

const twitterQueryAliasPatterns = [
  {
    pattern: /\bai coding\b/i,
    aliases: ['AI programming', 'AI code generation', 'coding assistant', 'developer copilot'],
  },
  {
    pattern: /\bai programming\b/i,
    aliases: ['AI coding', 'AI code generation', 'coding assistant', 'developer copilot'],
  },
  {
    pattern: /\bai code generation\b/i,
    aliases: ['AI coding', 'AI programming', 'coding assistant'],
  },
  {
    pattern: /\bcoding assistant\b/i,
    aliases: ['AI coding', 'AI programming', 'developer copilot'],
  },
  {
    pattern: /\bdeveloper copilot\b/i,
    aliases: ['coding assistant', 'AI coding', 'AI programming'],
  },
  {
    pattern: /\bai developer tools?\b/i,
    aliases: ['AI coding', 'AI programming', 'coding assistant', 'developer copilot'],
  },
] as const

const officialBlogDomains = ['openai.com', 'anthropic.com', 'blogs.nvidia.com', 'blog.google', 'huggingface.co']
const officialAuthorKeywords = [
  'official',
  'official account',
  'official handle',
  'research',
  'labs',
  'lab',
  'newsroom',
  'foundation',
]

function sanitizeText(value: string | null | undefined): string {
  if (!value) {
    return ''
  }

  return load(`<div>${value}</div>`)('div').text().replace(/\s+/g, ' ').trim()
}

function toIsoDate(value: Date) {
  return Number.isNaN(value.getTime()) ? null : value.toISOString()
}

function parseRelativeDate(amount: number, unit: 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year') {
  const date = new Date()

  if (unit === 'minute') {
    date.setMinutes(date.getMinutes() - amount)
  } else if (unit === 'hour') {
    date.setHours(date.getHours() - amount)
  } else if (unit === 'day') {
    date.setDate(date.getDate() - amount)
  } else if (unit === 'week') {
    date.setDate(date.getDate() - amount * 7)
  } else if (unit === 'month') {
    date.setMonth(date.getMonth() - amount)
  } else {
    date.setFullYear(date.getFullYear() - amount)
  }

  return toIsoDate(date)
}

function parsePublishedAtText(value: string | null | undefined): string | null {
  const text = sanitizeText(value)
  if (!text) {
    return null
  }

  const normalized = text
    .replace(/年|\//g, '-')
    .replace(/月/g, '-')
    .replace(/日/g, '')
    .replace(/上午|下午/g, '')
    .trim()

  const directParsed = Date.parse(normalized)
  if (!Number.isNaN(directParsed)) {
    return new Date(directParsed).toISOString()
  }

  if (text === '刚刚') {
    return toIsoDate(new Date())
  }

  const zhRelative = text.match(/(\d+)\s*(分钟|小时|天|周|个月|月|年)前/)
  if (zhRelative) {
    const amount = Number(zhRelative[1])
    const unitMap: Record<string, 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year'> = {
      分钟: 'minute',
      小时: 'hour',
      天: 'day',
      周: 'week',
      个月: 'month',
      月: 'month',
      年: 'year',
    }
    return parseRelativeDate(amount, unitMap[zhRelative[2]])
  }

  const enRelative = text.match(/(\d+)\s+(minute|minutes|hour|hours|day|days|week|weeks|month|months|year|years)\s+ago/i)
  if (enRelative) {
    const amount = Number(enRelative[1])
    const unitValue = enRelative[2].toLowerCase()
    const unit = unitValue.startsWith('minute')
      ? 'minute'
      : unitValue.startsWith('hour')
        ? 'hour'
        : unitValue.startsWith('day')
          ? 'day'
          : unitValue.startsWith('week')
            ? 'week'
            : unitValue.startsWith('month')
              ? 'month'
              : 'year'
    return parseRelativeDate(amount, unit)
  }

  const dayPrefix = text.match(/^(今天|昨天|前天)\s*(\d{1,2}:\d{2})?$/)
  if (dayPrefix) {
    const date = new Date()
    const label = dayPrefix[1]
    const time = dayPrefix[2] || '00:00'
    if (label === '昨天') {
      date.setDate(date.getDate() - 1)
    } else if (label === '前天') {
      date.setDate(date.getDate() - 2)
    }
    const [hours, minutes] = time.split(':').map((part) => Number(part))
    date.setHours(hours, minutes, 0, 0)
    return toIsoDate(date)
  }

  return null
}

function extractPublishedAtFromText(value: string | null | undefined): string | null {
  const text = sanitizeText(value)
  if (!text) {
    return null
  }

  const patterns = [
    /\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?/,
    /\d{4}年\d{1,2}月\d{1,2}日(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?/,
    /(刚刚|今天\s*\d{1,2}:\d{2}|昨天\s*\d{1,2}:\d{2}|前天\s*\d{1,2}:\d{2})/,
    /\d+\s*(分钟|小时|天|周|个月|月|年)前/,
    /\d+\s+(minute|minutes|hour|hours|day|days|week|weeks|month|months|year|years)\s+ago/i,
  ]

  for (const pattern of patterns) {
    const match = text.match(pattern)
    const parsed = parsePublishedAtText(match?.[0] || '')
    if (parsed) {
      return parsed
    }
  }

  return parsePublishedAtText(text)
}

function containsCjk(value: string): boolean {
  return /[\u3400-\u9fff\uf900-\ufaff]/.test(value)
}

function uniqueQueries(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))]
}

async function buildQueryVariants(query: string): Promise<string[]> {
  const normalizedQuery = query.trim()
  if (!normalizedQuery) {
    return []
  }

  const cached = queryVariantCache.get(normalizedQuery)
  if (cached) {
    return cached
  }

  const baseVariants = uniqueQueries([normalizedQuery])
  if (!config.openRouterApiKey) {
    queryVariantCache.set(normalizedQuery, baseVariants)
    return baseVariants
  }

  try {
    const targetLanguage = containsCjk(normalizedQuery) ? 'English' : 'Chinese'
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
        temperature: 0,
        max_tokens: 120,
        messages: [
          {
            role: 'system',
            content:
              '你是搜索查询扩展器。你的任务是保留原意，把技术关键词补成另一种语言的可搜索版本。只输出 JSON。不要解释。',
          },
          {
            role: 'user',
            content: JSON.stringify(
              {
                query: normalizedQuery,
                targetLanguage,
                rules: [
                  '保留品牌名、模型名、产品名，不要随意翻译专有名词。',
                  '如果原词已经适合双语搜索，可以返回与原词相同的值。',
                  '输出简短、适合搜索引擎或社交平台搜索。',
                ],
                outputSchema: {
                  translatedQuery: 'string',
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
      queryVariantCache.set(normalizedQuery, baseVariants)
      return baseVariants
    }

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>
    }
    const content = payload.choices?.[0]?.message?.content || ''
    const match = content.match(/\{[\s\S]*\}/)
    if (!match) {
      queryVariantCache.set(normalizedQuery, baseVariants)
      return baseVariants
    }

    const parsed = JSON.parse(match[0]) as { translatedQuery?: unknown }
    const translatedQuery = typeof parsed.translatedQuery === 'string' ? parsed.translatedQuery.trim() : ''
    const variants = uniqueQueries([normalizedQuery, translatedQuery])
    queryVariantCache.set(normalizedQuery, variants)
    return variants
  } catch {
    queryVariantCache.set(normalizedQuery, baseVariants)
    return baseVariants
  }
}

async function parseFeedWithFallback(feedUrl: string) {
  try {
    return await rssParser.parseURL(feedUrl)
  } catch (error) {
    if (process.platform !== 'win32') {
      throw error
    }

    const safeUrl = feedUrl.replace(/'/g, "''")
    const command = `$ProgressPreference='SilentlyContinue'; (Invoke-WebRequest -UseBasicParsing -Headers @{'User-Agent'='Mozilla/5.0'} '${safeUrl}').Content`
    const { stdout } = await execFileAsync('powershell', ['-NoProfile', '-Command', command], {
      maxBuffer: 10 * 1024 * 1024,
    })

    return rssParser.parseString(stdout)
  }
}

function normalizeLink(url: string): string {
  try {
    const parsed = new URL(url)
    const redirected = parsed.searchParams.get('uddg')
    const googleRedirect = parsed.searchParams.get('q')
    return decodeURIComponent(redirected || googleRedirect || parsed.toString())
  } catch {
    return url
  }
}

function resolveUrl(baseUrl: string, url: string): string {
  if (!url) {
    return ''
  }

  try {
    return normalizeLink(new URL(url, baseUrl).toString())
  } catch {
    return normalizeLink(url)
  }
}

async function fetchHtmlPage(url: string, headers: Record<string, string> = requestHeaders): Promise<string> {
  try {
    const response = await fetch(url, { headers })
    if (!response.ok) {
      throw new Error(`HTML search failed with ${response.status} for ${url}`)
    }

    return response.text()
  } catch (error) {
    if (process.platform !== 'win32') {
      throw error
    }

    const safeUrl = url.replace(/'/g, "''")
    const headerEntries = Object.entries(headers)
      .map(([key, value]) => `'${key.replace(/'/g, "''")}'='${value.replace(/'/g, "''")}'`)
      .join('; ')
    const command = `$ProgressPreference='SilentlyContinue'; (Invoke-WebRequest -UseBasicParsing -Headers @{${headerEntries}} '${safeUrl}').Content`
    const { stdout } = await execFileAsync('powershell', ['-NoProfile', '-Command', command], {
      maxBuffer: 10 * 1024 * 1024,
    })

    return stdout
  }
}

async function fetchJson<T>(url: string, headers: Record<string, string> = requestHeaders): Promise<T> {
  try {
    const response = await fetch(url, { headers })
    if (!response.ok) {
      throw new Error(`JSON request failed with ${response.status} for ${url}`)
    }

    return (await response.json()) as T
  } catch (error) {
    if (process.platform !== 'win32') {
      throw error
    }

    const safeUrl = url.replace(/'/g, "''")
    const headerEntries = Object.entries(headers)
      .map(([key, value]) => `'${key.replace(/'/g, "''")}'='${value.replace(/'/g, "''")}'`)
      .join('; ')
    const command = `$ProgressPreference='SilentlyContinue'; (Invoke-WebRequest -UseBasicParsing -Headers @{${headerEntries}} '${safeUrl}').Content`
    const { stdout } = await execFileAsync('powershell', ['-NoProfile', '-Command', command], {
      maxBuffer: 10 * 1024 * 1024,
    })

    return JSON.parse(stdout.trim()) as T
  }
}

function mapFeedItemToCandidate(source: string, item: Record<string, unknown>): CandidateItem {
  return {
    source,
    externalId: String(item.guid || item.link || item.title || crypto.randomUUID()),
    title: sanitizeText(String(item.title || 'Untitled result')),
    snippet: sanitizeText(String(item.contentSnippet || item.content || item.summary || '')),
    url: String(item.link || ''),
    publishedAt: item.isoDate ? String(item.isoDate) : item.pubDate ? String(item.pubDate) : null,
    author: item.creator ? String(item.creator) : item.author ? String(item.author) : null,
    rawPayload: item,
  }
}

function digValues(root: unknown, key: string, bucket: unknown[] = []): unknown[] {
  if (!root || typeof root !== 'object') {
    return bucket
  }

  if (Array.isArray(root)) {
    root.forEach((item) => digValues(item, key, bucket))
    return bucket
  }

  const record = root as Record<string, unknown>
  if (key in record) {
    bucket.push(record[key])
  }

  Object.values(record).forEach((value) => digValues(value, key, bucket))
  return bucket
}

function getYoutubeText(value: unknown): string {
  if (!value) {
    return ''
  }

  if (typeof value === 'string') {
    return sanitizeText(value)
  }

  if (typeof value !== 'object') {
    return ''
  }

  const record = value as {
    simpleText?: unknown
    runs?: Array<{ text?: unknown }>
  }

  if (typeof record.simpleText === 'string') {
    return sanitizeText(record.simpleText)
  }

  if (Array.isArray(record.runs)) {
    return sanitizeText(
      record.runs
        .map((item) => (typeof item.text === 'string' ? item.text : ''))
        .join(' '),
    )
  }

  return ''
}

function isDuckDuckGoTopic(value: unknown): value is { FirstURL?: string; Text?: string } {
  if (!value || typeof value !== 'object') {
    return false
  }

  return !('Topics' in value)
}

async function fetchHtmlSearch(options: HtmlSearchOptions): Promise<CandidateItem[]> {
  const html = await fetchHtmlPage(options.url)
  const $ = load(html)
  const items = $(options.resultSelector)
    .slice(0, options.maxItems ?? 8)
    .map((_, element) => {
      const titleNode = $(element).find(options.titleSelector).first()
      const dataUrlNode = $(element).find('[data-url]').first()
      const citeNode = $(element).find('a.citeLinkClass').first()
      const directUrlNode = options.directUrlSelector
        ? $(element).find(options.directUrlSelector).first()
        : null
      const title = sanitizeText(titleNode.text())
      const siteName = sanitizeText(citeNode.find('span').first().text())
      const rawUrl =
        dataUrlNode.attr('data-url') ||
        directUrlNode?.attr('data-url') ||
        directUrlNode?.attr('href') ||
        titleNode.attr('href') ||
        ''
      const urlValue = resolveUrl(options.url, rawUrl)
      const snippet = sanitizeText($(element).find(options.snippetSelector).first().text())

      if (!title || !urlValue) {
        return null
      }

      if (options.includeUrl && !options.includeUrl(urlValue)) {
        return null
      }

      return {
        source: options.source,
        externalId: urlValue,
        title,
        snippet,
        url: urlValue,
        publishedAt: null,
        author: null,
        rawPayload: { title, snippet, url: urlValue, via: options.url, siteName },
      } satisfies CandidateItem
    })
    .get() as Array<CandidateItem | null>

  return items.filter((item): item is CandidateItem => item !== null)
}

function dedupeCandidateItems(items: CandidateItem[]) {
  const deduped = new Map<string, CandidateItem>()

  for (const item of items) {
    const key = `${item.source}:${item.url || item.externalId}`
    if (!deduped.has(key)) {
      deduped.set(key, item)
    }
  }

  return [...deduped.values()]
}

function hostMatches(url: string, domains: string[]): boolean {
  try {
    const hostname = new URL(url).hostname
    return domains.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`))
  } catch {
    return false
  }
}

function pathMatches(url: string, patterns: RegExp[]) {
  try {
    const pathname = new URL(url).pathname.toLowerCase()
    return patterns.some((pattern) => pattern.test(pathname))
  } catch {
    return false
  }
}

async function fetchDuckDuckGo(query: string): Promise<CandidateItem[]> {
  try {
    type DuckDuckGoTopic = { FirstURL?: string; Text?: string }
    const payload = await fetchJson<{
      AbstractURL?: string
      AbstractText?: string
      Heading?: string
      Results?: DuckDuckGoTopic[]
      RelatedTopics?: Array<
        | DuckDuckGoTopic
        | { Topics?: DuckDuckGoTopic[] }
      >
    }>(`https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_redirect=1&no_html=1`)

    const relatedTopics = (payload.RelatedTopics || []).reduce<DuckDuckGoTopic[]>((accumulator, entry) => {
      if ('Topics' in entry) {
        accumulator.push(...(entry.Topics || []))
      } else if (isDuckDuckGoTopic(entry)) {
        accumulator.push(entry)
      }

      return accumulator
    }, [])
    const results: DuckDuckGoTopic[] = [
      ...(payload.Heading && payload.AbstractURL
        ? [
            {
              FirstURL: payload.AbstractURL,
              Text: `${payload.Heading} ${payload.AbstractText || ''}`.trim(),
            },
          ]
        : []),
      ...(payload.Results || []),
      ...relatedTopics,
    ]

    return dedupeCandidateItems(
      results
        .slice(0, 8)
        .map((item) => {
          const url = item.FirstURL ? String(item.FirstURL) : ''
          const text = sanitizeText(item.Text || '')
          if (!url || !text) {
            return null
          }

          return {
            source: 'DuckDuckGo',
            externalId: url,
            title: text.slice(0, 140),
            snippet: text,
            url,
            publishedAt: null,
            author: null,
            rawPayload: item as Record<string, unknown>,
          } satisfies CandidateItem
        })
        .filter((item): item is NonNullable<typeof item> => item !== null),
    )
  } catch {
    const url = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`
    const html = await fetchHtmlPage(url)
    const $ = load(html)
    const items = $('a[href].result-link, a.result-link')
      .slice(0, 8)
      .map((_, element) => {
        const linkNode = $(element)
        const title = sanitizeText(linkNode.text())
        const urlValue = normalizeLink(linkNode.attr('href') || '')

        if (!title || !urlValue) {
          return null
        }

        return {
          source: 'DuckDuckGo',
          externalId: urlValue,
          title,
          snippet: title,
          url: urlValue,
          publishedAt: null,
          author: null,
          rawPayload: { title, url: urlValue },
        } satisfies CandidateItem
      })
      .get() as Array<CandidateItem | null>

    return items.filter((item): item is CandidateItem => item !== null)
  }
}

async function fetchGoogleSearch(
  query: string,
  source = 'Google',
  includeUrl?: (url: string) => boolean,
): Promise<CandidateItem[]> {
  const locales = containsCjk(query)
    ? [
        { hl: 'zh-CN', gl: 'CN', ceid: 'CN:zh-Hans' },
        { hl: 'en-US', gl: 'US', ceid: 'US:en' },
      ]
    : [{ hl: 'en-US', gl: 'US', ceid: 'US:en' }]

  const settled = await Promise.allSettled(
    locales.map(({ hl, gl, ceid }) =>
      parseFeedWithFallback(`https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=${hl}&gl=${gl}&ceid=${ceid}`),
    ),
  )

  const items = settled.flatMap((result) =>
    result.status === 'fulfilled'
      ? (result.value.items || []).slice(0, 8).map((item) => mapFeedItemToCandidate(source, item as Record<string, unknown>))
      : [],
  )

  return dedupeCandidateItems(items).filter((item) => {
    if (hostMatches(item.url, ['google.com', 'googleusercontent.com'])) {
      return false
    }

    return includeUrl ? includeUrl(item.url) : true
  })
}

async function fetchGoogleNews(query: string): Promise<CandidateItem[]> {
  const locales = containsCjk(query)
    ? [
        { hl: 'zh-CN', gl: 'CN', ceid: 'CN:zh-Hans' },
        { hl: 'en-US', gl: 'US', ceid: 'US:en' },
      ]
    : [{ hl: 'en-US', gl: 'US', ceid: 'US:en' }]

  const settled = await Promise.allSettled(
    locales.map(({ hl, gl, ceid }) => {
      const feedUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=${hl}&gl=${gl}&ceid=${ceid}`
      return parseFeedWithFallback(feedUrl)
    }),
  )

  const deduped = new Map<string, CandidateItem>()

  for (const result of settled) {
    if (result.status !== 'fulfilled') {
      continue
    }

    for (const item of (result.value.items || []).slice(0, 8)) {
      const candidate = {
        source: 'Google News',
        externalId: item.guid || item.link || item.title || crypto.randomUUID(),
        title: sanitizeText(item.title) || 'Untitled result',
        snippet: sanitizeText(item.contentSnippet || item.content || ''),
        url: item.link || '',
        publishedAt: item.isoDate || item.pubDate || null,
        author: item.creator || null,
        rawPayload: item as Record<string, unknown>,
      } satisfies CandidateItem

      const key = candidate.url || candidate.externalId
      if (!deduped.has(key)) {
        deduped.set(key, candidate)
      }
    }
  }

  return [...deduped.values()]
}

async function fetchBingNews(query: string): Promise<CandidateItem[]> {
  const locales = containsCjk(query)
    ? ['https://cn.bing.com/search', 'https://www.bing.com/search']
    : ['https://www.bing.com/search']

  const settled = await Promise.allSettled(
    locales.map((baseUrl) => parseFeedWithFallback(`${baseUrl}?q=${encodeURIComponent(query)}&format=rss`)),
  )

  const items = settled.flatMap((result) =>
    result.status === 'fulfilled'
      ? (result.value.items || []).slice(0, 10).map((item) => mapFeedItemToCandidate('Bing News', item as Record<string, unknown>))
      : [],
  )

  return dedupeCandidateItems(items)
}

async function fetchBiliBili(query: string): Promise<CandidateItem[]> {
  const payload = await fetchJson<{
    code?: number
    data?: {
      result?: Array<{
        aid?: number
        bvid?: string
        arcurl?: string
        title?: string
        description?: string
        author?: string
        play?: number | string
        pubdate?: number
        typename?: string
      }>
    }
  }>(
    `https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=${encodeURIComponent(query)}&page=1&order=click`,
    {
      ...requestHeaders,
      Referer: 'https://www.bilibili.com/',
    },
  )

  const results = payload.data?.result || []

  return results
    .slice(0, 10)
    .map((item) => {
      const url = item.arcurl || (item.bvid ? `https://www.bilibili.com/video/${item.bvid}` : '')
      const title = sanitizeText(item.title)
      const snippet = sanitizeText(`${item.typename || ''} ${item.description || ''}`)

      if (!url || !title) {
        return null
      }

      return {
        source: 'Bilibili',
        externalId: item.bvid || String(item.aid || url),
        title,
        snippet,
        url,
        publishedAt: item.pubdate ? new Date(item.pubdate * 1000).toISOString() : null,
        author: item.author || null,
        rawPayload: item as Record<string, unknown>,
      } satisfies CandidateItem
    })
    .filter((item): item is CandidateItem => item !== null)
}

async function fetchHackerNews(query: string): Promise<CandidateItem[]> {
  const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&tags=story&hitsPerPage=8`
  const response = await fetch(url, { headers: requestHeaders })
  if (!response.ok) {
    throw new Error(`Hacker News search failed with ${response.status}`)
  }

  const payload = (await response.json()) as { hits?: Array<Record<string, unknown>> }
  const hits = payload.hits || []

  return hits.map((item) => {
    const highlightResult = item._highlightResult as
      | { title?: { value?: string } }
      | undefined

    return {
      source: 'Hacker News',
      externalId: String(item.objectID || item.url || item.title || crypto.randomUUID()),
      title: sanitizeText(String(item.title || item.story_title || 'Untitled result')),
      snippet: sanitizeText(String(item.story_text || highlightResult?.title?.value || '')),
      url: String(item.url || item.story_url || 'https://news.ycombinator.com/'),
      publishedAt: item.created_at ? String(item.created_at) : null,
      author: item.author ? String(item.author) : null,
      rawPayload: item,
    }
  })
}

async function fetchSogouSearch(
  query: string,
  source = 'Sogou',
  includeUrl?: (url: string) => boolean,
): Promise<CandidateItem[]> {
  const url = `https://www.sogou.com/web?ie=utf8&query=${encodeURIComponent(query)}`

  try {
    const html = await fetchHtmlPage(url)
    const $ = load(html)
    const items = $('.results > .vrwrap')
      .slice(0, 10)
      .map((_, element) => {
        const titleNode = $(element).find('h3.vr-title a').first()
        const dataUrlNode = $(element).find('[data-url]').first()
        const citeNode = $(element).find('a.citeLinkClass').first()
        const directUrlNode = $(element).find('.r-sech[data-url], a.citeLinkClass').first()
        const title = sanitizeText(titleNode.text())
        const siteName = sanitizeText(citeNode.find('span').first().text())
        const rawUrl =
          dataUrlNode.attr('data-url') ||
          directUrlNode.attr('data-url') ||
          directUrlNode.attr('href') ||
          titleNode.attr('href') ||
          ''
        const urlValue = resolveUrl(url, rawUrl)
        const snippet = sanitizeText($(element).find('.fz-mid, .str_info, .img-text__content_c773, .wx-box-new .div-p2').first().text())
        const allText = sanitizeText($(element).text())
        const publishedAt = extractPublishedAtFromText(`${snippet} ${allText}`)

        if (!title || !urlValue) {
          return null
        }

        if (includeUrl && !includeUrl(urlValue)) {
          return null
        }

        return {
          source,
          externalId: urlValue,
          title,
          snippet,
          url: urlValue,
          publishedAt,
          author: null,
          rawPayload: { title, snippet, url: urlValue, via: url, siteName, publishedAt },
        } satisfies CandidateItem
      })
      .get() as Array<CandidateItem | null>

    return items.filter((item): item is CandidateItem => item !== null)
  } catch {
    return []
  }
}

async function fetchSiteSearchViaSogou(
  query: string,
  source: string,
  domains: string[],
  siteNames: string[] = [],
): Promise<CandidateItem[]> {
  const matchesSource = (item: CandidateItem) => {
    const siteName = String((item.rawPayload as { siteName?: unknown }).siteName || '')
    return (
      hostMatches(item.url, domains) ||
      siteNames.some((name) => siteName.includes(name))
    )
  }

  const siteItems = await fetchSogouSearch(`site:${domains[0]} ${query}`, source)
  const filteredSiteItems = siteItems.filter(matchesSource)

  if (filteredSiteItems.length > 0) {
    return filteredSiteItems
  }

  const fallbackItems = await fetchSogouSearch(query, source)
  return fallbackItems.filter(matchesSource)
}

async function fetchYouTube(query: string): Promise<CandidateItem[]> {
  const html = await fetchHtmlPage(
    `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
    youtubeRequestHeaders,
  )
  const match = html.match(/var ytInitialData\s*=\s*(\{[\s\S]*?\});/) ||
    html.match(/window\["ytInitialData"\]\s*=\s*(\{[\s\S]*?\});/)

  if (!match) {
    return []
  }

  const payload = JSON.parse(match[1]) as Record<string, unknown>
  const renderers = digValues(payload, 'videoRenderer') as Array<Record<string, unknown>>

  return dedupeCandidateItems(
    renderers
      .slice(0, 15)
      .map((renderer) => {
        const videoId = typeof renderer.videoId === 'string' ? renderer.videoId : ''
        const title = getYoutubeText(renderer.title)
        const snippet = getYoutubeText(renderer.detailedMetadataSnippets) || getYoutubeText(renderer.descriptionSnippet)
        const author = getYoutubeText(renderer.ownerText) || getYoutubeText(renderer.longBylineText)
        const publishedAt = getYoutubeText(renderer.publishedTimeText) || null

        if (!videoId || !title) {
          return null
        }

        return {
          source: 'YouTube',
          externalId: videoId,
          title,
          snippet,
          url: `https://www.youtube.com/watch?v=${videoId}`,
          publishedAt,
          author: author || null,
          rawPayload: renderer,
        } satisfies CandidateItem
      })
      .filter((item): item is CandidateItem => item !== null),
  ).slice(0, 10)
}

function getTwitterAuthorBio(author: TwitterAuthor | undefined) {
  return sanitizeText(author?.profile_bio?.description || author?.description || '')
}

function quoteTwitterQueryTerm(value: string) {
  const normalized = sanitizeText(value).replace(/"/g, '')
  if (!normalized) {
    return ''
  }

  return /\s/.test(normalized) ? `"${normalized}"` : normalized
}

function buildTwitterAdvancedQuery(query: string, sinceTime: number, untilTime: number) {
  const normalizedQuery = sanitizeText(query)
  const searchTerms = new Set<string>()
  const quotedOriginal = quoteTwitterQueryTerm(normalizedQuery)

  if (quotedOriginal) {
    searchTerms.add(quotedOriginal)
  }

  if (!containsCjk(normalizedQuery)) {
    for (const rule of twitterQueryAliasPatterns) {
      if (!rule.pattern.test(normalizedQuery)) {
        continue
      }

      for (const alias of rule.aliases) {
        const quotedAlias = quoteTwitterQueryTerm(alias)
        if (quotedAlias) {
          searchTerms.add(quotedAlias)
        }
      }
    }
  }

  const searchExpression =
    searchTerms.size > 1 ? `(${[...searchTerms].join(' OR ')})` : [...searchTerms][0] || normalizedQuery

  return `${searchExpression} -filter:retweets since_time:${sinceTime} until_time:${untilTime}`
}

function getUnixTimestampOffset(hoursAgo: number) {
  return Math.floor((Date.now() - hoursAgo * 3_600_000) / 1000)
}

function computeTwitterPriority(query: string, tweet: TwitterTweet) {
  const author = tweet.author
  const text = sanitizeText(tweet.text)
  const bio = getTwitterAuthorBio(author).toLowerCase()
  const authorName = sanitizeText(`${author?.name || ''} ${author?.userName || ''}`).toLowerCase()
  const querySignals = containsCjk(query)
    ? [query.trim().toLowerCase()].filter(Boolean)
    : query
        .toLowerCase()
        .split(/\s+/)
        .map((part) => part.trim())
        .filter((part) => part.length >= 3)
  const followers = typeof author?.followers === 'number' ? author.followers : 0
  const likeCount = typeof tweet.likeCount === 'number' ? tweet.likeCount : 0
  const retweetCount = typeof tweet.retweetCount === 'number' ? tweet.retweetCount : 0
  const quoteCount = typeof tweet.quoteCount === 'number' ? tweet.quoteCount : 0
  const replyCount = typeof tweet.replyCount === 'number' ? tweet.replyCount : 0
  const viewCount = typeof tweet.viewCount === 'number' ? tweet.viewCount : 0
  const engagement = likeCount + retweetCount * 2 + quoteCount * 2 + replyCount
  const textLength = text.length
  const hasOfficialMarker = officialAuthorKeywords.some((keyword) => bio.includes(keyword) || authorName.includes(keyword))
  const hasQuerySignal = querySignals.some((signal) => authorName.includes(signal) || bio.includes(signal))
  const verifiedType = (author?.verifiedType || '').toLowerCase()

  let priorityScore = 0
  if (tweet.isReply) {
    priorityScore -= 100
  }
  if (author?.isAutomated) {
    priorityScore -= 80
  }
  if (verifiedType === 'business' || verifiedType === 'government') {
    priorityScore += 110
  }
  if (author?.isVerified) {
    priorityScore += 80
  }
  if (author?.isBlueVerified) {
    priorityScore += 35
  }
  if (hasOfficialMarker && hasQuerySignal && (Boolean(author?.isVerified) || verifiedType === 'business' || verifiedType === 'government' || followers >= 50000)) {
    priorityScore += 35
  }
  if (followers >= 1000000) {
    priorityScore += 80
  } else if (followers >= 100000) {
    priorityScore += 50
  } else if (followers >= 10000) {
    priorityScore += 25
  } else if (followers >= 1000) {
    priorityScore += 10
  }

  priorityScore += Math.min(Math.floor(engagement / 5), 40)
  priorityScore += Math.min(Math.floor(viewCount / 1000), 25)

  if (textLength < 45) {
    priorityScore -= 20
  }
  if (/^(https?:\/\/\S+\s*)+$/.test(text)) {
    priorityScore -= 40
  }
  if (textLength < 30) {
    priorityScore -= 18
  }
  if (followers < 5000 && engagement < 5 && viewCount < 500) {
    priorityScore -= 22
  }

  const isPriorityAuthor =
    verifiedType === 'business' ||
    verifiedType === 'government' ||
    (Boolean(author?.isVerified) && (hasQuerySignal || followers >= 100000)) ||
    (Boolean(author?.isBlueVerified) && followers >= 50000) ||
    (hasOfficialMarker && hasQuerySignal && (Boolean(author?.isVerified) || verifiedType === 'business' || verifiedType === 'government' || followers >= 50000)) ||
    followers >= 100000

  const shouldDrop =
    Boolean(author?.isAutomated) ||
    !author?.userName ||
    textLength === 0 ||
    /^(https?:\/\/\S+\s*)+$/.test(text)

  return {
    priorityScore,
    isPriorityAuthor,
    followers,
    engagement,
    viewCount,
    shouldDrop,
  }
}

async function fetchOfficialBlogs(query: string): Promise<CandidateItem[]> {
  const settled = await Promise.allSettled(
    officialBlogDomains.map((domain) =>
      fetchGoogleSearch(`site:${domain} ${query}`, 'Official Blogs', (url) => hostMatches(url, [domain])),
    ),
  )

  return dedupeCandidateItems(
    settled.flatMap((result) => (result.status === 'fulfilled' ? result.value : [])),
  ).slice(0, 10)
}

async function fetchReddit(query: string): Promise<CandidateItem[]> {
  const isRedditPostUrl = (url: string) => pathMatches(url, [/\/comments\//])

  try {
    const payload = await fetchJson<{
      data?: {
        children?: Array<{
          data?: {
            id?: string
            name?: string
            title?: string
            selftext?: string
            permalink?: string
            url?: string
            author?: string
            created_utc?: number
            subreddit_name_prefixed?: string
          }
        }>
      }
    }>(
      `https://old.reddit.com/search.json?q=${encodeURIComponent(query)}&sort=new&t=week&limit=10`,
      redditRequestHeaders,
    )

    const children = payload.data?.children || []
    const items = children
      .map((entry) => {
        const data = entry.data
        const title = sanitizeText(data?.title)
        const permalink = typeof data?.permalink === 'string' ? data.permalink : ''
        const url = permalink ? resolveUrl('https://old.reddit.com', permalink) : sanitizeText(data?.url)
        const snippet = sanitizeText(data?.selftext || data?.subreddit_name_prefixed || '')
        const author = sanitizeText(data?.author)
        const publishedAt = typeof data?.created_utc === 'number'
          ? new Date(data.created_utc * 1000).toISOString()
          : null

        if (!title || !url || !isRedditPostUrl(url)) {
          return null
        }

        return {
          source: 'Reddit',
          externalId: String(data?.id || data?.name || url),
          title,
          snippet,
          url,
          publishedAt,
          author: author || null,
          rawPayload: data as Record<string, unknown>,
        } satisfies CandidateItem
      })
      .filter((item): item is CandidateItem => item !== null)

    if (items.length > 0) {
      return items
    }
  } catch {
    // Fall through to the HTML parser when JSON search is blocked or unavailable.
  }

  const html = await fetchHtmlPage(
    `https://old.reddit.com/search/?q=${encodeURIComponent(query)}&sort=new&t=week`,
    redditRequestHeaders,
  )

  if (/whoa there, pardner!/i.test(html) || /request has been blocked/i.test(html)) {
    return []
  }

  const $ = load(html)
  const items = $('.search-result')
    .slice(0, 10)
    .map((_, element) => {
      const titleNode = $(element).find('a.search-title').first()
      const title = sanitizeText(titleNode.text())
      const url = titleNode.attr('href') || ''
      const snippet = sanitizeText($(element).find('.search-result-body .md').first().text())
      const author = sanitizeText($(element).find('.search-author').first().text())
      const publishedAtRaw =
        $(element).find('.search-time').first().attr('datetime') ||
        $(element).find('.search-time').first().text() ||
        ''
      const publishedAt = parsePublishedAtText(publishedAtRaw)

      if (!title || !url || !isRedditPostUrl(url)) {
        return null
      }

      return {
        source: 'Reddit',
        externalId: url,
        title,
        snippet,
        url,
        publishedAt,
        author: author || null,
        rawPayload: {
          title,
          snippet,
          url,
          author,
          publishedAtRaw,
          publishedAt,
        },
      } satisfies CandidateItem
    })
    .get() as Array<CandidateItem | null>

  return items.filter((item): item is CandidateItem => item !== null)
}

async function fetchTwitter(query: string): Promise<CandidateItem[]> {
  if (!config.twitterApiKey) {
    return []
  }

  const sinceTime = getUnixTimestampOffset(24 * 7)
  const untilTime = Math.floor(Date.now() / 1000)
  const searchQuery = buildTwitterAdvancedQuery(query, sinceTime, untilTime)
  const searchTypes: Array<'Latest' | 'Top'> = ['Latest', 'Top']
  const settled = await Promise.allSettled(
    searchTypes.map(async (queryType) => {
      const requestUrl = new URL('https://api.twitterapi.io/twitter/tweet/advanced_search')
      requestUrl.searchParams.set('query', searchQuery)
      requestUrl.searchParams.set('queryType', queryType)

      const response = await fetch(requestUrl, {
        headers: {
          ...requestHeaders,
          'x-api-key': config.twitterApiKey,
        },
      })

      if (!response.ok) {
        const detail = sanitizeText(await response.text())
        throw new Error(`twitterapi.io ${queryType} search failed with ${response.status}${detail ? `: ${detail}` : ''}`)
      }

      const payload = (await response.json()) as TwitterAdvancedSearchResponse
      return payload.tweets || []
    }),
  )

  const rejected = settled.find((result) => result.status === 'rejected')
  if (rejected?.status === 'rejected') {
    throw rejected.reason instanceof Error ? rejected.reason : new Error(String(rejected.reason))
  }

  const tweets = settled.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
  const authorCounts = new Map<string, number>()

  return tweets
    .filter((tweet) => tweet.id && tweet.text)
    .map((tweet) => ({
      tweet,
      priority: computeTwitterPriority(query, tweet),
    }))
    .filter((entry) => !entry.priority.shouldDrop)
    .sort((left, right) => right.priority.priorityScore - left.priority.priorityScore)
    .filter(({ tweet }) => {
      const authorKey = tweet.author?.userName?.toLowerCase() || 'unknown'
      const count = authorCounts.get(authorKey) || 0
      if (count >= 3) {
        return false
      }

      authorCounts.set(authorKey, count + 1)
      return true
    })
    .slice(0, 30)
    .map((entry) => {
      const author = entry.tweet.author
      const tweetUrl =
        entry.tweet.url ||
        (author?.userName
          ? `https://x.com/${author.userName}/status/${entry.tweet.id}`
          : `https://x.com/i/web/status/${entry.tweet.id}`)

      return {
        source: 'Twitter',
        externalId: String(entry.tweet.id),
        title: sanitizeText(String(entry.tweet.text).slice(0, 140)),
        snippet: sanitizeText(entry.tweet.text),
        url: tweetUrl,
        publishedAt: entry.tweet.createdAt || null,
        author: author?.userName || null,
        rawPayload: {
          ...entry.tweet,
          sourceQuality: {
            priorityScore: entry.priority.priorityScore,
            isPriorityAuthor: entry.priority.isPriorityAuthor,
            followers: entry.priority.followers,
            engagement: entry.priority.engagement,
            viewCount: entry.priority.viewCount,
          },
        } as Record<string, unknown>,
      } satisfies CandidateItem
    })
}

function logSource(query: string, source: string, details: Record<string, unknown>) {
  console.log('[source]', source, JSON.stringify({ query, ...details }))
}

function countBySource(items: CandidateItem[]) {
  return items.reduce<Record<string, number>>((accumulator, item) => {
    accumulator[item.source] = (accumulator[item.source] || 0) + 1
    return accumulator
  }, {})
}

export async function fetchCandidates(query: string): Promise<CandidateItem[]> {
  const queryVariants = await buildQueryVariants(query)
  const sourceFetchers = queryVariants.flatMap((variant) => [
    { source: 'Google News', variant, run: () => fetchGoogleNews(variant) },
    { source: 'Bing News', variant, run: () => fetchBingNews(variant) },
    { source: 'Hacker News', variant, run: () => fetchHackerNews(variant) },
    { source: 'Reddit', variant, run: () => fetchReddit(variant) },
    { source: 'YouTube', variant, run: () => fetchYouTube(variant) },
    { source: 'Official Blogs', variant, run: () => fetchOfficialBlogs(variant) },
    { source: 'Sogou', variant, run: () => fetchSogouSearch(variant) },
    { source: 'Bilibili', variant, run: () => fetchBiliBili(variant) },
    { source: 'Weibo', variant, run: () => fetchSiteSearchViaSogou(variant, 'Weibo', ['weibo.com', 'weibo.cn', 'm.weibo.cn'], ['微博']) },
    { source: 'Twitter', variant, run: () => fetchTwitter(variant) },
  ] as const)

  const settled = await Promise.allSettled(sourceFetchers.map((item) => item.run()))

  settled.forEach((result, index) => {
    const source = sourceFetchers[index].source
    const variant = sourceFetchers[index].variant
    if (result.status === 'fulfilled') {
      logSource(query, source, { variant, count: result.value.length })
      return
    }

    const reason = result.reason instanceof Error ? result.reason.message : String(result.reason)
    logSource(query, source, { variant, error: reason })
  })

  const all = settled.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
  const dedupedItems = dedupeCandidateItems(all)
  const rawBySource = countBySource(all)
  const dedupedBySource = countBySource(dedupedItems)

  logSource(query, 'query-variants', {
    variants: queryVariants,
  })

  Object.keys({ ...rawBySource, ...dedupedBySource })
    .sort((left, right) => left.localeCompare(right))
    .forEach((source) => {
      logSource(query, source, {
        fetched: rawBySource[source] || 0,
        afterDedup: dedupedBySource[source] || 0,
      })
    })

  logSource(query, 'all', {
    rawCount: all.length,
    dedupedCount: dedupedItems.length,
  })

  return dedupedItems
}