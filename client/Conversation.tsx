import { starterMessage } from '../shared/examples.ts'
import { localIssue } from './issues.ts'
import { useLanguage, textNow, roomTitle } from './i18n.ts'
import {
  ArrowDown,
  Check,
  ChevronRight,
  ClipboardPlus,
  Copy,
  Ellipsis,
  RotateCw,
  Trash2,
  UsersRound,
} from 'lucide-react'
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { decisions, stages, type Message } from '../shared/model.ts'
import { Avatar, ModelTag } from './avatars.tsx'
import { api, useDesk } from './desk.tsx'
import { Markdown } from './Markdown.tsx'
import { IconButton, Spinner } from './ui.tsx'

function day(time: number) {
  const d = new Date(time)
  const today = new Date()
  if (today.toDateString() === d.toDateString()) return textNow('今天')
  today.setDate(today.getDate() - 1)
  if (today.toDateString() === d.toDateString()) return textNow('昨天')
  return d.toLocaleDateString(document.documentElement.lang, {
    month: 'long',
    day: 'numeric',
    ...(today.getFullYear() !== d.getFullYear() ? { year: 'numeric' } : {}),
  })
}
function Receipt({ message: m }: { message: Message }) {
  const { t, en } = useLanguage()

  const { room, page, run, act, notify } = useDesk()
  const receipt = m.relay
  const latest = page.messages.at(-1)?.id === m.id
  const eligible =
    latest && !run && receipt?.version && receipt.decision === 'pass' && room?.workspace.enabled
  const path = 'rooms/' + m.roomId
  useEffect(() => {
    if (!eligible) return
    const verify = () => {
      void api(path + '/verify', 'POST').catch(() => {})
    }
    verify()
    window.addEventListener('focus', verify)
    return () => window.removeEventListener('focus', verify)
  }, [eligible, path])
  if (!receipt || m.status !== 'done' || !room) return null
  if (receipt.stage !== 'review') {
    if (receipt.count === undefined) return null
    return (
      <details className="change-note">
        <summary>
          <ChevronRight size={14} />
          {receipt.count
            ? en
              ? `${receipt.count} file${receipt.count === 1 ? '' : 's'} changed`
              : `本次变更 ${receipt.count} 个文件`
            : t('未检测到文件变化')}
          {receipt.limited ? ' ' + t('· 部分范围') : ''}
        </summary>
        {receipt.changes?.map(item => (
          <div key={item.path}>
            <small>{en && item.action === '删除' ? 'Deleted' : t(item.action)}</small>
            <code>{item.path}</code>
          </div>
        ))}
        <p>
          {t('仅对比授权范围内的小型文本文件，包含执行期间的手动修改。')}
          {receipt.count > 24 ? t('仅列出前 24 项。') : ''}
        </p>
      </details>
    )
  }
  const decision = receipt.decision || 'unknown'
  const canRedo =
    latest && room.mode === 'relay' && m.demo === room.demo && decision === 'changes' && receipt.revision < 3
  return (
    <div className="review-receipt">
      <span data-decision={decision}>{t(decisions[decision])}</span>
      <span>{en ? `Revision ${receipt.revision}` : `第 ${receipt.revision} 版`}</span>
      {receipt.version && <code title={t('所核对文本文件的版本标记')}>{receipt.version.slice(0, 8)}</code>}
      {receipt.limited && <small>{t('部分文件未核实')}</small>}
      {canRedo && (
        <button
          disabled={!!run}
          title={t('按意见交回上一位执行者，完成后再次复审。最多返工两次。')}
          onClick={() => void act(() => api(path + '/messages/' + m.id + '/rework', 'POST'))}
        >
          {t('返工并复审')}
        </button>
      )}
      {eligible && (
        <button
          onClick={() =>
            void act(async () => {
              const result = await api<{ checked: boolean; valid?: boolean }>(path + '/verify', 'POST')
              notify(
                result.valid
                  ? t('已核对，文件版本一致')
                  : result.checked
                    ? t('文件已变化，请重新复审')
                    : t('暂无可核对的版本'),
              )
            })
          }
        >
          {t('核对版本')}
        </button>
      )}
      {latest && decision === 'stale' && (
        <button
          disabled={!!run}
          onClick={() => void act(() => api(path + '/messages/' + m.id + '/retry', 'POST'))}
        >
          {t('重新复审')}
        </button>
      )}
    </div>
  )
}

