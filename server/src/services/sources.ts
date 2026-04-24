import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import Parser from 'rss-parser'
import { load } from 'cheerio'

import { config } from '../config.js'
import { type CandidateItem } from '../types.js'

const rssParser = new Parser()
const execFileAsync = promisify(execFile)
const requestHeaders = {
  'User-Agent': 'Mozilla/5.0 (compatible; YDHotMonitor/1.0; +https://localhost)',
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

function sanitizeText(value: string | null | undefined): string {
  if (!value) {
    return ''
  }

  return load(`<div>${value}</div>`)('div').text().replace(/\s+/g, ' ').trim()
}

function containsCjk(value: string): boolean {
  return /[\u3400-\u9fff\uf900-\ufaff]/.test(value)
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

async function fetchHtmlPage(url: string): Promise<string> {
  const response = await fetch(url, { headers: requestHeaders })
  if (!response.ok) {
    throw new Error(`HTML search failed with ${response.status} for ${url}`)
  }

  return response.text()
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

function hostMatches(url: string, domains: string[]): boolean {
  try {
    const hostname = new URL(url).hostname
    return domains.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`))
  } catch {
    return false
  }
}

async function fetchDuckDuckGo(query: string): Promise<CandidateItem[]> {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`
  const response = await fetch(url, { headers: requestHeaders })
  if (!response.ok) {
    throw new Error(`DuckDuckGo search failed with ${response.status}`)
  }

  const html = await response.text()
  const $ = load(html)
  const items = $('.result')
    .slice(0, 8)
    .map((_, element) => {
      const linkNode = $(element).find('.result__a').first()
      const title = sanitizeText(linkNode.text())
      const urlValue = normalizeLink(linkNode.attr('href') || '')
      const snippet = sanitizeText($(element).find('.result__snippet').text())

      if (!title || !urlValue) {
        return null
      }

      return {
        source: 'DuckDuckGo',
        externalId: urlValue,
        title,
        snippet,
        url: urlValue,
        publishedAt: null,
        author: null,
        rawPayload: { title, snippet, url: urlValue },
      } satisfies CandidateItem
    })
    .get() as Array<CandidateItem | null>

  return items.filter((item): item is CandidateItem => item !== null)
}

async function fetchGoogleSearch(query: string): Promise<CandidateItem[]> {
  const url = `https://www.google.com/search?gbv=1&hl=${containsCjk(query) ? 'zh-CN' : 'en'}&num=8&q=${encodeURIComponent(query)}`

  try {
    return await fetchHtmlSearch({
      source: 'Google',
      url,
      resultSelector: 'a:has(h3)',
      titleSelector: 'h3',
      snippetSelector: 'div[style*="-webkit-line-clamp"], .VwiC3b, .s3v9rd',
      maxItems: 8,
      includeUrl: (itemUrl) => !hostMatches(itemUrl, ['google.com', 'googleusercontent.com']),
    })
  } catch {
    return []
  }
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
    ? [
        'https://cn.bing.com/news/search',
        'https://www.bing.com/news/search',
      ]
    : ['https://www.bing.com/news/search']

  const deduped = new Map<string, CandidateItem>()

  for (const baseUrl of locales) {
    const feedUrl = `${baseUrl}?q=${encodeURIComponent(query)}&format=RSS`

    try {
      const feed = await parseFeedWithFallback(feedUrl)
      for (const item of (feed.items || []).slice(0, 8)) {
        const candidate = {
          source: 'Bing News',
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
    } catch {
      continue
    }
  }

  return [...deduped.values()]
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

async function fetchSogouSearch(query: string, source = 'Sogou'): Promise<CandidateItem[]> {
  const url = `https://www.sogou.com/web?ie=utf8&query=${encodeURIComponent(query)}`

  try {
    return await fetchHtmlSearch({
      source,
      url,
      resultSelector: '.results > .vrwrap',
      titleSelector: 'h3.vr-title a',
      snippetSelector: '.fz-mid, .str_info, .img-text__content_c773, .wx-box-new .div-p2',
      directUrlSelector: '.r-sech[data-url], a.citeLinkClass',
      maxItems: 10,
    })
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

async function fetchTwitter(query: string): Promise<CandidateItem[]> {
  if (!config.twitterApiKey) {
    return []
  }

  const requestUrl = new URL('https://api.twitterapi.io/twitter/tweet/advanced_search')
  requestUrl.searchParams.set('query', `${query} -filter:retweets`)
  requestUrl.searchParams.set('queryType', 'Latest')

  const response = await fetch(requestUrl, {
    headers: {
      ...requestHeaders,
      'x-api-key': config.twitterApiKey,
    },
  })

  if (!response.ok) {
    const detail = sanitizeText(await response.text())
    throw new Error(`twitterapi.io search failed with ${response.status}${detail ? `: ${detail}` : ''}`)
  }

  const payload = (await response.json()) as {
    tweets?: Array<{
      id?: string
      url?: string
      text?: string
      createdAt?: string
      author?: {
        userName?: string
      }
    }>
  }

  const tweets = payload.tweets || []

  return tweets
    .filter((tweet) => tweet.id && tweet.text)
    .slice(0, 10)
    .map((tweet) => {
      const author = tweet.author
      const tweetUrl =
        tweet.url ||
        (author?.userName
          ? `https://x.com/${author.userName}/status/${tweet.id}`
          : `https://x.com/i/web/status/${tweet.id}`)

    return {
      source: 'Twitter',
        externalId: String(tweet.id),
        title: sanitizeText(String(tweet.text).slice(0, 140)),
        snippet: sanitizeText(tweet.text),
        url: tweetUrl,
        publishedAt: tweet.createdAt || null,
        author: author?.userName || null,
        rawPayload: tweet as Record<string, unknown>,
      } satisfies CandidateItem
    })
}

export async function fetchCandidates(query: string): Promise<CandidateItem[]> {
  const settled = await Promise.allSettled([
    fetchDuckDuckGo(query),
    fetchGoogleSearch(query),
    fetchGoogleNews(query),
    fetchBingNews(query),
    fetchHackerNews(query),
    fetchSogouSearch(query),
    fetchSiteSearchViaSogou(query, 'Bilibili', ['bilibili.com', 'b23.tv'], ['哔哩哔哩', 'bilibili']),
    fetchSiteSearchViaSogou(query, 'Weibo', ['weibo.com', 'weibo.cn', 'm.weibo.cn'], ['微博']),
    fetchTwitter(query),
  ])

  const all = settled.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
  const deduped = new Map<string, CandidateItem>()

  for (const item of all) {
    const key = `${item.source}:${item.url || item.externalId}`
    if (!deduped.has(key)) {
      deduped.set(key, item)
    }
  }

  return [...deduped.values()]
}