import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { Store } from '../server/database.ts'
import { nativeApis } from '../shared/model.ts'
import { scratch, waitFor } from './support.ts'

type Ready = { url: string; shared: boolean }
function desktop(dataDir: string, port?: number) {
  const env = { ...process.env, LITESQUAD_DATA_DIR: dataDir, NOX_LANGUAGE: 'en' } as NodeJS.ProcessEnv
  for (const model of Object.values(nativeApis)) delete env[model.env]
  if (port) env.LITESQUAD_PORT = String(port)
  else delete env.LITESQUAD_PORT
  const child = spawn(
    process.execPath,
    ['--disable-warning=ExperimentalWarning', 'server/index.ts', '--desktop'],
    {
      env,
      windowsHide: true,
      stdio: 'pipe',
    },
  )
  let result = '',
    error = ''
  child.stdout.setEncoding('utf8').on('data', chunk => (result += chunk))
  child.stderr.setEncoding('utf8').on('data', chunk => (error += chunk))
  const closed = once(child, 'close')
  return {
    ready: async () => {
      await waitFor(
        () => result,
        txt => txt.includes('\n') || child.exitCode !== null,
      )
      assert.ok(result, error)
      return JSON.parse(result) as Ready
    },
    hold: async () => {
      const start = result.length
      child.stdin.write('hold-update\n')
      await waitFor(
        () => result.slice(start),
        text => text.includes('\n'),
      )
      return result.slice(start).trim()
    },
    release: () => child.stdin.write('release-update\n'),
    close: async () => {
      if (child.exitCode === null) child.stdin.end()
      const [status] = await closed
      assert.equal(status, 0, error)
      assert.equal(error, '')
    },
    dispose: async () => {
      if (child.exitCode === null && !child.killed) child.kill()
      await closed
    },
  }
}
test(
  '桌面窗口复用正确的数据目录，关闭私有管道打断进行中的任务，保留回复并释放端口',
  { timeout: 20000 },
  async t => {
    const temp = scratch()
    const root = join(temp.path, 'db')
    const primary = desktop(root)
    let second: ReturnType<typeof desktop> | undefined
    t.after(async () => {
      await second?.dispose()
      await primary.dispose()
      temp.clean()
    })
    const { url, shared } = await primary.ready()
    assert.equal(shared, false)
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)
    const health = async () =>
      (await (await fetch(url + '/api/health')).json()) as { app: string; busy: boolean }
    assert.equal((await health()).busy, false)
    // Intentionally give the second launcher a different default port.
    second = desktop(root, Number(new URL(url).port) === 55551 ? 55552 : 55551)
    assert.deepEqual(await second.ready(), { url, shared: true })
    await second.close()
    assert.equal((await health()).app, 'NoxDesk')
    const sent = await fetch(url + '/api/rooms/brainstorm/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-litesquad': '1', 'x-nox-language': 'en' },
      body: JSON.stringify({ text: '@everyone review the new flow' }),
    })
    assert.equal(sent.status, 200)
    assert.equal((await health()).busy, true)
    assert.equal(await primary.hold(), 'busy')
    await waitFor(
      async () =>
        (await (await fetch(url + '/api/rooms/brainstorm/messages')).json()) as {
          messages: { text: string }[]
        },
      r => r.messages.length > 6 && !!r.messages[6]?.text,
    )
    await primary.close()
    assert.equal(existsSync(join(root, '.noxdesk-service.json')), false)
    const store = new Store(root)
    try {
      const last = store.messages('brainstorm').at(-1)
      assert.equal(last?.status, 'stopped')
      assert.match(last!.text, /For/)
    } finally {
      store.close()
    }
    const listener = createServer()
    listener.listen(Number(new URL(url).port), '127.0.0.1')
    await once(listener, 'listening')
    listener.close()
  },
)
test('覆盖更新在空闲时拦住新写入，取消后可以继续保存设置', { timeout: 12000 }, async t => {
  const temp = scratch()
  const app = desktop(join(temp.path, 'profile'))
  t.after(async () => {
    await app.dispose()
    temp.clean()
  })
  const { url } = await app.ready()
  const save = () =>
    fetch(url + '/api/cli', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-litesquad': '1' },
      body: JSON.stringify({ enabled: true }),
    })
  const enabled = async () =>
    ((await (await fetch(url + '/api/state')).json()) as { cliEnabled: boolean }).cliEnabled
  assert.equal(await app.hold(), 'idle')
  assert.equal((await save()).status, 503)
  assert.equal(await enabled(), false)
  app.release()
  await waitFor(save, response => response.ok)
  assert.equal(await enabled(), true)
  await app.close()
})
test('桌面端口冲突自动换端口，已在使用的 4417 端口不受影响', { timeout: 12000 }, async t => {
  const temp = scratch()
  const hold = createServer()
  // This works whether an existing service uses 4417 or the test holds it temporarily.
  hold.listen(4417, '127.0.0.1')
  await once(hold, 'listening').catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'EADDRINUSE') throw e
  })
  const app = desktop(join(temp.path, 'db'))
  t.after(async () => {
    if (hold.listening) hold.close()
    await app.dispose()
    temp.clean()
  })
  const ready = await app.ready()
  assert.notEqual(new URL(ready.url).port, '4417')
  assert.equal(ready.shared, false)
  await app.close()
})
