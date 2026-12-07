import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'

type Toast = { id: number; message: string; kind: 'error' | 'success' }
type Notify = (message: string, kind: Toast['kind']) => void
const ToastContext = createContext<Notify | null>(null)

export function useToast() {
  const notify = useContext(ToastContext)
  if (!notify) throw new Error('Missing ToastProvider')
  return notify
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(0)
  const notify = useCallback<Notify>((message, kind) => {
    const toast = { id: nextId.current++, message, kind }
    setToasts((current) => [...current.slice(-2), toast])
  }, [])
  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id))
  }, [])

  return (
    <ToastContext.Provider value={notify}>
      {children}
      <div className="toast-stack" aria-live="polite" aria-relevant="additions">
        {toasts.map((toast) => <ToastItem key={toast.id} toast={toast} dismiss={dismiss} />)}
      </div>
    </ToastContext.Provider>
  )
}

function ToastItem({ toast, dismiss }: { toast: Toast; dismiss: (id: number) => void }) {
  const [focused, setFocused] = useState(false)

  useEffect(() => {
    if (focused) return
    const timeout = setTimeout(() => dismiss(toast.id), toast.kind === 'error' ? 9000 : 5000)
    return () => clearTimeout(timeout)
  }, [dismiss, focused, toast])

  return (
    <div className={`toast toast-${toast.kind}`}>
      <span>{toast.message}</span>
      <button
        type="button"
        className="icon-btn"
        aria-label="Dismiss notification"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onClick={() => dismiss(toast.id)}
      >
        ×
      </button>
    </div>
  )
}
