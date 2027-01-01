import { useLanguage, roomTitle, roleTitle, promptTitle } from './i18n.ts'
import { ArrowDown, ArrowUp, Check, ChevronDown, GripVertical, Palette, Plus, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import {
  cliNames,
  faces,
  isCli,
  palette,
  presets,
  relayPlan,
  speakerFor,
  stages,
  type Bot,
  type Room,
} from '../shared/model.ts'
import { Avatar, ModelTag } from './avatars.tsx'
import { api, useDesk } from './desk.tsx'
import { CheckBox, IconButton, InlineError, Modal, Spinner, Switch, useSubmit } from './ui.tsx'

export function RoomEditor({ existing, order }: { existing?: Room; order?: boolean }) {
  const { t, en } = useLanguage()

  const { data, setDialog, refresh, select, notify } = useDesk()
  const initialName = existing ? roomTitle(existing, en) : ''
  const [name, setName] = useState(initialName)
  const [members, setMembers] = useState(existing?.members || data.bots.slice(0, 12).map(b => b.id))
  const [demo, setDemo] = useState(existing?.demo ?? false)
  const [reviewBack, setReviewBack] = useState(existing?.reviewBack ?? true)
  const [dragged, setDragged] = useState('')
  const [target, setTarget] = useState('')
  const { saving, error, run } = useSubmit()
  const busy = data.runs.some(r => r.roomId === existing?.id)
  const sorted = [
    ...members.map(id => data.bots.find(b => b.id === id)!).filter(Boolean),
    ...data.bots.filter(b => !members.includes(b.id)),
  ]
  const unready = data.bots.filter(
    b =>
      members.includes(b.id) &&
      (isCli(b.connectionId)
        ? !data.cliEnabled
        : !data.connections.find(c => c.id === b.connectionId)?.configured),
  )
  function move(from: number, to: number) {
    if (from < 0 || from >= members.length || to < 0 || to >= members.length || to === from) return
    const next = members.slice()
    const [bot] = next.splice(from, 1)
    next.splice(to, 0, bot!)
    setMembers(next)
  }
  const close = () => setDialog(null)
  const save = () =>
    run(async () => {
      const room = await api<Room>(existing ? 'rooms/' + existing.id : 'rooms', existing ? 'PATCH' : 'POST', {
        name: existing && name === initialName ? existing.name : name,
        members,
        demo,
        reviewBack,
      })
      await refresh()
      select(room.id)
      close()
      notify(existing ? t('群聊设置已保存') : t('已创建「') + room.name + (en ? '”' : '」'))
    })
  return (
    <Modal
      title={existing ? (order ? t('接力顺序') : t('群聊设置')) : t('新建群聊')}
      footer={
        <>
          <button className="btn" onClick={close}>
            {t('取消')}
          </button>
          <button
            className="btn primary"
            disabled={saving || !name.trim() || busy}
            type="submit"
            form="room-form"
          >
            {saving ? <Spinner /> : existing ? t('保存') : t('创建群聊')}
          </button>
        </>
      }
    >
      <form
        className="form-stack"
        id="room-form"
        onSubmit={e => {
          e.preventDefault()
          void save()
        }}
      >
        <label className="field">
          {t('房间名称')}
          <input
            data-autofocus={!existing ? true : undefined}
            maxLength={36}
            placeholder={t('例如：产品脑暴群')}
            value={name}
            onChange={e => setName(e.target.value)}
          />
        </label>
        <div>
          <div className="flex items-center justify-between gap-2 mb-2">
            <b className="field-title">
              {t('群聊成员 ·') + ' '}
              {members.length}
            </b>
            <span className="helper">{t('拖拽调整发言顺序')}</span>
          </div>
          <div className="member-picker">
            {sorted.map((b, i) => {
              const checked = members.includes(b.id)
              return (
                <div
                  key={b.id}
                  data-id={b.id}
                  draggable={checked}
                  className={
                    'person-row' +
                    (checked ? ' picked' : '') +
                    (target === b.id ? ' drag-target' : '') +
                    (dragged === b.id ? ' dragging' : '')
                  }
                  onDragStart={e => {
                    e.dataTransfer.effectAllowed = 'move'
                    e.dataTransfer.setData('text/plain', b.id)
                    setDragged(b.id)
                  }}
                  onDragEnd={() => {
                    setDragged('')
                    setTarget('')
                  }}
                  onDragOver={e => {
                    if (checked && dragged) {
                      e.preventDefault()
                      setTarget(b.id)
                    }
                  }}
                  onDrop={e => {
                    e.preventDefault()
                    if (dragged) move(members.indexOf(dragged), i)
                    setTarget('')
                    setDragged('')
                  }}
                >
                  <GripVertical className="drag-grip" size={16} />
                  <button
                    type="button"
                    className="person-check"
                    role="checkbox"
                    aria-checked={checked}
                    aria-label={b.name}
                    onClick={() =>
                      setMembers(checked ? members.filter(id => id !== b.id) : [...members, b.id])
                    }
                  >
                    <CheckBox checked={checked} />
                    <Avatar bot={b} size={29} />
                    <b className="truncate">{b.name}</b>
                    <span className="helper truncate">{roleTitle(b.role, en)}</span>
                  </button>
                  <ModelTag {...speakerFor(b, data.connections)} />
                  <div className="order-arrows">
                    {checked && (
                      <>
                        <IconButton
                          label={t('上移') + ' ' + b.name}
                          disabled={i === 0}
                          size={14}
                          icon={ArrowUp}
                          onClick={() => move(i, i - 1)}
                        />
                        <IconButton
                          label={t('下移') + ' ' + b.name}
                          disabled={i === members.length - 1}
                          size={14}
                          icon={ArrowDown}
                          onClick={() => move(i, i + 1)}
                        />
                      </>
                    )}
                  </div>
                </div>
              )
            })}
            {!sorted.length && <p className="helper p-3">{t('先创建空房间，然后从左栏添加 Bot。')}</p>}
          </div>
        </div>
        {(order || existing?.mode === 'relay') && members.length > 0 && (
          <div className="relay-preview">
            {members.length === 2 && (
              <div className="switch-line">
                <b>{t('由首位成员规划并复审')}</b>
                <Switch label={t('由首位成员规划并复审')} checked={reviewBack} onChange={setReviewBack} />
              </div>
            )}
            <p>
              {relayPlan(sorted.slice(0, members.length), reviewBack)
                .map(s => s.bot.name + ' ' + t(stages[s.stage]))
                .join(' → ')}
            </p>
            <p className="helper">
              {members.length === 1
                ? t('仅一位成员时执行自检，不构成独立复审。')
                : t('规划和复审阶段只读，执行阶段可使用已授权的目录。')}
            </p>
          </div>
        )}
        <div className="switch-line">
          <div>
            <b>{t('本地演示')}</b>
            <p className="helper">
              {demo ? t('使用示例回复，不访问网络或工作目录。') : t('通过各 Bot 配置的 API 或 CLI 发言。')}
            </p>
          </div>
          <Switch label={t('本地演示')} checked={demo} onChange={setDemo} />
        </div>
        {!demo && !!unready.length && (
          <p className="info-note">
            {unready.map(b => b.name).join(en ? ', ' : '、')}
            {' ' + t('尚未配置连接。可以先建群，再从左下角设置模型。')}
          </p>
        )}
        {busy && <p className="helper">{t('群内正在发言，请等待结束或打断后保存。')}</p>}
        <InlineError text={error} />
      </form>
    </Modal>
  )
}

function nextName(base: string, bots: Bot[]) {
  let name = base
  let i = 2
  while (bots.some(b => b.name.toLowerCase() === name.toLowerCase())) name = base + i++
  return name
}
export function BotEditor({ existing }: { existing?: Bot }) {
  const { t, en } = useLanguage()

  const { room, data, setDialog, refresh, notify, run: active } = useDesk()
  const [bot, setBot] = useState<Bot>(
    existing || {
      id: '',
      name: '',
      role: '',
      face: 'alien',
      color: palette[4]!,
      connectionId: data.connections.find(c => c.configured)?.id || 'openai',
      prompt: '',
      model: '',
    },
  )
  const [join, setJoin] = useState(!existing && !!room && !active)
  const [presetOpen, setPresetOpen] = useState(!existing)
  const [enable, setEnable] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const colorInput = useRef<HTMLInputElement>(null)
  const { saving, error, run } = useSubmit()
  const conn = data.connections.find(c => c.id === bot.connectionId)
  const cliOff = isCli(bot.connectionId) && !data.cliEnabled
  const busy =
    existing &&
    data.rooms.some(r => r.members.includes(existing.id) && data.runs.some(a => a.roomId === r.id))
  function update(changes: Partial<Bot>) {
    setBot(prev => ({ ...prev, ...changes }))
  }
  const close = () => setDialog(null)
  const submit = () =>
    run(async () => {
      if (cliOff && enable) await api('cli', 'PUT', { enabled: true })
      await api(existing ? 'bots/' + existing.id : 'bots', existing ? 'PUT' : 'POST', {
        ...bot,
        join: join ? room?.id : undefined,
      })
      await refresh()
      close()
      notify(
        existing
          ? t('Bot 已更新')
          : bot.name + ' ' + t('已创建') + (join ? (en ? ' ' : '') + t('并加入本群') : ''),
      )
    })
  if (deleting)
    return (
      <Modal
        title={t('删除') + ' ' + bot.name + (en ? '?' : '？')}
        className="small-modal"
        footer={
          <>
            <button className="btn" onClick={() => setDeleting(false)}>
              {t('取消')}
            </button>
            <button
              className="btn danger"
              disabled={saving}
              onClick={() =>
                run(async () => {
                  await api('bots/' + bot.id, 'DELETE')
                  await refresh()
                  close()
                  notify(t('已删除 Bot'))
                })
              }
            >
              {t('删除 Bot')}
            </button>
          </>
        }
      >
        <p className="help-text">{t('此 Bot 会从所有房间移除。已发送的消息、头像与模型信息会保留。')}</p>
        <InlineError text={error} />
      </Modal>
    )
  return (
    <Modal
      title={existing ? t('编辑 Bot') : t('新建 Bot')}
      className="bot-modal"
      footer={
        <>
          {existing && (
            <IconButton
              className="mr-auto text-danger"
              disabled={!!busy}
              icon={Trash2}
              label={t('删除 Bot')}
              onClick={() => setDeleting(true)}
            />
          )}
          <button className="btn" onClick={close}>
            {t('取消')}
          </button>
          <button className="btn primary" disabled={saving || !!busy} type="submit" form="bot-form">
            {saving ? <Spinner /> : existing ? t('保存修改') : t('创建 Bot')}
          </button>
        </>
      }
    >
      <form
        id="bot-form"
        className="form-stack"
        onSubmit={e => {
          e.preventDefault()
          void submit()
        }}
      >
        <div className="preset-box">
          <button
            type="button"
            className="field-title flex items-center gap-1.5"
            aria-expanded={presetOpen}
            onClick={() => setPresetOpen(!presetOpen)}
          >
            {t('角色预设')}
            <ChevronDown size={14} />
          </button>
          {presetOpen && (
            <div className="preset-options">
              {presets.map(p => (
                <button
                  type="button"
                  key={roleTitle(p.role, en)}
                  className={bot.role === p.role ? 'selected' : ''}
                  onClick={() =>
                    update({
                      ...p,
                      name:
                        bot.name && !/^(Milo|Byte|Atlas|Echo)\d*$/i.test(bot.name)
                          ? bot.name
                          : nextName(
                              p.name,
                              data.bots.filter(b => b.id !== bot.id),
                            ),
                      model: '',
                    })
                  }
                >
                  <Avatar bot={p} size={23} />
                  {roleTitle(p.role, en)}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="avatar-config">
          <Avatar bot={bot} size={64} />
          <div>
            <div className="face-picker">
              {faces.map((face, i) => (
                <button
                  key={face}
                  type="button"
                  onClick={() => update({ face })}
                  aria-pressed={face === bot.face}
                  aria-label={t('头像样式') + ' ' + (i + 1)}
                >
                  <Avatar bot={{ face, color: bot.color }} size={24} />
                </button>
              ))}
            </div>
            <div className="colors">
              {palette.map(color => (
                <button
                  className="swatch"
                  type="button"
                  key={color}
                  style={{ background: color }}
                  aria-label={t('头像颜色') + ' ' + color}
                  aria-pressed={color === bot.color}
                  onClick={() => update({ color })}
                >
                  {color === bot.color && <Check size={13} strokeWidth={3} />}
                </button>
              ))}
              <button
                type="button"
                aria-label={t('自定义头像颜色')}
                title={t('自定义头像颜色')}
                onClick={() => colorInput.current?.click()}
              >
                <Palette size={17} />
              </button>
              <input
                type="color"
                ref={colorInput}
                value={bot.color}
                onChange={e => update({ color: e.target.value })}
                className="sr-only"
                tabIndex={-1}
              />
            </div>
          </div>
        </div>
        <div className="field-grid">
          <label className="field">
            {t('名字')}
            <input
              data-autofocus={!existing ? true : undefined}
              maxLength={24}
              value={bot.name}
              placeholder={t('用于 @ 点名')}
              onChange={e => update({ name: e.target.value })}
            />
          </label>
          <label className="field">
            {t('角色人设')}
            <input
              maxLength={40}
              value={roleTitle(bot.role, en)}
              placeholder={t('例如：交互设计师')}
              onChange={e => update({ role: e.target.value })}
            />
          </label>
        </div>
        <div>
          <div className="field-grid">
            <label className="field">
              {t('模型连接')}
              <select
                value={bot.connectionId}
                onChange={e => update({ connectionId: e.target.value, model: '' })}
              >
                <optgroup label="API">
                  {data.connections.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={t('本地 CLI')}>
                  {Object.entries(cliNames).map(([id, name]) => (
                    <option key={id} value={id}>
                      {name} · CLI
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>
            <label className="field">
              {t('指定模型（可选）')}
              <input
                maxLength={160}
                placeholder={conn?.model || t('跟随 CLI 默认模型')}
                value={bot.model}
                onChange={e => update({ model: e.target.value })}
              />
            </label>
          </div>
          {conn && !conn.configured && (
            <p className="helper mt-2">
              {t('还未连接') + ' '}
              {conn.name}
              {t('，保存后可在左下角「设置」中填写密钥。')}
            </p>
          )}
          {cliOff && (
            <label className="simple-check mt-2">
              <input type="checkbox" checked={enable} onChange={e => setEnable(e.target.checked)} />
              {t('同时开启本机 CLI 桥接（全局）')}
            </label>
          )}
        </div>
        <label className="field">
          {t('系统提示词 · System Prompt')}
          <textarea
            value={promptTitle(bot.prompt, en)}
            rows={4}
            maxLength={12000}
            placeholder={t('描述这个 Bot 的职责、工作方式和回答风格…')}
            onChange={e => update({ prompt: e.target.value })}
          />
        </label>
        {room && !room.members.includes(bot.id) && (
          <label className="simple-check">
            <input
              type="checkbox"
              checked={join}
              disabled={!!active}
              onChange={e => setJoin(e.target.checked)}
            />
            <Plus size={14} />
            {t('加入「')}
            {roomTitle(room, en)}
            {en ? '”' : '」'}
          </label>
        )}
        {busy && <p className="helper">{t('关联房间正在发言，结束后可编辑。')}</p>}
        <InlineError text={error} />
      </form>
    </Modal>
  )
}
