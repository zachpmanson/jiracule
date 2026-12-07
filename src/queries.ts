import {
  useInfiniteQuery,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryKey,
} from '@tanstack/react-query'
import { NOT_AUTHENTICATED } from './auth-constants'
import { useToast } from './components/Toasts'
import { errMsg } from './util'
import type { Board, CreateIssueInput, Issue, LanePage, Transition } from './types'
import {
  addIssueComment,
  createIssue,
  deleteIssue,
  getAssignableUsers,
  getBoardAssignees,
  getBoardColumns,
  getBoards,
  getIssueDetail,
  getProjectIssueTypes,
  getIssueTransitions,
  getLabelSuggestions,
  getLaneIssues,
  getMe,
  getPriorities,
  moveIssue,
  searchIssues,
  transitionIssue,
  updateIssueAssignee,
  updateIssueDescription,
  updateIssueLabels,
  updateIssueParent,
  updateIssuePriority,
  updateIssueSummary,
} from './server/jira.functions'

export const keys = {
  me: ['me'] as const,
  boards: ['boards'] as const,
  columns: (boardId: string) => ['boards', boardId, 'columns'] as const,
  boardAssignees: (projectKey: string) => ['boards', projectKey, 'assignees'] as const,
  projectIssueTypes: (projectKey: string) => ['project', projectKey, 'issueTypes'] as const,
  // Prefix matching every lane query of a board (for bulk invalidation).
  lanes: (boardId: string) => ['board', boardId, 'lane'] as const,
  // A single lane's paginated issues. statusIds are sorted so the key is stable
  // regardless of column ordering; assigneeId keys the active filter.
  laneIssues: (boardId: string, statusIds: string[], assigneeId?: string) =>
    ['board', boardId, 'lane', [...statusIds].sort().join(','), assigneeId ?? 'all'] as const,
  issue: (issueKey: string) => ['issue', issueKey] as const,
  assignable: (issueKey: string) => ['issue', issueKey, 'assignable'] as const,
  transitions: (issueKey: string) => ['issue', issueKey, 'transitions'] as const,
  search: (q: string, boardId?: string, jql?: boolean) => ['search', q, boardId, jql] as const,
  priorities: ['priorities'] as const,
  labelSuggest: (q: string) => ['labels', 'suggest', q] as const,
}

// Refresh a single issue's detail plus every board (a mutated field — summary,
// assignee, status — also shows on board cards). Shared by the field-editing
// mutations below so their invalidation can't drift apart. The lane card
// queries live under the ['board', …] prefix (see keys.lanes), so refetch those
// too. Jira's search index can lag a field edit, so refresh again after a delay.
// Status changes have their own read-after-write reconciliation below.
function invalidateIssueAndBoards(qc: ReturnType<typeof useQueryClient>, issueKey: string) {
  qc.invalidateQueries({ queryKey: keys.issue(issueKey) })
  qc.invalidateQueries({ queryKey: keys.boards })
  qc.invalidateQueries({ queryKey: ['board'] })
  setTimeout(() => qc.invalidateQueries({ queryKey: ['board'] }), RECONCILE_DELAY_MS)
}

export function useIssueDetail(issueKey: string | null) {
  const qc = useQueryClient()
  return useQuery({
    queryKey: keys.issue(issueKey ?? ''),
    queryFn: () => getIssueDetail({ data: {
      issueKey: issueKey!,
      reconcileIds: recentStatusIds(qc, issueKey!.split('-')[0]),
    } }),
    enabled: !!issueKey,
  })
}

export function useUpdateDescription(issueKey: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (description: string) =>
      updateIssueDescription({ data: { issueKey, description } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.issue(issueKey) }),
  })
}

export function useUpdateSummary(issueKey: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (summary: string) => updateIssueSummary({ data: { issueKey, summary } }),
    onSuccess: () => invalidateIssueAndBoards(qc, issueKey),
  })
}

