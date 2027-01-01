import {
  decisions,
  limits,
  roomMembers,
  speakerFor,
  isCli,
  type Activity,
  type Bot,
  type Message,
  type RelayRecord,
  type Room,
  type StreamEvent,
  type Usage,
} from '../shared/model.ts'
import { callApi, type Request, type Report } from './api-models.ts'
import { callCli } from './cli.ts'
import { estimate, Store, type SavedConnection } from './database.ts'
import {
  digest,
  handoff,
  instructions,
  rehearse,
  sequence,
  splitBoard,
  type Step,
  type Turn,
} from './discussion.ts'
import { check, readable } from './errors.ts'
import { inside, type Files } from './workspace.ts'
import { capture, ReviewSession } from './review.ts'

type Job = {
  english: boolean
  run: Activity
  controller: AbortController
  done?: Promise<void>
  message?: Message
  root?: string
  taskId: number
  revision: number
  previousId?: number
  review?: ReviewSession
}
type Runner = (turn: Turn, req: Request) => Promise<Report>
export class Scheduler {
  private jobs = new Map<string, Job>()
  private store: Store
  private files: Files
  private publish: (event: StreamEvent) => void
  private runModel: Runner

  constructor(store: Store, files: Files, publish: (event: StreamEvent) => void, runner?: Runner) {
    this.store = store
    this.files = files
    this.publish = publish
    this.runModel = runner || this.execute.bind(this)
  }
  get activities() {
    return [...this.jobs.values()].map(j => j.run)
  }
  live(id: string) {
    return this.jobs.get(id)?.message
  }
  idle(id: string) {
    check(!this.jobs.has(id), '本群还在发言中，请先打断。', 409)
  }
  async stop(id: string) {
    const job = this.jobs.get(id)
    job?.controller.abort()
    await job?.done
  }
  async close() {
    await Promise.all([...this.jobs.keys()].map(id => this.stop(id)))
  }

  private async execute({ room, step, ...rest }: Turn, req: Request) {
    const { bot } = step
    if (room.demo) return rehearse({ room, step, ...rest }, req)
    if (isCli(bot.connectionId)) {
      check(this.store.cliEnabled, '本地 CLI 桥接已关闭，请先在设置中启用。')
      const cwd = room.workspace.enabled ? this.files.root(room.workspace) : undefined
      return callCli(
        bot.connectionId,
        { ...req, model: bot.model },
        cwd,
        false,
        step.stage === 'plan' || step.stage === 'review',
      )
    }
    const c = this.store.get<SavedConnection>('connections', bot.connectionId)
    check(c, '找不到此 Bot 的模型连接，请重新设置。')
    return callApi(this.store.resolve(c), req)
  }

  start(room: Room, text: string, retry?: Message, rework = false, english = false) {
    this.idle(room.id)
    const members = roomMembers(room, this.store.bots)
    const steps = sequence(room, members, text)
    let taskId = retry?.relay?.taskId || 0
    let revision = retry?.relay?.revision || 1
    let previousId = retry?.relay?.previousId
    if (rework) {
      const receipt = retry?.relay
      check(
        retry && receipt?.stage === 'review' && receipt.decision === 'changes' && revision < 3,
        '当前没有可返工的复审意见。',
      )
      check(
        room.mode === 'relay' &&
          room.demo === retry.demo &&
          this.store.messages(room.id, undefined, 1)[0]?.id === retry.id,
        '群聊已有新的上下文，请重新发起接力。',
        409,
      )
      check(previousId, '没有对应的执行记录。')
      const work = this.store.message(room.id, previousId)
      const worker = members.find(b => b.id === work?.speaker?.id)
      const reviewer = members.find(b => b.id === retry?.speaker?.id)
      check(
        worker &&
          reviewer &&
          worker.id !== reviewer.id &&
          work?.relay?.taskId === taskId &&
          this.store.message(room.id, taskId),
        '原任务或成员已变化，请重新发起接力。',
      )
      steps.splice(
        0,
        steps.length,
        { bot: worker, round: 1, stage: 'work' },
        { bot: reviewer, round: 1, stage: 'review' },
      )
      previousId = retry.id
      revision++
    } else if (retry?.kind === 'bot') {
      const bot = members.find(b => b.id === retry.speaker?.id)
      check(bot, '原 Bot 已不在群里，无法重试。')
      steps.splice(0, steps.length, { bot, round: retry.round || 1, stage: retry.relay?.stage })
    }
    const hasCli = members.some(b => isCli(b.connectionId))
    const root =
      steps.length && hasCli && !room.demo && room.workspace.enabled ? room.workspace.path : undefined
    if (root) {
      for (const other of this.jobs.values())
        if (other.root) {
          check(
            !inside(other.root, root) && !inside(root, other.root),
            '另一个群聊正在使用同一工作目录。请等它结束后再发起本轮任务。',
            409,
          )
        }
    }
    if (retry?.kind === 'bot') {
      if (!rework && taskId) this.invalidate(room.id, taskId, retry.id)
    } else {
      check(text, '请输入消息。')
      if (room.mode !== 'free') check(members.length, '请先添加群聊成员。')
      const message = this.store.add({
        roomId: room.id,
        kind: 'user',
        text,
        speaker: null,
        createdAt: Date.now(),
        status: 'done',
        demo: room.demo,
      })
      this.publish({ type: 'message', message })
      taskId = message.id
    }
    const first = steps[0]
    if (!first) return { queued: 0 }
    const controller = new AbortController()
    const job: Job = {
      english,
      controller,
      root,
      taskId,
      revision,
      previousId,
      review: first.stage ? new ReviewSession(this.files, hasCli) : undefined,
      run: {
        roomId: room.id,
        botId: first.bot.id,
        round: 1,
        position: 1,
        total: steps.length,
        mode: room.mode,
      },
    }
    this.jobs.set(room.id, job)
    job.done = this.process(room, members, steps, job, !rework && retry?.kind === 'bot' ? retry : undefined)
      .catch(error => {
        console.error('群聊调度异常', readable(error))
        this.publish({ type: 'notice', roomId: room.id, text: readable(error) })
      })
      .finally(() => {
        this.jobs.delete(room.id)
        this.publish({ type: 'activity', roomId: room.id })
      })
    return { queued: steps.length }
  }

