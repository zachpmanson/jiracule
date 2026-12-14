import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { NOT_AUTHENTICATED } from '../auth-constants'
import { errMsg } from '../util'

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
  const qc = useQueryClient()
  const nextId = useRef(0)
  const notify = useCallback<Notify>((message, kind) => {
    const toast = { id: nextId.current++, message, kind }
    // A burst of successful submissions must not evict an error before it's read.
    setToasts((current) => {
      const queue = [...current.filter((t) => t.kind !== kind || t.message !== message), toast]
      const errors = queue.filter((t) => t.kind === 'error')
      return [...errors, ...queue.filter((t) => t.kind === 'success').slice(-3)]
    })
  }, [])
  // One notification per failed query, not per observer or retry attempt.
  useEffect(() => qc.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'error') return
    const message = errMsg(event.action.error)
    if (message === NOT_AUTHENTICATED && event.query.queryKey[0] === 'me') return
    notify(message === NOT_AUTHENTICATED ? 'Sign in to Jira again.' : message, 'error')
  }), [qc, notify])
  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id))
  }, [])

  return (
    <ToastContext.Provider value={notify}>
      {children}
      <div className="toast-stack" aria-live="polite" aria-relevant="additions">
        {toasts.slice(0, 3).map((toast) => <ToastItem key={toast.id} toast={toast} dismiss={dismiss} />)}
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
    <div className={`toast toast-${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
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
