import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { startApp } from '../server/http.ts'
import { nativeApis, type State, type Message } from '../shared/model.ts'

export function scratch() {
  const base = resolve(tmpdir())
  const path = mkdtempSync(join(base, 'litesquad-test-'))
  return {
    path,
    clean() {
      if (dirname(resolve(path)) !== base || !path.startsWith(join(base, 'litesquad-test-')))
        throw new Error('Unsafe temporary path')
      rmSync(path, { recursive: true, force: true, maxRetries: 5 })
    },
  }
}

export async function waitFor<T>(read: () => T | Promise<T>, ready: (result: T) => boolean, timeout = 5000) {
  const end = Date.now() + timeout
  for (;;) {
    const value = await read()
    if (ready(value)) return value
    if (Date.now() > end) throw new Error('Wait timed out')
    await delay(15)
  }
}
export async function fixture() {
  for (const config of Object.values(nativeApis)) delete process.env[config.env]
  const temp = scratch()
  const app = await startApp({ port: 0, dataDir: join(temp.path, 'db'), webDir: resolve('dist/web') })
  function send(path: string, method = 'GET', body?: unknown) {
    return fetch(app.url + '/api/' + path, {
      method,
      headers: { 'content-type': 'application/json', 'x-litesquad': '1' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  }
  async function request<T = void>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const res = await send(path, method, body)
    if (!res.ok) throw new Error(res.status + ': ' + (await res.text()))
    return (await res.json()) as T
  }
  return {
    ...app,
    temp,
    send,
    request,
    state: () => request<State>('state'),
    messages: async (id: string) =>
      (await request<{ messages: Message[] }>('rooms/' + id + '/messages')).messages,
    async dispose() {
      await app.close()
      temp.clean()
    },
  }
}