export function useAssignableUsers(issueKey: string | null) {
  return useQuery({
    queryKey: keys.assignable(issueKey ?? ''),
    queryFn: () => getAssignableUsers({ data: { issueKey: issueKey! } }),
    enabled: !!issueKey,
    staleTime: 5 * 60_000,
  })
}

// Reassigns the issue, then refreshes the issue and the board (assignee shows on
// cards and drives the assignee filter).
export function useUpdateAssignee(issueKey: string) {
  const qc = useQueryClient()
  const notify = useToast()
  return useMutation({
    mutationFn: (accountId: string | null) =>
      updateIssueAssignee({ data: { issueKey, accountId } }),
    onError: (error) => notify(`Could not change assignee for ${issueKey}: ${errMsg(error)}`, 'error'),
    onSuccess: () => invalidateIssueAndBoards(qc, issueKey),
  })
}

// Like useUpdateAssignee, but for a subtask edited from within its parent's
// detail: also refreshes the parent so the subtask row reflects the change.
export function useUpdateSubtaskAssignee(subtaskKey: string, parentKey: string) {
  const qc = useQueryClient()
  const notify = useToast()
  return useMutation({
    mutationFn: (accountId: string | null) =>
      updateIssueAssignee({ data: { issueKey: subtaskKey, accountId } }),
    onError: (error) => notify(`Could not change assignee for ${subtaskKey}: ${errMsg(error)}`, 'error'),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.issue(parentKey) })
      invalidateIssueAndBoards(qc, subtaskKey)
    },
  })
}

// Sets (or clears) the issue's parent, then refreshes the issue and the board.
export function useUpdateParent(issueKey: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (parentKey: string | null) => updateIssueParent({ data: { issueKey, parentKey } }),
    onSuccess: () => invalidateIssueAndBoards(qc, issueKey),
  })
}

// Sets the issue's priority, then refreshes the issue and the board (priority
// shows on cards).
export function useUpdatePriority(issueKey: string) {
  const qc = useQueryClient()
  const notify = useToast()
  return useMutation({
    mutationFn: (priorityName: string) => updateIssuePriority({ data: { issueKey, priorityName } }),
    onError: (error) => notify(`Could not change priority for ${issueKey}: ${errMsg(error)}`, 'error'),
    onSuccess: () => invalidateIssueAndBoards(qc, issueKey),
  })
}

// Replaces the issue's labels. Labels aren't shown on cards, so only the issue
// detail needs refreshing (mirrors useUpdateDescription).
export function useUpdateLabels(issueKey: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (labels: string[]) => updateIssueLabels({ data: { issueKey, labels } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.issue(issueKey) }),
  })
}

// The instance's priority scheme, for the priority dropdown. Rarely changes.
export function usePriorities() {
  return useQuery({
    queryKey: keys.priorities,
    queryFn: () => getPriorities(),
    staleTime: 5 * 60_000,
  })
}

// Label autocomplete suggestions, keyed by the (debounced) query. Only runs
// once the caller has typed something.
export function useLabelSuggestions(query: string) {
  return useQuery({
    queryKey: keys.labelSuggest(query),
    queryFn: () => getLabelSuggestions({ data: { query } }),
    enabled: query.trim().length > 0,
  })
}

export function useAddComment(issueKey: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: string) => addIssueComment({ data: { issueKey, body } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.issue(issueKey) }),
  })
}

export function useIssueTransitions(issueKey: string | null) {
  return useQuery({
    queryKey: keys.transitions(issueKey ?? ''),
    queryFn: () => getIssueTransitions({ data: { issueKey: issueKey! } }),
    enabled: !!issueKey,
  })
}

// Applies a specific workflow transition, then refreshes the issue and the
// board (status shows on cards too).
export function useTransitionIssue(boardId?: string, parentKey?: string) {
  const qc = useQueryClient()
  const notify = useToast()
  return useMutation({
    mutationKey: issueStatusMutation,
    mutationFn: ({ issue, transition }: { issue: Issue; transition: Transition }) =>
      transitionIssue({ data: { issueKey: issue.key, transitionId: transition.id, statusId: transition.toStatusId } }),
    onError: (error, { issue }) => notify(`Could not change status for ${issue.key}: ${errMsg(error)}`, 'error'),
    onSuccess: (result, { issue, transition }) => confirmStatusMove(qc, boardId, issue, result, transition.toStatusName, parentKey),
  })
}

