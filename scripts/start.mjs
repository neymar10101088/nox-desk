import { existsSync, readdirSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
function newest(path) {
  const stat = statSync(path)
  if (stat.isFile()) return stat.mtimeMs
  return Math.max(stat.mtimeMs, ...readdirSync(path).map(name => newest(path + '/' + name)))
}

const outputs = ['dist/server/index.js', 'dist/web/index.html']
const inputs = ['server', 'shared', 'client', 'public', 'index.html', 'vite.config.ts', 'package-lock.json']
const outdated = () => Math.max(...inputs.map(newest)) > Math.min(...outputs.map(newest))
if (!outputs.every(existsSync) || (existsSync('node_modules/typescript') && outdated())) {
  const result = spawnSync(process.execPath, [process.env.npm_execpath, 'run', 'build'], { stdio: 'inherit' })
  if (result.status !== 0) process.exit(result.status ?? 1)
}
await import('../dist/server/index.js')
