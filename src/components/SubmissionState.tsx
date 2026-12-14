import { pendingLabel, type Submission } from '../intent'
import { useSubmissions } from '../submissions'
import type { IssueDetail } from '../types'
import { useSubmit } from '../writes'

export function Pending({ issueKey, field }: { issueKey: string; field?: keyof IssueDetail }) {
  const label = pendingLabel(useSubmissions(), issueKey, field)
  return label && <span className="text-accent text-xs font-medium">{label}</span>
}

// A failed submission owns its own draft. Retrying or dismissing it never
// modifies the composer (which may already contain the next draft).
export function SubmissionState({ entry }: { entry: Submission }) {
  const { submit, dismiss } = useSubmit()
  if (!entry.error) return <span className="muted" role="status">{entry.queued ? 'Queued…' : 'Saving…'}</span>
  return (
    <span className="text-[13px]">
      {entry.error === 'unconfirmed' && <span>Unconfirmed · Check Jira first. </span>}
      <button className="link-btn" onClick={() => submit(entry.write, entry.id)}>Retry</button>{' '}
      <button className="link-btn" onClick={() => dismiss(entry.id)}>Dismiss</button>
    </span>
  )
}
