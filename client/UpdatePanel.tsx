import { CheckCircle2, ChevronDown, Download, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useDesk } from './desk.tsx'
import { useLanguage, type Term } from './i18n.ts'
import { desktop, onDesktop, type UpdateState } from './native.ts'
import { Spinner } from './ui.tsx'

const errors: Record<string, Term> = {
  url: '请填写不含账号、查询参数或片段的 HTTPS 地址。',
  save: '无法保存更新来源，请检查本地数据目录。',
  missing: '请先设置 HTTPS 发布地址。',
  verify: '更新未通过校验，已停止安装。请重新检查。',
  read: '无法获取更新，请检查更新来源或网络连接。',
  timeout: '连接超时，请重试。',
  busy: '还有任务或保存操作正在进行，请稍后再更新。',
  shared: '请先关闭单独启动的本地服务，再重开工作台。',
  portable: '请从已安装的桌面快捷方式打开工作台后再更新。',
  locked: '安装程序未能接手。请关闭其他工作台窗口后重试。',
}

function hasDraft(rooms: { id: string }[]) {
  if (document.querySelector('.attachments')) return true
  return Object.keys(sessionStorage).some(key => {
    if (!rooms.some(room => key === 'ls:draft:' + room.id || key === 'ls:board:' + room.id)) return false
    if (key.startsWith('ls:draft:')) return !!sessionStorage.getItem(key)?.trim()
    if (!key.startsWith('ls:board:')) return false
    try {
      const draft = JSON.parse(sessionStorage.getItem(key) || 'null')
      return draft && draft.text !== draft.base
    } catch {
      return false
    }
  })
}

export function UpdatePanel({ unsaved }: { unsaved: boolean }) {
  const { t, en, locale } = useLanguage()
  const { data } = useDesk()
  const [state, setState] = useState<UpdateState>()
  const [input, setInput] = useState<string | null>(null)
  const editing = input !== null

  useEffect(() => {
    const unsubscribe = onDesktop(({ data }) => {
      if (!data?.update) return
      const update = data.update
      if (update.status === 'saved') setInput(null)
      if (update.error === 'missing') setInput('')
      setState(update)
    })
    desktop?.postMessage('update:status')
    return () => {
      unsubscribe()
      desktop?.postMessage('update:cancel')
    }
  }, [])
  if (!desktop) return <div className="update-web">{t('请在 Windows 桌面版中检查更新。')}</div>
  if (!state)
    return (
      <div className="update-panel">
        <Spinner />
      </div>
    )
  const { status, error, version, bytes, percent, url, local } = state
  const checking = status === 'checking'
  const offer = status === 'available'
  const loading = status === 'downloading'
  const applying = status === 'applying'
  const working = checking || loading || applying
  const source =
    url && URL.canParse(url) ? new URL(url).hostname : local && !url ? t('本机发布目录') : t('未设置')
  const warning = data.runs.length
    ? t('还有任务或保存操作正在进行，请稍后再更新。')
    : unsaved
      ? t('有未保存的模型设置，请先保存或取消修改。')
      : offer && hasDraft(data.rooms)
        ? t('请先处理未发送的消息或未保存的白板。')
        : ''
  const size = bytes ? (bytes / 1048576).toLocaleString(locale, { maximumFractionDigits: 2 }) + ' MB' : ''
  const notes = en ? state.en || state.zh : state.zh || state.en

  return (
    <div className="update-panel" data-status={status}>
      <div role="status" aria-live="polite" className="update-result">
        {status === 'current' && !editing && (
          <span className="update-ok">
            <CheckCircle2 size={15} />
            {t('已是最新版本')}
          </span>
        )}
        {status === 'error' && (
          <span className="update-error">{t(errors[error] ?? '更新未完成，请在「关于」中重试。')}</span>
        )}
        {(offer || loading || applying) && !editing && (
          <div className="update-release">
            <strong>
              {t('新版本')} v{version}
            </strong>
            <span className="update-size">{size}</span>
            {offer && notes && <div className="update-notes">{notes}</div>}
            {offer && (
              <div className="update-caption">{warning || t('将自动重启，保留聊天记录和配置。')}</div>
            )}
            {loading && <progress aria-label={t('下载进度')} value={percent} max={100} />}
          </div>
        )}
      </div>
      {!editing && (
        <div className="update-actions">
          {offer ? (
            <button
              className="btn primary"
              disabled={!!warning}
              onClick={() => desktop?.postMessage('update:install')}
            >
              <Download size={15} />
              {t('更新并重启')}
            </button>
          ) : working ? (
            <span className="update-pending">
              <Spinner />
              {loading
                ? t('正在下载') + ' ' + percent + '%'
                : applying
                  ? t('正在校验并准备重启…')
                  : t('正在检查更新…')}
            </span>
          ) : (
            <button
              className={'btn small update-check' + (status === 'current' ? ' again' : '')}
              onClick={() => desktop?.postMessage('update:check')}
            >
              <RefreshCw size={14} />
              {status === 'current' ? t('重新检查') : t('检查更新')}
            </button>
          )}
          {(loading || checking) && (
            <button className="btn small" onClick={() => desktop?.postMessage('update:cancel')}>
              {t('取消')}
            </button>
          )}
        </div>
      )}
      {!working && (
        <button
          className="update-source"
          aria-expanded={editing}
          aria-controls="source-settings"
          onClick={() => setInput(editing ? null : url)}
        >
          {t('更新来源')} · <span className="truncate">{source}</span>
          <ChevronDown size={13} />
        </button>
      )}
      {editing && !working && (
        <form
          id="source-settings"
          className="source-settings"
          onSubmit={event => {
            event.preventDefault()
            desktop?.postMessage(`update:source:${input.trim()}`)
          }}
        >
          <label className="field">
            {t('HTTPS 发布地址')}
            <input
              type="url"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              value={input}
              maxLength={2048}
              placeholder="https://…/NoxDesk-update.json"
              onChange={event => setInput(event.currentTarget.value)}
            />
          </label>
          <span className="update-caption">
            {t('可填写发布目录或更新清单地址。')}
            {local && t('留空使用本机发布目录。')}
          </span>
          <div className="update-actions">
            <button type="button" className="btn small" onClick={() => setInput(null)}>
              {t('取消')}
            </button>
            <button type="submit" className="btn small primary" disabled={!local && !input.trim()}>
              {t('保存并检查')}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
