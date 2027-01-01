import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Store } from '../server/database.ts'
import { Files } from '../server/workspace.ts'
import { Scheduler } from '../server/scheduler.ts'
import { blankRoom } from '../server/seed.ts'
import { relayPlan, type Room } from '../shared/model.ts'
import { scratch, waitFor } from './support.ts'
import { splitBoard } from '../server/discussion.ts'

function team(runner: NonNullable<ConstructorParameters<typeof Scheduler>[3]>) {
  const temp = scratch()
  const db = join(temp.path, 'db')
  const project = join(temp.path, 'project')
  mkdirSync(project)
  const store = new Store(db)
  const files = new Files(db)
  const scheduler = new Scheduler(store, files, () => {}, runner)
  const room = { ...blankRoom('handoff', '接力组', ['atlas', 'byte']), mode: 'relay' as const }
  store.put('rooms', room.id, room)
  const current = () => store.get<Room>('rooms', room.id)!
  const history = () => store.messages(room.id)
  const configure = (filenames: string[]) => {
    store.put('settings', 'cliEnabled', true)
    store.put('bots', 'byte', { ...store.bots.find(b => b.id === 'byte'), connectionId: 'codex' })
    store.put('rooms', room.id, {
      ...room,
      workspace: { enabled: true, path: files.validate(project), files: filenames },
    })
  }
  return {
    store,
    room,
    project,
    scheduler,
    history,
    configure,
    current,
    start: () => scheduler.start(current(), '修复打开文件的报错'),
    done: () =>
      waitFor(
        () => scheduler.activities,
        v => v.length === 0,
      ),
    async clean() {
      await scheduler.close()
      store.close()
      temp.clean()
    },
  }
}
test('双人规划 → 执行 → 原规划者独立只读复审，保留同一任务和上一条回执', async t => {
  const prompts: string[] = []
  const f = team(async ({ step }, req) => {
    prompts.push(req.system + '\n' + req.prompt)
    req.emit(
      step.stage === 'review'
        ? '符合验收条件\n<review>APPROVE</review>\n<board>第一版</board>'
        : step.stage === 'plan'
          ? '约定文件边界'
          : '实现并测试',
    )
    return {}
  })
  t.after(f.clean)
  f.start()
  await f.done()
  const rows = f.history()
  assert.deepEqual(
    rows.slice(1).map(m => m.speaker?.name),
    ['Atlas', 'Byte', 'Atlas'],
  )
  assert.deepEqual(
    rows.slice(1).map(m => m.relay?.stage),
    ['plan', 'work', 'review'],
  )
  assert.deepEqual(
    rows.slice(1).map(m => m.relay?.previousId),
    [undefined, rows[1]!.id, rows[2]!.id],
  )
  assert.ok(rows.slice(1).every(m => m.relay?.taskId === rows[0]!.id))
  assert.match(prompts[1]!, /约定文件边界/)
  assert.match(prompts[2]!, /本次任务的交接记录/)
  assert.match(prompts[2]!, /只读复核/)
  assert.equal(rows.at(-1)?.relay?.decision, 'pass')
  assert.match(f.current().board, /第一版/)
  assert.doesNotMatch(rows.at(-1)!.text, /APPROVE|board/)
  const members = f.store.bots.slice(0, 2)
  assert.deepEqual(
    relayPlan(members, false).map(s => s.stage),
    ['work', 'review'],
  )
  assert.deepEqual(
    relayPlan(members.slice(0, 1)).map(s => s.stage),
    ['solo'],
  )
})
test('手动返工仅执行和复审，最多两次，不接受旧回执重复触发', async t => {
  const f = team(async (turn, req) => {
    req.emit(turn.step.stage === 'review' ? '请修改路径校验\n<review>CHANGES</review>' : '提交执行结果')
    return {}
  })
  t.after(f.clean)
  f.start()
  await f.done()
  const first = f.history().at(-1)!
  for (const revision of [2, 3]) {
    f.scheduler.start(f.current(), '', f.history().at(-1), true)
    await f.done()
    const last = f.history().at(-1)!
    assert.equal(last.relay?.revision, revision)
    assert.equal(last.relay?.taskId, first.relay?.taskId)
    assert.equal(last.relay?.decision, 'changes')
    assert.equal(f.history().filter(m => m.relay?.stage === 'plan').length, 1)
    assert.throws(() => f.scheduler.start(f.current(), '', first, true))
  }
  assert.equal(f.history().length, 8)
  assert.throws(() => f.scheduler.start(f.current(), '', f.history().at(-1), true))
})
test('仅将授权文件的本次增量交给 API；隐藏文件、无关旧修改和未共享内容不进入审查包', async t => {
  let evidence = ''
  const f = team(async ({ step }, req) => {
    if (step.stage === 'work') {
      writeFileSync(join(f.project, 'selected.ts'), 'same\nconst v=2\nsame')
      writeFileSync(join(f.project, 'private.ts'), 'NOT_SHARED')
      writeFileSync(join(f.project, '.env'), 'SENSITIVE')
    }
    if (step.stage === 'review') evidence = req.prompt
    req.emit(step.stage === 'review' ? '审查结果\n<review>APPROVE</review>' : '进度')
    return {}
  })
  t.after(f.clean)
  writeFileSync(join(f.project, 'selected.ts'), 'same\nconst v=1\nsame')
  writeFileSync(join(f.project, 'other.ts'), 'UNRELATED')
  f.configure(['selected.ts'])
  f.start()
  await f.done()
  const rows = f.history()
  assert.equal(rows[2]!.relay?.count, 2)
  assert.deepEqual(rows[2]!.relay?.changes?.map(c => c.path).sort(), ['private.ts', 'selected.ts'])
  assert.match(evidence, /const v=1/)
  assert.match(evidence, /const v=2/)
  assert.doesNotMatch(evidence, /private\.ts|NOT_SHARED|UNRELATED|SENSITIVE/)
  assert.equal(rows[3]!.relay?.decision, 'unknown')
  assert.equal(rows[3]!.relay?.limited, true)
  f.scheduler.start(f.current(), '', rows[3])
  await f.done()
  assert.equal(f.history()[3]!.relay?.decision, 'unknown')
  assert.doesNotMatch(evidence, /private\.ts|NOT_SHARED|UNRELATED|SENSITIVE/)
})
test('复审期间文件被更改，拒绝将过期通过意见写入白板', async t => {
  const f = team(async ({ step }, req) => {
    if (step.stage === 'review') writeFileSync(join(f.project, 'x.ts'), 'different')
    req.emit(step.stage === 'review' ? '审查结果\n<review>APPROVE</review>\n<board>旧版成功</board>' : '开始')
    return {}
  })
  t.after(f.clean)
  writeFileSync(join(f.project, 'x.ts'), 'original')
  f.configure(['x.ts'])
  f.start()
  await f.done()
  assert.equal(f.history().at(-1)?.relay?.decision, 'stale')
  assert.match(f.current().board, /版本已变更/)
  assert.doesNotMatch(f.current().board, /旧版成功/)
})
test('复审后可按签名复核文件；重复核验不重复写白板；目录重叠时保护写任务', async t => {
  const f = team(async ({ step }, req) => {
    if (step.stage === 'work') writeFileSync(join(f.project, 'x.ts'), 'updated')
    req.emit(step.stage === 'review' ? '符合验收\n<review>APPROVE</review>' : '完成')
    return {}
  })
  t.after(f.clean)
  writeFileSync(join(f.project, 'x.ts'), 'original')
  f.configure(['x.ts'])
  f.start()
  const second = { ...f.current(), id: 'another' }
  f.store.put('rooms', second.id, second)
  assert.throws(() => f.scheduler.start(second, '其他任务'), /同一工作目录/)
  assert.equal(f.store.messages(second.id).length, 0)
  await f.done()
  const verify = () => f.scheduler.verify(f.current(), AbortSignal.timeout(5000))
  assert.equal(f.history().at(-1)!.relay!.decision, 'pass')
  assert.deepEqual(await verify(), { checked: true, valid: true })
  writeFileSync(join(f.project, 'x.ts'), 'after-approval')
  assert.deepEqual(await verify(), { checked: true, valid: false })
  assert.equal(f.history().at(-1)!.relay!.decision, 'stale')
  assert.deepEqual(await verify(), { checked: false })
  assert.equal(f.current().board.match(/原复审结论失效/g)?.length, 1)
})
test('拆包协议能独立保留正文、审查意见和白板，无结论时不得假设通过', () => {
  const text = '检查结果'
  const tags = '\n<review>CHANGES</review>\n<board>验证清单</board>'
  for (let n = 1; n <= tags.length; n++)
    assert.equal(splitBoard(text + tags.slice(0, n), false, true).text.trim(), text)
  assert.deepEqual(splitBoard(text + tags, true, true), { text, board: '验证清单', decision: 'changes' })
  assert.equal(splitBoard('没有明确的结构化意见', true, true).decision, undefined)
  assert.equal(splitBoard('例如 <review>APPROVE</review>', true, true).decision, undefined)
  const quoted = '```txt\n<review>APPROVE</review>\n<board>示例</board>\n```'
  assert.deepEqual(splitBoard(quoted, true, true), { text: quoted, board: '' })
})
