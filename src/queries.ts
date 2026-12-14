import { useInfiniteQuery, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { NOT_AUTHENTICATED } from './auth-constants'
import type { Board, Issue } from './types'
import {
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
  searchIssues,
} from './server/jira.functions'

export const keys = {
  me: ['me'] as const,
  boards: ['boards'] as const,
  columns: (boardId: string) => ['boards', boardId, 'columns'] as const,
  boardAssignees: (projectKey: string) => ['boards', projectKey, 'assignees'] as const,
  projectIssueTypes: (projectKey: string) => ['project', projectKey, 'issueTypes'] as const,
  lanes: (boardId: string) => ['board', boardId, 'lane'] as const,
  laneIssues: (boardId: string, statusIds: string[], assigneeId?: string) =>
    ['board', boardId, 'lane', [...statusIds].sort().join(','), assigneeId ?? 'all'] as const,
  issue: (issueKey: string) => ['issue', issueKey] as const,
  assignable: (issueKey: string) => ['issue', issueKey, 'assignable'] as const,
  transitions: (issueKey: string) => ['issue', issueKey, 'transitions'] as const,
  search: (q: string, boardId?: string, jql?: boolean) => ['search', q, boardId, jql] as const,
  priorities: ['priorities'] as const,
  labelSuggest: (q: string) => ['labels', 'suggest', q] as const,
}

// Jira search is eventually consistent. Ask it to reconcile recent writes by
// numeric ID, including creates, edits and deletes, not just workflow moves.
const recentWrites = ['recent-writes'] as const
type RecentWrite = { id: number; project: string; expires: number }

function recentIds(qc: QueryClient, project?: string) {
  const now = Date.now()
  return (qc.getQueryData<RecentWrite[]>(recentWrites) ?? [])
    .filter((write) => write.project === project && write.expires > now)
    .map((write) => write.id)
    .slice(-50)
}

export function rememberWrite(qc: QueryClient, issue: Issue) {
  const id = Number(issue.id)
  if (!Number.isSafeInteger(id) || id <= 0) return
  const now = Date.now()
  qc.setQueryData<RecentWrite[]>(recentWrites, (current) => [
    ...(current ?? []).filter((write) => write.id !== id && write.expires > now),
    { id, project: issue.key.split('-')[0], expires: now + 120_000 },
  ].slice(-100))
}

export function useIssueDetail(issueKey: string | null) {
  const qc = useQueryClient()
  return useQuery({
    queryKey: keys.issue(issueKey ?? ''),
    queryFn: () => getIssueDetail({ data: {
      issueKey: issueKey!,
      reconcileIds: recentIds(qc, issueKey!.split('-')[0]),
    } }),
    enabled: !!issueKey,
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

export function usePriorities() {
  return useQuery({
    queryKey: keys.priorities,
    queryFn: () => getPriorities(),
    staleTime: 5 * 60_000,
  })
}

export function useLabelSuggestions(query: string) {
  return useQuery({
    queryKey: keys.labelSuggest(query),
    queryFn: () => getLabelSuggestions({ data: { query } }),
    enabled: query.trim().length > 0,
  })
}

export function useIssueTransitions(issueKey: string | null) {
  return useQuery({
    queryKey: keys.transitions(issueKey ?? ''),
    queryFn: () => getIssueTransitions({ data: { issueKey: issueKey! } }),
    enabled: !!issueKey,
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

type LaneCursor = { cursor: string; reconcileIds: number[] }

export function useLaneIssues(boardId: string, statusIds: string[], assigneeId?: string) {
  const qc = useQueryClient()
  return useInfiniteQuery({
    queryKey: keys.laneIssues(boardId, statusIds, assigneeId),
    queryFn: async ({ pageParam }) => {
      // Keep the same IDs on every page of a cursor chain. A refetch starts a
      // new chain from page one and snapshots the then-current IDs.
      const projectKey = qc.getQueryData<Board[]>(keys.boards)?.find((board) => board.id === boardId)?.projectKey
      const reconcileIds = pageParam?.reconcileIds ?? recentIds(qc, projectKey)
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

export function issueTypesQuery(projectKey: string) {
  return {
    queryKey: keys.projectIssueTypes(projectKey),
    queryFn: () => getProjectIssueTypes({ data: { projectKey } }),
    staleTime: 5 * 60_000,
  }
}

export function useSearch(q: string, boardId?: string, jql?: boolean) {
  return useQuery({
    queryKey: keys.search(q, boardId, jql),
    queryFn: () => searchIssues({ data: { q, boardId, jql } }),
    enabled: q.trim().length > 0,
    retry: false,
  })
}
