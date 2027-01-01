import { useLanguage } from './i18n.ts'
import { Check, X, LoaderCircle, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { errorText, useDesk } from './desk.tsx'

export function IconButton({
  icon: Icon,
  label,
  size = 18,
  className = '',
  ...props
}: ComponentProps<'button'> & { icon: LucideIcon; label: string; size?: number }) {
  return (
    <button type="button" className={'icon-button ' + className} aria-label={label} title={label} {...props}>
      <Icon size={size} />
    </button>
  )
}
export function Spinner() {
  return <LoaderCircle size={16} className="animate-spin" />
}
export function Popup({
  label,
  trigger,
  children,
  position = 'below-left',
  className = '',
  disabled = false,
  buttonClass = '',
}: {
  label: string
  trigger: ReactNode
  children: (close: () => void) => ReactNode
  position?: string
  className?: string
  disabled?: boolean
  buttonClass?: string
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    function click(event: Event) {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    window.addEventListener('pointerdown', click)
    window.addEventListener('focusin', click)
    window.addEventListener('keydown', escape, true)
    return () => {
      window.removeEventListener('pointerdown', click)
      window.removeEventListener('focusin', click)
      window.removeEventListener('keydown', escape, true)
    }
  }, [open])
  return (
    <div ref={root} className={'popup-root ' + className}>
      <button
        type="button"
        className={buttonClass}
        aria-label={label}
        title={label}
        disabled={disabled}
        ref={triggerRef}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {trigger}
      </button>
      {open && <div className={'popover ' + position}>{children(() => setOpen(false))}</div>}
    </div>
  )
}
export function Modal({
  title,
  children,
  className = '',
  onClose,
  footer,
  subtitle,
}: {
  title: string
  children: ReactNode
  className?: string
  onClose?: () => void
  footer?: ReactNode
  subtitle?: string
}) {
  const { t } = useLanguage()

  const { setDialog } = useDesk()
  const ref = useRef<HTMLDialogElement>(null)
  const outside = useRef(false)
  const close = onClose ?? (() => setDialog(null))
  useEffect(() => {
    const modal = ref.current!
    modal.showModal()
    const first = modal.querySelector<HTMLInputElement>('[data-autofocus]')
    if (first) {
      first.focus()
      first.select()
    }
    return () => modal.close()
  }, [])
  return (
    <dialog
      aria-labelledby="dialog-title"
      className={'modal ' + className}
      ref={ref}
      onCancel={e => {
        e.preventDefault()
        close()
      }}
      onPointerDown={e => {
        outside.current = e.target === ref.current
      }}
      onClick={e => {
        if (outside.current && e.target === ref.current) close()
      }}
    >
      <div className="modal-inner">
        <header className="modal-title">
          <div>
            <h2 id="dialog-title">{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <IconButton icon={X} label={t('关闭')} onClick={close} />
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-footer">{footer}</footer>}
      </div>
    </dialog>
  )
}
export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      className="switch"
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  )
}
export function CheckBox({ checked }: { checked: boolean }) {
  return (
    <span className={'checkbox' + (checked ? ' checked' : '')} aria-hidden="true">
      {checked && <Check size={13} strokeWidth={3} />}
    </span>
  )
}
export function InlineError({ text }: { text: string }) {
  if (!text) return null
  return (
    <div role="alert" className="form-error">
      {text}
    </div>
  )
}
export function useSubmit() {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const run = async (fn: () => Promise<unknown>) => {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setSaving(false)
    }
  }
  return { saving, error, setError, run }
}
export function Confirm() {
  const { t } = useLanguage()

  const { dialog, setDialog } = useDesk()
  const { saving, error, run } = useSubmit()
  if (dialog?.kind !== 'confirm') return null
  return (
    <Modal
      title={dialog.title}
      className="small-modal"
      footer={
        <>
          <button className="btn" onClick={() => setDialog(null)}>
            {t('取消')}
          </button>
          <button
            disabled={saving}
            className={dialog.danger ? 'btn danger' : 'btn primary'}
            onClick={() =>
              run(async () => {
                await dialog.action()
                setDialog(null)
              })
            }
          >
            {dialog.label}
          </button>
        </>
      }
    >
      <p className="help-text">{dialog.description}</p>
      <InlineError text={error} />
    </Modal>
  )
}
