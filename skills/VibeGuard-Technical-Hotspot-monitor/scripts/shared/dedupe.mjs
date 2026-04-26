function tokenize(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter((token) => token.length >= 3)
}

function jaccard(leftTokens, rightTokens) {
  if (leftTokens.length === 0 || rightTokens.length === 0) {
    return 0
  }

  const left = new Set(leftTokens)
  const right = new Set(rightTokens)
  let overlap = 0

  for (const token of left) {
    if (right.has(token)) {
      overlap += 1
    }
  }

  return overlap / new Set([...left, ...right]).size
}

function isNearDuplicate(left, right) {
  if (left.url && right.url && left.url === right.url) {
    return true
  }

  const titleSimilarity = jaccard(tokenize(left.title), tokenize(right.title))
  const bodySimilarity = jaccard(tokenize(`${left.title} ${left.snippet}`), tokenize(`${right.title} ${right.snippet}`))
  return titleSimilarity >= 0.84 || (titleSimilarity >= 0.6 && bodySimilarity >= 0.75)
}

export function dedupeCandidates(items) {
  const selected = []

  for (const item of items) {
    if (!selected.some((existing) => isNearDuplicate(existing, item))) {
      selected.push(item)
    }
  }

  return selected
}
