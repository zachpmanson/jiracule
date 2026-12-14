import { useSubmit, type Submission } from '../writes'

// A failed submission owns its own draft. Retrying or dismissing it never
// modifies the composer (which may already contain the next draft).
export function SubmissionState({ entry }: { entry: Submission }) {
  const { submit, dismiss } = useSubmit()
  if (!entry.error) return <span className="muted" role="status">Saving…</span>
  return (
    <span role="alert" className="text-danger text-[13px]">
      {entry.error}{' '}
      <button className="link-btn" onClick={() => { dismiss(entry.id); submit(entry.write) }}>Retry</button>{' '}
      <button className="link-btn" onClick={() => dismiss(entry.id)}>Dismiss</button>
    </span>
  )
}
