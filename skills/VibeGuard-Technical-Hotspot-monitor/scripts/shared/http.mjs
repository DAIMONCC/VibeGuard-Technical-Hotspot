const defaultHeaders = {
  'User-Agent': 'Mozilla/5.0 (compatible; VibeGuardSkill/1.0; +https://localhost)',
  'Accept-Language': 'en-US,en;q=0.9',
}

async function request(url, options = {}) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs || 15000)

  try {
    const response = await fetch(url, {
      ...options,
      headers: {
        ...defaultHeaders,
        ...(options.headers || {}),
      },
      signal: controller.signal,
    })

    if (!response.ok) {
      throw new Error(`${response.status} ${response.statusText}`)
    }

    return response
  } finally {
    clearTimeout(timeout)
  }
}

export async function fetchText(url, options = {}) {
  const response = await request(url, options)
  return response.text()
}

export async function fetchJson(url, options = {}) {
  const response = await request(url, options)
  return response.json()
}
