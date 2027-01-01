import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { namedBots } from '../shared/mentions.ts'
import { Store } from '../server/database.ts'
import { splitBoard, sequence, handoff, instructions } from '../server/discussion.ts'
import { initialBots, blankRoom } from '../server/seed.ts'
import { Files } from '../server/workspace.ts'
import { ClientError } from '../server/errors.ts'
import { Scheduler } from '../server/scheduler.ts'
import type { Message, StreamEvent } from '../shared/model.ts'
import { scratch, waitFor } from './support.ts'

const room = blankRoom(
  'test',
  '测试',
  initialBots.map(b => b.id),
)
test('精确点名按首次出现顺序去重，支持全角、大小写及中文名称', () => {
  const peers = [
    ...initialBots,
    { ...initialBots[2]!, name: '小何', id: 'x' },
    { ...initialBots[3]!, name: '小何同学', id: 'y' },
  ]
  const ids = (text: string) => namedBots(text, peers).map(b => b.id)
  assert.deepEqual(ids('@小何同学 帮我讨论 @Milo，@milo ＠ATLAS @小何'), ['y', 'milo', 'atlas', 'x'])
  assert.deepEqual(ids('mail@Milo.com @Milo2 @Byte-test @mi @陌生人'), [])
  assert.deepEqual(ids('test@everyone.org @everyone2 @everyone-else `@everyone`'), [])
  assert.deepEqual(
    ids('＠EVERYONE, @所有人 @Milo'),
    peers.map(b => b.id),
  )
  assert.deepEqual(ids('`@Milo`\n```ts\n@Atlas\n```\n\\@Echo @Byte'), ['byte'])
  assert.deepEqual(
    ids('@所有人 @Echo'),
    peers.map(b => b.id),
  )
})
test('排队不会按发言数指数增长；0 轮时禁止自动接力', () => {
  const plan = sequence(room, initialBots, '@所有人')
  for (const step of plan) handoff(plan, step, room, initialBots, '@所有人 @Milo')
  assert.equal(plan.length, 4 * (1 + room.maxHops))
  const single = sequence(room, initialBots, '@Byte')
  handoff(single, single[0]!, { ...room, maxHops: 0 }, initialBots, '@所有人')
  assert.equal(single.length, 1)
})
test('英文接力使用英文预设、交付格式和只读限制，自定义内容保留原文', () => {
  const base = { room, history: [], files: '', members: initialBots, retry: false, english: true }
  for (const stage of ['plan', 'work', 'review', 'solo'] as const) {
    const { system, prompt } = instructions({ ...base, step: { bot: initialBots[1]!, stage, round: 1 } })
    assert.doesNotMatch(system + prompt, /[\u4e00-\u9fff]/)
    assert.match(system, /You are an architect/)
    assert.match(system, /Do not read or write local files/)
    if (stage === 'review') {
      assert.match(system, /<review>UNVERIFIED<\/review>/)
      assert.match(system, /Do not edit files/)
    }
  }
  const custom = { ...initialBots[2]!, prompt: '自定义工作要求', role: '定制角色' }
  const { system } = instructions({ ...base, step: { bot: custom, round: 1 } })
  assert.match(system, /自定义工作要求/)
  assert.match(system, /定制角色/)
})
test('白板指令被拆成任意片段时不会提前出现在对话里', () => {
  const body = '这是一个结论'
  const tag = '<board>白板内容</board>'
  for (let i = 1; i <= tag.length; i++) assert.equal(splitBoard(body + tag.slice(0, i)).text, body)
  assert.deepEqual(splitBoard(body + tag, true), { text: body, board: '白板内容' })
  assert.equal(splitBoard('a < b', true).text, 'a < b')
})

