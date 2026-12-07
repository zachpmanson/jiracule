import { useCallback, useEffect, useRef, useState } from 'react'
import { useDroppable } from '@dnd-kit/core'
import type { Column as ColumnType } from '../types'
import { useLaneIssues, type StatusVars } from '../queries'
import { errMsg } from '../util'
import { Card } from './Card'

// A Lane is a single droppable region targeting one status (or, for a pooled
// Agile column, a set of statuses that all drop onto the first one). It owns its
// own paginated query and infinite-scroll trigger, and reports its total up so
// the column header can sum its lanes. `label` shows only when a column stacks
// more than one status.
function Lane({
  boardId,
  laneId,
  statusIds,
  dropStatusId,
  label,
  assigneeId,
  moves,
  onTotal,
  onDelete,
  onOpen,
}: {
  boardId: string
  laneId: string
  statusIds: string[]
  dropStatusId: string
  label?: string
  assigneeId?: string
  moves: StatusVars[]
  onTotal: (laneId: string, total: number | null) => void
  onDelete: (key: string) => void
  onOpen: (key: string) => void
}) {
  const { data, error, fetchNextPage, hasNextPage, isFetching, isFetchingNextPage, isLoading } = useLaneIssues(
    boardId,
    statusIds,
    assigneeId,
  )
  const pending = new Set(moves.map((move) => move.issue.key))
  let issues = data?.pages.flatMap((page) => page.issues) ?? []
  let total = data?.pages[0]?.total ?? null
  // Draw only the pending card in its proposed lane. The underlying Jira pages
  // stay intact, so a failed write can't undo changes to any other card.
  for (const move of moves) {
    if (!('targetStatusIds' in move) || move.boardId !== boardId) continue
    const belongs = statusIds.includes(move.targetStatusIds[0]) &&
      (assigneeId == null || move.issue.assignee?.accountId === assigneeId)
    const present = issues.some((card) => card.key === move.issue.key)
    if (present === belongs) continue
    issues = belongs
      ? [move.issue, ...issues]
      : issues.filter((card) => card.key !== move.issue.key)
    if (total != null) total = Math.max(0, total + (belongs ? 1 : -1))
  }

  const { setNodeRef, isOver } = useDroppable({
    id: dropStatusId,
    data: { statusIds },
  })

  // Report the lane's total up to the column (for its header badge).
  useEffect(() => onTotal(laneId, total), [laneId, total, onTotal])

  // Infinite scroll: observe a sentinel at the bottom of the (scrolling)
  // lane body and fetch the next page as it comes into view.
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  const setBodyRef = (el: HTMLDivElement | null) => {
    bodyRef.current = el
    setNodeRef(el)
  }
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
    <div className={`lane${isOver ? ' over' : ''}`}>
      {label && (
        <div className="lane-label">
          <span>{label}</span>
          <span className="count">{total ?? '…'}</span>
        </div>
      )}
      <div ref={setBodyRef} className="lane-body" data-lane={dropStatusId}>
        {isLoading && <div className="lane-note">Loading…</div>}
        {error && <div className="lane-note error">{errMsg(error)}</div>}
        {!isLoading && !error && issues.length === 0 && <div className="lane-note">No issues</div>}
        {issues.map((issue) => (
          <Card
            key={issue.key}
            issue={issue}
            pending={pending.has(issue.key)}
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
  moves,
  onDelete,
  onOpen,
}: {
  boardId: string
  column: ColumnType
  assigneeId?: string
  moves: StatusVars[]
  onDelete: (key: string) => void
  onOpen: (key: string) => void
}) {
  // Stack lanes only when a non-pooled column exposes more than one named status
  // (Jira Work Management). Otherwise render one pooled lane whose drop target is
  // the column's primary status (Agile columns / single-status columns).
  const stacked = !column.pooled && (column.statuses?.length ?? 0) > 1

  // For a pooled column, surface the statuses it incorporates as header chips —
  // its name often differs from (and hides) the statuses mapped into it. Skip a
  // lone status whose name just repeats the column name (no new information).
  const pooledNames = column.pooled ? (column.statuses?.map((s) => s.name) ?? []) : []
  const statusChips =
    pooledNames.length === 1 && pooledNames[0].toLowerCase() === column.name.toLowerCase()
      ? []
      : pooledNames

  // Each lane reports its total; the header shows their sum (… until known).
  const [totals, setTotals] = useState<Record<string, number | null>>({})
  const reportTotal = useCallback((laneId: string, total: number | null) => {
    setTotals((prev) => (prev[laneId] === total ? prev : { ...prev, [laneId]: total }))
  }, [])
  const known = Object.values(totals).filter((t): t is number => t != null)
  const columnTotal = known.length ? known.reduce((a, b) => a + b, 0) : null

  return (
    <div className="column">
      <div className="column-header">
        <div className="column-header-top">
          <span>{column.name}</span>
          <span className="count">{columnTotal ?? '…'}</span>
        </div>
        {statusChips.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {statusChips.map((name) => (
              <span
                key={name}
                className="bg-line text-muted rounded-[4px] px-1.5 py-px text-[10px] font-semibold tracking-[0.02em] normal-case"
              >
                {name}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="column-body">
        {stacked ? (
          column.statuses!.map((s) => (
            <Lane
              key={s.id}
              boardId={boardId}
              laneId={s.id}
              statusIds={[s.id]}
              dropStatusId={s.id}
              label={s.name}
              assigneeId={assigneeId}
              moves={moves}
              onTotal={reportTotal}
              onDelete={onDelete}
              onOpen={onOpen}
            />
          ))
        ) : (
          <Lane
            boardId={boardId}
            laneId="pooled"
            statusIds={column.statusIds}
            dropStatusId={column.statusIds[0]}
            assigneeId={assigneeId}
            moves={moves}
            onTotal={reportTotal}
            onDelete={onDelete}
            onOpen={onOpen}
          />
        )}
      </div>
    </div>
  )
}