function MessageRow({ message: m }: { message: Message }) {
  const { t, en } = useLanguage()

  const { members, room, run, act, notify, setDialog, setBoard, settings } = useDesk()
  const [copied, setCopied] = useState(false)
  const [expanded, setExpanded] = useState(false)
  if (!room) return null
  if (m.kind === 'divider')
    return (
      <div className="day-line new-context">
        <span>{t('已开启新上下文')}</span>
      </div>
    )
  const path = `rooms/${room.id}/messages/${m.id}`
  const bot = members.find(b => b.id === m.speaker?.id)
  const time = new Date(m.createdAt)
  const retry = () => void act(() => api(path + '/retry', 'POST'))
  const copy = () =>
    void act(async () => {
      await navigator.clipboard.writeText(m.text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  const pin = () =>
    void act(async () => {
      const text = `**${m.speaker?.name || t('我')}**\n\n${m.text}`
      await api('rooms/' + room.id + '/board', 'PUT', {
        version: room.boardVersion,
        board: [room.board, text].filter(Boolean).join('\n\n'),
      })
      setBoard(true)
      notify(t('已添加到共识白板'))
    })
  return (
    <article
      className={'message-row ' + m.kind + (expanded ? ' controls-open' : '')}
      data-status={m.status}
      onBlur={e => {
        if (!e.currentTarget.contains(e.relatedTarget)) setExpanded(false)
      }}
    >
      <div className="message-avatar">
        {bot ? (
          <button
            title={t('编辑') + ' ' + bot.name}
            aria-label={t('编辑') + ' ' + bot.name}
            onClick={() => setDialog({ kind: 'bot', bot })}
          >
            <Avatar bot={m.speaker!} size={40} />
          </button>
        ) : (
          <Avatar bot={m.speaker || undefined} size={40} />
        )}
      </div>
      <div className="message-main">
        <div className="message-heading">
          <strong className="truncate">{m.speaker?.name || t('我')}</strong>
          {m.speaker && <ModelTag {...m.speaker} />}
          <time dateTime={time.toISOString()} title={time.toLocaleString(document.documentElement.lang)}>
            {time.toLocaleTimeString(document.documentElement.lang, {
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            })}
          </time>
          {m.demo && !room.demo && <span className="msg-flag">{t('演示')}</span>}
          {m.round && m.round > 1 ? (
            <span className="msg-flag">{en ? `Round ${m.round}` : `第 ${m.round} 轮`}</span>
          ) : null}
          {m.relay && (
            <span
              className="msg-flag"
              title={
                en
                  ? `Review #${m.relay.taskId} · Revision ${m.relay.revision}`
                  : `接力 #${m.relay.taskId} · 第 ${m.relay.revision} 版`
              }
            >
              {t(stages[m.relay.stage])}
            </span>
          )}
          {m.status === 'streaming' && (
            <span className="typing">
              <i />
              <i />
              <i />
            </span>
          )}
          {m.status === 'stopped' && <span className="msg-flag">{t('已打断')}</span>}
        </div>
        {m.text && <Markdown text={m.text} members={members} />}
        {m.relay && <Receipt message={m} />}
        {m.status === 'error' && (
          <div className="message-error" role="alert">
            <span>{localIssue(m.error || '', en)}</span>
            <button onClick={() => settings(bot?.connectionId)}>{t('检查设置')}</button>
            <button disabled={!!run} onClick={retry}>
              {t('重试')}
            </button>
          </div>
        )}
      </div>
      {m.status !== 'streaming' && (
        <IconButton
          icon={Ellipsis}
          size={16}
          label={t('消息操作')}
          className="touch-more"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        />
      )}
      {m.status !== 'streaming' && (
        <div className="message-controls" onClick={() => setExpanded(false)}>
          {m.text && (
            <IconButton icon={copied ? Check : Copy} size={15} label={t('复制消息')} onClick={copy} />
          )}
          {m.text && <IconButton icon={ClipboardPlus} size={15} label={t('添加到白板')} onClick={pin} />}
          <IconButton
            icon={RotateCw}
            size={15}
            label={m.speaker ? t('重试回复') : t('重新发送')}
            disabled={!!run}
            onClick={retry}
          />
          <IconButton
            icon={Trash2}
            size={15}
            label={t('删除消息')}
            disabled={!!run}
            onClick={() =>
              setDialog({
                kind: 'confirm',
                title: t('删除这条消息？'),
                description: t('删除后将不再作为后续对话的上下文，累计用量保持不变。'),
                label: t('删除'),
                danger: true,
                action: () => api(path, 'DELETE'),
              })
            }
          />
        </div>
      )}
    </article>
  )
}

export function Conversation() {
  const { t, en } = useLanguage()

  const { room, page, loadMore, act, members, setDialog } = useDesk()
  const scroller = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const initial = useRef(true)
  const starter = useRef(false)
  const newestUser = useRef(0)
  const olderHeight = useRef(0)
  const [away, setAway] = useState(false)
  const [busy, setBusy] = useState(false)
  const { messages, hasMore } = page
  const last = messages.at(-1)
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const question = messages.findLast(m => m.kind === 'user')?.id || 0
    starter.current = !!messages.length && messages.every(m => m.sample)
    if (initial.current && messages.length) {
      initial.current = false
      if (starter.current) {
        el.scrollTop = 0
        follow.current = el.scrollHeight - el.clientHeight < 10
        setAway(!follow.current)
      }
    } else if (question > newestUser.current) follow.current = true
    newestUser.current = question
    if (olderHeight.current) {
      el.scrollTop = el.scrollHeight - olderHeight.current
      olderHeight.current = 0
    } else if (follow.current) el.scrollTop = el.scrollHeight
  }, [messages])
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const observer = new ResizeObserver(() => {
      if (!el.clientHeight) return
      if (starter.current && !el.scrollTop) {
        follow.current = el.scrollHeight <= el.clientHeight + 10
        setAway(!follow.current)
        return
      }
      if (follow.current) el.scrollTop = el.scrollHeight
      else if (el.scrollHeight <= el.clientHeight) {
        follow.current = true
        setAway(false)
      }
    })
    observer.observe(el)
    if (el.firstElementChild) observer.observe(el.firstElementChild)
    return () => observer.disconnect()
  }, [])
  if (!room) return null
  const earlier = () =>
    void act(async () => {
      const el = scroller.current!
      setBusy(true)
      olderHeight.current = el.scrollHeight - el.scrollTop
      try {
        await loadMore()
      } finally {
        setBusy(false)
      }
    })
  return (
    <section className="conversation" aria-label={t('群聊消息')}>
      <div
        className="message-scroll"
        ref={scroller}
        onScroll={e => {
          const el = e.currentTarget
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
          setAway(!follow.current)
        }}
      >
        <div className="reading-width history">
          {hasMore && (
            <button onClick={earlier} disabled={busy} className="older">
              {busy ? <Spinner /> : t('加载更早的消息')}
            </button>
          )}
          {messages.map((m, index) => (
            <Fragment key={m.id}>
              {(index === 0 || day(messages[index - 1]!.createdAt) !== day(m.createdAt)) && (
                <div className="day-line">
                  <span>{day(m.createdAt)}</span>
                </div>
              )}
              <MessageRow message={en && m.sample ? { ...m, text: starterMessage(m.text) } : m} />
            </Fragment>
          ))}
          {!messages.length && (
            <div className="empty-room">
              <img className="empty-mascot" src="/nox.png" alt="" />
              <h2>{roomTitle(room, en)}</h2>
              {members.length > 0 && (
                <div className="empty-members">
                  {members.slice(0, 6).map(bot => (
                    <span key={bot.id} title={bot.name}>
                      <Avatar bot={bot} size={30} />
                    </span>
                  ))}
                </div>
              )}
              {members.length ? (
                <p>
                  {room.mode === 'free'
                    ? t('输入 @ 点名一位 Bot，或用 @所有人 开始讨论。')
                    : t('发送第一条消息，让成员按顺序发言。')}
                </p>
              ) : (
                <button className="btn" onClick={() => setDialog({ kind: 'room', room })}>
                  <UsersRound size={16} />
                  {t('添加群成员')}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      {away && last && (
        <IconButton
          label={t('回到最新消息')}
          className="jump-bottom"
          icon={ArrowDown}
          onClick={() => {
            const el = scroller.current!
            follow.current = true
            el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
          }}
        />
      )}
    </section>
  )
}
