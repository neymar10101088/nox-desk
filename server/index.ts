import { homedir } from 'node:os'
import { readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { StoreBusy } from './database.ts'
import { startApp } from './http.ts'

const port = Number(process.env.LITESQUAD_PORT || 4417)
const desktop = process.argv.includes('--desktop')
const english = desktop && process.env.NOX_LANGUAGE === 'en'
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('LITESQUAD_PORT 端口值无效。')
const dataDir = resolve(process.env.LITESQUAD_DATA_DIR || join(homedir(), '.litesquad'))
function open(url: string) {
  if (!process.argv.includes('--open') || process.env.LITESQUAD_NO_OPEN) return
  const binary =
    process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open'
  const browser = spawn(binary, [url], { stdio: 'ignore', windowsHide: true, detached: true })
  browser.on('error', () => console.log('请在浏览器打开 ' + url))
  browser.unref()
}

const options = {
  port,
  dataDir,
  webDir: resolve('dist/web'),
  dev: process.argv.includes('--dev'),
}
const app = await startApp(options)
  .catch(async (err: NodeJS.ErrnoException) => {
    // A double click should work even when an unrelated program uses the default port.
    if (desktop && !process.env.LITESQUAD_PORT && err.code === 'EADDRINUSE') {
      return startApp({ ...options, port: 0 })
    }
    throw err
  })
  .catch(async (err: NodeJS.ErrnoException) => {
    if (err instanceof StoreBusy) {
      let targetPort = port
      let instance: string | undefined
      try {
        const value = JSON.parse(readFileSync(join(dataDir, '.noxdesk-service.json'), 'utf8'))
        if (
          Number.isInteger(value.port) &&
          value.port > 0 &&
          value.port <= 65535 &&
          typeof value.instance === 'string'
        ) {
          targetPort = value.port
          instance = value.instance
        }
      } catch {
        /* Older builds did not publish a local endpoint. */
      }
      const url = 'http://127.0.0.1:' + targetPort
      const running = await fetch(url + '/api/health', {
        redirect: 'error',
        signal: AbortSignal.timeout(1500),
      })
        .then(r => (r.ok ? (r.json() as Promise<{ app?: string; instance?: string }>) : null))
        .catch(() => null)
      if (instance && running?.app === 'NoxDesk' && running.instance === instance) {
        console.log(
          desktop ? JSON.stringify({ url, shared: true }) : '黑喵工作台 · Nox Desk 已在运行  ' + url,
        )
        open(url)
        return
      }
      if (desktop && running?.app === 'LiteSquad') {
        console.error(
          english
            ? 'Close the older LiteSquad process and reopen Nox Desk.'
            : '旧版 LiteSquad 正在使用聊天记录。请先退出旧版，再打开黑喵工作台。',
        )
        process.exit(1)
      }
    }
    console.error(
      err.code === 'EADDRINUSE'
        ? english
          ? `Port ${port} is busy. Change LITESQUAD_PORT and try again.`
          : `端口 ${port} 已占用，请检查 Nox Desk 是否已启动或修改 LITESQUAD_PORT。`
        : english && err instanceof StoreBusy
          ? 'The data folder is in use. Close the other instance and try again.'
          : err.message,
    )
    process.exit(1)
  })
if (app) {
  console.log(
    desktop
      ? JSON.stringify({ url: app.url, shared: false })
      : '\n  Nox Desk  ·  ' + app.url + '\n  数据目录    ' + dataDir + '\n',
  )
  open(app.url)
  const stop = () => {
    if (desktop) process.stdin.destroy()
    void app.close()
  }
  if (desktop) {
    // The window owns this private pipe. EOF also arrives if its process exits unexpectedly.
    process.stdin.once('end', stop)
    process.stdin.once('error', stop)
    const control = createInterface({ input: process.stdin, terminal: false })
    control.on('line', line => {
      if (line === 'hold-update') console.log(app.holdForUpdate() ? 'idle' : 'busy')
      if (line === 'release-update') app.releaseUpdate()
    })
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}
