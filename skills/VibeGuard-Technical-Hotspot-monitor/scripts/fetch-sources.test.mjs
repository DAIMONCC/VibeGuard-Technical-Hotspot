import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'

function search(env, status = 200) {
  // Run the real CLI in isolation, with only fixture credentials and an in-memory response.
  const program = `
    process.argv = ['node', 'fetch-sources.mjs', '--query', 'AI & tools', '--sources', 'twitter']
    global.fetch = async (url, options) => {
      const parsed = new URL(url)
      console.error(JSON.stringify([parsed.host, parsed.searchParams.get('query'),
        options.headers['x-api-key'], options.redirect]))
      return new Response(JSON.stringify({ tweets: [{
        id: '1', text: 'example', url: 'https://x.com/test/status/1', author: { userName: 'test' },
      }], has_next_page: true, next_cursor: 'unused' }), { status: ${status} })
    }
    await import('./fetch-sources.mjs')
  `
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', program], {
    env, cwd: new URL('.', import.meta.url), encoding: 'utf8',
  })
  assert.equal(run.status, 0, run.stderr)
  return { result: JSON.parse(run.stdout), request: run.stderr && JSON.parse(run.stderr) }
}

const keys = { BLIPBIRD_API_KEY: 'new', TWITTERAPI_IO_API_KEY: 'old' }

test('one page of X candidates with an explicit provider', () => {
  const { result, request } = search({ ...keys, VIBEGUARD_X_PROVIDER: 'blipbird' })
  assert.deepEqual(request, ['api.blipbird.com', 'AI & tools', 'new', 'error'])
  assert.equal(result.candidates[0].author, 'test')
  assert.equal(result.sourceStats[0].count, 1)
})

test('a missing selected key is skipped, never counted as a success', () => {
  const { result, request } = search({ TWITTERAPI_IO_API_KEY: 'old', VIBEGUARD_X_PROVIDER: 'blipbird' })
  assert.equal(request, '')
  assert.equal(result.skippedSources[0].reason, 'missing-twitter-api-key')
  assert.deepEqual(result.sourceStats, [])
})

test('a key alone does not switch providers or turn a 410 into an empty result', () => {
  const { result, request } = search(keys, 410)
  assert.equal(request[0], 'api.twitterapi.io')
  assert.equal(request[2], 'old')
  assert.equal(result.sourceStats[0].status, 'error')
  assert.match(result.errors[0], /410/)
})
