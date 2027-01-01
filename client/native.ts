export type UpdateState = {
  status: 'idle' | 'saved' | 'checking' | 'current' | 'available' | 'downloading' | 'applying' | 'error'
  error: string
  url: string
  local: boolean
  percent: number
  version?: string
  bytes?: number
  zh?: string
  en?: string
}
type HostMessage = { data?: { folder?: unknown; update?: UpdateState; updateResult?: string } }
type HostAction =
  | 'ready'
  | 'choose-folder'
  | `preferences:${'zh' | 'en'}:${'light' | 'dark'}`
  | 'update:status'
  | 'update:check'
  | 'update:install'
  | 'update:cancel'
  | `update:source:${string}`
type WebView = {
  postMessage(value: HostAction): void
  addEventListener(type: 'message', listener: (message: HostMessage) => void): void
  removeEventListener(type: 'message', listener: (message: HostMessage) => void): void
}

// Only the Windows host provides these actions. The normal browser keeps its own file input.
export const desktop = (window as Window & { chrome?: { webview?: WebView } }).chrome?.webview

export function onDesktop(receive: (event: HostMessage) => void) {
  desktop?.addEventListener('message', receive)
  return () => desktop?.removeEventListener('message', receive)
}

export function onFolder(chosen: (value: string) => void) {
  return onDesktop(event => {
    const value = event.data?.folder
    if (typeof value === 'string' && value) chosen(value)
  })
}