  private async process(room: Room, members: Bot[], steps: Step[], job: Job, retry?: Message) {
    const roomId = room.id
    const answers: Message[] = []
    let failed = false
    for (const [index, step] of steps.entries()) {
      if (job.controller.signal.aborted || (failed && step.round > 1)) break
      job.run = {
        roomId,
        mode: room.mode,
        round: step.round,
        position: index + 1,
        total: steps.length,
        botId: step.bot.id,
        stage: step.stage,
      }
      this.publish({ type: 'activity', roomId, run: job.run })
      // Reload the room and transcript before every turn, including concurrent whiteboard edits.
      const current = this.store.get<Room>('rooms', roomId)!
      const history = this.store.context(roomId, retry?.id)
      const { message, board } = await this.speak(
        { room: current, members, step, history, files: '', retry: !!retry, english: job.english },
        job,
        retry,
      )
      if (message.status === 'stopped' || job.controller.signal.aborted) break
      if (message.status === 'error') {
        failed = true
        if (room.mode === 'relay' || retry) break
        continue
      }
      answers.push(message)
      job.previousId = message.id
      const receipt = message.relay
      if (receipt?.stage === 'review') {
        const decision = receipt.decision || 'unknown'
        const verdict = {
          pass: 'Approved',
          changes: 'Changes needed',
          unknown: 'Unverified',
          stale: 'Outdated',
        }
        const head = job.english
          ? `**Review #${receipt.taskId} · Revision ${receipt.revision} · ${verdict[decision]}**`
          : `**接力 #${receipt.taskId} · 第 ${receipt.revision} 版 · ${decisions[decision]}**`
        const note =
          decision === 'stale'
            ? job.english
              ? 'Files changed during review. Review the latest version again.'
              : '复审期间文件已发生变化，当前结果不能作为通过依据。请按新版本复审。'
            : receipt.limited
              ? job.english
                ? 'Only part of the project was checked. Provide the missing evidence and review again.'
                : '本次仅核对了部分文件，请补充证据后复审。'
              : board || digest(history, answers, job.english)
        this.appendBoard(roomId, head + '\n\n' + note)
      } else if (receipt?.stage === 'solo')
        this.appendBoard(roomId, board || digest(history, answers, job.english))
      else if (!receipt && board) this.appendBoard(roomId, board)
      if (!retry && !receipt) handoff(steps, step, room, members, message.text)
    }
  }

  invalidate(roomId: string, taskId: number, changedId: number) {
    const message = this.store.review(roomId, taskId)
    if (!message?.relay || message.id <= changedId || message.relay.decision !== 'pass') return
    message.relay.decision = 'stale'
    this.store.save(message)
    this.publish({ type: 'message', message })
    this.appendBoard(
      roomId,
      message.relay.english
        ? `> Review #${taskId}, revision ${message.relay.revision} is outdated. Files or handoff details changed.`
        : `> 接力 #${taskId} 第 ${message.relay.revision} 版的文件或交接内容已变更，原复审结论失效。`,
    )
  }
  async verify(room: Room, signal: AbortSignal) {
    this.idle(room.id)
    const latest = this.store.messages(room.id, undefined, 1)[0]
    const review = latest?.relay
    if (
      !latest ||
      !room.workspace.enabled ||
      room.demo ||
      !review?.version ||
      !review.scope ||
      review.decision !== 'pass'
    )
      return { checked: false }
    const snap = await capture(this.files, room.workspace, review.scope, signal)
    this.idle(room.id)
    const current = this.store.get<Room>('rooms', room.id)
    if (
      !current ||
      current.workspace.path !== room.workspace.path ||
      !current.workspace.enabled ||
      latest.id !== this.store.messages(room.id, undefined, 1)[0]?.id
    )
      return { checked: false }
    if (snap.version !== review.version || snap.limited) {
      this.invalidate(room.id, review.taskId, 0)
      return { checked: true, valid: false }
    }
    return { checked: true, valid: true }
  }