export function useMe() {
  return useQuery({
    queryKey: keys.me,
    queryFn: () => getMe(),
    staleTime: Infinity,
    retry: (failureCount, error) => error.message !== NOT_AUTHENTICATED && failureCount < 1,
  })
}

export function useBoards() {
  return useQuery({ queryKey: keys.boards, queryFn: () => getBoards(), staleTime: 5 * 60_000 })
}

export function useBoardColumns(boardId: string) {
  return useQuery({
    queryKey: keys.columns(boardId),
    queryFn: () => getBoardColumns({ data: { boardId } }),
    staleTime: 5 * 60_000,
  })
}

// One lane's issues, paginated. assigneeId (undefined = all) narrows the query
// server-side. Callers flatten `data.pages` for rendering and read the first
// page's `total` for the count badge.
type LaneCursor = { cursor: string; reconcileIds: number[] }

export function useLaneIssues(boardId: string, statusIds: string[], assigneeId?: string) {
  const qc = useQueryClient()
  return useInfiniteQuery({
    queryKey: keys.laneIssues(boardId, statusIds, assigneeId),
    queryFn: async ({ pageParam }) => {
      // Keep the same IDs on every page of a cursor chain. A refetch starts a
      // new chain from page one and snapshots the then-current IDs.
      const projectKey = qc.getQueryData<Board[]>(keys.boards)?.find((board) => board.id === boardId)?.projectKey
      const reconcileIds = pageParam?.reconcileIds ?? recentStatusIds(qc, projectKey)
      const page = await getLaneIssues({ data: { boardId, statusIds, assigneeId, cursor: pageParam?.cursor, reconcileIds } })
      return { ...page, reconcileIds }
    },
    initialPageParam: undefined as LaneCursor | undefined,
    getNextPageParam: (last) => last.nextCursor ? { cursor: last.nextCursor, reconcileIds: last.reconcileIds } : undefined,
  })
}

export function useBoardAssignees(projectKey: string) {
  return useQuery({
    queryKey: keys.boardAssignees(projectKey),
    queryFn: () => getBoardAssignees({ data: { projectKey } }),
    enabled: !!projectKey,
    staleTime: 5 * 60_000,
  })
}

// Jira's /search/jql index lags a just-created issue by several seconds —
// longer than it lags a transition, and often past a single RECONCILE_DELAY_MS
// window — so one delayed refetch can miss the new card entirely and the column
// never updates until a manual reload. Refetch now, then a few more times with
// backoff, so a newly created issue/subtask reliably lands in its column.
const CREATE_RECONCILE_DELAYS_MS = [1200, 3000, 6000]
function reconcileNewIssue(qc: ReturnType<typeof useQueryClient>, boardId: string) {
  qc.invalidateQueries({ queryKey: keys.lanes(boardId) })
  for (const delay of CREATE_RECONCILE_DELAYS_MS)
    setTimeout(() => qc.invalidateQueries({ queryKey: keys.lanes(boardId) }), delay)
}

export function useCreateIssue(boardId: string) {
  const qc = useQueryClient()
  const notify = useToast()
  return useMutation({
    mutationFn: (input: CreateIssueInput) => createIssue({ data: input }),
    onSuccess: (issue) => {
      notify(`Created ${issue.key}.`, 'success')
      reconcileNewIssue(qc, boardId)
    },
  })
}

// A project's issue types, tagged with whether each is a subtask type. Used to
// discover the subtask-type name required to create a subtask.
export function useProjectIssueTypes(projectKey: string | null) {
  return useQuery({
    queryKey: keys.projectIssueTypes(projectKey ?? ''),
    queryFn: () => getProjectIssueTypes({ data: { projectKey: projectKey! } }),
    enabled: !!projectKey,
    staleTime: 5 * 60_000,
  })
}

