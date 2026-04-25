function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function containsCjk(value: string): boolean {
  return /[\u3400-\u9fff\uf900-\ufaff]/.test(value)
}

function isShortAlphaNumericToken(value: string): boolean {
  return /^[A-Za-z0-9]{1,3}$/.test(value)
}

function isUppercaseAlphaNumericToken(value: string): boolean {
  return /^[A-Z0-9]{1,3}$/.test(value)
}

export function splitQueryTerms(query: string): string[] {
  return query
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean)
}

export function matchesQueryTerm(content: string, term: string): boolean {
  const normalizedTerm = term.trim()
  if (!normalizedTerm) {
    return false
  }

  if (containsCjk(normalizedTerm)) {
    return content.toLowerCase().includes(normalizedTerm.toLowerCase())
  }

  if (isShortAlphaNumericToken(normalizedTerm)) {
    const source = isUppercaseAlphaNumericToken(normalizedTerm) ? content : content.toLowerCase()
    const needle = isUppercaseAlphaNumericToken(normalizedTerm) ? normalizedTerm : normalizedTerm.toLowerCase()
    const pattern = new RegExp(`(^|[^A-Za-z0-9])${escapeRegExp(needle)}(?=$|[^A-Za-z0-9])`)
    return pattern.test(source)
  }

  return content.toLowerCase().includes(normalizedTerm.toLowerCase())
}

export function countMatchedQueryTerms(query: string, content: string): {
  totalTerms: number
  matchedTerms: number
} {
  const queryTerms = splitQueryTerms(query)
  const matchedTerms = queryTerms.filter((term) => matchesQueryTerm(content, term)).length

  return {
    totalTerms: queryTerms.length,
    matchedTerms,
  }
}