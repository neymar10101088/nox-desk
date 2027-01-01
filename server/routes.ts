import type { Bot, Room, State, StreamEvent, Workspace } from '../shared/model.ts'
import { appVersion } from '../shared/brand.ts'
import { isCli, limits } from '../shared/model.ts'
import { callApi } from './api-models.ts'
import { callCli } from './cli.ts'
import type { SavedConnection, Store } from './database.ts'
import { check, ClientError } from './errors.ts'
import type { Scheduler } from './scheduler.ts'
import { botData, connectionData, field, integer, roomData, stringArray, type Body } from './validation.ts'
import type { Files } from './workspace.ts'

export function createRoutes(
  store: Store,
  jobs: Scheduler,
  files: Files,
  publish: (event: StreamEvent) => void,
  instance: string,
) {
  const sync = () => publish({ type: 'sync' })
  const getRoom = (id: string) => {
    const room = store.get<Room>('rooms', id)
    check(room, '该房间不存在。', 404)
    return room
  }
  const updateRoom = (room: Room) => {
    store.put('rooms', room.id, room)
    publish({ type: 'room', room })
    return room
  }
  const state = (): State => {
    const rooms = store.rooms
    return {
      rooms,
      bots: store.bots,
      connections: store.connections,
      cliEnabled: store.cliEnabled,
      runs: jobs.activities,
      usage: Object.fromEntries(rooms.map(room => [room.id, store.usage(room.id)])),
    }
  }
  return async function route(method: string, url: URL, input: Body, signal: AbortSignal, english = false) {
    const path = url.pathname.slice(4)
    const [group, id = '', sub, part, action, ...rest] = path.split('/').slice(1)
    check(!rest.length, '接口不存在。', 404)
    if (method === 'GET' && path === '/health')
      return { app: 'NoxDesk', version: appVersion, instance, busy: jobs.activities.length > 0 }
    if (method === 'GET' && path === '/state') return state()
    if (method === 'POST' && path === '/rooms') {
      const room = roomData(store, input)
      store.put('rooms', room.id, room)
      sync()
      return room
    }
    if (group === 'rooms' && id) {
      const room = getRoom(id)
      if (!sub && method === 'PATCH') {
        jobs.idle(id)
        return updateRoom(roomData(store, input, room))
      }
      if (!sub && method === 'DELETE') {
        jobs.idle(id)
        store.remove('rooms', id)
        sync()
        return {}
      }
      if (sub === 'board' && method === 'PUT') {
        check(room.boardVersion === input.version, '白板有新内容，请先合并最新版本。', 409)
        check(
          typeof input.board === 'string' && input.board.length <= limits.board,
          '白板最多支持 96,000 个字符。',
        )
        return updateRoom({ ...room, board: input.board, boardVersion: room.boardVersion + 1 })
      }
      if (sub === 'workspace' && method === 'PUT') {
        jobs.idle(id)
        const enabled = input.enabled === true
        check(!enabled || !room.demo, '本地演示不会访问目录，请先切换到真实模型。')
        const path = field(input.path ?? '', '目录路径', 2048, !enabled)
        const workspace: Workspace = {
          enabled,
          path: enabled ? files.validate(path) : path,
          files: enabled ? stringArray(input.files || []) : [],
        }
        if (workspace.files.length) files.read(workspace)
        return updateRoom({ ...room, workspace })
      }
      if (sub === 'files' && method === 'GET') return files.list(room.workspace)
      if (sub === 'verify' && method === 'POST') return jobs.verify(room, signal)
      if (sub === 'send' && method === 'POST')
        return jobs.start(room, field(input.text, '消息', limits.message), undefined, false, english)
      if (sub === 'stop' && method === 'POST') {
        await jobs.stop(id)
        return {}
      }
      if (sub === 'reset' && method === 'POST') {
        jobs.idle(id)
        const message = store.add({
          roomId: id,
          kind: 'divider',
          text: '新上下文',
          status: 'done',
          speaker: null,
          demo: room.demo,
          createdAt: Date.now(),
        })
        publish({ type: 'message', message })
        return {}
      }
      if (sub === 'messages') {
        if (method === 'GET') {
          const before = url.searchParams.get('before')
          const page = store.messages(
            id,
            before ? integer(Number(before), 1, Number.MAX_SAFE_INTEGER) : undefined,
            101,
          )
          const live = jobs.live(id)
          return {
            messages: page.slice(-100).map(m => (live?.id === m.id ? live : m)),
            hasMore: page.length > 100,
          }
        }
        jobs.idle(id)
        const messageId = part ? integer(Number(part), 1, Number.MAX_SAFE_INTEGER) : undefined
        const message = messageId && store.message(id, messageId)
        if (messageId) check(message && message.kind !== 'divider', '找不到这条消息。', 404)
        if (method === 'POST' && message && action === 'retry')
          return jobs.start(room, message.text, message, false, english)
        if (method === 'POST' && message && action === 'rework')
          return jobs.start(room, message.text, message, true, english)
        if (method === 'DELETE' && !action) {
          if (message) jobs.invalidate(id, message.relay?.taskId || message.id, message.id)
          store.clear(id, messageId)
          publish({ type: 'removed', roomId: id, id: messageId })
          if (!messageId) publish({ type: 'usage', roomId: id, usage: [] })
          return {}
        }
      }
    }
    if (group === 'bots' && !sub) {
      if (id) {
        check(store.get<Bot>('bots', id), '找不到此 Bot。', 404)
        for (const r of store.rooms) if (r.members.includes(id)) jobs.idle(r.id)
      }
      if (method === 'DELETE' && id) {
        store.transaction(() => {
          for (const r of store.rooms)
            if (r.members.includes(id)) {
              store.put('rooms', r.id, { ...r, members: r.members.filter(m => m !== id) })
            }
          store.remove('bots', id)
        })
        sync()
        return {}
      }
      if ((method === 'POST' && !id) || (method === 'PUT' && id)) {
        const bot = botData(store, input, id || undefined)
        store.transaction(() => {
          store.put('bots', bot.id, bot)
          if (typeof input.join === 'string' && input.join) {
            const room = getRoom(input.join)
            jobs.idle(room.id)
            store.put('rooms', room.id, roomData(store, { members: [...room.members, bot.id] }, room))
          }
        })
        sync()
        return bot
      }
    }
    if (path === '/cli' && method === 'PUT') {
      check(typeof input.enabled === 'boolean', 'CLI 桥接开关无效。')
      if (!input.enabled) {
        for (const job of jobs.activities) {
          const r = getRoom(job.roomId)
          if (!r.demo && store.bots.some(b => r.members.includes(b.id) && isCli(b.connectionId)))
            await jobs.stop(r.id)
        }
      }
      store.put('settings', 'cliEnabled', input.enabled)
      sync()
      return {}
    }
    if (path === '/cli/test' && method === 'POST') {
      check(store.cliEnabled, '请先开启本地 CLI 桥接。')
      check(typeof input.cli === 'string' && isCli(input.cli), '不支持的 CLI。')
      let version = ''
      await callCli(
        input.cli,
        {
          system: '',
          prompt: '',
          model: '',
          emit: s => {
            version = s
          },
          signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
        },
        undefined,
        true,
      )
      return { version }
    }
    if ((path === '/connections' || path === '/connections/test') && method === 'POST') {
      const c = connectionData(store, input)
      if (path.endsWith('/test')) {
        const start = Date.now()
        await callApi(store.resolve(c), {
          system: 'This is a connectivity check.',
          prompt: 'Reply with OK only.',
          model: c.model,
          emit: () => {},
          signal: AbortSignal.any([signal, AbortSignal.timeout(45_000)]),
        })
        return { ms: Date.now() - start }
      }
      if (input.id) {
        for (const r of store.rooms)
          if (store.bots.some(b => r.members.includes(b.id) && b.connectionId === c.id)) jobs.idle(r.id)
      }
      store.put('connections', c.id, c)
      sync()
      return store.publicConnection(c)
    }
    if (group === 'connections' && id && method === 'DELETE') {
      const c = store.get<SavedConnection>('connections', id)
      check(c?.provider === 'compatible', '内置模型连接不可删除。')
      check(!store.bots.some(b => b.connectionId === id), '请先将引用此连接的 Bot 切换到其他模型。', 409)
      store.remove('connections', id)
      sync()
      return {}
    }
    throw new ClientError('接口不存在。', 404)
  }
}
