import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Assignee, Attachment, Issue, SubtaskRef } from '../types'
import { changeDetail, type Edit } from '../intent'
import { useChanges, useSubmit } from '../writes'
import { useSubmissions } from '../submissions'
import { Pending, SubmissionState } from './SubmissionState'
import { formatBytes } from '../util'
import {
  keys,
  useAssignableUsers,
  useIssueDetail,
  useLabelSuggestions,
  useMe,
  usePriorities,
  issueTypesQuery,
  useSearch,
} from '../queries'
import { Person } from './Avatar'
import { AssigneeSelect } from './AssigneeSelect'
import { InlineEditor } from './InlineEditor'
import { Markdown } from './Markdown'
import { StatusSelect } from './StatusSelect'
import type { CardOrigin } from './Card'
import { expandCard } from './useCardMotion'

function fmtDate(iso?: string) {
  if (!iso) return '—'
  const d = new Date(iso)
  return isNaN(d.getTime()) ? iso : d.toLocaleString()
}

export function IssueDetailModal({
  issueKey,
  origin,
  boardId,
  onClose,
  onDelete,
  onOpen,
}: {
  issueKey: string
  origin: CardOrigin | null
  boardId?: string
  onClose: () => void
  onDelete: (issue: Issue) => boolean
  onOpen?: (key: string) => void
}) {
  const qc = useQueryClient()
  const backdrop = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (origin && backdrop.current) return expandCard(origin.card, backdrop.current)
  }, [origin])
  const { data: original, isLoading, error, refetch } = useIssueDetail(issueKey)
  const changes = useChanges()
  const issue = original && changes.reduce(changeDetail, original)
  const { submit } = useSubmit()
  const submissions = useSubmissions()
  const comments = submissions.filter(({ write }) => write.kind === 'comment' && write.key === issueKey)
  const { data: me } = useMe()
  const { data: assignable } = useAssignableUsers(issueKey)
  const { data: priorities } = usePriorities()
  function edit(patch: Edit) {
    if (issue) submit({ kind: 'edit', issue, patch })
  }

  const [editingDesc, setEditingDesc] = useState(false)
  const [descDraft, setDescDraft] = useState('')
  const [commentDraft, setCommentDraft] = useState('')
  const [editingTitle, setEditingTitle] = useState(false)
  const [titleDraft, setTitleDraft] = useState('')
  const [editingParent, setEditingParent] = useState(false)
  const [editingLabels, setEditingLabels] = useState(false)

  function startEditTitle() {
    setTitleDraft(issue?.summary ?? '')
    setEditingTitle(true)
  }
  function saveTitle() {
    const summary = titleDraft.trim()
    if (!summary) return
    edit({ summary })
    setEditingTitle(false)
  }
  function startEdit() {
    setDescDraft(issue?.description ?? '')
    setEditingDesc(true)
  }
  function saveDesc() {
    edit({ description: descDraft })
    setEditingDesc(false)
  }
  function submitComment() {
    const body = commentDraft.trim()
    if (!body) return
    submit({ kind: 'comment', key: issueKey, body, author: me })
    setCommentDraft('')
  }

  // Refetch this issue's detail when the window regains focus, so the open panel
  // reflects changes made elsewhere (the board's focus-refetch is suppressed
  // while a modal is open — see BoardPage).
  useEffect(() => {
    function onFocus() {
      qc.invalidateQueries({ queryKey: keys.issue(issueKey) })
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [issueKey, qc])

  // Escape dismisses the modal — but first backs out of an inline editor if one
  // is open, so it doesn't discard an in-progress edit unexpectedly.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      if (editingTitle) setEditingTitle(false)
      else if (editingDesc) setEditingDesc(false)
      else if (editingParent) setEditingParent(false)
      else if (editingLabels) setEditingLabels(false)
      else onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [editingTitle, editingDesc, editingParent, editingLabels, onClose])

  return (
    <div ref={backdrop} className="modal-backdrop" onClick={onClose}>
      <div className="modal detail" onClick={(e) => e.stopPropagation()}>
        <div className="detail-head">
          <div className="detail-idline">
            {issue?.issueTypeIconUrl && (
              <img src={issue.issueTypeIconUrl} alt="" className="type-icon" />
            )}
            <span className="card-key">{issueKey}</span>
          </div>
          <button className="icon-btn" title="Close" onClick={onClose}>
            ×
          </button>
        </div>

        {/* The shared heading needs a destination even on the first, uncached open. */}
        {!editingTitle && (issue || origin) && (
          <h2 className="detail-title">
            <span>{issue?.summary ?? origin?.summary}</span>
            <Pending issueKey={issueKey} field="summary" />
            {issue && (
              <button className="link-btn" onClick={startEditTitle}>
                Edit
              </button>
            )}
          </h2>
        )}
        {isLoading && <div className="placeholder">Loading…</div>}
        {error && <button onClick={() => void refetch()}>Retry loading {issueKey}</button>}
        {submissions.map((entry) => {
          const { write } = entry
          if (!entry.error || write.kind !== 'edit' || write.issue.key !== issueKey) return null
          const { patch } = write
          const draft = 'summary' in patch ? patch.summary : 'description' in patch ? patch.description
            : 'labels' in patch ? patch.labels.join(', ') : null
          return draft !== null && (
            <div key={entry.id} className="text-[13px]">
              <div className="whitespace-pre-wrap break-words">{draft}</div>
              <SubmissionState entry={entry} />
            </div>
          )
        })}

        {issue && (
          <>
            {editingTitle && (
              <InlineEditor
                value={titleDraft}
                onChange={setTitleDraft}
                onSave={saveTitle}
                onCancel={() => setEditingTitle(false)}
                requireNonEmpty
                singleLine
                autoFocus
              />
            )}

            <div className="detail-body">
              <div className="detail-main">
                <div className="section-label">
                  Description <Pending issueKey={issueKey} field="description" />
                  {!editingDesc && (
                    <button className="link-btn" onClick={startEdit}>
                      Edit
                    </button>
                  )}
                </div>
                {editingDesc ? (
                  <InlineEditor
                    value={descDraft}
                    onChange={setDescDraft}
                    onSave={saveDesc}
                    onCancel={() => setEditingDesc(false)}
                    rows={6}
                    autoFocus
                  />
                ) : (
                  <div className="detail-desc">
                    {issue.description.length ? (
                      <Markdown source={issue.description} />
                    ) : (
                      <span className="muted">No description</span>
                    )}
                  </div>
                )}

                <SubtaskSection
                  parentKey={issueKey}
                  boardId={boardId}
                  subtasks={issue.subtasks}
                  assignable={assignable}
                  canAdd={!issue.isSubtask}
                  onOpen={onOpen}
                />

                {issue.attachments.length > 0 && (
                  <AttachmentSection attachments={issue.attachments} />
                )}

                <div className="section-label section-label-spaced">
                  Comments ({issue.comments.length + comments.filter((c) => !c.error).length})
                </div>
                {(issue.comments.length > 0 || comments.length > 0) && (
                  <ul className="comments">
                    {issue.comments.map((c) => (
                      <li key={c.id} className="comment">
                        <div className="comment-head">
                          <Person person={c.author} />
                          <span className="muted">{fmtDate(c.updated ?? c.created)}</span>
                        </div>
                        <div className="comment-body">
                          <Markdown source={c.body} />
                        </div>
                      </li>
                    ))}
                    {comments.map((entry) => entry.write.kind === 'comment' && (
                      <li key={`draft-${entry.id}`} className="comment">
                        <div className="comment-head">
                          <Person person={entry.write.author} />
                          <SubmissionState entry={entry} />
                        </div>
                        <div className="comment-body"><Markdown source={entry.write.body} /></div>
                      </li>
                    ))}
                  </ul>
                )}
                <InlineEditor
                  className="comment-composer"
                  value={commentDraft}
                  onChange={setCommentDraft}
                  onSave={submitComment}
                  placeholder="Add a comment…"
                  saveLabel="Comment"
                  requireNonEmpty
                />
              </div>

              <aside className="detail-side">
                <dl className="detail-grid">
                  <dt>Status <Pending issueKey={issueKey} field="statusId" /></dt>
                  <dd>
                    <StatusSelect issue={issue} />
                  </dd>
                  <dt>Assignee <Pending issueKey={issueKey} field="assignee" /></dt>
                  <dd>
                    <AssigneeSelect issue={issue} assignable={assignable} />
                  </dd>
                  <dt>Parent <Pending issueKey={issueKey} field="parent" /></dt>
                  <dd>
                    {editingParent ? (
                      <ParentPicker
                        boardId={boardId}
                        hasParent={!!issue.parent}
                        onSelect={(parent) => {
                          edit({ parent })
                          setEditingParent(false)
                        }}
                        onCancel={() => setEditingParent(false)}
                      />
                    ) : (
                      <div className="parent-row">
                        {issue.parent ? (
                          <button
                            type="button"
                            className="parent-chip"
                            onClick={() => onOpen?.(issue.parent!.key)}
                            title={issue.parent.summary ?? issue.parent.key}
                          >
                            <span className="card-key">{issue.parent.key}</span>
                            <Pending issueKey={issue.parent.key} field="summary" />
                            {issue.parent.summary && (
                              <span className="parent-summary">{issue.parent.summary}</span>
                            )}
                          </button>
                        ) : (
                          <span className="muted">—</span>
                        )}
                        <button className="link-btn" onClick={() => setEditingParent(true)}>
                          {issue.parent ? 'Edit' : 'Set parent'}
                        </button>
                      </div>
                    )}
                  </dd>
                  <dt>Reporter</dt>
                  <dd>
                    <Person person={issue.reporter} />
                  </dd>
                  <dt>Type</dt>
                  <dd>{issue.issueType ?? '—'}</dd>
                  <dt>Priority <Pending issueKey={issueKey} field="priority" /></dt>
                  <dd>
                    <select
                      className="assignee-select"
                      value={issue.priority ?? ''}
                      onChange={(e) => {
                        if (e.target.value) edit({ priority: e.target.value })
                      }}
                    >
                      {/* Keep the current priority selectable even if the list
                          hasn't loaded or doesn't include it. */}
                      {issue.priority &&
                        !(priorities ?? []).some((p) => p.name === issue.priority) && (
                          <option value={issue.priority}>{issue.priority}</option>
                        )}
                      {!issue.priority && <option value="">—</option>}
                      {(priorities ?? []).map((p) => (
                        <option key={p.id} value={p.name}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </dd>
                  <dt>Labels <Pending issueKey={issueKey} field="labels" /></dt>
                  <dd>
                    {editingLabels ? (
                      <LabelsEditor
                        initial={issue.labels}
                        onSave={(labels) => {
                          edit({ labels })
                          setEditingLabels(false)
                        }}
                        onCancel={() => setEditingLabels(false)}
                      />
                    ) : (
                      <div className="parent-row">
                        {issue.labels.length ? (
                          <span className="labels">
                            {issue.labels.map((l) => (
                              <span key={l} className="label-chip">
                                {l}
                              </span>
                            ))}
                          </span>
                        ) : (
                          <span className="muted">—</span>
                        )}
                        <button className="link-btn" onClick={() => setEditingLabels(true)}>
                          {issue.labels.length ? 'Edit' : 'Add labels'}
                        </button>
                      </div>
                    )}
                  </dd>
                  <dt>Created</dt>
                  <dd>{fmtDate(issue.created)}</dd>
                  <dt>Updated</dt>
                  <dd>{fmtDate(issue.updated)}</dd>
                </dl>
              </aside>
            </div>

            <div className="modal-actions">
              {issue.browseUrl && (
                <a className="link-btn" href={issue.browseUrl} target="_blank" rel="noreferrer">
                  Open in Jira ↗
                </a>
              )}
              <div className="flex-1" />
              <button
                className="danger"
                onClick={() => {
                  if (onDelete(issue)) onClose()
                }}
              >
                Delete
              </button>
              <button onClick={onClose}>Close</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

// Lists an issue's subtasks (click-through to open each) and, unless the issue is
// itself a subtask, offers an inline composer to create a new one.
function SubtaskSection({
  parentKey,
  boardId,
  subtasks,
  assignable,
  canAdd,
  onOpen,
}: {
  parentKey: string
  boardId?: string
  subtasks: SubtaskRef[]
  assignable?: Assignee[]
  canAdd: boolean
  onOpen?: (key: string) => void
}) {
  const [adding, setAdding] = useState(false)
  const drafts = useSubmissions().filter(({ write }) =>
    write.kind === 'create' && write.subtask && write.input.parentKey === parentKey)
  return (
    <>
      <div className="section-label section-label-spaced">
        Subtasks ({subtasks.length + drafts.filter((d) => !d.error).length})
        {canAdd && !adding && (
          <button className="link-btn" onClick={() => setAdding(true)}>
            Add subtask
          </button>
        )}
      </div>
      {(subtasks.length > 0 || drafts.length > 0) && (
        <ul className="subtasks">
          {subtasks.map((s) => (
            <li key={s.key}>
              <SubtaskRow
                subtask={s}
                assignable={assignable}
                onOpen={onOpen}
              />
            </li>
          ))}
          {drafts.map((entry) => entry.write.kind === 'create' && (
            <li key={`draft-${entry.id}`} className="subtask-card">
              <div className="flex flex-wrap items-center gap-2">
                <Person person={entry.write.assignee} />
                <SubmissionState entry={entry} />
              </div>
              <div className="break-words">{entry.write.input.summary}</div>
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <SubtaskComposer
          key={parentKey}
          parentKey={parentKey}
          boardId={boardId}
          assignable={assignable}
          onClose={() => setAdding(false)}
        />
      )}
    </>
  )
}

// Read-only list of an issue's attachments. Images show a thumbnail (streamed
// through the /attachment proxy); everything else shows a generic file glyph.
// Clicking downloads the full file via the same proxy, using the anchor's
// `download` attribute (same-origin) to preserve the original filename.
function AttachmentSection({ attachments }: { attachments: Attachment[] }) {
  return (
    <>
      <div className="section-label section-label-spaced">
        Attachments ({attachments.length})
      </div>
      <ul className="attachments">
        {attachments.map((a) => (
          <li key={a.id}>
            <a
              className="attachment"
              href={`/attachment/${a.id}`}
              download={a.filename}
              title={`Download ${a.filename}`}
            >
              {a.isImage ? (
                <img
                  className="attachment-thumb"
                  src={`/attachment/${a.id}?thumb=1`}
                  alt=""
                  loading="lazy"
                />
              ) : (
                <span className="attachment-thumb attachment-icon" aria-hidden="true">
                  📄
                </span>
              )}
              <span className="attachment-meta">
                <span className="attachment-name">{a.filename}</span>
                <span className="muted">{formatBytes(a.size)}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </>
  )
}

function SubtaskRow({
  subtask,
  assignable,
  onOpen,
}: {
  subtask: SubtaskRef
  assignable?: Assignee[]
  onOpen?: (key: string) => void
}) {
  const { submit } = useSubmit()
  return (
    <div className="subtask-row">
      <div className="subtask-card">
        <div className="subtask-line1">
          <button
            type="button"
            className="subtask-open"
            onClick={() => onOpen?.(subtask.key)}
            title={subtask.summary || subtask.key}
          >
            {subtask.issueTypeIconUrl && (
              <img src={subtask.issueTypeIconUrl} alt="" className="type-icon" />
            )}
            <span className="card-key">{subtask.key}</span>
            <Pending issueKey={subtask.key} />
          </button>
          <div className="subtask-meta">
            <AssigneeSelect issue={subtask} assignable={assignable} className="subtask-assignee" />
            <StatusSelect issue={subtask} className="subtask-status" />
            <button
              className="icon-btn subtask-delete"
              title={`Delete ${subtask.key}`}
              onClick={() => {
                if (window.confirm(`Delete ${subtask.key}? This cannot be undone.`))
                  submit({ kind: 'delete', issue: subtask })
              }}
            >
              ×
            </button>
          </div>
        </div>
        <button
          type="button"
          className="subtask-title"
          onClick={() => onOpen?.(subtask.key)}
          title={subtask.summary || subtask.key}
        >
          {subtask.summary}
        </button>
      </div>
    </div>
  )
}

// Inline composer for a new subtask. Resolves the project's subtask issue-type
// name (required by create-issue) from the parent's project, derived from its key.
function SubtaskComposer({
  parentKey,
  boardId,
  assignable,
  onClose,
}: {
  parentKey: string
  boardId?: string
  assignable?: Assignee[]
  onClose: () => void
}) {
  const projectKey = parentKey.split('-')[0]
  const { data: me } = useMe()
  const { data: types, error: typeError, refetch } = useQuery(issueTypesQuery(projectKey))
  const input = useRef<HTMLInputElement>(null)
  const [choice, setChoice] = useState<string>()
  const assigneeId = choice ?? me?.accountId
  const { submit: save } = useSubmit()
  const [summary, setSummary] = useState('')

  const subtaskType = (types ?? []).find((t) => t.subtask)
  const noSubtaskType = types != null && !subtaskType

  function submit() {
    const s = summary.trim()
    if (!s || noSubtaskType || assigneeId === undefined) return
    save({
      kind: 'create', subtask: true, boardId,
      assignee: assigneeId === me?.accountId ? me : assignable?.find((u) => u.accountId === assigneeId),
      input: { projectKey, parentKey, issueType: subtaskType?.name ?? '', summary: s, assigneeId: assigneeId || null },
    })
    setSummary('')
    setChoice(undefined)
    input.current?.focus()
    requestAnimationFrame(() => input.current?.parentElement?.scrollIntoView({ block: 'nearest' }))
  }

  if (noSubtaskType) {
    return (
      <div className="muted subtask-composer">
        This project has no subtask issue type.{' '}
        <button className="link-btn" onClick={onClose}>
          Cancel
        </button>
      </div>
    )
  }

  return (
    <div className="subtask-composer">
      <input
        type="text"
        autoFocus
        placeholder="Subtask summary…"
        value={summary}
        ref={input}
        onChange={(e) => setSummary(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter') {
            e.preventDefault()
            submit()
          } else if (e.key === 'Escape') {
            e.stopPropagation()
            onClose()
          }
        }}
      />
      {!types && (typeError ? (
        <button className="link-btn" onClick={() => void refetch()}>Retry loading subtask types</button>
      ) : <div className="muted" role="status">Loading subtask types…</div>)}
      <div className="subtask-composer-actions">
        <select
          aria-label="Subtask assignee"
          className="mr-auto min-w-0 max-w-full"
          disabled={!me}
          value={assigneeId ?? ''}
          onChange={(e) => setChoice(e.target.value)}
        >
          {me && <option value={me.accountId}>Assigned to me</option>}
          <option value="">Unassigned</option>
          {assignable?.filter((user) => user.accountId !== me?.accountId).map((user) => (
            <option key={user.accountId} value={user.accountId}>{user.displayName}</option>
          ))}
        </select>
        <button className="link-btn" onClick={onClose}>
          Cancel
        </button>
        <button
          className="primary"
          disabled={!summary.trim() || assigneeId === undefined}
          onClick={submit}
        >
          Add
        </button>
      </div>
    </div>
  )
}

// Debounced search-and-select for choosing a parent issue. Mirrors SearchPanel's
// result list, but selecting a result sets the parent instead of opening it.
function ParentPicker({
  boardId,
  hasParent,
  onSelect,
  onCancel,
}: {
  boardId?: string
  hasParent: boolean
  onSelect: (parent: Issue['parent']) => void
  onCancel: () => void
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

  return (
    <div className="parent-picker">
      <input
        type="search"
        autoFocus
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
              onClick={() => onSelect({ key: i.key, summary: i.summary })}
            >
              <span className="card-key">{i.key}</span>
              <span className="search-summary">{i.summary}</span>
              <span className="muted">{i.statusName}</span>
            </button>
          ))}
        </div>
      )}
      <div className="parent-picker-actions">
        {hasParent && (
          <button className="link-btn" onClick={() => onSelect(undefined)}>
            Clear parent
          </button>
        )}
        <button className="link-btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  )
}

// Chip input for the label set: shows current labels as removable chips, and a
// debounced search box that autocompletes existing Jira labels (or creates a new
// one from the typed text). Editing is against a local draft; Save commits it.
function LabelsEditor({
  initial,
  onSave,
  onCancel,
}: {
  initial: string[]
  onSave: (labels: string[]) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState<string[]>(initial)
  const [input, setInput] = useState('')
  const [q, setQ] = useState('')

  useEffect(() => {
    if (input === q) return
    const t = setTimeout(() => setQ(input), 300)
    return () => clearTimeout(t)
  }, [input, q])

  const { data: suggestions, isFetching } = useLabelSuggestions(q)

  function add(label: string) {
    const l = label.trim()
    if (!l || draft.includes(l)) {
      setInput('')
      return
    }
    setDraft([...draft, l])
    setInput('')
    setQ('')
  }
  function remove(label: string) {
    setDraft(draft.filter((l) => l !== label))
  }

  const typed = input.trim()
  // Suggestions not already chosen; Jira labels can't contain spaces.
  const options = (suggestions ?? []).filter((s) => !draft.includes(s))
  const canCreate = typed.length > 0 && !options.includes(typed) && !draft.includes(typed)
  const open = q.trim().length > 0

  return (
    <div className="parent-picker">
      {draft.length > 0 && (
        <span className="labels">
          {draft.map((l) => (
            <span key={l} className="label-chip">
              {l}
              <button
                type="button"
                aria-label={`Remove ${l}`}
                onClick={() => remove(l)}
              >
                ×
              </button>
            </span>
          ))}
        </span>
      )}
      <input
        type="search"
        autoFocus
        placeholder="Add a label…"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && typed) {
            e.preventDefault()
            add(typed)
          }
        }}
      />
      {open && (
        <div className="search-results">
          {isFetching && <div className="search-item muted">Searching…</div>}
          {options.map((s) => (
            <button
              key={s}
              type="button"
              className="search-item"
              onClick={() => add(s)}
            >
              {s}
            </button>
          ))}
          {canCreate && (
            <button
              type="button"
              className="search-item"
              onClick={() => add(typed)}
            >
              + create “{typed}”
            </button>
          )}
          {!isFetching && options.length === 0 && !canCreate && (
            <div className="search-item muted">No matches</div>
          )}
        </div>
      )}
      <div className="parent-picker-actions">
        <button className="link-btn" onClick={() => onSave(draft)}>
          Save
        </button>
        <button className="link-btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  )
}
