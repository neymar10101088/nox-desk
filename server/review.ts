import { createHash } from 'node:crypto'
import { setImmediate } from 'node:timers/promises'
import { isCli, stages, type Decision, type RelayRecord, type Workspace } from '../shared/model.ts'
import type { Turn } from './discussion.ts'
import type { Files } from './workspace.ts'

type Scope = NonNullable<RelayRecord['scope']>
type Snapshot = { contents: Map<string, string>; version: string; limited: boolean }
type Change = NonNullable<RelayRecord['changes']>[number]

// The baseline stays in memory for this run. No working tree files, Git index or commits are created.
export async function capture(
  files: Files,
  ws: Workspace,
  scope: Scope,
  signal: AbortSignal,
): Promise<Snapshot> {
  signal.throwIfAborted()
  const root = files.root(ws)
  const list = scope === 'project' ? files.list(ws) : { files: ws.files, truncated: false }
  const names = [...new Set([...ws.files, ...list.files])]
  const contents = new Map<string, string>()
  const hash = createHash('sha256').update(JSON.stringify([root, scope, ws.files]))
  let limited = list.truncated || names.length > 320
  let total = 0
  for (const name of names.slice(0, 320)) {
    signal.throwIfAborted()
    if (contents.size % 24 === 0) await setImmediate(undefined, { signal })
    try {
      const data = files.text(root, name)
      total += data.length
      if (total > 4_000_000) {
        limited = true
        break
      }
      hash.update(JSON.stringify([name, data.length])).update(data)
      contents.set(name, data.toString('utf8'))
    } catch {
      limited = true
      hash.update(JSON.stringify([name, 'unavailable']))
    }
  }
  return { contents, version: hash.digest('hex'), limited }
}

export function changes(before: Snapshot, after: Snapshot) {
  const result: Change[] = []
  for (const path of new Set([...before.contents.keys(), ...after.contents.keys()])) {
    const a = before.contents.get(path)
    const b = after.contents.get(path)
    if (a !== b) result.push({ path, action: a === undefined ? '新增' : b === undefined ? '删除' : '修改' })
  }
  return result
}

// A bounded changed range is sufficient for a handoff. It is never sent to other rooms.
function excerpt(a: string, b: string) {
  const old = a.split('\n'),
    now = b.split('\n')
  let start = 0
  let left = old.length,
    right = now.length
  while (start < left && start < right && old[start] === now[start]) start++
  while (left > start && right > start && old[left - 1] === now[right - 1]) {
    left--
    right--
  }
  const clip = (lines: string[], end: number) =>
    lines
      .slice(start, Math.min(end, start + 32))
      .join('\n')
      .slice(0, 1700)
  return { line: start + 1, old: clip(old, left), current: clip(now, right) }
}

export function transfer(turn: Turn, receipt: RelayRecord) {
  const task = turn.history.find(m => m.id === receipt.taskId)
  const peers = turn.history.filter(m => m.relay?.taskId === receipt.taskId && m.speaker)
  const plan = peers.findLast(m => m.relay?.stage === 'plan')
  const previous = peers.at(-1)
  const review = peers.findLast(m => m.relay?.stage === 'review')
  const summary = (m: typeof previous) =>
    m && {
      id: m.id,
      from: m.speaker!.name,
      stage: turn.english ? m.relay!.stage : stages[m.relay!.stage],
      version: m.relay!.revision,
      text: m.text.length > 2600 ? m.text.slice(0, 1300) + '\n…\n' + m.text.slice(-1300) : m.text,
    }
  return JSON.stringify({
    task: receipt.taskId,
    revision: receipt.revision,
    goal: task?.text.slice(0, 3200),
    to: turn.step.bot.name,
    stage: turn.english ? receipt.stage : stages[receipt.stage],
    plan: plan !== previous ? summary(plan) : undefined,
    review: review !== previous ? summary(review) : undefined,
    previous: summary(previous),
  })
}

export class ReviewSession {
  private initial?: Snapshot
  private before?: Snapshot
  private restricted = false
  private files: Files
  private scope: Scope

