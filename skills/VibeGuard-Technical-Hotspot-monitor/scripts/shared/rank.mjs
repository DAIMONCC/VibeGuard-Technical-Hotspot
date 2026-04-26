const sourceWeights = {
  'Google News': 45,
  'Bing News': 40,
  'Hacker News': 34,
  DuckDuckGo: 14,
  Twitter: 28,
}

function countMatches(query, content) {
  const terms = String(query || '')
    .toLowerCase()
    .split(/\s+/)
    .map((term) => term.trim())
    .filter(Boolean)

  if (terms.length === 0) {
    return 0
  }

  const lowerContent = String(content || '').toLowerCase()
  return terms.reduce((count, term) => count + (lowerContent.includes(term) ? 1 : 0), 0)
}

function freshnessScore(publishedAt) {
  if (!publishedAt) {
    return 0
  }

  const ageHours = (Date.now() - new Date(publishedAt).getTime()) / 3600000
  if (!Number.isFinite(ageHours)) {
    return 0
  }
  if (ageHours <= 24) {
    return 20
  }
  if (ageHours <= 72) {
    return 10
  }
  if (ageHours <= 7 * 24) {
    return 4
  }
  return -20
}

export function rankCandidates(query, items) {
  return items
    .map((item) => {
      const matches = countMatches(query, `${item.title} ${item.snippet}`)
      const score = matches * 25 + (sourceWeights[item.source] || 0) + freshnessScore(item.publishedAt)
      return { ...item, score }
    })
    .sort((left, right) => right.score - left.score)
}