// Creates a subtask under `parentKey`, then refreshes the parent's detail (so
// the subtask list updates) and the board (the subtask is also a card).
export function useCreateSubtask(parentKey: string, boardId?: string) {
  const qc = useQueryClient()
  const notify = useToast()
  return useMutation({
    mutationFn: (input: CreateIssueInput) => createIssue({ data: { ...input, parentKey } }),
    onSuccess: (issue) => {
      notify(`Created ${issue.key}.`, 'success')
      qc.invalidateQueries({ queryKey: keys.issue(parentKey) })
      if (boardId) reconcileNewIssue(qc, boardId)
    },
  })
}

// Deletes an issue and refreshes both the board and the given parent's detail
// (used when removing a subtask from the detail modal).
export function useDeleteSubtask(parentKey: string, boardId?: string) {
  const qc = useQueryClient()
  const notify = useToast()
  return useMutation({
    mutationFn: (issueKey: string) => deleteIssue({ data: { issueKey } }),
    onError: (error, issueKey) => notify(`Could not delete ${issueKey}: ${errMsg(error)}`, 'error'),
    onSuccess: (_data, issueKey) => {
      notify(`Deleted ${issueKey}.`, 'success')
      qc.invalidateQueries({ queryKey: keys.issue(parentKey) })
      if (boardId) qc.invalidateQueries({ queryKey: keys.lanes(boardId) })
    },
  })
}

export function useDeleteIssue(boardId: string) {
  const qc = useQueryClient()
  const notify = useToast()
  return useMutation({
    mutationFn: (issueKey: string) => deleteIssue({ data: { issueKey } }),
    onError: (error, issueKey) => notify(`Could not delete ${issueKey}: ${errMsg(error)}`, 'error'),
    onSuccess: (_data, issueKey) => {
      notify(`Deleted ${issueKey}.`, 'success')
      return qc.invalidateQueries({ queryKey: keys.lanes(boardId) })
    },
  })
}

// Generic field edits still use a delayed refresh. Status writes use Jira's
// stronger per-issue search read instead of relying on a timer for correctness.
const RECONCILE_DELAY_MS = 2500
const issueStatusMutation = ['issue-status'] as const
const recentStatusWrites = ['recent-status-writes'] as const
const STATUS_RECONCILE_MS = 2 * 60_000

type Client = ReturnType<typeof useQueryClient>
type LaneData = InfiniteData<LanePage & { reconcileIds: number[] }, LaneCursor | undefined>
type RecentStatusWrite = { id: number; project: string; expires: number }
type DragMove = { issue: Issue; targetStatusIds: string[]; boardId: string }
export type StatusVars = DragMove | { issue: Issue; transition: Transition }

function recentStatusIds(qc: Client, project?: string) {
  const now = Date.now()
  return (qc.getQueryData<RecentStatusWrite[]>(recentStatusWrites) ?? [])
    .filter((write) => write.project === project && write.expires > now)
    .map((write) => write.id)
    .slice(-50)
}

function rememberStatusWrite(qc: Client, project: string, issue: Issue) {
  const id = Number(issue.id)
  if (!Number.isSafeInteger(id) || id <= 0) return
  const now = Date.now()
  qc.setQueryData<RecentStatusWrite[]>(recentStatusWrites, (current) => [
    ...(current ?? []).filter((write) => write.id !== id && write.expires > now),
    { id, project, expires: now + STATUS_RECONCILE_MS },
  ].slice(-100))
}

function laneAllowsIssue(queryKey: QueryKey, issue: Issue) {
  const [, , , statusIds, assigneeId] = queryKey
  return typeof statusIds === 'string' && statusIds.split(',').includes(issue.statusId) &&
    (assigneeId === 'all' || issue.assignee?.accountId === assigneeId)
}