  constructor(files: Files, hasCli: boolean) {
    this.files = files
    this.scope = hasCli ? 'project' : 'shared'
  }
  async prepare(turn: Turn, receipt: RelayRecord, signal: AbortSignal) {
    turn.packet = transfer(turn, receipt)
    const ws = turn.room.workspace
    if (
      turn.room.demo ||
      !ws.enabled ||
      receipt.stage === 'plan' ||
      (this.scope === 'shared' && !ws.files.length)
    )
      return
    const snap = await capture(this.files, ws, this.scope, signal)
    this.initial ??= snap
    this.before = snap
    receipt.scope = this.scope
    if (receipt.stage !== 'review') return
    const previous = turn.retry
      ? turn.history.filter(
          m =>
            m.relay?.taskId === receipt.taskId &&
            m.relay.stage === 'work' &&
            m.relay.revision === receipt.revision,
        )
      : []
    const all = turn.retry ? previous.flatMap(m => m.relay?.changes || []) : changes(this.initial, snap)
    const allowed = isCli(turn.step.bot.connectionId) ? all : all.filter(c => ws.files.includes(c.path))
    this.restricted =
      all.length > allowed.length ||
      snap.limited ||
      this.initial.limited ||
      previous.some(m => m.relay?.limited || (m.relay?.count || 0) > (m.relay?.changes?.length || 0))
    const delta = allowed.slice(0, 10).map(c => ({
      ...c,
      action: turn.english
        ? ({ 新增: 'added', 修改: 'modified', 删除: 'deleted' } as const)[c.action]
        : c.action,
      ...(turn.retry
        ? { current: snap.contents.get(c.path)?.slice(0, 1700) }
        : excerpt(this.initial!.contents.get(c.path) || '', snap.contents.get(c.path) || '')),
    }))
    turn.evidence = (
      turn.english
        ? [
            `Reviewing version ${snap.version.slice(0, 12)}. The comparison covers accessible text files. Changed files: ${all.length}.`,
            this.restricted
              ? 'Some files were outside your scope or exceeded the capture limit. Identify what you could not verify.'
              : '',
            delta.length
              ? (turn.retry
                  ? 'Current excerpts from the files listed in the original handoff\n'
                  : 'Changes during implementation (one-based line numbers)\n') +
                JSON.stringify(delta).slice(0, 9000)
              : 'No file changes are available to show. Verify the delivered work.',
          ]
        : [
            `送审版本 ${snap.version.slice(0, 12)}。核对范围为可访问的文本文件。检测到 ${all.length} 个文件发生变化。`,
            this.restricted ? '部分文件未共享给你或超出采集上限。请指出未能核实的部分。' : '',
            delta.length
              ? (turn.retry
                  ? '根据原执行记录重新读取的当前文件节选\n'
                  : '执行阶段产生的差异节选（行号从 1 开始）\n') + JSON.stringify(delta).slice(0, 9000)
              : '没有可展示的本轮文件增量。请核对实际交付内容。',
          ]
    )
      .filter(Boolean)
      .join('\n')
  }
  async finish(turn: Turn, receipt: RelayRecord, decision: Decision | undefined, signal: AbortSignal) {
    if (receipt.stage === 'review') receipt.decision = decision || 'unknown'
    if (!this.before || !receipt.scope) {
      if (
        turn.retry &&
        receipt.decision === 'pass' &&
        turn.history.some(m => m.relay?.taskId === receipt.taskId && m.relay.version)
      ) {
        receipt.limited = true
        receipt.decision = 'unknown'
      }
      return
    }
    const after = await capture(this.files, turn.room.workspace, this.scope, signal)
    receipt.version = this.before.version
    receipt.limited = this.before.limited || after.limited || this.restricted
    if (receipt.stage === 'review') {
      if (after.version !== this.before.version) receipt.decision = 'stale'
      else if (receipt.limited && receipt.decision === 'pass') receipt.decision = 'unknown'
    } else {
      const delta = changes(this.before, after)
      receipt.count = delta.length
      receipt.changes = delta.slice(0, 24)
      receipt.version = after.version
    }
  }
}
