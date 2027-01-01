import { roomTitle, useLanguage } from './i18n.ts'
import {
  ArrowRight,
  ChartNoAxesColumn,
  ChevronDown,
  Ellipsis,
  FileText,
  FolderOpen,
  Hash,
  History,
  Menu,
  PanelLeftOpen,
  PanelRightClose,
  Plus,
  Settings2,
  Trash2,
  Eraser,
  UsersRound,
  Square,
} from 'lucide-react'
import { tally, type Usage } from '../shared/model.ts'
import { Avatar, ModelIcon } from './avatars.tsx'
import { api, useDesk } from './desk.tsx'
import { IconButton, Popup } from './ui.tsx'

function Stats({ rows }: { rows: Usage[] }) {
  const { t } = useLanguage()

  const sum = tally(rows)
  const totals = new Map<string, Usage>()
  for (const row of rows) {
    const key = [row.engine, row.model, row.demo].join('/')
    const prev = totals.get(key)
    totals.set(key, {
      ...row,
      input: row.input + (prev?.input ?? 0),
      output: row.output + (prev?.output ?? 0),
    })
  }
  return (
    <Popup
      className="stats"
      label={t('查看各模型 Token 用量')}
      position="below-right"
      buttonClass="header-stat button-quiet"
      trigger={
        <>
          <ChartNoAxesColumn size={17} />
          <span>
            {sum.toLocaleString('en-US')} <span className="token-label">Tokens</span>
          </span>
          <ChevronDown size={12} />
        </>
      }
    >
      {() => (
        <div className="stats-card">
          <h3>{t('本群 Token 估算')}</h3>
          {totals.size ? (
            <>
              <div className="stats-line caption">
                <span>{t('模型')}</span>
                <span>{t('输入')}</span>
                <span>{t('输出')}</span>
              </div>
              {[...totals.entries()].map(([key, row]) => (
                <div className="stats-line" key={key}>
                  <span className="flex items-center gap-1.5 min-w-0">
                    <ModelIcon engine={row.engine} model={row.model} />
                    <span title={row.model} className="truncate">
                      {row.model}
                    </span>
                    {row.demo && <small>{t('演示')}</small>}
                  </span>
                  <span>{row.input.toLocaleString()}</span>
                  <span>{row.output.toLocaleString()}</span>
                </div>
              ))}
              <div className="stats-sum">
                <span>{t('累计')}</span>
                <strong>{sum.toLocaleString()} Tokens</strong>
              </div>
            </>
          ) : (
            <p className="helper">{t('还没有模型用量。')}</p>
          )}
          <p className="helper">{t('优先使用接口报告的用量。演示与未报告用量的回复按文本估算。')}</p>
        </div>
      )}
    </Popup>
  )
}
export function Header() {
  const { en, t } = useLanguage()

  const {
    data,
    room,
    board,
    setBoard,
    collapsed,
    setSidebar,
    setCollapsed,
    members,
    setDialog,
    act,
    run,
    connected,
    patch,
    settings,
    notify,
  } = useDesk()
  if (!room) return null
  const apiPath = 'rooms/' + room.id
  const bot = data.bots.find(b => b.id === run?.botId)
  const membersDialog = () => setDialog({ kind: 'room', room })
  const inUse = [...(data.usage[room.id] || []), ...(run?.pending ? [run.pending] : [])]
  const edit = (task: 'clear' | 'reset' | 'delete') => {
    const opts = {
      clear: {
        title: t('清空聊天记录？'),
        description: t('这会删除本群所有消息并重置 Token 统计。共识白板将保留。此操作无法撤销。'),
        label: t('清空记录'),
        action: () => api(apiPath + '/messages', 'DELETE'),
      },
      reset: {
        title: t('开启新上下文？'),
        description: t('旧消息会保留在聊天记录中。Bot 从下一条消息开始读取对话，共识白板继续共享。'),
        label: t('开启新上下文'),
        action: () => api(apiPath + '/reset', 'POST'),
      },
      delete: {
        title: t('删除这个房间？'),
        description:
          (en ? '“' : '「') +
          roomTitle(room, en) +
          t('」的聊天记录、白板与用量将一并删除。本地工作目录和 Bot 不受影响。'),
        label: t('删除房间'),
        action: () => api(apiPath, 'DELETE'),
      },
    }
    setDialog({ kind: 'confirm', ...opts[task], danger: task !== 'reset' })
  }
  const status = !connected
    ? t('正在重连')
    : run
      ? (bot?.name || 'Bot') + (en ? ' is replying' : ' 发言中')
      : t('空闲')
  return (
    <header className="topbar">
      <IconButton
        className="mobile-only"
        label={t('打开侧栏')}
        icon={Menu}
        onClick={() => setSidebar(true)}
      />
      {collapsed && (
        <IconButton
          className="desktop-only"
          label={t('展开侧栏')}
          icon={PanelLeftOpen}
          onClick={() => setCollapsed(false)}
        />
      )}
      <div className="room-title">
        <button
          title={t('群聊设置')}
          aria-label={t('群聊设置')}
          onClick={membersDialog}
          className="room-name"
        >
          <Hash size={21} />
          <h1 className="truncate">{roomTitle(room, en)}</h1>
        </button>
        {room.demo && (
          <Popup
            label={t('本地演示说明')}
            buttonClass="demo-label"
            trigger={t('演示')}
            className="demo-popup"
          >
            {close => (
              <div className="demo-card">
                <h3>{t('本地演示')}</h3>
                <p className="helper">
                  {t('本群按角色生成示例回复，模型徽章显示 Bot 的目标配置。演示不调用 API、CLI 或本地文件。')}
                </p>
                <button
                  className="menu-item"
                  onClick={() => {
                    close()
                    settings()
                  }}
                >
                  <Settings2 />
                  {t('配置模型')}
                </button>
                <button
                  disabled={!!run}
                  className="menu-item text-accent"
                  onClick={() => {
                    close()
                    void act(async () => {
                      await patch({ demo: false })
                      notify(t('已切换到真实模型'))
                    })
                  }}
                >
                  <ArrowRight />
                  {t('切换到真实模型')}
                </button>
              </div>
            )}
          </Popup>
        )}
      </div>
      <span className="bar-separator member-separator" />
      <button
        className="member-stack"
        title={t('管理成员与发言顺序')}
        aria-label={t('管理群成员')}
        onClick={membersDialog}
      >
        {members.slice(0, 5).map(bot => (
          <span key={bot.id} className="mini-member">
            <Avatar bot={bot} size={25} />
          </span>
        ))}
        {members.length > 5 && <span className="mini-more">+{members.length - 5}</span>}
        <span className="add-member">
          <Plus size={14} />
        </span>
      </button>
      <div className="top-actions">
        {run ? (
          <button
            className="stop-label"
            title={t('打断当前发言和后续任务')}
            aria-label={t('打断当前发言')}
            onClick={() => void act(() => api(apiPath + '/stop', 'POST'))}
          >
            <Square size={11} fill="currentColor" />
            <span className="truncate">{status}</span>
          </button>
        ) : (
          <span title={status} className={'idle' + (connected ? '' : ' offline')}>
            <i />
            <span>{status}</span>
          </span>
        )}
        <Stats rows={inUse} />
        <span className="bar-separator" />
        <button
          className={'board-toggle button-quiet' + (board ? ' active' : '')}
          aria-pressed={board}
          aria-label={t('共识白板')}
          title={t('共识白板')}
          onClick={() => setBoard(!board)}
        >
          {board ? <PanelRightClose size={17} /> : <FileText size={17} />}
          <span>{t('共识白板')}</span>
        </button>
        <Popup
          label={t('更多群聊操作')}
          position="below-right"
          buttonClass="icon-button"
          trigger={<Ellipsis size={20} />}
        >
          {close => (
            <div className="room-menu">
              <button
                className="menu-item"
                onClick={() => {
                  close()
                  membersDialog()
                }}
              >
                <UsersRound />
                {t('群聊设置')}
              </button>
              <button
                className="menu-item"
                onClick={() => {
                  close()
                  setDialog({ kind: 'directory' })
                }}
              >
                <FolderOpen />
                {t('共享工作目录')}
              </button>
              <div className="rule" />
              <button
                className="menu-item"
                disabled={!!run}
                onClick={() => {
                  close()
                  edit('reset')
                }}
              >
                <History />
                {t('开启新上下文')}
              </button>
              <button
                className="menu-item"
                disabled={!!run}
                onClick={() => {
                  close()
                  edit('clear')
                }}
              >
                <Eraser />
                {t('清空聊天记录')}
              </button>
              <div className="rule" />
              <button
                className="menu-item text-danger"
                disabled={!!run}
                onClick={() => {
                  close()
                  edit('delete')
                }}
              >
                <Trash2 />
                {t('删除房间')}
              </button>
            </div>
          )}
        </Popup>
      </div>
    </header>
  )
}
