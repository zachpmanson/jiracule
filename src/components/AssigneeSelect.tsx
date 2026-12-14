import type { Assignee, Issue } from '../types'
import { useSubmit } from '../writes'

// Shared assignee control used by the main issue and each subtask row. A dropdown
// of the project's assignable users plus an "Unassigned" option. Keep the
// current assignee selectable even if the list hasn't loaded or omits them.
export function AssigneeSelect({
  issue,
  assignable,
  className,
}: {
  issue: Issue
  assignable?: Assignee[]
  className?: string
}) {
  const { assignee } = issue
  const { submit } = useSubmit()
  return (
    <select
      className={`assignee-select${className ? ` ${className}` : ''}`}
      value={assignee?.accountId ?? ''}
      onChange={(e) => {
        const next = assignable?.find((user) => user.accountId === e.target.value)
        submit({ kind: 'edit', issue, patch: { assignee: next } })
      }}
      title="Change assignee"
    >
      <option value="">Unassigned</option>
      {assignee && !(assignable ?? []).some((u) => u.accountId === assignee.accountId) && (
        <option value={assignee.accountId}>{assignee.displayName}</option>
      )}
      {(assignable ?? []).map((u) => (
        <option key={u.accountId} value={u.accountId}>
          {u.displayName}
        </option>
      ))}
    </select>
  )
}
