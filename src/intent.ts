import type { Assignee, CreateIssueInput, Issue, IssueDetail, LanePage } from './types'

export type Edit =
  | { summary: string }
  | { description: string }
  | { labels: string[] }
  | { parent: Issue['parent'] }
  | { priority: string }
  | { assignee: Assignee | undefined }

export type Write =
  | { kind: 'create'; input: CreateIssueInput; boardId?: string; subtask?: boolean; assignee?: Assignee }
  | { kind: 'comment'; key: string; body: string; author?: Assignee }
  | { kind: 'edit'; issue: Issue; patch: Edit }
  | { kind: 'move'; issue: Issue; statusIds: string[]; statusName: string; transitionId?: string }
  | { kind: 'delete'; issue: Issue }

export class WriteRejected extends Error {}

// Error.message survives the server-function boundary, unlike custom Error
// properties. Keep the RPC success payloads compatible with already open tabs.
const refusal = 'Jira rejected the request: '
export function jiraErrorMessage(status: number, message: string) {
  return status >= 400 && status < 500 && status !== 408 ? refusal + message : `Jira HTTP ${status}: ${message}`
}

export function isJiraRefusal(message: string) {
  return message.startsWith(refusal)
}

export type Submission = {
  id: number
  write: Write
  queued: boolean
  error: 'rejected' | 'unconfirmed' | null
}

// A queued change can already be visible. Label the latest intent for this
// field, even if a different write on the same issue is still in flight.
export function pendingLabel(entries: Submission[], key: string, field?: keyof IssueDetail) {
  const entry = entries.filter(({ write, error }) => {
    if (error || !('issue' in write) || write.issue.key !== key) return false
    if (!field) return true
    return write.kind === 'move' ? field === 'statusId' : write.kind === 'edit' && field in write.patch
  }).at(-1)
  if (!entry) return null
  if (entry.queued) return 'Queued…'
  if (entry.write.kind === 'delete') return 'Deleting…'
  return entry.write.kind === 'move' ? 'Moving…' : 'Saving…'
}

export function progressLabel({ write, queued }: Submission) {
  let action: string
  switch (write.kind) {
    case 'create': action = `Creating ${write.subtask ? 'subtask' : 'issue'} in ${write.input.parentKey ?? write.input.projectKey}`; break
    case 'comment': action = `Adding comment to ${write.key}`; break
    case 'edit': action = `Saving ${write.issue.key} ${Object.keys(write.patch)[0]}`; break
    case 'move': action = `Moving ${write.issue.key}`; break
    case 'delete': action = `Deleting ${write.issue.key}`; break
  }
  return `${queued ? 'Queued: ' : ''}${action}…`
}

// Only project the fields owned by this write. Never restore an old snapshot of
// a whole issue or lane: it could erase another submission that has since won.
export type Change = {
  issue: Issue
  patch?: Partial<IssueDetail>
  deleted?: boolean
  created?: boolean
  parentKey?: string
}

export function pendingChange(write: Write): Change | undefined {
  switch (write.kind) {
    case 'delete': return { issue: write.issue, deleted: true }
    case 'edit': return { issue: write.issue, patch: write.patch }
    case 'move': return { issue: write.issue, patch: { statusId: write.statusIds[0], statusName: write.statusName } }
    // Drafts have separate rows, not fabricated Jira IDs.
    default: return undefined
  }
}

export function changeList<T extends Issue>(issues: T[], change: Change): T[] {
  const index = issues.findIndex((issue) => issue.key === change.issue.key)
  if (index < 0) return issues
  if (change.deleted) return issues.filter((_, i) => i !== index)
  if (!change.patch) return issues
  return issues.map((issue, i) => i === index ? { ...issue, ...change.patch } : issue)
}

export function changeDetail(detail: IssueDetail, change: Change): IssueDetail {
  const { issue, patch } = change
  if (detail.key === issue.key) return patch ? { ...detail, ...patch } : detail
  const reparent = patch && 'parent' in patch
  const movedAway = reparent && patch.parent?.key !== detail.key
  let subtasks = changeList(detail.subtasks, movedAway ? { issue, deleted: true } : change)
  const added = (change.created && change.parentKey === detail.key) ||
    (reparent && !movedAway && 'isSubtask' in issue && issue.isSubtask)
  if (added && !subtasks.some((s) => s.key === issue.key)) subtasks = [...subtasks, issue]
  if (detail.parent?.key === issue.key && (change.deleted || patch?.summary)) {
    return { ...detail, parent: change.deleted ? undefined : { ...detail.parent, summary: patch?.summary } }
  }
  return subtasks === detail.subtasks ? detail : { ...detail, subtasks }
}

// Used for both the pending view and the confirmed cache. A move within a
// pooled lane shouldn't reorder a card or double-count a page boundary.
export function changeLane<T extends LanePage>(pages: T[], change: Change, statuses: string[], assignee?: string): T[] {
  const { issue, patch } = change
  const current = pages.flatMap((page) => page.issues).find((card) => card.key === issue.key)
  const card = { ...(current ?? issue), ...patch }
  const canEnter = change.created || (patch && ('statusId' in patch || (assignee && 'assignee' in patch)))
  const belongs = !change.deleted && statuses.includes(card.statusId) &&
    (!assignee || card.assignee?.accountId === assignee)
  if (!current && (!canEnter || !belongs)) return pages
  const delta = Number(belongs) - Number(!!current)
  return pages.map((page, i) => {
    const issues = !current && i === 0 ? [card, ...page.issues]
      : changeList(page.issues, { ...change, deleted: !belongs })
    const total = !i && page.total != null ? Math.max(0, page.total + delta) : page.total
    return { ...page, issues, total }
  })
}
