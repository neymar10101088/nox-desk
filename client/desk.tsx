import { localIssue } from './issues.ts'
import { textNow, getLanguage } from './i18n.ts'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  roomMembers,
  type Bot,
  type Message,
  type Room,
  type State,
  type StreamEvent,
} from '../shared/model.ts'

export function errorText(err: unknown) {
  return err instanceof Error
    ? localIssue(err.message, getLanguage() === 'en')
    : textNow('操作失败，请稍后重试。')
}
export async function api<T = void>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch('/api/' + path, {
    method,
    headers:
      method === 'GET'
        ? {}
        : { 'content-type': 'application/json', 'x-litesquad': '1', 'x-nox-language': getLanguage() },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => {
    throw new Error(textNow('本地服务未连接，请检查黑喵工作台是否正在运行。'))
  })
  const value = await response.json()
  if (!response.ok) throw new Error(value.error || textNow('操作未完成。'))
  return value
}
export type Dialog =
  | { kind: 'settings'; section?: string }
  | { kind: 'bot'; bot?: Bot }
  | { kind: 'room'; room?: Room; order?: boolean }
  | { kind: 'directory' }
  | {
      kind: 'confirm'
      title: string
      description: string
      label: string
      action: () => Promise<unknown>
      danger?: boolean
    }
  | null

