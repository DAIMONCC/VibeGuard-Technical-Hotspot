import { fetchJson, fetchText } from './shared/http.mjs'
import { parseDate, parseRssItems, normalizeText, unique } from './shared/normalizers.mjs'

function parseArgs(argv) {
  const args = {}
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (!value.startsWith('--')) {
      continue
    }
    const key = value.slice(2)
    const next = argv[index + 1]
    if (!next || next.startsWith('--')) {
      args[key] = true
      continue
    }
    args[key] = next
    index += 1
  }
  return args
}

function mapCandidate(source, item) {
  return {
    source,
    externalId: item.guid || item.link || item.url || `${source}:${item.title}`,
    title: normalizeText(item.title || 'Untitled result'),
    snippet: normalizeText(item.description || item.snippet || item.story_text || ''),
    url: item.link || item.url || '',
    publishedAt: parseDate(item.pubDate || item.created_at || item.publishedAt),
    author: normalizeText(item.author || ''),
    rawPayload: item,
    fetchedAt: new Date().toISOString(),
  }
}

async function fetchGoogleNews(query) {
  const xml = await fetchText(`https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`)
  return parseRssItems(xml).map((item) => mapCandidate('Google News', item))
}

async function fetchBingNews(query) {
  const xml = await fetchText(`https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss`)
  return parseRssItems(xml).map((item) => mapCandidate('Bing News', item))
}

async function fetchDuckDuckGo(query) {
  const payload = await fetchJson(`https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&no_redirect=1`)
  const items = []

  if (payload.AbstractURL) {
    items.push({
      title: payload.Heading || query,
      link: payload.AbstractURL,
      description: payload.AbstractText || '',
      guid: payload.AbstractURL,
    })
  }

  const flattenTopics = (topics) => {
    for (const topic of topics || []) {
      if (Array.isArray(topic.Topics)) {
        flattenTopics(topic.Topics)
      } else if (topic.FirstURL || topic.Text) {
        items.push({
          title: topic.Text || query,
          link: topic.FirstURL || '',
          description: topic.Text || '',
          guid: topic.FirstURL || topic.Text,
        })
      }
    }
  }

  flattenTopics(payload.RelatedTopics)
  return items.map((item) => mapCandidate('DuckDuckGo', item))
}

async function fetchHackerNews(query) {
  const payload = await fetchJson(`https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(query)}&tags=story&hitsPerPage=10`)
  return (payload.hits || []).map((item) => mapCandidate('Hacker News', {
    title: item.title,
    url: item.url,
    link: item.url,
    description: item.story_text || '',
    created_at: item.created_at,
    author: item.author,
    guid: item.objectID,
  }))
}

const useBlipbird = process.env.VIBEGUARD_X_PROVIDER === 'blipbird'
const twitterKey = (useBlipbird ? process.env.BLIPBIRD_API_KEY : process.env.TWITTERAPI_IO_API_KEY)?.trim()

async function fetchTwitter(query) {
  const host = useBlipbird ? 'api.blipbird.com' : 'api.twitterapi.io'
  const url = new URL(`https://${host}/twitter/tweet/advanced_search`)
  url.searchParams.set('query', query)
  url.searchParams.set('queryType', 'Latest')

  const payload = await fetchJson(url.toString(), {
    redirect: 'error',
    headers: {
      'x-api-key': twitterKey,
    },
  })

  if (!Array.isArray(payload?.tweets)) throw new Error('Invalid Twitter search response')
  return payload.tweets.map((item) => mapCandidate('Twitter', {
    title: (item.text || '').slice(0, 120),
    url: item.url,
    link: item.url,
    description: item.text || '',
    created_at: item.createdAt,
    author: item.author?.userName || item.author?.name || '',
    guid: item.id,
  }))
}

const args = parseArgs(process.argv.slice(2))
const query = String(args.query || '').trim()
const sources = String(args.sources || 'google-news,bing-news,duckduckgo,hacker-news,twitter')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean)

if (!query) {
  console.error('--query is required')
  process.exit(1)
}

const runners = {
  'google-news': fetchGoogleNews,
  'bing-news': fetchBingNews,
  duckduckgo: fetchDuckDuckGo,
  'hacker-news': fetchHackerNews,
  twitter: fetchTwitter,
}

const sourceStats = []
const skippedSources = []

for (const source of sources) {
  if (!runners[source]) {
    skippedSources.push({ source, reason: 'unsupported-source' })
  }
  if (source === 'twitter' && !twitterKey) {
    skippedSources.push({ source, reason: 'missing-twitter-api-key' })
  }
}

const settled = await Promise.all(
  sources
    .filter((source) => runners[source] && (source !== 'twitter' || twitterKey))
    .map(async (source) => {
      try {
        const items = await runners[source](query)
        return { source, items, status: 'ok' }
      } catch (error) {
        return {
          source,
          items: [],
          status: 'error',
          message: String(error?.message || error || 'unknown source error'),
        }
      }
    }),
)

const candidates = []
const errors = []

for (const entry of settled) {
  if (entry.status === 'ok') {
    sourceStats.push({ source: entry.source, count: entry.items.length, status: 'ok' })
    candidates.push(...entry.items)
  } else {
    errors.push(entry.message)
    sourceStats.push({ source: entry.source, count: 0, status: 'error', message: entry.message })
  }
}

console.log(JSON.stringify({
  ok: true,
  query,
  candidates: unique(candidates, (item) => `${item.source}:${item.url || item.externalId}`),
  errors,
  sourceStats,
  skippedSources,
}, null, 2))