function scheduler(runner: NonNullable<ConstructorParameters<typeof Scheduler>[3]>) {
  const dir = scratch()
  const root = join(dir.path, 'db')
  const store = new Store(root)
  store.put('rooms', room.id, room)
  const events: StreamEvent[] = []
  const jobs = new Scheduler(store, new Files(root), e => events.push(structuredClone(e)), runner)
  return {
    store,
    jobs,
    events,
    read: () => store.messages(room.id),
    done: () =>
      waitFor(
        () => jobs.activities,
        a => a.length === 0,
      ),
    async clean() {
      await jobs.close()
      store.close()
      dir.clean()
    },
  }
}
test('自由点名只调用被点到的成员，Bot 跨成员接力有硬上限', async t => {
  const requests: string[] = []
  const f = scheduler(async ({ step }, req) => {
    requests.push(step.bot.name)
    req.emit(step.bot.id === 'milo' ? '@Atlas 给出方案' : '@Milo 确认目标')
    return { input: 9, output: 4 }
  })
  t.after(f.clean)
  assert.equal(f.jobs.start(room, '普通消息').queued, 0)
  assert.deepEqual(requests, [])
  f.jobs.start(room, '@Milo 先看一下')
  await f.done()
  assert.deepEqual(requests, ['Milo', 'Atlas', 'Milo', 'Atlas'])
  assert.deepEqual(
    f.store.usage(room.id).map(row => row.output),
    [8, 8],
  )
  assert.equal(f.read()[0]?.text, '普通消息')
})
test('三轮圆桌严格串行，每次都读取刚完成的回复与白板，忽略追加点名', async t => {
  const calls: string[] = []
  const f = scheduler(async ({ step, history }, req) => {
    if (calls.length) {
      assert.ok(req.prompt.includes('输出-' + calls.length + ' @Milo'))
      assert.ok(req.prompt.includes('共识-' + calls.length))
    }
    assert.equal(history.length, 1 + calls.length)
    calls.push(step.round + ':' + step.bot.name)
    req.emit('输出-' + calls.length + ' @Milo\n<bo')
    req.emit('ard>共识-' + calls.length + '</board>')
    return {}
  })
  t.after(f.clean)
  const round = { ...room, mode: 'round' as const, rounds: 3 }
  f.store.put('rooms', room.id, round)
  f.jobs.start(round, '讨论一个任务')
  await f.done()
  assert.equal(calls.length, 12)
  assert.deepEqual(calls.slice(3, 6), ['1:Echo', '2:Milo', '2:Atlas'])
  assert.equal(
    f.read().some(m => m.text.includes('<board>')),
    false,
  )
})
test('接力遵循自定义顺序，未返回白板标签时也汇总；重试仅替换一条', async t => {
  let invocation = 0
  let retryHistory: Message[] = []
  const f = scheduler(async (turn, req) => {
    if (turn.retry) retryHistory = turn.history
    req.emit(turn.step.bot.name + '-' + ++invocation)
    return { input: 1, output: 1 }
  })
  t.after(f.clean)
  const relay = { ...room, mode: 'relay' as const, members: ['atlas', 'byte', 'milo'] }
  f.store.put('rooms', room.id, relay)
  f.jobs.start(relay, '完成接力')
  await f.done()
  const before = f.read()
  assert.deepEqual(
    before.slice(1).map(m => m.text),
    ['Atlas-1', 'Byte-2', 'Milo-3'],
  )
  const board = f.store.rooms.find(r => r.id === room.id)!.board
  assert.ok(board.includes('完成接力') && board.includes('Milo-3') && board.includes('Byte-2'))
  f.jobs.start(relay, before[2]!.text, before[2]!)
  await f.done()
  assert.deepEqual(
    retryHistory.map(m => m.text),
    ['完成接力', 'Atlas-1'],
  )
  assert.deepEqual(
    f.read().map(m => m.text),
    ['完成接力', 'Atlas-1', 'Byte-4', 'Milo-3'],
  )
  assert.equal(f.read()[2]!.id, before[2]!.id)
})
test('接力失败即停止，错误不作为后续上下文，未完成的任务不写白板', async t => {
  const f = scheduler(async (turn, req) => {
    if (turn.step.bot.id === 'atlas') throw new ClientError('受控失败')
    req.emit('完成')
    return {}
  })
  t.after(f.clean)
  const relay = { ...room, mode: 'relay' as const }
  f.store.put('rooms', room.id, relay)
  f.jobs.start(relay, '接力')
  await f.done()
  assert.equal(f.read().length, 3)
  assert.equal(f.read().at(-1)!.error, '受控失败')
  assert.equal(f.store.context(room.id).length, 2)
  assert.equal(f.store.rooms.find(r => r.id === room.id)!.board, '')
})
test('同一个房间拒绝重入，其他房间可以同时工作，打断保留部分输出', async t => {
  const f = scheduler(async (_, req) => {
    req.emit('半句话')
    await new Promise<void>(resolve => req.signal.addEventListener('abort', () => resolve(), { once: true }))
    req.signal.throwIfAborted()
    return {}
  })
  t.after(f.clean)
  f.jobs.start(room, '@所有人')
  assert.throws(() => f.jobs.start(room, '重复'), /打断/)
  f.jobs.start(
    f.store.rooms.find(r => r.id === 'review')!,
    '@Byte 你好',
  )
  await waitFor(
    () => f.events,
    e => e.some(item => item.type === 'delta'),
  )
  assert.equal(f.jobs.activities.length, 2)
  await f.jobs.stop(room.id)
  assert.equal(f.jobs.activities.length, 1)
  assert.equal(f.read().length, 2)
  assert.equal(f.read().at(-1)?.status, 'stopped')
  assert.equal(f.read().at(-1)?.text, '半句话')
})