  private appendBoard(roomId: string, addition: string) {
    const room = this.store.get<Room>('rooms', roomId)!
    if (room.board.includes(addition)) return
    const next = [room.board.trimEnd(), addition].filter(Boolean).join('\n\n')
    if (next.length > limits.board) {
      this.publish({ type: 'notice', roomId, text: '白板已满，请先导出整理。原文保留在群聊里。' })
      return
    }
    room.board = next
    room.boardVersion++
    this.store.put('rooms', roomId, room)
    this.publish({ type: 'room', room })
  }

  private async speak(turn: Turn, job: Job, retry?: Message) {
    const { room, step } = turn
    const { bot } = step
    const speaker = speakerFor(bot, this.store.connections)
    const roomId = room.id
    const relay: RelayRecord | undefined = step.stage
      ? {
          taskId: job.taskId,
          english: job.english || undefined,
          revision: job.revision,
          previousId: job.previousId,
          stage: step.stage,
        }
      : undefined
    const data: Omit<Message, 'id'> = {
      roomId,
      kind: 'bot',
      speaker,
      status: 'streaming',
      demo: room.demo,
      text: '',
      round: step.round,
      createdAt: retry?.createdAt || Date.now(),
      relay,
    }
    const message: Message = retry ? { ...data, id: retry.id } : this.store.add(data)
    job.message = message
    if (retry) this.store.save(message)
    this.publish({ type: 'message', message })
    const usage: Usage = {
      engine: speaker.engine,
      model: speaker.model,
      input: 0,
      output: 0,
      demo: room.demo,
    }
    let raw = ''
    let board = ''
    let savedAt = 0
    let pendingText = ''
    let timer: ReturnType<typeof setTimeout> | undefined
    const flush = () => {
      clearTimeout(timer)
      timer = undefined
      if (pendingText) {
        usage.output = estimate(raw)
        job.run.pending = { ...usage }
        this.publish({
          type: 'delta',
          roomId,
          id: message.id,
          text: pendingText,
          offset: message.text.length - pendingText.length,
          pending: job.run.pending,
        })
        pendingText = ''
      }
      if (Date.now() - savedAt > 450) {
        this.store.save(message)
        savedAt = Date.now()
      }
    }
    const signal = AbortSignal.any([
      job.controller.signal,
      AbortSignal.timeout(isCli(bot.connectionId) ? 600_000 : 180_000),
    ])
    const emit = (text: string) => {
      signal.throwIfAborted()
      check(raw.length + text.length < 160_000, '回复太长，已停止本次生成。')
      raw += text
      const visible = splitBoard(raw, false, step.stage === 'review').text
      pendingText += visible.slice(message.text.length)
      message.text = visible
      timer ??= setTimeout(flush, 32)
    }
    let report: Report = {}
    try {
      if (relay) await job.review!.prepare(turn, relay, signal)
      signal.throwIfAborted()
      if (!room.demo && !isCli(bot.connectionId)) turn.files = this.files.read(room.workspace)
      const { system, prompt } = instructions(turn)
      usage.input = estimate(system + prompt)
      report = await this.runModel(turn, { system, prompt, model: speaker.model, signal, emit })
      signal.throwIfAborted()
      const result = splitBoard(raw, true, step.stage === 'review')
      board = result.board
      message.text = result.text.trim() || board
      check(message.text, '本次未得到有效回复。')
      if (relay) await job.review!.finish(turn, relay, result.decision, signal)
      signal.throwIfAborted()
      message.status = 'done'
    } catch (error) {
      if (job.controller.signal.aborted) message.status = 'stopped'
      else {
        message.status = 'error'
        message.error = readable(signal.aborted ? signal.reason : error)
      }
      if (!message.text && retry) message.text = retry.text
    } finally {
      clearTimeout(timer)
      delete job.run.pending
      usage.input = Number.isSafeInteger(report.input) && report.input! >= 0 ? report.input! : usage.input
      usage.output =
        Number.isSafeInteger(report.output) && report.output! >= 0 ? report.output! : estimate(raw)
      this.store.transaction(() => {
        this.store.save(message)
        if (raw) this.store.charge(roomId, usage)
      })
      this.publish({ type: 'message', message })
      this.publish({ type: 'usage', roomId, usage: this.store.usage(roomId) })
    }
    return { message, board }
  }
}
