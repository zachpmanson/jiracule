import { useCallback, useEffect, useRef, useState } from 'react'
import { useDroppable } from '@dnd-kit/core'
import type { Column as ColumnType, Issue, StatusRef } from '../types'
import { useLaneIssues } from '../queries'
import { changeLane, type Change } from '../intent'
import { Card, type CardOrigin } from './Card'

// Each status is a drop target, including its label and empty space. Only the
// body scrolls, so the target stays identifiable while paging through cards.
function Lane({
  boardId,
  status,
  stacked,
  assigneeId,
  changes,
  onTotal,
  onDelete,
  onOpen,
}: {
  boardId: string
  status: StatusRef
  stacked: boolean
  assigneeId?: string
  changes: Change[]
  onTotal: (laneId: string, total: number | null) => void
  onDelete: (issue: Issue) => void
  onOpen: (origin: CardOrigin) => void
}) {
  const statusIds = [status.id]
  const { data, error, refetch, fetchNextPage, hasNextPage, isFetching, isFetchingNextPage, isLoading } = useLaneIssues(
    boardId,
    statusIds,
    assigneeId,
  )
  const pages = changes.reduce((pages, change) => changeLane(pages, change, statusIds, assigneeId), data?.pages ?? [])
  const issues = pages.flatMap((page) => page.issues)
  const total = pages[0]?.total ?? null

  const { setNodeRef, isOver } = useDroppable({
    id: status.id,
    data: { status },
  })

  // Report the lane's total up to the column (for its header badge).
  useEffect(() => onTotal(status.id, total), [status.id, total, onTotal])

  // Infinite scroll: observe a sentinel at the bottom of the (scrolling)
  // lane body and fetch the next page as it comes into view.
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const root = bodyRef.current
    const target = sentinelRef.current
    if (!root || !target || !hasNextPage || isFetching) return
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) void fetchNextPage({ cancelRefetch: false })
      },
      { root, rootMargin: '120px' },
    )
    obs.observe(target)
    return () => obs.disconnect()
  }, [hasNextPage, isFetching, fetchNextPage, issues.length])

  return (
    <div ref={setNodeRef} className={`lane${isOver ? ' over' : ''}`}>
      {stacked && (
        <div className="lane-label">
          <span>{status.name}</span>
          <span className="count">{total ?? '…'}</span>
        </div>
      )}
      <div ref={bodyRef} className="lane-body" data-lane={status.id}>
        {isLoading && <div className="lane-note">Loading…</div>}
        {error && <button onClick={() => void refetch()}>Retry loading issues</button>}
        {!isLoading && !error && issues.length === 0 && <div className="lane-note">No issues</div>}
        {issues.map((issue) => (
          <Card
            key={issue.key}
            issue={issue}
            onDelete={onDelete}
            onOpen={onOpen}
          />
        ))}
        <div ref={sentinelRef} className="lane-sentinel" />
        {isFetchingNextPage && <div className="lane-note">Loading more…</div>}
      </div>
    </div>
  )
}

export function Column({
  boardId,
  column,
  assigneeId,
  changes,
  onDelete,
  onOpen,
}: {
  boardId: string
  column: ColumnType
  assigneeId?: string
  changes: Change[]
  onDelete: (issue: Issue) => void
  onOpen: (origin: CardOrigin) => void
}) {
  // Jira can omit names for statuses outside the current project. Never lose
  // a mapped status (or its issues) just because its name wasn't resolved.
  const stacked = column.statusIds.length > 1
  const statuses = column.statusIds.map((id) => column.statuses?.find((s) => s.id === id) ?? {
    id, name: stacked ? `Status ${id}` : column.name,
  })
  const single = !stacked && statuses[0]

  // Each lane reports its total; the header shows their sum (… until known).
  const [totals, setTotals] = useState<Record<string, number | null>>({})
  const reportTotal = useCallback((laneId: string, total: number | null) => {
    setTotals((prev) => (prev[laneId] === total ? prev : { ...prev, [laneId]: total }))
  }, [])
  const known = statuses.map(({ id }) => totals[id]).filter((t): t is number => t != null)
  const columnTotal = known.length ? known.reduce((a, b) => a + b, 0) : null

  return (
    <div className="column">
      <div className="column-header">
        <div className="column-header-top">
          <span>{column.name}</span>
          <span className="count">{columnTotal ?? '…'}</span>
        </div>
        {single && single.name.toLowerCase() !== column.name.toLowerCase() && (
          <span className="self-start bg-line text-muted rounded-[4px] px-1.5 py-px text-[10px] font-semibold tracking-[0.02em] normal-case">
            {single.name}
          </span>
        )}
      </div>
      <div className="column-body">
        {statuses.map((status) => (
          <Lane
            key={status.id}
            boardId={boardId}
            status={status}
            stacked={stacked}
            assigneeId={assigneeId}
            changes={changes}
            onTotal={reportTotal}
            onDelete={onDelete}
            onOpen={onOpen}
          />
        ))}
      </div>
    </div>
  )
}
