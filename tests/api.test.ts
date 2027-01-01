import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type IncomingHttpHeaders } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { callApi, sseData } from '../server/api-models.ts'
import type { ApiConnection } from '../server/database.ts'
import type { Provider } from '../shared/model.ts'

const req = { system: '系统指令', prompt: '群聊上下文', model: 'model', signal: AbortSignal.timeout(20_000) }
const key = 'private-test-only'
const frames: Record<Provider, unknown[]> = {
  openai: [
    { type: 'response.created' },
    { type: 'response.output_text.delta', delta: '你' },
    { type: 'response.output_text.delta', delta: '好' },
    { type: 'response.completed', response: { usage: { input_tokens: 4, output_tokens: 2 } } },
  ],
  anthropic: [
    { type: 'message_start', message: { usage: { input_tokens: 4, output_tokens: 0 } } },
    { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: '不显示' } },
    { type: 'content_block_delta', delta: { type: 'text_delta', text: '你' } },
    { type: 'content_block_delta', delta: { type: 'text_delta', text: '好' } },
    { type: 'message_delta', usage: { output_tokens: 2 } },
    { type: 'message_stop' },
  ],
  google: [
    { candidates: [{ content: { parts: [{ text: '不显示', thought: true }, { text: '你' }] } }] },
    {
      candidates: [{ content: { parts: [{ text: '好' }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 4, totalTokenCount: 6, candidatesTokenCount: 1 },
    },
  ],
  compatible: [
    { choices: [{ delta: { content: '你' } }] },
    { choices: [{ delta: { content: '好' }, finish_reason: 'stop' }] },
    { choices: [], usage: { prompt_tokens: 4, completion_tokens: 2 } },
    '[DONE]',
  ],
  deepseek: [
    { choices: [{ delta: { reasoning_content: '不显示' } }] },
    { choices: [{ delta: { content: '你' } }] },
    {
      choices: [{ delta: { content: '好' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 4, completion_tokens: 2 },
    },
    '[DONE]',
  ],
}
function target(baseUrl: string, provider: Provider = 'openai'): ApiConnection {
  return { provider, baseUrl, id: provider, name: provider, model: 'model', apiKey: key }
}
test('SSE 逐字节解码、CRLF、注释、多行事件和尾部帧', async () => {
  const bytes = new TextEncoder().encode(': ok\r\nid: 1\r\ndata: 中\r\ndata: 文\r\n\r\ndata: 后续')
  const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte))
      controller.close()
    },
  })
  const result: string[] = []
  for await (const event of sseData(stream)) result.push(event)
  assert.deepEqual(result, ['中\n文', '后续'])
})
for (const provider of Object.keys(frames) as Provider[]) {
  test(provider + ' 请求路径、鉴权、流式文本、Token 及推理信息过滤', async t => {
    const received: { url?: string; headers: IncomingHttpHeaders; body: string } = { headers: {}, body: '' }
    const server = createServer(async (request, response) => {
      received.url = request.url
      received.headers = request.headers
      for await (const data of request) received.body += data.toString()
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      for (const frame of frames[provider]) {
        const data = typeof frame === 'string' ? frame : JSON.stringify(frame)
        const buf = Buffer.from('event: response\r\ndata: ' + data + '\r\n\r\n')
        const first = buf.indexOf('你')
        if (first !== -1) {
          response.write(buf.subarray(0, first + 1))
          await delay(5)
          response.write(buf.subarray(first + 1))
        } else response.write(buf)
      }
      response.end()
    })
    const url = await open(server)
    t.after(() => server.close())
    const emitted: string[] = []
    const usage = await callApi(target(url, provider), { ...req, emit: s => emitted.push(s) })
    assert.deepEqual(usage, { input: 4, output: 2 })
    assert.deepEqual(emitted, ['你', '好'])
    assert.ok(received.body.includes('系统指令') && received.body.includes('群聊上下文'))
    assert.ok(!received.body.includes(key) && !received.url!.includes(key))
    const body = JSON.parse(received.body)
    switch (provider) {
      case 'anthropic':
        assert.equal(received.url, '/messages')
        assert.equal(received.headers['x-api-key'], key)
        assert.equal(received.headers['anthropic-version'], '2023-06-01')
        assert.equal(body.system, req.system)
        assert.equal(body.max_tokens, 8192)
        break
      case 'google':
        assert.equal(received.url, '/models/model:streamGenerateContent?alt=sse')
        assert.equal(received.headers['x-goog-api-key'], key)
        assert.equal(body.contents[0].parts[0].text, req.prompt)
        break
      case 'openai':
        assert.equal(received.url, '/responses')
        assert.equal(received.headers.authorization, 'Bearer ' + key)
        assert.equal(body.instructions, req.system)
        assert.equal(body.store, false)
        break
      default:
        assert.equal(received.url, '/chat/completions')
        assert.equal(received.headers.authorization, 'Bearer ' + key)
        assert.equal(body.stream, true)
        assert.equal(body.stream_options?.include_usage, provider === 'deepseek' ? true : undefined)
    }
  })
}
test('兼容接口可无密钥，支持普通 JSON 返回', async t => {
  const server = createServer((request, response) => {
    assert.equal(request.headers.authorization, undefined)
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }))
  })
  const url = await open(server)
  t.after(() => server.close())
  let text = ''
  await callApi({ ...target(url, 'compatible'), apiKey: '' }, { ...req, emit: v => (text += v) })
  assert.equal(text, 'ok')
})
test('接口报错遮盖密钥，重定向不转发认证，中断流不会假装完成', async t => {
  const server = createServer((request, response) => {
    const route = request.url!.split('/')[1]
    if (route === 'bad') {
      response.writeHead(401, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ error: { message: 'Wrong key ' + key } }))
    } else if (route === 'redirect') {
      response.writeHead(307, { location: '/bad/responses' })
      response.end()
    } else {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end('data: {"type":"response.output_text.delta","delta":"半句话"}\n\n')
    }
  })
  const url = await open(server)
  t.after(() => server.close())
  const invoke = (path: string) => callApi(target(url + '/' + path), { ...req, emit: () => {} })
  await assert.rejects(invoke('bad'), (e: Error) => e.message.includes('401') && !e.message.includes(key))
  await assert.rejects(invoke('redirect'), /无法连接/)
  await assert.rejects(invoke('short'), /提前关闭/)
})
test('长度限制、未结束的兼容流与被截断的回复不能参与后续接力', async t => {
  const cases: [Provider, unknown[], RegExp][] = [
    ['compatible', [{ choices: [{ delta: { content: '片段' } }] }], /提前关闭/],
    ['deepseek', [{ choices: [{ delta: { content: '片段' }, finish_reason: 'length' }] }], /不完整/],
    [
      'google',
      [{ candidates: [{ content: { parts: [{ text: '片段' }] }, finishReason: 'MAX_TOKENS' }] }],
      /不完整/,
    ],
    [
      'anthropic',
      [
        { type: 'content_block_delta', delta: { type: 'text_delta', text: '片段' } },
        { type: 'message_delta', delta: { stop_reason: 'max_tokens' } },
        { type: 'message_stop' },
      ],
      /不完整/,
    ],
    [
      'openai',
      [{ type: 'response.output_text.delta', delta: '片段' }, { type: 'response.incomplete' }],
      /不完整/,
    ],
  ]
  const service = createServer((request, response) => {
    const id = Number(request.url!.split('/')[1])
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    response.end(cases[id]![1].map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''))
  })
  const url = await open(service)
  t.after(() => service.close())
  for (const [index, [provider, , expected]] of cases.entries()) {
    let partial = ''
    const task = callApi(target(url + '/' + index, provider), { ...req, emit: s => (partial += s) })
    await assert.rejects(task, expected)
    assert.equal(partial, '片段')
  }
})
async function open(server: ReturnType<typeof createServer>) {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('No port')
  return 'http://127.0.0.1:' + address.port
}
