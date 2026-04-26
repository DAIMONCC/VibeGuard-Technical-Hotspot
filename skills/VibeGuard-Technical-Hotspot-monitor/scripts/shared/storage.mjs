import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const currentDir = path.dirname(fileURLToPath(import.meta.url))
const skillRoot = path.resolve(currentDir, '..', '..')
const dataDir = path.join(skillRoot, 'data')
const cacheDir = path.join(dataDir, 'cache')

const stateFiles = {
  watches: path.join(dataDir, 'watches.json'),
  results: path.join(dataDir, 'results.json'),
  runs: path.join(dataDir, 'runs.json'),
}

function nowIso() {
  return new Date().toISOString()
}

function defaultDocument() {
  return {
    version: 1,
    updatedAt: nowIso(),
    items: [],
  }
}

export function ensureDataFiles() {
  fs.mkdirSync(cacheDir, { recursive: true })

  for (const filePath of Object.values(stateFiles)) {
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, JSON.stringify(defaultDocument(), null, 2))
    }
  }
}

export function readState(name) {
  ensureDataFiles()
  const filePath = stateFiles[name]
  const text = fs.readFileSync(filePath, 'utf8')
  return JSON.parse(text)
}

export function writeState(name, document) {
  ensureDataFiles()
  const filePath = stateFiles[name]
  const nextDocument = {
    ...document,
    version: 1,
    updatedAt: nowIso(),
  }
  const tempPath = `${filePath}.tmp`
  fs.writeFileSync(tempPath, JSON.stringify(nextDocument, null, 2))
  fs.renameSync(tempPath, filePath)
  return nextDocument
}

export function readWatches() {
  return readState('watches')
}

export function writeWatches(document) {
  return writeState('watches', document)
}

export function readRuns() {
  return readState('runs')
}

export function writeRuns(document) {
  return writeState('runs', document)
}

export function readResults() {
  return readState('results')
}

export function writeResults(document) {
  return writeState('results', document)
}

export function getCachePath(fileName) {
  ensureDataFiles()
  return path.join(cacheDir, fileName)
}

export function createId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

export function skillPaths() {
  return {
    skillRoot,
    dataDir,
    cacheDir,
    ...stateFiles,
  }
}
