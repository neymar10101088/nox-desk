import { randomUUID } from 'node:crypto'
import { faces, isCli, limits, modes, type Bot, type Mode, type Room } from '../shared/model.ts'
import type { SavedConnection, Store } from './database.ts'
import { check } from './errors.ts'
import { blankRoom } from './seed.ts'

export type Body = Record<string, unknown>
export function field(value: unknown, label: string, max: number, optional = false) {
  check(typeof value === 'string' && !value.includes('\0'), label + '格式不正确。')
  const result = value.trim()
  check(optional || result, '请填写' + label + '。')
  check(result.length <= max, `${label}最多 ${max} 个字符。`)
  return result
}
export function integer(value: unknown, min: number, max: number) {
  check(
    typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max,
    `请输入 ${min} 到 ${max} 的整数。`,
  )
  return value
}
export function stringArray(value: unknown) {
  check(Array.isArray(value) && value.every(v => typeof v === 'string'), '列表格式不正确。')
  return [...new Set(value as string[])]
}
export function botData(store: Store, input: Body, id = randomUUID().toString()): Bot {
  const name = field(input.name, 'Bot 名称', 24)
  check(
    /^[\p{L}\p{N}_-]+$/u.test(name) && !['所有人', '我', 'everyone'].includes(name.toLowerCase()),
    'Bot 名称仅限文字、数字、短横线和下划线。不能使用“我”、“所有人”或“everyone”。',
  )
  check(
    !store.bots.some(b => b.id !== id && b.name.toLowerCase() === name.toLowerCase()),
    '已存在同名 Bot，请换一个名称。',
    409,
  )
  const color = field(input.color, '头像颜色', 7)
  check(/^#[a-fA-F0-9]{6}$/.test(color), '头像颜色格式不正确。')
  const face = faces.find(f => f === input.face)
  check(face, '请选择头像。')
  const connectionId = field(input.connectionId, '连接', 64)
  check(isCli(connectionId) || store.get('connections', connectionId), '请选择有效的模型连接。')
  const model = field(input.model ?? '', '模型名称', 160, true)
  if (isCli(connectionId))
    check(!model || /^[a-zA-Z0-9][\w./:-]{0,119}$/.test(model), 'CLI 模型名称格式不正确。')
  return {
    id,
    name,
    color,
    face,
    connectionId,
    model,
    role: field(input.role, '角色', 40),
    prompt: field(input.prompt ?? '', 'System Prompt', 12_000, true),
  }
}
export function roomData(store: Store, input: Body, previous?: Room): Room {
  const room = previous || blankRoom(randomUUID(), '', [])
  const name = field(input.name ?? room.name, '房间名称', 36)
  const members = stringArray(input.members ?? room.members)
  const ids = new Set(store.bots.map(b => b.id))
  check(
    members.length <= limits.members && members.every(id => ids.has(id)),
    `每个群最多可选 ${limits.members} 位已有 Bot。`,
  )
  const mode = input.mode ?? room.mode
  check(typeof mode === 'string' && Object.hasOwn(modes, mode), '请选择协作模式。')
  const demo = input.demo ?? room.demo
  check(typeof demo === 'boolean', '演示开关无效。')
  const reviewBack = input.reviewBack ?? room.reviewBack ?? true
  check(typeof reviewBack === 'boolean', '复审设置无效。')
  const workspace = demo ? { path: room.workspace.path, enabled: false, files: [] } : room.workspace
  return {
    ...room,
    name,
    members,
    mode: mode as Mode,
    demo,
    workspace,
    reviewBack,
    maxHops: integer(input.maxHops ?? room.maxHops, 0, 9),
    rounds: integer(input.rounds ?? room.rounds, 1, 3),
  }
}

export function connectionData(store: Store, input: Body) {
  const existing =
    typeof input.id === 'string' && input.id ? store.get<SavedConnection>('connections', input.id) : undefined
  check(!input.id || existing, '找不到此模型连接。', 404)
  const model = field(input.model, '模型名称', 160)
  const c: SavedConnection = existing
    ? { ...existing, model }
    : { id: randomUUID(), name: '', provider: 'compatible', baseUrl: '', model }
  const key = field(input.apiKey ?? '', 'API Key', 4096, true)
  check(!/[\s\x00-\x1F]/.test(key), 'API Key 不应含有空格或换行。')
  if (c.provider === 'compatible') {
    c.name = field(input.name, '连接名称', 40)
    const base = field(input.baseUrl, 'Base URL', 1024)
    check(URL.canParse(base), 'Base URL 不是有效网址。')
    const url = new URL(base)
    check(
      ['https:', 'http:'].includes(url.protocol) &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash,
      'Base URL 仅支持不含密钥、查询参数和片段的 HTTP(S) 地址。',
    )
    const normalized = url
      .toString()
      .replace(/\/+$/, '')
      .replace(/\/chat\/completions$/, '')
    check(
      !c.sealed || c.baseUrl === normalized || key || input.clearKey === true,
      '地址已更改，请重新输入密钥，或勾选清除原密钥。',
    )
    c.baseUrl = normalized
  }
  if (input.clearKey === true) delete c.sealed
  if (key) c.sealed = store.seal(c, key)
  return c
}