const emptyState: State = { rooms: [], bots: [], connections: [], runs: [], usage: {}, cliEnabled: false }
type Page = { messages: Message[]; hasMore: boolean }
const emptyPage: Page = { messages: [], hasMore: false }
function useDeskState() {
  const [data, setData] = useState<State>(emptyState)
  const [current, setCurrent] = useState(localStorage.getItem('ls:room') || '')
  const [loaded, setLoaded] = useState(false)
  const [connected, setConnected] = useState(true)
  const [page, setPage] = useState<Page>(emptyPage)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [board, setBoard] = useState(false)
  const [sidebar, setSidebar] = useState(false)
  const [collapsed, setCollapsed] = useState(localStorage.getItem('ls:collapsed') === '1')
  const [dark, setDark] = useState(localStorage.getItem('ls:theme') === 'dark')
  const [toast, setToast] = useState('')
  const toasting = useRef<ReturnType<typeof setTimeout>>(undefined)
  const selected = useRef(current)
  const generation = useRef(0)
  const pageRequest = useRef(0)
  const syncedId = useRef('')
  const notify = useCallback((text: string) => {
    setToast(text)
    clearTimeout(toasting.current)
    toasting.current = setTimeout(() => setToast(''), 3400)
  }, [])
  const act = useCallback(
    async (action: () => Promise<unknown>) => {
      try {
        await action()
      } catch (err) {
        notify(errorText(err))
      }
    },
    [notify],
  )
  const history = useCallback(async (id: string) => {
    const request = ++pageRequest.current
    if (!id) {
      setPage(emptyPage)
      return
    }
    const result = await api<Page>(`rooms/${id}/messages`)
    if (selected.current !== id || request !== pageRequest.current) return
    syncedId.current = id
    setPage(result)
  }, [])
  const select = useCallback(
    (id: string) => {
      if (id !== selected.current) {
        localStorage.setItem('ls:room', id)
        selected.current = id
        syncedId.current = ''
        setCurrent(id)
        setPage(emptyPage)
        void act(() => history(id))
      }
      setSidebar(false)
    },
    [history, act],
  )
  const refresh = useCallback(
    async (force = false) => {
      const ticket = ++generation.current
      const next = await api<State>('state')
      if (ticket !== generation.current) return
      setData(next)
      const id = next.rooms.find(r => r.id === selected.current)?.id || next.rooms[0]?.id || ''
      if (id !== selected.current) select(id)
      else if (force || syncedId.current !== id) await history(id)
      setLoaded(true)
    },
    [select, history],
  )
  useEffect(() => {
    const source = new EventSource('/api/events')
    source.onopen = () => setConnected(true)
    source.onerror = () => setConnected(false)
    let first = true
    source.onmessage = ev => {
      const event = JSON.parse(ev.data) as StreamEvent
      const here = 'roomId' in event && event.roomId === selected.current
      switch (event.type) {
        case 'sync':
          void act(() => refresh(first))
          first = false
          break
        case 'room':
          setData(d => ({ ...d, rooms: d.rooms.map(r => (r.id === event.room.id ? event.room : r)) }))
          break
        case 'message': {
          const msg = event.message
          if (msg.roomId === selected.current) {
            setPage(p => {
              const found = p.messages.some(m => m.id === msg.id)
              const items = found ? p.messages.map(m => (m.id === msg.id ? msg : m)) : [...p.messages, msg]
              return { ...p, messages: items }
            })
          }
          break
        }
        case 'delta':
          if (here)
            setPage(p => ({
              ...p,
              messages: p.messages.map(m =>
                m.id === event.id ? { ...m, text: m.text.slice(0, event.offset) + event.text } : m,
              ),
            }))
          setData(d => ({
            ...d,
            runs: d.runs.map(r => (r.roomId === event.roomId ? { ...r, pending: event.pending } : r)),
          }))
          break
        case 'activity':
          setData(d => ({
            ...d,
            runs: [...d.runs.filter(r => r.roomId !== event.roomId), ...(event.run ? [event.run] : [])],
          }))
          break
        case 'usage':
          setData(d => ({
            ...d,
            usage: { ...d.usage, [event.roomId]: event.usage },
            runs: d.runs.map(r => (r.roomId === event.roomId ? { ...r, pending: undefined } : r)),
          }))
          break
        case 'removed':
          if (here)
            setPage(p =>
              event.id ? { ...p, messages: p.messages.filter(m => m.id !== event.id) } : emptyPage,
            )
          break
        case 'notice':
          if (here) notify(localIssue(event.text, getLanguage() === 'en'))
      }
    }
    source.addEventListener('error', () => {
      first = true
    })
    return () => {
      source.close()
      clearTimeout(toasting.current)
    }
  }, [act, refresh, notify])
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    localStorage.setItem('ls:theme', dark ? 'dark' : 'light')
  }, [dark])
  useEffect(() => localStorage.setItem('ls:collapsed', collapsed ? '1' : '0'), [collapsed])
  useEffect(() => {
    function close(e: KeyboardEvent) {
      if (e.key !== 'Escape' || dialog || e.defaultPrevented) return
      if (sidebar) setSidebar(false)
      else if (board && window.innerWidth < 1050) setBoard(false)
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [sidebar, dialog, board])
  const room = data.rooms.find(r => r.id === current)
  const members = room ? roomMembers(room, data.bots) : []
  const run = data.runs.find(r => r.roomId === current)

  async function patch(values: Partial<Room>) {
    if (!room) return
    const result = await api<Room>('rooms/' + room.id, 'PATCH', values)
    setData(d => ({ ...d, rooms: d.rooms.map(r => (r.id === room.id ? result : r)) }))
  }
  async function loadMore() {
    const before = page.messages[0]?.id
    if (!page.hasMore || !before) return
    const result = await api<Page>(`rooms/${current}/messages?before=${before}`)
    if (current === selected.current)
      setPage(p =>
        p.messages[0]?.id !== before ? p : { ...result, messages: [...result.messages, ...p.messages] },
      )
  }
  function settings(section?: string) {
    setDialog({ kind: 'settings', section })
  }
  return {
    data,
    room,
    members,
    run,
    page,
    loadMore,
    select,
    patch,
    refresh,
    loaded,
    connected,
    dialog,
    setDialog,
    settings,
    board,
    setBoard,
    sidebar,
    setSidebar,
    collapsed,
    setCollapsed,
    dark,
    setDark,
    act,
    toast,
    notify,
  }
}
const DeskContext = createContext<ReturnType<typeof useDeskState> | null>(null)
export function DeskProvider({ children }: { children: ReactNode }) {
  const value = useDeskState()
  return <DeskContext.Provider value={value}>{children}</DeskContext.Provider>
}
export function useDesk() {
  const desk = useContext(DeskContext)
  if (!desk) throw new Error(textNow('缺少本地工作台状态。'))
  return desk
}
