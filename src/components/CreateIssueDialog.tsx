import { useEffect, useState } from 'react'
import type { Assignee, CreateIssueInput } from '../types'
import { useSearch } from '../queries'
import { useSubmit } from '../writes'

const JIRA_DEFAULT_ASSIGNEE = 'jira-default'

export function CreateIssueDialog({
  boardId,
  defaultProjectKey,
  assignees,
  me,
  draft,
  onClose,
}: {
  boardId: string
  defaultProjectKey: string
  assignees: Assignee[]
  me?: Assignee
  draft?: { id: number; input: CreateIssueInput }
  onClose: () => void
}) {
  const { submit: save } = useSubmit()
  const initial = draft?.input
  const [projectKey, setProjectKey] = useState(initial?.projectKey ?? defaultProjectKey)
  const [issueType, setIssueType] = useState(initial?.issueType ?? 'Task')
  const [summary, setSummary] = useState(initial?.summary ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [assigneeChoice, setAssigneeChoice] = useState(
    initial ? (initial.assigneeId === null ? '' : initial.assigneeId ?? JIRA_DEFAULT_ASSIGNEE) : undefined,
  )
  const assigneeId = assigneeChoice ?? me?.accountId ?? JIRA_DEFAULT_ASSIGNEE
  const [parent, setParent] = useState<{ key: string; summary: string } | null>(
    initial?.parentKey ? { key: initial.parentKey, summary: '' } : null,
  )

  function submit(e: React.SyntheticEvent) {
    e.preventDefault()
    if (!projectKey.trim() || !summary.trim()) return
    const submitted = save({
      kind: 'create', boardId,
      input: {
        projectKey: projectKey.trim(),
        issueType: issueType.trim() || 'Task',
        summary: summary.trim(),
        description: description.trim() || undefined,
        assigneeId: assigneeId === JIRA_DEFAULT_ASSIGNEE ? undefined : assigneeId || null,
        parentKey: parent?.key,
      },
    }, draft?.id)
    if (submitted) onClose()
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal modal-create" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>New issue</h2>
        <label>
          Project key
          <input value={projectKey} onChange={(e) => setProjectKey(e.target.value)} required />
        </label>
        <label>
          Issue type
          <input value={issueType} onChange={(e) => setIssueType(e.target.value)} />
        </label>
        <label>
          Summary
          <input value={summary} onChange={(e) => setSummary(e.target.value)} autoFocus required />
        </label>
        <label>
          Description
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onKeyDown={(e) => {
              // Enter is a newline here; Cmd/Ctrl+Enter submits like the text inputs do.
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(e)
            }}
            rows={9}
          />
        </label>
        <label>
          Assignee
          <select value={assigneeId} onChange={(e) => setAssigneeChoice(e.target.value)}>
            {me && <option value={me.accountId}>Assign to me</option>}
            <option value="">Unassigned</option>
            <option value={JIRA_DEFAULT_ASSIGNEE}>Use Jira default</option>
            {/* The current user is covered by “Assign to me” above — don't list them twice. */}
            {assignees
              .filter((a) => !me || a.accountId !== me.accountId)
              .map((a) => (
                <option key={a.accountId} value={a.accountId}>
                  {a.displayName}
                </option>
              ))}
          </select>
        </label>
        <div className="create-parent">
          <span className="create-parent-label">Parent</span>
          <ParentField boardId={boardId} parent={parent} onChange={setParent} />
        </div>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary">
            Create
          </button>
        </div>
      </form>
    </div>
  )
}

// Debounced search-and-select for an optional parent issue. When a parent is
// chosen it shows a chip with a clear button; otherwise a search box scoped to
// the current board's project. Mirrors the detail modal's ParentPicker.
function ParentField({
  boardId,
  parent,
  onChange,
}: {
  boardId: string
  parent: { key: string; summary: string } | null
  onChange: (p: { key: string; summary: string } | null) => void
}) {
  const [input, setInput] = useState('')
  const [q, setQ] = useState('')

  useEffect(() => {
    if (input === q) return
    const t = setTimeout(() => setQ(input), 300)
    return () => clearTimeout(t)
  }, [input, q])

  const { data: results, isFetching } = useSearch(q, boardId, false)
  const open = q.trim().length > 0

  if (parent) {
    return (
      <div className="parent-row">
        <span className="parent-chip">
          <span className="card-key">{parent.key}</span>
          {parent.summary && <span className="parent-summary">{parent.summary}</span>}
        </span>
        <button type="button" className="link-btn" onClick={() => onChange(null)}>
          Clear
        </button>
      </div>
    )
  }

  return (
    <div className="parent-picker">
      <input
        type="search"
        placeholder="Search issues…"
        value={input}
        onChange={(e) => setInput(e.target.value)}
      />
      {open && (
        <div className="search-results">
          {isFetching && <div className="search-item muted">Searching…</div>}
          {!isFetching && results?.length === 0 && (
            <div className="search-item muted">No matches</div>
          )}
          {results?.map((i) => (
            <button
              key={i.key}
              type="button"
              className="search-item"
              onClick={() => {
                onChange({ key: i.key, summary: i.summary })
                setInput('')
                setQ('')
              }}
            >
              <span className="card-key">{i.key}</span>
              <span className="search-summary">{i.summary}</span>
              <span className="muted">{i.statusName}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
