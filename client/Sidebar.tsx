import { useLanguage, setLanguage, roomTitle, roleTitle } from './i18n.ts'
import { brandCredit, brandNotice, englishNotice } from '../shared/brand.ts'
import {
  Hash,
  Moon,
  PanelLeftClose,
  Plus,
  Settings2,
  Sun,
  X,
  Settings,
  AudioLines,
  Languages,
  ChevronRight,
} from 'lucide-react'
import { Avatar } from './avatars.tsx'
import { IconButton } from './ui.tsx'
import { useDesk } from './desk.tsx'

export function Sidebar() {
  const { t, en } = useLanguage()

  const { data, room, select, sidebar, setSidebar, setCollapsed, dark, setDark, settings, setDialog } =
    useDesk()
  return (
    <>
      {sidebar && (
        <button className="sidebar-scrim" aria-label={t('收起侧栏')} onClick={() => setSidebar(false)} />
      )}
      <aside className={'sidebar' + (sidebar ? ' mobile-open' : '')} aria-label={t('工作台导航')}>
        <div className="brand-line">
          <div className="brand">
            <img src="/nox.png" width="48" height="48" alt="" />
            <div className="brand-type">
              <strong>{t('黑喵工作台')}</strong>
              {!en && <small>Nox Desk</small>}
            </div>
          </div>
          <IconButton
            icon={PanelLeftClose}
            size={17}
            className="desktop-only"
            label={t('收起侧栏')}
            onClick={() => setCollapsed(true)}
          />
          <IconButton
            icon={X}
            className="mobile-only"
            label={t('关闭侧栏')}
            onClick={() => setSidebar(false)}
          />
        </div>
        <nav className="sidebar-scroll">
          <div className="nav-group">
            <div className="nav-heading">
              <h2>{t('群聊房间')}</h2>
              <IconButton
                icon={Plus}
                label={t('新建群聊')}
                size={17}
                onClick={() => setDialog({ kind: 'room' })}
              />
            </div>
            {data.rooms.map(r => (
              <button
                key={r.id}
                onClick={() => select(r.id)}
                title={roomTitle(r, en)}
                className="nav-item room-row"
                aria-current={room?.id === r.id ? 'page' : undefined}
              >
                <Hash size={18} />
                <span className="truncate">{roomTitle(r, en)}</span>
                {data.runs.some(run => run.roomId === r.id) && (
                  <AudioLines className="ml-auto text-accent" size={16} />
                )}
              </button>
            ))}
            {!data.rooms.length && (
              <button className="nav-empty" onClick={() => setDialog({ kind: 'room' })}>
                {t('创建第一个房间')}
              </button>
            )}
          </div>
          <div className="nav-group bots-group">
            <div className="nav-heading">
              <h2>{t('我的 Bots')}</h2>
              <IconButton
                icon={Plus}
                size={17}
                label={t('新建 Bot')}
                onClick={() => setDialog({ kind: 'bot' })}
              />
            </div>
            {data.bots.map(b => (
              <button
                className="nav-item bot-row group"
                key={b.id}
                title={b.name + ' · ' + roleTitle(b.role, en) + t('，点击编辑')}
                onClick={() => setDialog({ kind: 'bot', bot: b })}
              >
                <span className="relative">
                  <Avatar bot={b} size={30} />
                  {data.runs.some(r => r.botId === b.id) && <i className="bot-busy" />}
                </span>
                <span className="bot-name truncate">{b.name}</span>
                <span className="bot-role truncate">{roleTitle(b.role, en)}</span>
                <Settings2 size={15} className="ml-auto opacity-0 group-hover:opacity-100" />
              </button>
            ))}
            {!data.bots.length && (
              <button className="nav-empty" onClick={() => setDialog({ kind: 'bot' })}>
                {t('添加你的第一位 Bot')}
              </button>
            )}
          </div>
        </nav>
        <footer className="sidebar-footer">
          <div className="sidebar-controls">
            <button className="side-settings" onClick={() => settings()}>
              <Settings size={18} />
              {t('设置')}
            </button>
            <button
              className="language-toggle"
              aria-label={en ? '切换到中文' : 'Switch to English'}
              title={en ? '简体中文' : 'English'}
              onClick={() => setLanguage(en ? 'zh' : 'en')}
            >
              <Languages size={17} aria-hidden />
              <span>{en ? '中' : 'EN'}</span>
            </button>
            <IconButton
              icon={dark ? Sun : Moon}
              label={dark ? t('切换至浅色模式') : t('切换至深色模式')}
              size={18}
              onClick={() => setDark(!dark)}
            />
          </div>
          <button
            type="button"
            title={en ? englishNotice : brandNotice}
            className="brand-credit"
            aria-label={t('关于黑喵工作台')}
            aria-haspopup="dialog"
            onClick={() => settings('about')}
          >
            <span>{brandCredit}</span>
            <span>
              {t('关于')} <ChevronRight size={13} aria-hidden />
            </span>
          </button>
        </footer>
      </aside>
    </>
  )
}
