import { useRef, useState } from 'react'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import type { Column as ColumnType, Issue } from '../types'
import { useMoveIssue, useStatusMoves } from '../queries'
import { useCardMotion } from './useCardMotion'
import { CardOverlay } from './Card'
import { Column } from './Column'

type DragData = { issue: Issue }
type DropData = { statusIds: string[] }

export function Board({
  boardId,
  columns,
  assigneeId,
  onDelete,
  onOpen,
}: {
  boardId: string
  columns: ColumnType[]
  assigneeId?: string
  onDelete: (key: string) => void
  onOpen: (key: string) => void
}) {
  const move = useMoveIssue()
  const pending = useStatusMoves()
  const [activeIssue, setActiveIssue] = useState<Issue | null>(null)
  const suppressMotion = useRef(new Map<string, symbol>())
  const board = useCardMotion(boardId, assigneeId, suppressMotion)

  // A small activation distance so clicking a card / its delete button doesn't
  // start a drag.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

  function onDragStart(e: DragStartEvent) {
    const issue = (e.active.data.current as DragData | undefined)?.issue ?? null
    setActiveIssue(issue)
  }

  // A drop target carries its lane's query key and destination status. Dropping
  // moves the issue to that status via a workflow transition and shuffles the
  // lane caches optimistically.
  function onDragEnd(e: DragEndEvent) {
    setActiveIssue(null)
    if (!e.over) return
    const active = e.active.data.current as DragData | undefined
    const target = e.over.data.current as DropData | undefined
    if (!active || !target) return
    // A pooled lane represents every status it maps, not just its first.
    if (target.statusIds.includes(active.issue.statusId)) return
    const { issue } = active
    if (pending.some((request) => request.issue.key === issue.key)) return
    const drag = Symbol()
    suppressMotion.current.set(issue.key, drag)
    void move.mutateAsync({ issue, targetStatusIds: target.statusIds, boardId })
      .catch(() => { /* The mutation reports the failure in a toast. */ })
      .finally(() => {
        // Let the rollback/confirmation render before allowing later non-drag motion.
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (suppressMotion.current.get(issue.key) === drag) suppressMotion.current.delete(issue.key)
        }))
      })
  }

  return (
    <DndContext
      sensors={sensors}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setActiveIssue(null)}
    >
      <div className="board" ref={board}>
        {columns.map((c, i) => (
          // Key by position, not name: a board can legitimately have two
          // columns with the same name (e.g. two "Backlog" columns).
          <Column
            key={i}
            boardId={boardId}
            column={c}
            assigneeId={assigneeId}
            moves={pending}
            onDelete={onDelete}
            onOpen={onOpen}
          />
        ))}
      </div>
      {/* No drop animation: the card shouldn't fly back to its origin — the
          optimistic move drops it straight into the target lane. */}
      <DragOverlay dropAnimation={null}>
        {activeIssue ? <CardOverlay issue={activeIssue} /> : null}
      </DragOverlay>
    </DndContext>
  )
}
