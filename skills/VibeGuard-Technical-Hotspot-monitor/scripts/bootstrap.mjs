import { ensureDataFiles, skillPaths } from './shared/storage.mjs'

ensureDataFiles()

console.log(JSON.stringify({
  ok: true,
  message: 'VibeGuard Technical Hotspot Monitor initialized',
  paths: skillPaths(),
}, null, 2))