function patchLane(data: LaneData, issue: Issue, belongs: boolean): LaneData {
  const present = data.pages.some((page) => page.issues.some((card) => card.key === issue.key))
  if (!present && !belongs) return data
  return {
    ...data,
    pages: data.pages.map((page, i) => {
      let issues = page.issues
      if (!belongs) issues = issues.filter((card) => card.key !== issue.key)
      else if (present) issues = issues.map((card) => card.key === issue.key ? issue : card)
      else if (i === 0) issues = [issue, ...issues]
      const total = i === 0 && page.total != null
        ? Math.max(0, page.total + Number(belongs) - Number(present))
        : page.total
      return { ...page, issues, total }
    }),
  }
}

async function confirmStatusMove(
  qc: Client,
  boardId: string | undefined,
  oldIssue: Issue,
  result: { issue: Issue | null; statusId: string },
  statusName?: string,
  parentKey?: string,
) {
  const key = oldIssue.key
  const project = key.split('-')[0]
  rememberStatusWrite(qc, project, result.issue ?? oldIssue)
  const boards = qc.getQueryData<Board[]>(keys.boards)
  const boardIds = new Set((boards ?? []).filter((b) => b.projectKey === project).map((b) => b.id))
  if (!boards && boardId) boardIds.add(boardId)
  if (boardIds.size) {
    const lanes = { queryKey: ['board'], predicate: ({ queryKey }: { queryKey: QueryKey }) =>
      queryKey[2] === 'lane' && typeof queryKey[1] === 'string' && boardIds.has(queryKey[1]) }
    await qc.cancelQueries(lanes)
    // Update only this card, and only boards where this card was loaded. The
    // reconciled refetch below then supplies the server's ordering and pages.
    const entries = qc.getQueriesData<LaneData>(lanes)
    const latest = entries.flatMap(([, lane]) => lane?.pages.flatMap((page) => page.issues) ?? [])
      .find((card) => card.key === key) ?? oldIssue
    const issue = result.issue ?? {
      ...latest, statusId: result.statusId, statusName: statusName ?? latest.statusName,
    }
    const loadedBoards = new Set(entries.filter(([, lane]) =>
      lane?.pages.some((page) => page.issues.some((card) => card.key === key)),
    ).map(([laneKey]) => laneKey[1]))
    for (const [laneKey, lane] of entries) {
      if (lane && loadedBoards.has(laneKey[1])) {
        qc.setQueryData(laneKey, patchLane(lane, issue, laneAllowsIssue(laneKey, issue)))
      }
    }
    void qc.invalidateQueries(lanes)
  }
  void qc.invalidateQueries({ queryKey: keys.transitions(key) })
  void qc.invalidateQueries({ queryKey: keys.issue(key), exact: true })
  if (parentKey) void qc.invalidateQueries({ queryKey: keys.issue(parentKey), exact: true })
}

export function useStatusMoves() {
  return useMutationState({
    filters: { mutationKey: issueStatusMutation, status: 'pending' },
    select: (mutation) => mutation.state.variables as StatusVars | undefined,
  }).filter((move): move is StatusVars => !!move)
}

export function useMoveIssue() {
  const qc = useQueryClient()
  const notify = useToast()
  return useMutation({
    mutationKey: issueStatusMutation,
    mutationFn: ({ issue, targetStatusIds }: DragMove) => moveIssue({ data: { issueKey: issue.key, targetStatusIds } }),
    onError: (error, { issue }) => notify(`Could not move ${issue.key}: ${errMsg(error)}`, 'error'),
    onSuccess: (result, { issue, boardId }) => confirmStatusMove(qc, boardId, issue, result),
  })
}

export function useSearch(q: string, boardId?: string, jql?: boolean) {
  return useQuery({
    queryKey: keys.search(q, boardId, jql),
    queryFn: () => searchIssues({ data: { q, boardId, jql } }),
    enabled: q.trim().length > 0,
    // JQL is easy to get wrong; don't hammer Jira with retries on a 400.
    retry: false,
  })
}
