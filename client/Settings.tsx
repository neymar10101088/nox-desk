import { setLanguage, useLanguage } from './i18n.ts'
import { CheckCircle2, Eye, EyeOff, Info, Languages, Plus, Trash2, Terminal, Zap } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { appVersion, brandAttribution, distributionNotice, englishNotice } from '../shared/brand.ts'
import { cliNames, isCli, nativeApis, type Cli, type Connection } from '../shared/model.ts'
import { ModelIcon } from './avatars.tsx'
import { api, errorText, useDesk } from './desk.tsx'
import { IconButton, InlineError, Modal, Spinner, Switch, useSubmit } from './ui.tsx'
import { UpdatePanel } from './UpdatePanel.tsx'

type Draft = { id: string; name: string; baseUrl: string; model: string; apiKey: string; clearKey: boolean }
function init(c?: Connection): Draft {
  return {
    id: c?.id || '',
    name: c?.name || '',
    baseUrl: c?.baseUrl || '',
    model: c?.model || '',
    apiKey: '',
    clearKey: false,
  }
}
function CliSettings() {
  const { t } = useLanguage()

  const { data, refresh } = useDesk()
  const { error, saving, run } = useSubmit()
  const [tests, setTests] = useState<
    Partial<Record<Cli, { loading?: boolean; result?: string; error?: string }>>
  >({})
  const test = async (cli: Cli) => {
    setTests(prev => ({ ...prev, [cli]: { loading: true } }))
    try {
      const { version } = await api<{ version: string }>('cli/test', 'POST', { cli })
      setTests(prev => ({ ...prev, [cli]: { result: version } }))
    } catch (e) {
      setTests(prev => ({ ...prev, [cli]: { error: errorText(e) } }))
    }
  }
  return (
    <div className="form-stack cli-config">
      <div className="switch-line">
        <div>
          <h3>{t('本地 CLI 桥接')}</h3>
          <p className="helper">{t('使用本机已安装、已登录的命令行工具。')}</p>
        </div>
        <Switch
          label={t('启用本地 CLI 桥接')}
          checked={data.cliEnabled}
          disabled={saving}
          onChange={enabled =>
            void run(async () => {
              await api('cli', 'PUT', { enabled })
              setTests({})
              await refresh()
            })
          }
        />
      </div>
      <div className="cli-checks">
        {(Object.keys(cliNames) as Cli[]).map(key => (
          <div className="cli-entry" key={key}>
            <ModelIcon engine={key} size={24} />
            <div className="min-w-0 flex-1">
              <b>{cliNames[key]}</b>
              <span className={'helper block ' + (tests[key]?.error ? 'text-danger' : '')}>
                {tests[key]?.error || tests[key]?.result || key + ' --version'}
              </span>
            </div>
            <button
              className="btn small"
              aria-label={t('检测') + ' ' + key}
              disabled={!data.cliEnabled || tests[key]?.loading}
              onClick={() => void test(key)}
            >
              {tests[key]?.loading ? (
                <Spinner />
              ) : tests[key]?.result ? (
                <>
                  <CheckCircle2 size={14} />
                  {t('已检测')}
                </>
              ) : (
                t('检测')
              )}
            </button>
          </div>
        ))}
      </div>
      <p className="helper">
        {t('检测只读取版本，不消耗模型额度。开启后，在「新建 Bot」或「编辑 Bot」的模型连接中选择 CLI。')}
      </p>
      <div className="info-note">
        {t(
          '默认使用临时空目录。要让编码助手改文件，请在群聊的「共识白板」里单独授权项目目录。关闭桥接会打断含 CLI 成员的活跃任务。',
        )}
      </div>
      <InlineError text={error} />
    </div>
  )
}

function About({ unsaved }: { unsaved: boolean }) {
  const { t, en } = useLanguage()
  return (
    <section className="about-pane" aria-label={t('关于黑喵工作台')}>
      <div className="about-brand">
        <img src="/nox.png" width="104" height="104" alt="" />
        <h3>{t('黑喵工作台')}</h3>
        <p>
          {!en && 'Nox Desk · '}v{appVersion}
        </p>
        <UpdatePanel unsaved={unsaved} />
      </div>
      <footer className="about-notice">
        <h4>{t('NOX 个人品牌与版权声明')}</h4>
        {en && <p lang="en">{englishNotice}</p>}
        <p lang="zh-CN">
          {brandAttribution}
          <span>{distributionNotice}</span>
        </p>
      </footer>
    </section>
  )
}

