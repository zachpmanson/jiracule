import { useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query'
import { useToast } from './components/Toasts'
import { changeDetail, changeLane, changeList, pendingChange, WriteRejected, type Change, type Edit, type Write } from './intent'
import { rejected, useSubmissions, writeKey } from './submissions'
import { issueTypesQuery, keys, rememberWrite } from './queries'
import * as api from './server/jira.functions'
import type { Board, Issue, IssueDetail, LanePage } from './types'
import { errMsg } from './util'

function edit(issueKey: string, patch: Edit) {
  if ('summary' in patch) return api.updateIssueSummary({ data: { issueKey, summary: patch.summary } })
  if ('description' in patch) return api.updateIssueDescription({ data: { issueKey, description: patch.description } })
  if ('priority' in patch) return api.updateIssuePriority({ data: { issueKey, priorityName: patch.priority } })
  if ('labels' in patch) return api.updateIssueLabels({ data: { issueKey, labels: patch.labels } })
  if ('parent' in patch) return api.updateIssueParent({ data: { issueKey, parentKey: patch.parent?.key ?? null } })
  return api.updateIssueAssignee({ data: { issueKey, accountId: patch.assignee?.accountId ?? null } })
}

async function send(qc: QueryClient, write: Write) {
  if (write.kind === 'create') {
    let input = write.input
    // Enter can beat issue-type discovery. Each draft waits for the same query,
    // not for the previous POST, and keeps its own summary and assignee.
    if (write.subtask) {
      const types = await qc.fetchQuery(issueTypesQuery(input.projectKey)).catch((error) => {
        throw new WriteRejected(errMsg(error)) // no POST yet
      })
      const type = types.find((t) => t.subtask)
      if (!type) throw new WriteRejected('This project has no subtask issue type.')
      input = { ...input, issueType: type.name }
    }
    const issue = await api.createIssue({ data: input })
    if (!issue.statusId && write.assignee) issue.assignee = write.assignee
    return { issue, created: true, parentKey: write.subtask ? input.parentKey : undefined }
  }
  if (write.kind === 'comment') {
    const comment = await api.addIssueComment({ data: { issueKey: write.key, body: write.body } })
    return { comment, key: write.key }
  }
  const issueKey = write.issue.key
  if (write.kind === 'move') {
    const result = write.transitionId
      ? await api.transitionIssue({ data: { issueKey, transitionId: write.transitionId, statusId: write.statusIds[0] } })
      : await api.moveIssue({ data: { issueKey, targetStatusIds: write.statusIds } })
    return { issue: result.issue ?? write.issue, patch: {
      statusId: result.statusId, statusName: result.issue?.statusName ?? write.statusName,
    } }
  }
  if (write.kind === 'delete') await api.deleteIssue({ data: { issueKey } })
  else await edit(issueKey, write.patch)
  return pendingChange(write)!
}

function confirm(qc: QueryClient, change: Change) {
  const { issue, patch } = change
  rememberWrite(qc, issue)
  // Cancel stale reads before committing, then let Jira supply ordering, counts
  // and workflow metadata. Pending siblings are overlaid on every new read.
  for (const [key, detail] of qc.getQueriesData<IssueDetail>({ queryKey: ['issue'], predicate: (q) => q.queryKey.length === 2 })) {
    if (!detail) continue
    const updated = changeDetail(detail, change)
    if (updated === detail) continue
    void qc.cancelQueries({ queryKey: key, exact: true })
    qc.setQueryData(key, updated)
    void qc.invalidateQueries({ queryKey: key, exact: true, refetchType: 'none' })
  }
  if (change.deleted) qc.removeQueries({ queryKey: keys.issue(issue.key) })
  if (patch?.statusId) void qc.invalidateQueries({ queryKey: keys.transitions(issue.key) })
  if (patch && ('labels' in patch || 'description' in patch)) return

  const project = issue.key.split('-')[0]
  const boards = qc.getQueryData<Board[]>(keys.boards) ?? []
  for (const board of boards.filter((b) => b.projectKey === project)) {
    const lanes = { queryKey: keys.lanes(board.id) }
    void qc.cancelQueries(lanes)
    for (const [key, data] of qc.getQueriesData<InfiniteData<LanePage>>(lanes)) {
      if (!data) continue
      const pages = changeLane(data.pages, change, String(key[3]).split(','), key[4] === 'all' ? undefined : String(key[4]))
      if (pages !== data.pages) qc.setQueryData(key, { ...data, pages })
    }
    void qc.invalidateQueries(lanes)
    // Approximate counts don't support reconcileIssues.
    setTimeout(() => void qc.invalidateQueries(lanes), 2500)
  }
  qc.setQueriesData<Issue[]>({ queryKey: ['search'] }, (items) => items && changeList(items, change))
  void qc.invalidateQueries({ queryKey: ['search'] })
}

export function useChanges() {
  const qc = useQueryClient()
  const latest = new Map<string, Issue>()
  const changes: Change[] = []
  for (const { write, error } of useSubmissions()) {
    const change = !error && pendingChange(write)
    if (!change) continue
    // A queued move may have been submitted while an earlier edit was still
    // visible. Base its destination card on the surviving edits, not a failed one.
    const key = change.issue.key
    const issue = latest.get(key) ?? qc.getQueryData<Issue>(keys.issue(key)) ?? change.issue
    changes.push({ ...change, issue })
    latest.set(key, { ...issue, ...change.patch })
  }
  return changes
}

export function useSubmit() {
  const qc = useQueryClient()
  const notify = useToast()
  const cache = qc.getMutationCache()
  function failed(id: number) {
    return cache.find({ mutationKey: writeKey, status: 'error', predicate: (m) => m.mutationId === id })
  }
  function dismiss(id: number) {
    const entry = failed(id)
    if (entry) cache.remove(entry)
  }
  function submit(write: Write, retryId?: number) {
    if (retryId != null) {
      const entry = failed(retryId)
      if (!entry) return false
      // Both Retry and Edit → Create must guard non-idempotent resubmission.
      if (!rejected(entry.state.error) && (write.kind === 'create' || write.kind === 'comment')) {
        const item = write.kind === 'comment' ? 'comment' : 'issue'
        if (!window.confirm(`Jira may already have added this ${item}. Have you checked Jira and want to submit again? This could create a duplicate.`)) return false
      }
      cache.remove(entry)
    }
    // TanStack scopes serialize writes to the same issue even across different
    // controls. The UI still projects queued edits in submission order. New
    // issues and comments have no shared scope and can finish in any order.
    const mutation = cache.build(qc, {
      mutationKey: writeKey,
      retry: false,
      // Keep recoverable drafts until Retry or Dismiss, even across navigation.
      gcTime: write.kind === 'comment' || write.kind === 'create' || (write.kind === 'edit' &&
        ('summary' in write.patch || 'description' in write.patch || 'labels' in write.patch)) ? Infinity : undefined,
      scope: 'issue' in write ? { id: write.issue.key } : undefined,
      mutationFn: (action: Write) => send(qc, action),
      onSuccess: (result) => {
        if ('comment' in result) {
          const key = keys.issue(result.key)
          void qc.cancelQueries({ queryKey: key, exact: true })
          qc.setQueryData<IssueDetail>(key, (detail) => detail && !detail.comments.some((c) => c.id === result.comment.id)
            ? { ...detail, comments: [...detail.comments, result.comment] } : detail)
          return
        }
        confirm(qc, result)
        if (write.kind === 'create') notify(`Created ${result.issue.key}.`, 'success')
        if (write.kind === 'delete') notify(`Deleted ${write.issue.key}.`, 'success')
      },
      onError: (error) => {
        const label = write.kind === 'delete' ? `deletion of ${write.issue.key}`
          : write.kind === 'move' ? `move of ${write.issue.key}`
          : write.kind === 'edit' ? `${write.issue.key} ${Object.keys(write.patch)[0]}`
          : write.kind === 'comment' ? `comment on ${write.key}` : write.input.summary
        if (rejected(error)) {
          notify(`Could not save ${label}: ${errMsg(error)}`, 'error')
          return
        }
        notify(`Unconfirmed: ${label}. Check Jira before retrying. ${errMsg(error)}`, 'error')
        // Reconcile on the next focus/open, not via an immediate stale GET that
        // could erase a sibling comment confirmed alongside a dropped reply.
        if ('issue' in write) rememberWrite(qc, write.issue)
        const key = 'issue' in write ? write.issue.key : write.kind === 'comment' ? write.key : write.input.parentKey
        if (key) void qc.invalidateQueries({ queryKey: keys.issue(key), refetchType: 'none' })
        if (write.kind !== 'comment') {
          void qc.invalidateQueries({ queryKey: ['board'], refetchType: 'none' })
          void qc.invalidateQueries({ queryKey: ['search'], refetchType: 'none' })
        }
      },
    })
    void mutation.execute(write).then(() => cache.remove(mutation), () => { /* Reported by onError. */ })
    return true
  }
  return { submit, dismiss }
}
