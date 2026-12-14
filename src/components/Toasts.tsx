import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { NOT_AUTHENTICATED } from '../auth-constants'
import { errMsg } from '../util'
import { progressLabel } from '../intent'
import { SubmissionContext, useWriteQueue } from '../submissions'

type Toast = { id: number; message: string; kind: 'error' | 'success' }
type Notify = (message: string, kind: Toast['kind']) => void
const ToastContext = createContext<Notify | null>(null)

export function useToast() {
  const notify = useContext(ToastContext)
  if (!notify) throw new Error('Missing ToastProvider')
  return notify
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const submissions = useWriteQueue()
  // Removed rows have no local marker left. Keep their keys visible even
  // when several unrelated edits are submitted behind them.
  const pending = submissions.filter((entry) => !entry.error)
  const deletes = pending.filter(({ write }) => write.kind === 'delete')
  const other = pending.filter(({ write }) => write.kind !== 'delete')
  const visible = other.slice(deletes.length ? -2 : -3)
  const [toasts, setToasts] = useState<Toast[]>([])
  const qc = useQueryClient()
  const nextId = useRef(0)
  const notify = useCallback<Notify>((message, kind) => {
    const toast = { id: nextId.current++, message, kind }
    // A burst of successful submissions must not evict an error before it's read.
    setToasts((current) => {
      const queue = [...current.filter((t) => t.kind !== kind || t.message !== message), toast]
      const errors = queue.filter((t) => t.kind === 'error').sort((a, b) => b.id - a.id)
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
      <SubmissionContext.Provider value={submissions}>{children}</SubmissionContext.Provider>
      <div className="toast-stack" aria-live="polite" aria-relevant="additions">
        {/* Stays visible when the originating row is removed, filtered out or unmounted. */}
        {pending.length > 0 && (
          <div role="status" className="rounded-card border border-line bg-surface px-3 py-2 text-[13px] shadow-card wrap-anywhere">
            {deletes.length > 0 && <div>{deletes.map(progressLabel).join(' ')}</div>}
            {visible.map((entry) => <div key={entry.id}>{progressLabel(entry)}</div>)}
            {other.length > visible.length && <div>+ {other.length - visible.length} more pending</div>}
          </div>
        )}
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
