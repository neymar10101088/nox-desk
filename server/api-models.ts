import type { ApiConnection } from './database.ts'
import { check, ClientError, safeDetail } from './errors.ts'

export type Report = { input?: number; output?: number }
export type Request = {
  system: string
  prompt: string
  model: string
  signal: AbortSignal
  emit: (text: string) => void
}
type Frame = {
  type?: string
  delta?: string | { text?: string; type?: string; stop_reason?: string }
  stop_reason?: string
  status?: string
  error?: { message?: string }
  message?: { usage?: Record<string, number> } | string
  response?: { usage?: Record<string, number>; error?: { message?: string } }
  choices?: { delta?: { content?: string }; message?: { content?: string }; finish_reason?: string }[]
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[]
  usageMetadata?: Record<string, number>
  usage?: Record<string, number>
  content?: { type: string; text?: string }[]
  output?: { content?: { type: string; text?: string }[] }[]
  promptFeedback?: { blockReason?: string }
}

export function apiRequest(c: ApiConnection, req: Request) {
  const { model, system, prompt } = req
  const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'text/event-stream' }
  check(c.apiKey || c.provider === 'compatible', `请先在设置中填写 ${c.name} 的 API Key。`)
  if (c.provider === 'google') {
    headers['x-goog-api-key'] = c.apiKey
    return {
      url:
        c.baseUrl +
        '/models/' +
        encodeURIComponent(model.replace(/^models\//, '')) +
        ':streamGenerateContent?alt=sse',
      headers,
      body: {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
      },
    }
  }
  if (c.provider === 'anthropic') {
    headers['x-api-key'] = c.apiKey
    headers['anthropic-version'] = '2023-06-01'
    return {
      url: c.baseUrl + '/messages',
      headers,
      body: { model, system, stream: true, max_tokens: 8192, messages: [{ role: 'user', content: prompt }] },
    }
  }
  if (c.apiKey) headers.authorization = 'Bearer ' + c.apiKey
  if (c.provider === 'openai') {
    return {
      url: c.baseUrl + '/responses',
      headers,
      body: { model, instructions: system, input: prompt, stream: true, store: false },
    }
  }
  return {
    url: c.baseUrl + '/chat/completions',
    headers,
    body: {
      model,
      stream: true,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt },
      ],
      ...(c.provider === 'deepseek' ? { stream_options: { include_usage: true } } : {}),
    },
  }
}

// SSE lines and UTF-8 characters can both straddle transport packets.
export async function* sseData(stream: NonNullable<Response['body']>) {
  const decoder = new TextDecoder()
  let buffer = ''
  let data: string[] = []
  const reader = stream.getReader()
  try {
    while (true) {
      const { done, value } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      check(buffer.length < 4_000_000, '模型返回的数据块过大。')
      if (done) buffer += '\n\n'
      let end: number
      while ((end = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, end).replace(/\r$/, '')
        buffer = buffer.slice(end + 1)
        if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
        else if (!line && data.length) {
          yield data.join('\n')
          data = []
        }
      }
      if (done) break
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
export async function callApi(c: ApiConnection, req: Request): Promise<Report> {
  const { url, headers, body } = apiRequest(c, req)
  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: req.signal,
    redirect: 'error',
  }).catch(error => {
    req.signal.throwIfAborted()
    throw new ClientError(`无法连接 ${c.name}，请检查地址、代理或网络。${safeDetail(error.cause?.code)}`)
  })
  if (!response.ok) {
    const error = (await response.json().catch(() => null)) as Frame | null
    const detail = safeDetail(error?.error?.message || error?.message, c.apiKey)
    const hint =
      response.status === 401 ? '密钥无效' : response.status === 429 ? '额度不足或请求过于频繁' : '请求失败'
    throw new ClientError(`${c.name} · HTTP ${response.status}，${detail || hint}`)
  }
  check(response.body, '模型没有返回数据。')
  const report: Report = {}
  let emitted = false
  let complete = false
  const incomplete = '模型输出不完整，已保留收到的部分内容。请缩短任务或调整模型后重试。'
  function output(text?: string) {
    if (text && typeof text === 'string') {
      emitted = true
      req.emit(text)
    }
  }
  const receive = (event: Frame) => {
    if (event.error || event.type === 'error' || event.type === 'response.failed') {
      throw new ClientError(
        safeDetail(event.error?.message || event.response?.error?.message || event.message, c.apiKey) ||
          '模型返回错误。',
      )
    }
    const usage =
      event.usage ||
      event.response?.usage ||
      event.usageMetadata ||
      (typeof event.message === 'object' ? event.message.usage : undefined)
    if (usage) {
      report.input = usage.prompt_tokens ?? usage.input_tokens ?? usage.promptTokenCount ?? report.input
      report.output =
        usage.completion_tokens ??
        usage.output_tokens ??
        (usage.totalTokenCount && report.input
          ? usage.totalTokenCount - report.input
          : usage.candidatesTokenCount) ??
        report.output
    }
    if (c.provider === 'openai') {
      if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') output(event.delta)
      if (event.type === 'response.completed') complete = true
      if (event.type === 'response.incomplete' || event.status === 'incomplete')
        throw new ClientError(incomplete)
      if (!emitted) event.output?.forEach(item => item.content?.forEach(part => output(part.text)))
    } else if (c.provider === 'anthropic') {
      if (event.type === 'message_stop') complete = true
      if (
        event.type === 'content_block_delta' &&
        typeof event.delta === 'object' &&
        event.delta.type === 'text_delta'
      )
        output(event.delta.text)
      event.content?.forEach(part => {
        if (part.type === 'text') output(part.text)
      })
      const stop = event.stop_reason || (typeof event.delta === 'object' && event.delta?.stop_reason)
      if (stop && !['end_turn', 'stop_sequence'].includes(stop)) throw new ClientError(incomplete)
    } else if (c.provider === 'google') {
      const candidate = event.candidates?.[0]
      if (event.promptFeedback?.blockReason) throw new ClientError('Gemini 未接受此请求，请调整内容。')
      if (candidate?.finishReason) complete = true
      candidate?.content?.parts?.forEach(part => {
        if (!part.thought) output(part.text)
      })
      if (candidate?.finishReason && candidate.finishReason !== 'STOP') throw new ClientError(incomplete)
    } else {
      const choice = event.choices?.[0]
      if (choice?.finish_reason) complete = true
      output(choice?.delta?.content || choice?.message?.content)
      if (
        choice?.finish_reason &&
        [
          'length',
          'content_filter',
          'insufficient_system_resource',
          'tool_calls',
          'error',
          'max_tokens',
        ].includes(choice.finish_reason)
      )
        throw new ClientError(incomplete)
    }
  }
  if (response.headers.get('content-type')?.includes('application/json')) {
    receive((await response.json()) as Frame)
    complete = true
  } else {
    for await (const data of sseData(response.body)) {
      req.signal.throwIfAborted()
      if (!data.trim()) continue
      if (data.trim() === '[DONE]') {
        complete = true
        break
      }
      let frame: Frame
      try {
        frame = JSON.parse(data) as Frame
      } catch {
        throw new ClientError('无法解析模型推送的 JSON 数据。')
      }
      receive(frame)
      if (frame.type === 'response.completed' || frame.type === 'message_stop') break
    }
  }
  check(emitted, '模型未返回可显示的文本，请检查模型名称和接口类型。')
  check(complete, '连接提前关闭，已保留收到的部分内容。')
  return report
}
