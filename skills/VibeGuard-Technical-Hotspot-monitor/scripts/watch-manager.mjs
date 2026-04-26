import { createId, ensureDataFiles, readWatches, writeWatches } from './shared/storage.mjs'

function parseArgs(argv) {
  const args = { _: [] }

  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (!value.startsWith('--')) {
      args._.push(value)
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

function fail(message) {
  console.error(message)
  process.exit(1)
}

ensureDataFiles()

const args = parseArgs(process.argv.slice(2))
const command = args._[0]
const watches = readWatches()

if (!command) {
  fail('usage: watch-manager.mjs <add|remove|enable|disable|list> [options]')
}

if (command === 'list') {
  console.log(JSON.stringify(watches, null, 2))
  process.exit(0)
}

if (command === 'add') {
  const query = String(args.query || '').trim()
  if (!query) {
    fail('--query is required')
  }

  const intervalMinutes = Math.max(5, Number(args.interval || 15))
  const item = {
    id: createId('watch'),
    query,
    intervalMinutes,
    enabled: true,
    lastCheckedAt: null,
    createdAt: new Date().toISOString(),
    notes: String(args.notes || ''),
  }

  if (watches.items.some((existing) => existing.query.toLowerCase() === query.toLowerCase())) {
    fail('watch already exists for this query')
  }

  watches.items.unshift(item)
  writeWatches(watches)
  console.log(JSON.stringify({ ok: true, item }, null, 2))
  process.exit(0)
}

const id = String(args.id || '').trim()
if (!id) {
  fail('--id is required')
}

const target = watches.items.find((item) => item.id === id)
if (!target) {
  fail('watch not found')
}

if (command === 'remove') {
  watches.items = watches.items.filter((item) => item.id !== id)
  writeWatches(watches)
  console.log(JSON.stringify({ ok: true, removed: id }, null, 2))
  process.exit(0)
}

if (command === 'enable' || command === 'disable') {
  target.enabled = command === 'enable'
  writeWatches(watches)
  console.log(JSON.stringify({ ok: true, item: target }, null, 2))
  process.exit(0)
}

fail(`unknown command: ${command}`)
