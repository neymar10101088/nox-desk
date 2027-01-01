import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { mkdirSync, readFileSync, writeFileSync, symlinkSync } from 'node:fs'
import type { Bot, Connection, Room } from '../shared/model.ts'
import { Store, StoreBusy, type SavedConnection } from '../server/database.ts'
import { fixture, scratch, waitFor } from './support.ts'

test('重复启动复用已有服务，同一数据库拒绝第二个调度器，不覆盖流式状态', async t => {
  const app = await fixture()
  t.after(app.dispose)
  const dataDir = join(app.temp.path, 'db')
  assert.throws(() => new Store(dataDir), StoreBusy)
  await app.request('rooms/brainstorm/send', 'POST', { text: '@所有人 讨论恢复流程' })
  const { stdout, stderr } = await promisify(execFile)(
    process.execPath,
    ['--disable-warning=ExperimentalWarning', 'server/index.ts', '--open'],
    {
      windowsHide: true,
      timeout: 6000,
      env: {
        ...process.env,
        LITESQUAD_DATA_DIR: dataDir,
        LITESQUAD_PORT: new URL(app.url).port,
        LITESQUAD_NO_OPEN: '1',
      },
    },
  )
  assert.ok(stdout.includes(app.url) && stdout.includes('已在运行'))
  assert.equal(stderr, '')
  assert.equal((await app.state()).runs.length, 1)
  await app.request('rooms/brainstorm/stop', 'POST')
  assert.equal((await app.state()).runs.length, 0)
})