export function SettingsModal({ section }: { section?: string }) {
  const { t, en } = useLanguage()

  const { data, setDialog, refresh, notify, room, patch, run: active } = useDesk()
  const [selected, setSelected] = useState(section && isCli(section) ? 'cli' : section || 'openai')
  const navigation = useRef<HTMLElement>(null)
  useEffect(() => {
    const nav = navigation.current
    if (nav && nav.scrollWidth > nav.clientWidth)
      nav.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selected, en])
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [visible, setVisible] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState('')
  const { saving, error, setError, run } = useSubmit()
  const current = data.connections.find(c => c.id === selected)
  const custom = !current || current.provider === 'compatible'
  const draft = drafts[selected] || init(current)
  const update = (values: Partial<Draft>) => {
    setDrafts(prev => ({ ...prev, [selected]: { ...draft, ...values } }))
    setResult('')
    setError('')
  }
  const select = (id: string) => {
    setSelected(id)
    setResult('')
    setError('')
    setVisible(false)
    setConfirmDelete(false)
  }
  const save = () =>
    run(async () => {
      const c = await api<Connection>('connections', 'POST', draft)
      await refresh()
      setDrafts(prev => ({ ...prev, [selected]: init(selected === 'new' ? undefined : c), [c.id]: init(c) }))
      select(c.id)
      setResult(t('设置已保存'))
    })
  const test = () =>
    run(async () => {
      setTesting(true)
      setResult('')
      try {
        const result = await api<{ ms: number }>('connections/test', 'POST', draft)
        setResult(t('连接成功 ·') + ' ' + result.ms.toLocaleString() + ' ms')
      } finally {
        setTesting(false)
      }
    })
  const remove = () =>
    run(async () => {
      await api('connections/' + current!.id, 'DELETE')
      await refresh()
      select('openai')
      notify(t('已删除自定义连接'))
    })
  const local = current?.keySource === 'local'
  const env = current?.keySource === 'env'
  const help = custom
    ? t('OpenAI 兼容接口，使用 Chat Completions 协议。')
    : current.provider === 'openai'
      ? t('使用 Responses API，可填入 GPT 或 Codex 模型。')
      : current.provider === 'anthropic'
        ? t('使用 Anthropic Messages API。')
        : current.provider === 'google'
          ? t('使用 Gemini 的 streamGenerateContent 接口。')
          : t('使用 DeepSeek 原生 Chat Completions 接口。')
  return (
    <Modal title={t('设置')} className="settings-modal">
      <div className="settings-layout">
        <nav className="settings-nav" aria-label={t('设置导航')} ref={navigation}>
          <span className="settings-caption">{t('API 连接')}</span>
          {data.connections.map(c => (
            <button
              key={c.id}
              disabled={saving}
              aria-current={c.id === selected ? 'page' : undefined}
              onClick={() => select(c.id)}
            >
              <ModelIcon engine={c.provider} size={17} />
              <span className="truncate">{c.name}</span>
              {c.configured && <i className="configured-dot" title={t('已配置')} />}
            </button>
          ))}
          <button
            disabled={saving}
            aria-current={selected === 'new' ? 'page' : undefined}
            onClick={() => select('new')}
          >
            <Plus size={16} />
            {t('自定义接口')}
          </button>
          <div className="rule" />
          <button
            disabled={saving}
            aria-current={selected === 'cli' ? 'page' : undefined}
            onClick={() => select('cli')}
          >
            <Terminal size={17} />
            {t('本地 CLI')}
            {data.cliEnabled && <i className="configured-dot" />}
          </button>
          <button
            type="button"
            className="language-option"
            aria-label={t('界面语言')}
            onClick={() => {
              setLanguage(en ? 'zh' : 'en')
              setError('')
              setResult('')
            }}
          >
            <Languages size={17} />
            {en ? '简体中文' : 'English'}
          </button>
          <button
            type="button"
            disabled={saving}
            aria-current={selected === 'about' ? 'page' : undefined}
            onClick={() => select('about')}
          >
            <Info size={17} />
            {t('关于')}
          </button>
        </nav>
        <div className="settings-main">
          {selected === 'about' ? (
            <About
              unsaved={Object.entries(drafts).some(([key, value]) => {
                const original = init(data.connections.find(c => c.id === key))
                return JSON.stringify(value) !== JSON.stringify(original)
              })}
            />
          ) : selected === 'cli' ? (
            <CliSettings />
          ) : (
            <form
              onSubmit={e => {
                e.preventDefault()
                void save()
              }}
              className="form-stack"
            >
              <div>
                <h3>{current?.name || t('自定义 OpenAI 兼容接口')}</h3>
                <p className="helper">{help}</p>
              </div>
              {custom && (
                <label className="field">
                  {t('连接名称')}
                  <input
                    value={draft.name}
                    placeholder={t('例如：本地模型')}
                    maxLength={40}
                    onChange={e => update({ name: e.target.value })}
                  />
                </label>
              )}
              <label className="field">
                Base URL
                <input
                  readOnly={!custom}
                  value={draft.baseUrl}
                  spellCheck={false}
                  placeholder="http://127.0.0.1:11434/v1"
                  onChange={e => update({ baseUrl: e.target.value })}
                />
              </label>
              <div>
                <label className="field">
                  API Key{custom ? t('（可选）') : ''}
                  <span className="secret-field">
                    <input
                      value={draft.apiKey}
                      disabled={draft.clearKey}
                      type={visible ? 'text' : 'password'}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder={
                        local
                          ? t('已保存，留空沿用原密钥')
                          : env
                            ? t('正在使用环境变量')
                            : custom
                              ? t('无鉴权可留空')
                              : t('粘贴 API Key')
                      }
                      onChange={e => update({ apiKey: e.target.value })}
                    />
                    <IconButton
                      icon={visible ? EyeOff : Eye}
                      size={16}
                      label={visible ? t('隐藏密钥') : t('查看本次输入')}
                      onClick={e => {
                        e.preventDefault()
                        setVisible(!visible)
                      }}
                    />
                  </span>
                </label>
                {local && (
                  <label className="simple-check mt-2">
                    <input
                      type="checkbox"
                      checked={draft.clearKey}
                      onChange={e => update({ clearKey: e.target.checked, apiKey: '' })}
                    />
                    {t('清除已保存的密钥')}
                  </label>
                )}
              </div>
              <label className="field">
                {t('默认模型')}
                <input
                  value={draft.model}
                  placeholder={t('输入完整模型名')}
                  maxLength={160}
                  spellCheck={false}
                  onChange={e => update({ model: e.target.value })}
                />
              </label>
              <p className="helper">
                {custom
                  ? t('只向你信任的地址发送密钥与聊天内容。修改地址后需重新填写密钥。')
                  : t('密钥加密保存在本机，也支持') +
                    ' ' +
                    nativeApis[current.provider as keyof typeof nativeApis].env +
                    (en ? '.' : '。')}{' '}
                {t('测试会发送一次简短请求。')}
              </p>
              <InlineError text={error} />
              {result && (
                <div className="test-result" role="status">
                  <CheckCircle2 size={15} />
                  {result}
                </div>
              )}
              <div className="flex items-center justify-end gap-2">
                {custom &&
                  current &&
                  (confirmDelete ? (
                    <button
                      type="button"
                      className="btn small danger mr-auto"
                      disabled={saving}
                      onClick={remove}
                    >
                      {t('确认删除')}
                    </button>
                  ) : (
                    <IconButton
                      className="mr-auto"
                      icon={Trash2}
                      label={t('删除自定义连接')}
                      onClick={() => setConfirmDelete(true)}
                    />
                  ))}
                <button type="button" className="btn" disabled={saving} onClick={test}>
                  {testing ? <Spinner /> : <Zap size={15} />}
                  {t('测试连接')}
                </button>
                <button type="submit" className="btn primary" disabled={saving}>
                  {saving && !testing ? <Spinner /> : t('保存设置')}
                </button>
              </div>
            </form>
          )}
          {selected !== 'about' && room?.demo && (
            <div className="demo-notice">
              <span>{t('当前群正在使用本地演示')}</span>
              <button
                disabled={!!active}
                onClick={() =>
                  void run(async () => {
                    await patch({ demo: false })
                    setDialog(null)
                    notify(t('已切换到真实模型'))
                  })
                }
              >
                {t('切换到真实模型')}
              </button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}
