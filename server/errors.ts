export class ClientError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}
export function check(value: unknown, message: string, status?: number): asserts value {
  if (!value) throw new ClientError(message, status)
}
export function readable(error: unknown) {
  if (error instanceof ClientError) return error.message
  if (error instanceof Error && error.name === 'TimeoutError') return '请求超时，请检查网络或稍后重试。'
  if (error instanceof Error && error.name === 'AbortError') return '已打断'
  return '请求失败，请检查模型配置和网络。'
}
export function safeDetail(text: unknown, secret = '') {
  if (typeof text !== 'string') return ''
  const redacted = secret ? text.replaceAll(secret, '***') : text
  return redacted
    .replace(/\x1b\[[0-9;]*m/g, '')
    .replace(/(?:sk-|Bearer\s+|AIza)[\w.-]{8,}/gi, '***')
    .trim()
    .slice(0, 280)
}