test('房间与 Bot 增删改、独立分页、白板冲突、重置与持久化', async t => {
  const app = await fixture()
  t.after(app.dispose)
  const { request, send, state, messages } = app
  const init = await state()
  assert.equal(init.bots.length, 4)
  assert.equal(init.cliEnabled, false)
  assert.equal(init.rooms[0]?.demo, true)
  const a = await request<Room>('rooms', 'POST', { name: '新房间', members: ['milo'], demo: true })
  const base = 'rooms/' + a.id
  const bot = await request<Bot>('bots', 'POST', { ...init.bots[1], name: '小明', join: a.id })
  assert.equal((await send('bots', 'POST', bot)).status, 409)
  const b = await request<Room>(base, 'PATCH', { rounds: 3, mode: 'round' })
  assert.deepEqual(b.members, ['milo', bot.id])
  assert.equal((await send(base, 'PATCH', { rounds: 4 })).status, 400)
  assert.equal((await send(base, 'PATCH', { mode: 'bad' })).status, 400)
  assert.equal((await send(base, 'PATCH', { members: ['none'] })).status, 400)
  assert.equal((await send(base, 'PUT')).status, 404)
  await request(base, 'PATCH', { mode: 'free' })
  await request(base + '/send', 'POST', { text: '第一条' })
  await request(base + '/reset', 'POST')
  await request(base + '/send', 'POST', { text: '新的笔记' })
  const list = await messages(a.id)
  assert.deepEqual(
    list.map(m => m.kind),
    ['user', 'divider', 'user'],
  )
  const before = await request<{ messages: unknown[] }>(base + '/messages?before=' + list.at(-1)!.id)
  assert.equal(before.messages.length, 2)
  assert.equal((await send(base + '/messages/' + list[1]!.id, 'DELETE')).status, 404)
  const first = await messages('brainstorm')
  assert.equal((await send(base + '/messages/' + first[0]!.id, 'DELETE')).status, 404)
  assert.equal((await messages('brainstorm')).length, first.length)
  await request(base + '/board', 'PUT', { version: 0, board: '## 保存结论' })
  assert.equal((await send(base + '/board', 'PUT', { version: 0, board: '过期版本' })).status, 409)
  await request(base + '/messages/' + list[0]!.id, 'DELETE')
  await request('bots/' + bot.id, 'DELETE')
  assert.deepEqual((await state()).rooms.find(r => r.id === a.id)?.members, ['milo'])
  await app.close()
  const db = new Store(join(app.temp.path, 'db'))
  try {
    assert.equal(db.context(a.id).length, 1)
    assert.equal(db.rooms.find(r => r.id === a.id)?.board, '## 保存结论')
    assert.equal(db.messages(a.id).length, 2)
    db.clear(a.id)
    assert.equal(db.messages(a.id).length, 0)
    assert.equal(db.messages('brainstorm').length, 5)
    db.remove('rooms', a.id)
    assert.equal(db.rooms.length, init.rooms.length)
  } finally {
    db.close()
  }
})
test('本地写操作需要标头，同源校验拒绝外站，桥接默认关闭', async t => {
  const f = await fixture()
  t.after(f.dispose)
  const external = await fetch(f.url + '/api/state', { headers: { origin: 'https://outside.invalid' } })
  assert.equal(external.status, 403)
  const form = await fetch(f.url + '/api/rooms', { method: 'POST', body: '{"name":"x"}' })
  assert.equal(form.status, 403)
  assert.equal((await f.send('cli/test', 'POST', { cli: 'codex' })).status, 400)
  await f.request('cli', 'PUT', { enabled: true })
  assert.equal((await f.send('cli/test', 'POST', { cli: 'not-allowed' })).status, 400)
  await f.request('cli', 'PUT', { enabled: false })
  assert.equal((await f.state()).cliEnabled, false)
  assert.equal(
    (await f.send('rooms/brainstorm/workspace', 'PUT', { enabled: true, path: f.temp.path })).status,
    400,
  )
})
test('密钥加密落盘，响应不泄露，禁止修改地址后复用旧密钥', async t => {
  const app = await fixture()
  t.after(app.dispose)
  const key = 'test-secret-local-only'
  const saved = await app.request<Connection>('connections', 'POST', {
    name: '本地接口',
    model: 'model',
    baseUrl: 'http://127.0.0.1:4444/v1/chat/completions',
    apiKey: key,
  })
  assert.equal(saved.baseUrl, 'http://127.0.0.1:4444/v1')
  assert.equal(saved.keySource, 'local')
  const body = JSON.stringify(await app.state())
  assert.ok(!body.includes(key) && !body.includes('sealed') && !body.includes('apiKey'))
  const change = { ...saved, baseUrl: 'https://other.invalid/v1' }
  assert.equal((await app.send('connections/test', 'POST', change)).status, 400)
  assert.equal((await app.send('connections', 'POST', change)).status, 400)
  const invalid = { ...saved, baseUrl: 'file:///tmp', clearKey: true }
  assert.equal((await app.send('connections', 'POST', invalid)).status, 400)
  await app.close()
  const file = join(app.temp.path, 'db')
  assert.ok(!readFileSync(join(file, 'litesquad.sqlite')).includes(key))
  const store = new Store(file)
  try {
    const c = store.get<SavedConnection>('connections', saved.id)!
    assert.equal(store.resolve(c).apiKey, key)
    assert.throws(() => store.resolve({ ...c, baseUrl: 'http://localhost:9000' }))
  } finally {
    store.close()
  }
})
test('工作目录经授权才可读取，排除私密文件、目录穿越和链接', async t => {
  const app = await fixture()
  t.after(app.dispose)
  const path = join(app.temp.path, 'project')
  const outside = join(app.temp.path, 'other')
  mkdirSync(path)
  mkdirSync(outside)
  writeFileSync(join(path, 'index.ts'), 'export const x = 123')
  writeFileSync(join(path, '.env'), 'a=b')
  writeFileSync(join(path, 'credentials.json'), '{}')
  writeFileSync(join(outside, 'out.ts'), 'outside')
  symlinkSync(outside, join(path, 'link'), process.platform === 'win32' ? 'junction' : 'dir')
  const root = 'rooms/review/'
  const folder = (dir: string, files: string[] = [], enabled = true) =>
    app.send(root + 'workspace', 'PUT', { path: dir, files, enabled })
  assert.equal((await app.send(root + 'files')).status, 403)
  assert.equal((await folder(path, [], false)).status, 200)
  assert.equal((await app.send(root + 'files')).status, 403)
  assert.equal((await folder(join(app.temp.path, 'db'))).status, 400)
  assert.equal((await folder(app.temp.path)).status, 400)
  assert.equal((await folder(path)).status, 200)
  assert.deepEqual((await app.request<{ files: string[] }>(root + 'files')).files, ['index.ts'])
  assert.equal((await folder(path, ['link/out.ts'])).status, 400)
  assert.equal((await folder(path, ['../other/out.ts'])).status, 400)
  assert.equal((await folder(path, ['.env'])).status, 400)
  assert.equal((await folder(path, ['index.ts'])).status, 200)
  assert.equal((await folder(path, [], false)).status, 200)
  assert.equal((await app.send(root + 'files')).status, 403)
})
test('实际 HTTP → 配置的兼容接口 → 接力 → SSE → SQLite 全链路', async t => {
  const f = await fixture()
  t.after(f.dispose)
  const requests: string[] = []
  const remote = createServer(async (request, response) => {
    let body = ''
    for await (const buf of request) body += buf.toString()
    requests.push(body)
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    const chunks =
      requests.length === 1
        ? ['OK']
        : requests.length === 2
          ? ['初版方案', '内容']
          : ['复核通过', '\n<board>### 最终方案\n- [ ] 验证</board>']
    for (const s of chunks) {
      response.write('data: ' + JSON.stringify({ choices: [{ delta: { content: s } }] }) + '\n\n')
      await new Promise(r => setTimeout(r, 65))
    }
    response.end('data: [DONE]\n\n')
  })
  await new Promise<void>(done => remote.listen(0, '127.0.0.1', done))
  t.after(() => remote.close())
  const address = remote.address()
  assert.ok(address && typeof address === 'object')
  const c = await f.request<Connection>('connections', 'POST', {
    baseUrl: 'http://127.0.0.1:' + address.port,
    name: '测试网关',
    model: '本地测试',
  })
  const { ms } = await f.request<{ ms: number }>('connections/test', 'POST', c)
  assert.ok(ms >= 0)
  const bots = (await f.state()).bots
  for (const b of bots.slice(0, 2)) await f.request('bots/' + b.id, 'PUT', { ...b, connectionId: c.id })
  assert.equal((await f.send('connections/' + c.id, 'DELETE')).status, 409)
  const path = join(f.temp.path, 'app')
  mkdirSync(path)
  writeFileSync(join(path, 'sample.ts'), 'const chosen = true')
  writeFileSync(join(path, 'ignore.ts'), 'not_chosen_here')
  await f.request('rooms/review/workspace', 'PUT', { enabled: true, path, files: ['sample.ts'] })
  await f.request('rooms/review', 'PATCH', { members: ['atlas', 'milo'], mode: 'relay', reviewBack: false })
  const controller = new AbortController()
  const stream = await fetch(f.url + '/api/events', { signal: controller.signal })
  const reader = stream.body!.getReader()
  let events = ''
  const drain = (async () => {
    const decoder = new TextDecoder()
    while (true) {
      const { done, value } = await reader.read()
      if (done) return
      events += decoder.decode(value, { stream: true })
    }
  })().catch(() => {})
  await f.request('rooms/review/send', 'POST', { text: '请接力' })
  await waitFor(f.state, s => !s.runs.length)
  await waitFor(
    () => events,
    s => s.includes('最终方案'),
  )
  controller.abort()
  await drain
  assert.match(events, /"type":"delta"/)
  assert.match(events, /"type":"activity"/)
  assert.equal(requests.length, 3)
  assert.ok(requests[1]!.includes('const chosen = true') && !requests[1]!.includes('not_chosen_here'))
  assert.ok(requests[2]!.includes('初版方案内容'))
  assert.deepEqual(
    (await f.messages('review')).map(m => m.text),
    ['请接力', '初版方案内容', '复核通过'],
  )
  assert.match((await f.state()).rooms.find(r => r.id === 'review')!.board, /最终方案/)
  assert.ok((await f.state()).usage.review![0]!.output > 0)
  await f.request('rooms/review/messages', 'DELETE')
  assert.deepEqual((await f.state()).usage.review, [])
  await f.request('rooms/review', 'DELETE')
  assert.equal((await f.send('rooms/review/messages')).status, 404)
})
test('重新打开数据库会结束中途断开的流，保留已落盘的片段', () => {
  const temp = scratch()
  const a = new Store(temp.path)
  a.add({
    roomId: 'review',
    kind: 'bot',
    text: '部分内容',
    speaker: null,
    status: 'streaming',
    createdAt: Date.now(),
    demo: false,
  })
  a.close()
  const b = new Store(temp.path)
  try {
    const restored = b.messages('review')[0]
    assert.equal(restored?.status, 'stopped')
    assert.equal(restored?.text, '部分内容')
  } finally {
    b.close()
    temp.clean()
  }
})
test('打断通过 AbortSignal 关闭实际 HTTP 流，不再调用后面的模型', async t => {
  const f = await fixture()
  t.after(f.dispose)
  let closed = false
  let calls = 0
  const stream = createServer((req, res) => {
    calls++
    req.resume()
    res.on('close', () => {
      closed = true
    })
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write('data: {"choices":[{"delta":{"content":"流式片段"}}]}\n\n')
  })
  await new Promise<void>(ok => stream.listen(0, '127.0.0.1', ok))
  t.after(() => {
    stream.closeAllConnections()
    stream.close()
  })
  const address = stream.address()
  assert.ok(address && typeof address === 'object')
  const c = await f.request<Connection>('connections', 'POST', {
    name: '慢连接',
    model: 'local',
    baseUrl: 'http://127.0.0.1:' + address.port,
  })
  for (const b of (await f.state()).bots.slice(0, 2))
    await f.request('bots/' + b.id, 'PUT', { ...b, connectionId: c.id })
  await f.request('rooms/review', 'PATCH', { mode: 'round', members: ['milo', 'atlas'], rounds: 3 })
  await f.request('rooms/review/send', 'POST', { text: '测试打断' })
  await waitFor(
    () => f.messages('review'),
    rows => rows.at(-1)?.text === '流式片段',
  )
  await f.request('rooms/review/stop', 'POST')
  await waitFor(() => closed, Boolean)
  assert.equal(calls, 1)
  assert.equal((await f.messages('review')).at(-1)?.status, 'stopped')
  assert.equal((await f.state()).runs.length, 0)
})
