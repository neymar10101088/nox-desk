import { starterBoard, sourceBoard } from '../shared/examples.ts'
import { desktop, onFolder } from './native.ts'
import { useLanguage, roomTitle } from './i18n.ts'
import { Download, FilePenLine, FolderClosed, FolderOpen, PencilLine, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { limits } from '../shared/model.ts'
import { api, errorText, useDesk } from './desk.tsx'
import { Markdown } from './Markdown.tsx'
import { CheckBox, IconButton, InlineError, Modal, Spinner, Switch, useSubmit } from './ui.tsx'

type Draft = { base: string; version: number; text: string }
export function Board() {
  const { t, en } = useLanguage()

  const { room, setBoard, setDialog, notify, act } = useDesk()
  const key = 'ls:board:' + room?.id
  const [draft, setDraft] = useState<Draft | null>(() => JSON.parse(sessionStorage.getItem(key) || 'null'))
  const { saving, error, setError, run } = useSubmit()
  const toggleTask = useCallback(
    (next: string) => {
      if (room)
        void act(() =>
          api('rooms/' + room.id + '/board', 'PUT', {
            version: room.boardVersion,
            board: room.id === 'brainstorm' ? sourceBoard(next, room.board, en) : next,
          }),
        )
    },
    [room, act, en],
  )
  useEffect(() => {
    if (draft) sessionStorage.setItem(key, JSON.stringify(draft))
    else sessionStorage.removeItem(key)
  }, [draft, key])
  if (!room) return null
  const displayBoard = room.id === 'brainstorm' ? starterBoard(room.board, en) : room.board
  const ws = room.workspace
  const changed = draft && room.boardVersion !== draft.version
  const edit = () => setDraft({ version: room.boardVersion, base: displayBoard, text: displayBoard })
  const save = () =>
    run(async () => {
      if (!draft) return
      await api('rooms/' + room.id + '/board', 'PUT', {
        version: draft.version,
        board: room.id === 'brainstorm' ? sourceBoard(draft.text, room.board, en) : draft.text,
      })
      setDraft(null)
      notify(t('白板已保存'))
    })
  const merge = () => {
    if (!draft) return
    const extra = displayBoard.startsWith(draft.base)
      ? displayBoard.slice(draft.base.length)
      : '\n\n---\n\n' + displayBoard
    setDraft({ base: displayBoard, version: room.boardVersion, text: draft.text + extra })
    setError('')
  }
  const download = () => {
    const file = new Blob([draft?.text ?? displayBoard], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = url
    link.download = roomTitle(room, en).replace(/[\\/:*?"<>|]/g, '_') + t('-共识白板.md')
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <>
      <button className="board-scrim" aria-label={t('收起白板')} onClick={() => setBoard(false)} />
      <aside className="board" aria-label={t('群共享白板')}>
        <div className="board-head">
          <FilePenLine size={18} />
          <h2>{t('共识白板')}</h2>
          <div className="ml-auto flex gap-0.5">
            {!draft && <IconButton icon={PencilLine} label={t('编辑白板')} size={17} onClick={edit} />}
            <IconButton icon={Download} label={t('导出 Markdown')} size={17} onClick={download} />
            <IconButton icon={X} label={t('关闭白板')} onClick={() => setBoard(false)} />
          </div>
        </div>
        {draft ? (
          <div className="board-edit">
            {changed && (
              <div className="board-conflict">
                {t('编辑期间有新内容。')}
                <button onClick={merge}>{t('合并后检查')}</button>
              </div>
            )}
            <textarea
              value={draft.text}
              aria-label={t('白板 Markdown 内容')}
              autoFocus
              maxLength={limits.board}
              onChange={e => setDraft({ ...draft, text: e.target.value })}
              onKeyDown={e => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !changed) void save()
              }}
            />
            <InlineError text={error} />
            <div className="flex items-center justify-end gap-2">
              <small className="mr-auto text-muted">Markdown</small>
              <button
                className="btn small"
                onClick={() => {
                  setError('')
                  setDraft(null)
                }}
              >
                {t('取消')}
              </button>
              <button className="btn small primary" disabled={!!changed || saving} onClick={save}>
                {t('保存')}
              </button>
            </div>
          </div>
        ) : (
          <div className="board-scroll">
            {room.board ? (
              <Markdown text={displayBoard} onTask={toggleTask} />
            ) : (
              <div className="board-empty">
                <h3>{t('把共识留在这里')}</h3>
                <p>{t('可以摘录群消息、让 Bot 记录结论，或在接力审核结束后查看自动汇总。')}</p>
                <button className="btn small" onClick={edit}>
                  <PencilLine size={15} />
                  {t('开始编辑')}
                </button>
              </div>
            )}
          </div>
        )}
        <button className="workspace-button" onClick={() => setDialog({ kind: 'directory' })}>
          {ws.enabled ? <FolderOpen size={19} /> : <FolderClosed size={19} />}
          <span className="min-w-0 text-left">
            <b>{t('共享工作目录')}</b>
            <small className="block truncate">{ws.enabled ? ws.path : t('未授权 · 仅本群可用')}</small>
          </span>
          <span className="workspace-edit">{ws.enabled ? t('管理') : t('绑定')}</span>
        </button>
      </aside>
    </>
  )
}

export function DirectoryModal() {
  const { t } = useLanguage()

  const { room, setDialog, patch, notify, run: active } = useDesk()
  const ws = room!.workspace
  const [path, setPath] = useState(ws.path)
  const [enabled, setEnabled] = useState(ws.enabled)
  const [selected, setSelected] = useState(ws.files)
  const [query, setQuery] = useState('')
  const [listing, setListing] = useState<{ files: string[]; truncated: boolean }>()
  const { error, setError, saving, run } = useSubmit()
  const base = 'rooms/' + room!.id
  const current = enabled && ws.enabled && path === ws.path
  const changePath = useCallback(
    (folder: string) => {
      if (folder === path) return
      setPath(folder)
      setSelected([])
      setListing(undefined)
      setEnabled(false)
      setError('')
    },
    [path, setError],
  )
  useEffect(() => onFolder(changePath), [changePath])
  useEffect(() => {
    if (!current) return
    let stale = false
    void api<{ files: string[]; truncated: boolean }>(base + '/files')
      .then(data => {
        if (!stale) setListing(data)
      })
      .catch(e => {
        if (!stale) setError(errorText(e))
      })
    return () => {
      stale = true
    }
  }, [base, current, setError])
  const close = () => setDialog(null)
  const save = () =>
    run(async () => {
      if (room?.demo) {
        await patch({ demo: false })
        return
      }
      await api(base + '/workspace', 'PUT', { path, enabled, files: current ? selected : [] })
      if (enabled && !current) {
        setSelected([])
        setListing(undefined)
        notify(t('已授权，可选择要共享给 API 的文件'))
      } else {
        close()
        notify(enabled ? t('共享目录已更新') : t('目录读写已关闭'))
      }
    })
  const toggle = (name: string) => {
    if (selected.includes(name)) setSelected(selected.filter(s => s !== name))
    else if (selected.length < limits.files) setSelected([...selected, name])
    else {
      setError(t('最多共享 8 个文件。'))
      return
    }
    setError('')
  }
  const visible = [...new Set([...selected, ...(listing?.files || [])])].filter(f =>
    f.toLowerCase().includes(query.toLowerCase()),
  )
  return (
    <Modal
      title={t('共享工作目录')}
      className="directory-modal"
      footer={
        <>
          <button className="btn" onClick={close}>
            {t('取消')}
          </button>
          <button className="btn primary" disabled={saving || !!active} onClick={save}>
            {saving ? (
              <Spinner />
            ) : room?.demo ? (
              t('切换到真实模型')
            ) : current ? (
              t('保存共享设置')
            ) : enabled ? (
              t('授权并选择文件')
            ) : ws.enabled ? (
              t('关闭读写')
            ) : (
              t('保存路径')
            )}
          </button>
        </>
      }
    >
      {room?.demo ? (
        <p className="help-text">
          {t('演示模式不会访问本机目录。切换到真实模型后，你可以单独授权这个房间使用一个项目文件夹。')}
        </p>
      ) : (
        <div className="form-stack">
          <div className="field">
            <label htmlFor="project-path">{t('项目文件夹')}</label>
            <div className="folder-entry">
              <input
                id="project-path"
                type="text"
                placeholder={t('输入本机绝对路径，如 D:\\Projects\\app')}
                value={path}
                onChange={e => changePath(e.target.value)}
              />
              {desktop && (
                <IconButton
                  icon={FolderOpen}
                  label={t('选择文件夹')}
                  onClick={() => desktop?.postMessage('choose-folder')}
                />
              )}
            </div>
          </div>
          <div className="switch-line">
            <div>
              <b>{t('允许本群读写工作目录')}</b>
              <p className="helper">{t('关闭时不读取文件，也不会向 CLI 传入此路径。')}</p>
            </div>
            <Switch label={t('允许本群读写工作目录')} checked={enabled} onChange={setEnabled} />
          </div>
          {enabled && (
            <div className="info-note">
              {t(
                '授权后，CLI Bot 可以在该目录中工作和修改文件，具体权限由本机 CLI 决定。API Bot 只会收到下方勾选的文件内容。请使用可信的项目与模型，避免包含密钥。',
              )}
            </div>
          )}
          {current && (
            <div className="file-share">
              <div className="flex justify-between items-center">
                <b>{t('共享给 API Bot 的文件')}</b>
                <span className="helper">
                  {selected.length} / {limits.files}
                </span>
              </div>
              <input
                type="search"
                placeholder={t('筛选文件名')}
                value={query}
                onChange={e => setQuery(e.target.value)}
              />
              <div className="file-list">
                {visible.map(name => (
                  <button
                    key={name}
                    className="file-choice"
                    aria-pressed={selected.includes(name)}
                    onClick={() => toggle(name)}
                  >
                    <CheckBox checked={selected.includes(name)} />
                    <span className="truncate">{name}</span>
                  </button>
                ))}
                {listing && !visible.length && <span className="helper">{t('没有匹配的文本文件')}</span>}
                {!listing && !error && <Spinner />}
              </div>
              <small className="helper">
                {t('单个 ≤ 48 KB，合计 ≤ 96 KB。')}
                {listing?.truncated ? t('目录较大，仅显示部分文件。') : t('已过滤隐藏文件和部分敏感文件名。')}
              </small>
            </div>
          )}
        </div>
      )}
      {active && <p className="helper">{t('等本轮发言结束或先打断后再修改授权。')}</p>}
      <InlineError text={error} />
    </Modal>
  )
}
