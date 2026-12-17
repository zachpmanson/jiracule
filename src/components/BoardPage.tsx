import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import {
  keys,
  useBoardAssignees,
  useBoardColumns,
  useBoards,
  useMe,
  useSearch,
} from '../queries'
import { Board } from './Board'
import type { CreateIssueInput, Issue } from '../types'
import { useSubmit } from '../writes'
import { useSubmissions } from '../submissions'
import { SubmissionState } from './SubmissionState'
import { SearchHitContext, type CardOrigin } from './Card'
import { CreateIssueDialog } from './CreateIssueDialog'
import { IssueDetailModal } from './IssueDetailModal'
import { SearchPanel } from './SearchPanel'

const ALL = 'all'
const MINE = 'me'

const routeApi = getRouteApi('/board/$boardId')

export function BoardPage() {
  const { boardId } = routeApi.useParams()
  const search = routeApi.useSearch()
  const navigate = routeApi.useNavigate()
  const qc = useQueryClient()

  const { data: me } = useMe()
  const { data: boards } = useBoards()
  const board = boards?.find((b) => b.id === boardId)
  const columnsQ = useBoardColumns(boardId)
  const assigneesQ = useBoardAssignees(board?.projectKey ?? '')
  const { submit } = useSubmit()
  const submissions = useSubmissions()

  // Filters live in the URL so they persist across reloads and are shareable.
  const assigneeFilter = search.assignee ?? ALL
  const setAssigneeFilter = (value: string) =>
    navigate({ search: (p) => ({ ...p, assignee: value === ALL ? undefined : value }), replace: true })
  // The search query is ephemeral UI state — no need to persist it in the URL.
  const [query, setQuery] = useState('')
  const jqlMode = search.jql ?? false
  const setJqlMode = (on: boolean) =>
    navigate({ search: (p) => ({ ...p, jql: on || undefined }), replace: true })

  // Resolve the URL filter into the accountId the lane queries filter by
  // server-side (undefined = no filter). "Me" waits on the current user.
  const assigneeId =
    assigneeFilter === ALL ? undefined : assigneeFilter === MINE ? me?.accountId : assigneeFilter

  const [creating, setCreating] = useState<false | true | { id: number; input: CreateIssueInput }>(false)
  // The open issue lives in the URL so the back button closes the modal (and a
  // reload/share reopens it). Pushed (not replaced) so it's its own history entry.
  const [origin, setOrigin] = useState<CardOrigin | null>(null)
  const openIssueKey = search.issue ?? null
  const setOpenIssueKey = (key: string | null) =>
    navigate({ search: (p) => ({ ...p, issue: key ?? undefined }) })

  // Reflect the current board's name in the document title, restoring the
  // default on unmount. Board data is fetched client-side, so this can't live
  // in the route's static `head`.
  useEffect(() => {
    if (!board?.name) return
    document.title = `${board.name} · jiracule`
    return () => {
      document.title = 'jiracule'
    }
  }, [board?.name])

  // While the detail modal is open it owns focus-refetching (see IssueDetailModal);
  // the board only refetches on window focus when no modal is open. Refetches the
  // lanes so cards reflect changes made in another tab/window while we were away.
  useEffect(() => {
    if (openIssueKey) return
    function onFocus() {
      qc.invalidateQueries({ queryKey: keys.lanes(boardId) })
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [openIssueKey, boardId, qc])

  // When the modal closes, refetch the lanes: the issue may have been edited in
  // the panel (status/assignee/etc.) and the board's focus-refetch was suppressed
  // while it was open. Only fires on the open→closed transition, not on mount.
  const prevOpenIssueKey = useRef(openIssueKey)
  useEffect(() => {
    if (prevOpenIssueKey.current && prevOpenIssueKey.current !== openIssueKey) {
      setOrigin(null)
      if (!openIssueKey) qc.invalidateQueries({ queryKey: keys.lanes(boardId) })
    }
    prevOpenIssueKey.current = openIssueKey
  }, [openIssueKey, boardId, qc])

  const assignees = assigneesQ.data ?? []

  // Result keys of the active search (shares the panel's cached query). Cards on
  // the board whose key matches are ringed green — visible only for the results
  // that happen to be on the board.
  const searchResults = useSearch(query, boardId, jqlMode)
  const searchHits = useMemo(
    () => new Set((searchResults.data ?? []).map((i) => i.key)),
    [searchResults.data],
  )

  function handleDelete(issue: Issue) {
    if (!window.confirm(`Delete ${issue.key}? This cannot be undone.`)) return false
    submit({ kind: 'delete', issue })
    return true
  }

  // Lanes own their own loading/error now, so the board only waits on columns.
  if (columnsQ.isLoading) return <div className="placeholder">Loading board…</div>
  if (columnsQ.error && !columnsQ.data) return <button onClick={() => void columnsQ.refetch()}>Retry loading board</button>

  return (
    <div className="board-page">
      <div className="toolbar">
        <select value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)}>
          <option value={ALL}>All assignees</option>
          {me && <option value={MINE}>Assigned to me</option>}
          {assignees.map((a) => (
            <option key={a.accountId} value={a.accountId}>
              {a.displayName}
            </option>
          ))}
        </select>
        <SearchPanel
          boardId={boardId}
          q={query}
          jql={jqlMode}
          onQueryChange={setQuery}
          onJqlChange={setJqlMode}
          onOpen={setOpenIssueKey}
        />
        <button className="primary" onClick={() => setCreating(true)}>
          + New
        </button>
      </div>

      {/* Jira chooses the initial status; don't guess a lane before it replies. */}
      {submissions.map((entry) => {
        const { write } = entry
        if (write.kind !== 'create' || write.boardId !== boardId) return null
        const { input } = write
        if (write.subtask && openIssueKey === input.parentKey) return null
        return (
          <div key={entry.id} className="flex flex-wrap items-center gap-2 px-4 py-1 text-[13px]">
            {write.subtask && (
              <button className="link-btn" onClick={() => setOpenIssueKey(input.parentKey!)}>{input.parentKey}</button>
            )}
            <span className="truncate">{input.summary}</span>
            {entry.error && !write.subtask && (
              <button className="link-btn" onClick={() => setCreating({ id: entry.id, input })}>Edit</button>
            )}
            <SubmissionState entry={entry} />
          </div>
        )
      })}
      <SearchHitContext.Provider value={searchHits}>
        <Board
          boardId={boardId}
          columns={columnsQ.data ?? []}
          assigneeId={assigneeId}
          onDelete={handleDelete}
          onOpen={(clicked) => {
            setOrigin(clicked)
            setOpenIssueKey(clicked.key)
          }}
        />
      </SearchHitContext.Provider>

      {creating && (
        <CreateIssueDialog
          boardId={boardId}
          defaultProjectKey={board?.projectKey ?? ''}
          draft={creating === true ? undefined : creating}
          assignees={assignees}
          me={me ?? undefined}
          onClose={() => setCreating(false)}
        />
      )}

      {openIssueKey && (
        <IssueDetailModal
          key={openIssueKey}
          issueKey={openIssueKey}
          origin={origin?.key === openIssueKey ? origin : null}
          boardId={boardId}
          onClose={() => setOpenIssueKey(null)}
          onDelete={handleDelete}
          onOpen={setOpenIssueKey}
        />
      )}
    </div>
  )
}
