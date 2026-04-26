export function stripHtml(value) {
  return String(value || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

export function normalizeText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim()
}

export function parseDate(value) {
  const input = normalizeText(value)
  if (!input) {
    return null
  }

  const parsed = Date.parse(input)
  if (Number.isNaN(parsed)) {
    return null
  }

  return new Date(parsed).toISOString()
}

export function unique(items, keyBuilder) {
  const seen = new Set()
  const result = []

  for (const item of items) {
    const key = keyBuilder(item)
    if (!key || seen.has(key)) {
      continue
    }
    seen.add(key)
    result.push(item)
  }

  return result
}

export function parseRssItems(xmlText) {
  const items = []
  const itemMatches = xmlText.match(/<item\b[\s\S]*?<\/item>/gi) || []

  for (const rawItem of itemMatches) {
    const getTag = (tag) => {
      const match = rawItem.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\/${tag}>`, 'i'))
      return stripHtml(match?.[1] || '')
    }

    items.push({
      title: getTag('title'),
      link: getTag('link'),
      description: getTag('description'),
      pubDate: getTag('pubDate'),
      guid: getTag('guid'),
      author: getTag('author'),
    })
  }

  return items
}

export function slugify(value) {
  return normalizeText(value)
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-')
    .replace(/^-+|-+$/g, '')
}
