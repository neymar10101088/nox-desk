import { createReadStream, existsSync, statSync, writeFileSync, unlinkSync, renameSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import type { StreamEvent } from '../shared/model.ts'
import { Store } from './database.ts'
import { check, ClientError, readable } from './errors.ts'
import { createRoutes } from './routes.ts'
import { Scheduler } from './scheduler.ts'
import type { Body } from './validation.ts'
import { Files } from './workspace.ts'

type Options = {
  dataDir: string
  webDir: string
  port: number
  dev?: boolean
}
const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
}
function json(res: ServerResponse, data: unknown, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(data))
}
async function readBody(req: IncomingMessage) {
  if (req.method === 'GET' || req.method === 'HEAD') return {}
  check(
    req.headers['x-litesquad'] === '1' && req.headers['content-type']?.split(';')[0] === 'application/json',
    '仅可由本地工作台执行操作。',
    403,
  )
  const chunks: Buffer[] = []
  let count = 0
  for await (const chunk of req) {
    count += chunk.length
    check(count <= 600_000, '请求过大。', 413)
    chunks.push(chunk)
  }
  let body: unknown
  try {
    body = count ? JSON.parse(Buffer.concat(chunks).toString()) : {}
  } catch {
    throw new ClientError('请求 JSON 不正确。')
  }
  check(body && typeof body === 'object' && !Array.isArray(body), '请求内容格式不正确。')
  return body as Body
}
function staticFiles(root: string, url: URL, res: ServerResponse) {
  const path = join(root, url.pathname === '/' ? 'index.html' : url.pathname)
  const type = mime[extname(path)]
  check(
    path.startsWith(root + sep) && type && existsSync(path) && statSync(path).isFile(),
    '资源不存在。',
    404,
  )
  res.writeHead(200, {
    'content-type': type,
    'cache-control': url.pathname.startsWith('/assets/') ? 'public,max-age=31536000,immutable' : 'no-cache',
    'content-security-policy':
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
  })
  createReadStream(path)
    .on('error', () => res.destroy())
    .pipe(res)
}
export async function startApp(options: Options) {
  const clients = new Set<ServerResponse>()
  function publish(event: StreamEvent) {
    const data = 'data: ' + JSON.stringify(event) + '\n\n'
    for (const client of clients) {
      if (client.writableLength > 1_000_000) client.destroy()
      else client.write(data)
    }
  }
  const store = new Store(options.dataDir)
  const files = new Files(options.dataDir)
  const jobs = new Scheduler(store, files, publish)
  const instance = randomUUID()
  const route = createRoutes(store, jobs, files, publish, instance)
  const heartbeat = setInterval(() => {
    for (const res of clients) res.write(': keepalive\n\n')
  }, 20_000)
  heartbeat.unref()
  let middleware: import('vite').ViteDevServer | undefined
  let closing = false
  let updatePending = false
  let writing = 0
  const server = createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff')
    res.setHeader('x-frame-options', 'DENY')
    res.setHeader('referrer-policy', 'no-referrer')
    try {
      check(!closing, '正在关闭服务。', 503)
      const address = server.address()
      const host = req.headers.host
      check(
        address &&
          typeof address === 'object' &&
          (host === '127.0.0.1:' + address.port || host === 'localhost:' + address.port),
        '仅可从本机访问。',
        403,
      )
      const origin = 'http://' + host
      check(!req.headers.origin || req.headers.origin === origin, '拒绝跨站请求。', 403)
      const url = new URL(req.url || '/', origin)
      check(url.origin === origin, '请求地址无效。', 403)
      if (!url.pathname.startsWith('/api/')) {
        if (middleware) middleware.middlewares(req, res)
        else staticFiles(resolve(options.webDir), url, res)
        return
      }
      check(
        !req.headers['sec-fetch-site'] ||
          ['same-origin', 'none'].includes(String(req.headers['sec-fetch-site'])),
        '拒绝跨站请求。',
        403,
      )
      if (url.pathname === '/api/events' && req.method === 'GET') {
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-store, no-transform',
          connection: 'keep-alive',
          'x-accel-buffering': 'no',
        })
        clients.add(res)
        res.on('close', () => clients.delete(res))
        res.write('retry: 1600\ndata: {"type":"sync"}\n\n')
        return
      }
      const controller = new AbortController()
      res.on('close', () => controller.abort())
      const input = await readBody(req)
      const write = req.method !== 'GET'
      if (write) {
        check(!updatePending && !closing, '正在更新工作台，请稍后重试。', 503)
        writing++
      }
      try {
        const data = await route(
          req.method || 'GET',
          url,
          input,
          controller.signal,
          req.headers['x-nox-language'] === 'en',
        )
        json(res, data)
      } finally {
        if (write) writing--
      }
    } catch (err) {
      if (
        !(err instanceof ClientError) &&
        err instanceof Error &&
        !['AbortError', 'TimeoutError'].includes(err.name)
      ) {
        console.error('服务异常', err.name, err.message)
      }
      if (!res.headersSent && !res.destroyed)
        json(res, { error: readable(err) }, err instanceof ClientError ? err.status : 500)
    }
  })
  if (options.dev) {
    const vite = await import('vite')
    middleware = await vite.createServer({
      configLoader: 'native',
      server: {
        middlewareMode: true,
        hmr: { server },
        cors: false,
        watch: { ignored: ['**/.qa/**', '**/.litesquad/**', '**/dist/**'] },
      },
      appType: 'spa',
    })
  }
  await new Promise<void>((ok, fail) => {
    server.once('error', fail)
    server.listen(options.port, '127.0.0.1', ok)
  }).catch(async err => {
    clearInterval(heartbeat)
    await middleware?.close()
    store.close()
    throw err
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('启动失败')
  // The SQLite lock is held for the lifetime of this marker. A second launcher
  // checks it so that it cannot show a different profile that happens to own the default port.
  const marker = join(options.dataDir, '.noxdesk-service.json')
  let published = false
  const temp = marker + '.' + instance
  try {
    writeFileSync(temp, JSON.stringify({ port: address.port, instance }), { flag: 'wx', mode: 0o600 })
    renameSync(temp, marker)
    published = true
  } catch {
    // A failed marker only disables reattachment, not normal single-instance operation.
    try {
      unlinkSync(temp)
    } catch {}
  }
  return {
    url: 'http://127.0.0.1:' + address.port,
    // Only the owning desktop window has this private control channel.
    holdForUpdate() {
      if (closing || writing || jobs.activities.length) return false
      updatePending = true
      return true
    },
    releaseUpdate() {
      updatePending = false
    },
    async close() {
      if (closing) return
      closing = true
      clearInterval(heartbeat)
      await jobs.close()
      for (const res of clients) res.end()
      await middleware?.close()
      const ended = new Promise<void>(resolve => server.close(() => resolve()))
      server.closeAllConnections()
      await ended
      if (published)
        try {
          unlinkSync(marker)
        } catch {}
      store.close()
    },
  }
}
