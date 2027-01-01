import { useLanguage, roundLabel, roleTitle, type Term } from './i18n.ts'
import {
  ArrowUp,
  AtSign,
  Check,
  ChevronDown,
  CornerDownLeft,
  FileText,
  GripVertical,
  ListOrdered,
  MessagesSquare,
  MousePointer2,
  Paperclip,
  Square,
  UsersRound,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { limits, modes, relayPlan, stages, type Mode } from '../shared/model.ts'
import { namedBots } from '../shared/mentions.ts'
import { Avatar } from './avatars.tsx'
import { api, useDesk } from './desk.tsx'
import { IconButton, Popup } from './ui.tsx'

const modeInfo: Record<Mode, { icon: LucideIcon; detail: Term }> = {
  free: { icon: MousePointer2, detail: '仅被 @ 的 Bot 回复，可自动接力' },
  round: { icon: MessagesSquare, detail: '全员依次发言，补充或反驳前面的观点' },
  relay: { icon: ListOrdered, detail: '按指定顺序协作，最后汇总到白板' },
}
function ModeControl() {
  const { t, en } = useLanguage()

  const { room, run, patch, act, setDialog, members } = useDesk()
  if (!room) return null
  const Icon = modeInfo[room.mode].icon
  return (
    <div className="mode-wrap">
      <Popup
        label={t('切换协作模式')}
        disabled={!!run}
        buttonClass="mode-button"
        position="above-left"
        className="mode-popup"
        trigger={
          <>
            <Icon size={16} />
            {t(modes[room.mode])}
            <ChevronDown size={14} />
          </>
        }
      >
        {close => (
          <div className="mode-panel">
            {(Object.keys(modes) as Mode[]).map(mode => {
              const ItemIcon = modeInfo[mode].icon
              return (
                <button
                  className={'menu-item mode-option' + (room.mode === mode ? ' chosen' : '')}
                  key={mode}
                  onClick={() => {
                    close()
                    void act(() => patch({ mode }))
                  }}
                >
                  <ItemIcon />
                  <span>
                    <b>{t(modes[mode])}</b>
                    <small>{t(modeInfo[mode].detail)}</small>
                  </span>
                  {room.mode === mode && <Check className="ml-auto" />}
                </button>
              )
            })}
            {room.mode === 'free' && (
              <>
                <div className="rule" />
                <label className="mode-setting">
                  {t('自动接力上限')}
                  <select
                    aria-label={t('最大自动接力轮数')}
                    value={room.maxHops}
                    onChange={e => {
                      const maxHops = Number(e.target.value)
                      void act(() => patch({ maxHops }))
                    }}
                  >
                    {Array.from({ length: 10 }, (_, i) => (
                      <option key={i} value={i}>
                        {i ? roundLabel(i, en) : t('不接力')}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
          </div>
        )}
      </Popup>
      {room.mode === 'round' && (
        <Popup
          label={t('讨论轮数')}
          disabled={!!run}
          position="above-left"
          buttonClass="mode-sub"
          trigger={
            <>
              {roundLabel(room.rounds, en)}
              <ChevronDown size={13} />
            </>
          }
        >
          {close => (
            <div className="rounds-menu">
              {[1, 2, 3].map(n => (
                <button
                  key={n}
                  className="menu-item"
                  onClick={() => {
                    close()
                    void act(() => patch({ rounds: n }))
                  }}
                >
                  {roundLabel(n, en)}
                  {room.rounds === n && <Check className="ml-auto" />}
                </button>
              ))}
            </div>
          )}
        </Popup>
      )}
      {room.mode === 'relay' && (
        <button
          className="mode-sub"
          disabled={!!run}
          aria-label={t('顺序')}
          title={
            relayPlan(members, room.reviewBack)
              .map(s => s.bot.name + ' ' + t(stages[s.stage]))
              .join(' → ') || t('设置发言顺序')
          }
          onClick={() => setDialog({ kind: 'room', room, order: true })}
        >
          <GripVertical size={15} />
          {t('顺序')}
          {members.length === 2 && room.reviewBack && (
            <span className="relay-tooltip">{t('· 首位复审')}</span>
          )}
        </button>
      )}
    </div>
  )
}

type Attachment = { name: string; text: string }
type Query = { start: number; end: number; match: string }
function mentionQuery(value: string, pos: number): Query | null {
  const m = value.slice(0, pos).match(/(?<![a-z0-9_@])[@＠]([\p{L}\p{N}_-]*)$/iu)
  return m ? { start: m.index!, end: pos, match: m[1]!.toLowerCase() } : null
}
export function Composer() {
  const { t, en } = useLanguage()

  const { room, members, run, act, notify, connected, setDialog } = useDesk()
  const draftKey = 'ls:draft:' + room?.id
  const [text, setText] = useState(() => sessionStorage.getItem(draftKey) || '')
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [query, setQuery] = useState<Query | null>(null)
  const [cursor, setCursor] = useState(0)
  const [sending, setSending] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLDivElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const composing = useRef(false)
  const nextPosition = useRef<number | null>(null)
  const choices = [
    {
      name: t('所有人'),
      role: members.length + ' ' + (en && members.length === 1 ? 'member' : t('位成员')),
      bot: undefined,
    },
    ...members.map(bot => ({ name: bot.name, role: roleTitle(bot.role, en), bot })),
  ].filter(
    o => query && (o.name.toLowerCase().includes(query.match) || o.role.toLowerCase().includes(query.match)),
  )

  useLayoutEffect(() => {
    const ta = input.current
    if (!ta) return
    ta.style.height = 'auto'
    ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'
    if (nextPosition.current !== null) {
      ta.setSelectionRange(nextPosition.current, nextPosition.current)
      nextPosition.current = null
    }
    if (text) sessionStorage.setItem(draftKey, text)
    else sessionStorage.removeItem(draftKey)
  }, [text, draftKey])
  useEffect(() => {
    picker.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [cursor])
  if (!room) return null
  function select(name: string) {
    if (!query) return
    const start = text.slice(0, query.start) + '@' + name + ' '
    nextPosition.current = start.length
    setText(start + text.slice(query.end).trimStart())
    setQuery(null)
    input.current?.focus()
  }
  const mention = () => {
    const ta = input.current!
    const prefix = text.slice(0, ta.selectionStart)
    const insert = prefix + (/[a-zA-Z0-9_]$/.test(prefix) ? ' @' : '@')
    const next = insert + text.slice(ta.selectionEnd)
    nextPosition.current = insert.length
    setText(next)
    setCursor(0)
    setQuery(mentionQuery(next, insert.length))
    ta.focus()
  }
  const addFiles = async (list: File[]) => {
    const added: Attachment[] = []
    for (const f of list) {
      if (f.size > limits.message || f.name.startsWith('.env')) {
        notify(t('请选择 32 KB 以内的普通文本文件'))
        return
      }
      const content = await f.text()
      if (content.includes('\0') || content.includes('\uFFFD')) {
        notify(t('只支持 UTF-8 文本或代码文件'))
        return
      }
      added.push({ name: f.name, text: content })
    }
    setAttachments(prev => [...prev, ...added])
    input.current?.focus()
  }
  const send = async () => {
    if (sending || run || !room || !connected) return
    const value = [
      text.trim(),
      ...attachments.map(
        a => t('文件') + ' ' + a.name + '\n```\n' + a.text.replaceAll('```', '``\u200b`') + '\n```',
      ),
    ]
      .filter(Boolean)
      .join('\n\n')
    if (!value) {
      input.current?.focus()
      return
    }
    if (value.length > limits.message) {
      notify(t('消息和附件合计不能超过 32,000 个字符'))
      return
    }
    if (!members.length) {
      setDialog({ kind: 'room', room })
      return
    }
    setSending(true)
    setQuery(null)
    try {
      await api('rooms/' + room.id + '/send', 'POST', { text: value })
      if (room.mode === 'free' && !namedBots(value, members).length)
        notify(t('已记录。自由点名模式下，输入 @ 选择要回复的成员。'))
      setText('')
      setAttachments([])
      input.current?.focus()
    } finally {
      setSending(false)
    }
  }
  function keyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (composing.current || e.nativeEvent.isComposing || e.keyCode === 229) return
    if (query && choices.length) {
      if (e.key === 'Escape') {
        e.preventDefault()
        setQuery(null)
        return
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        setCursor((cursor + (e.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length)
        return
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey)) {
        e.preventDefault()
        select(choices[cursor]!.name)
        return
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void act(send)
    }
  }
  const busyBot = members.find(b => b.id === run?.botId)
  return (
    <div className="composer-area">
      <div className="reading-width">
        {run && (
          <div className="run-strip" role="status">
            <span className="activity-pip" />
            {busyBot?.name}
            {' ' + t('正在回复')}
            <span>
              · {t(run.stage ? stages[run.stage] : modes[run.mode])} {run.position}/{run.total}
            </span>
            <button onClick={() => void act(() => api('rooms/' + room.id + '/stop', 'POST'))}>
              {t('全部打断')}
            </button>
          </div>
        )}
        <div className="composer">
          {query && choices.length > 0 && (
            <div
              className="mentions-popup popover"
              ref={picker}
              role="listbox"
              aria-label={t('选择点名对象')}
            >
              {choices.map((o, i) => (
                <button
                  role="option"
                  aria-selected={cursor === i}
                  key={o.name}
                  onMouseMove={() => setCursor(i)}
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => select(o.name)}
                >
                  {o.bot ? (
                    <Avatar bot={o.bot} size={26} />
                  ) : (
                    <span className="everyone-icon">
                      <UsersRound size={16} />
                    </span>
                  )}
                  <b>{o.name}</b>
                  <small>{o.role}</small>
                  {cursor === i && <CornerDownLeft size={13} className="ml-auto" />}
                </button>
              ))}
            </div>
          )}
          {attachments.length > 0 && (
            <div className="attachments">
              {attachments.map((a, i) => (
                <span key={i} title={t('文件内容将随消息发送给被触发的 Bot')}>
                  <FileText size={14} />
                  <span className="truncate">{a.name}</span>
                  <IconButton
                    icon={X}
                    size={14}
                    label={t('移除附件')}
                    onClick={() => setAttachments(prev => prev.filter((_, n) => n !== i))}
                  />
                </span>
              ))}
            </div>
          )}
          <textarea
            ref={input}
            aria-label={t('输入群聊消息')}
            rows={1}
            value={text}
            maxLength={limits.message}
            readOnly={sending}
            placeholder={
              room.mode === 'free'
                ? t('输入消息，使用 @ 提及 Bot…')
                : room.mode === 'round'
                  ? t('抛出一个问题，让所有成员依次讨论…')
                  : t('描述任务，让成员按顺序接力审核…')
            }
            onCompositionStart={() => {
              composing.current = true
            }}
            onCompositionEnd={() => {
              composing.current = false
            }}
            onKeyDown={keyDown}
            onBlur={() => setQuery(null)}
            onClick={() => setQuery(null)}
            onChange={e => {
              setText(e.target.value)
              setCursor(0)
              setQuery(mentionQuery(e.target.value, e.target.selectionStart))
            }}
          />
          <div className="composer-tools">
            <ModeControl />
            <span className="bar-separator" />
            <IconButton
              label={t('提及群成员')}
              onMouseDown={e => e.preventDefault()}
              icon={AtSign}
              size={19}
              onClick={mention}
            />
            <input
              type="file"
              hidden
              ref={file}
              multiple
              onChange={e => {
                const list = Array.from(e.target.files || [])
                e.target.value = ''
                void act(() => addFiles(list))
              }}
            />
            <IconButton
              label={t('附加文本或代码文件')}
              icon={Paperclip}
              size={18}
              onClick={() => file.current?.click()}
            />
            <div className="ml-auto flex items-center gap-3">
              {!run && (
                <span className="send-hint" title={t('Enter 发送，Shift + Enter 换行')}>
                  {t('Enter 发送')}
                </span>
              )}
              {run ? (
                <button
                  className="send-button stop"
                  title={t('打断')}
                  aria-label={t('停止生成')}
                  onClick={() => void act(() => api('rooms/' + room.id + '/stop', 'POST'))}
                >
                  <Square size={15} fill="currentColor" />
                </button>
              ) : (
                <button
                  className="send-button"
                  disabled={!connected || sending}
                  aria-label={t('发送消息')}
                  title={t('发送消息')}
                  onClick={() => void act(send)}
                >
                  <ArrowUp size={22} strokeWidth={2.45} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
