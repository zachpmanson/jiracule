import type { Issue } from '../types'
import { useIssueTransitions } from '../queries'
import { useSubmit } from '../writes'

// Shared workflow-status control used by both the main issue status and each
// subtask row. Renders a dropdown of available transitions with the current
// status as the resting label; selecting one projects its destination. Falls
// back to a plain badge when there are no transitions (none offered, or not yet
// loaded).
export function StatusSelect({
  issue,
  className,
}: {
  issue: Issue
  className?: string
}) {
  const { statusName } = issue
  const { data: transitions } = useIssueTransitions(issue.key)
  const { submit } = useSubmit()
  if (!transitions || transitions.length === 0) {
    return (
      <span className="text-[11px] font-bold uppercase tracking-[0.04em] text-muted bg-column border border-solid border-line rounded-[10px] px-2.5 py-0.5">
        {statusName}
      </span>
    )
  }
  return (
    <select
      className={`status-select${className ? ` ${className}` : ''}`}
      value=""
      onChange={(e) => {
        const t = transitions.find((item) => item.id === e.target.value)
        if (t) submit({
          kind: 'move', issue, transitionId: t.id,
          statusIds: [t.toStatusId], statusName: t.toStatusName ?? t.name,
        })
      }}
      title="Change status"
    >
      <option value="">{statusName}</option>
      {transitions.map((t) => (
        <option key={t.id} value={t.id}>
          {t.toStatusName ?? t.name}
        </option>
      ))}
    </select>
  )
}
