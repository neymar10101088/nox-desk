import { useLanguage } from './i18n.ts'
import { createRoot } from 'react-dom/client'
import { lazy, Suspense, useEffect } from 'react'
import { desktop, onDesktop } from './native.ts'
import { Menu, Plus } from 'lucide-react'
import { DeskProvider, useDesk } from './desk.tsx'
import { Header } from './Header.tsx'
import { Sidebar } from './Sidebar.tsx'
import { Composer } from './Composer.tsx'
import { Conversation } from './Conversation.tsx'
import { Board, DirectoryModal } from './Board.tsx'
import { Confirm, IconButton, Spinner } from './ui.tsx'
import './styles.css'
import './chat.css'
import './dialogs.css'
import './responsive.css'

const BotEditor = lazy(() => import('./Editors.tsx').then(m => ({ default: m.BotEditor })))
const RoomEditor = lazy(() => import('./Editors.tsx').then(m => ({ default: m.RoomEditor })))
const SettingsModal = lazy(() => import('./Settings.tsx').then(m => ({ default: m.SettingsModal })))

function Dialogs() {
  const { dialog, room } = useDesk()
  switch (dialog?.kind) {
    case 'settings':
      return <SettingsModal section={dialog.section} />
    case 'room':
      return <RoomEditor existing={dialog.room} order={dialog.order} />
    case 'bot':
      return <BotEditor existing={dialog.bot} />
    case 'directory':
      return room ? <DirectoryModal key={room.id} /> : null
    case 'confirm':
      return <Confirm />
    default:
      return null
  }
}
function Workbench() {
  const { t, en } = useLanguage()
  const {
    dark,
    room,
    board,
    collapsed,
    setSidebar,
    setCollapsed,
    toast,
    loaded,
    connected,
    setDialog,
    notify,
  } = useDesk()
  useEffect(() => {
    desktop?.postMessage(`preferences:${en ? 'en' : 'zh'}:${dark ? 'dark' : 'light'}`)
  }, [en, dark])
  useEffect(
    () =>
      onDesktop(({ data }) => {
        if (data?.updateResult)
          notify(
            data.updateResult === 'failed'
              ? t('更新未完成，请在「关于」中重试。')
              : t('已更新至') + ' v' + data.updateResult,
          )
      }),
    [notify, t],
  )
  useEffect(() => {
    if (loaded) desktop?.postMessage('ready')
  }, [loaded])
  if (!loaded)
    return (
      <div className="splash">
        <img src="/nox.png" width="86" alt="" />
        <strong>{t('黑喵工作台')}</strong>
        <Spinner />
        {!connected && <p>{t('正在重新连接本地服务…')}</p>}
        {toast && <p>{toast}</p>}
      </div>
    )
  return (
    <div className={'desk' + (collapsed ? ' sidebar-collapsed' : '') + (room && board ? ' board-open' : '')}>
      <Sidebar />
      <main className="workspace">
        {room ? (
          <>
            <Header />
            <Conversation key={'messages' + room.id} />
            <Composer key={'input' + room.id} />
          </>
        ) : (
          <>
            <div className="topbar">
              <IconButton
                label={t('打开导航')}
                icon={Menu}
                onClick={() => {
                  setSidebar(true)
                  setCollapsed(false)
                }}
              />
            </div>
            <div className="empty-room flex-1">
              <img src="/nox.png" className="empty-mascot" alt="" />
              <h2>{t('黑喵工作台')}</h2>
              <h2>{t('新建第一个群聊')}</h2>
              <button className="btn primary" onClick={() => setDialog({ kind: 'room' })}>
                <Plus size={16} />
                {t('新建群聊')}
              </button>
            </div>
          </>
        )}
      </main>
      {room && board && <Board key={room.id} />}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
      <Suspense fallback={null}>
        <Dialogs />
      </Suspense>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(
  <DeskProvider>
    <Workbench />
  </DeskProvider>,
)
