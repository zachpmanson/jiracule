import { useState } from 'react'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import type { Column as ColumnType, Issue, StatusRef } from '../types'
import { useChanges, useSubmit } from '../writes'
import { useBoards } from '../queries'
import { useCardMotion } from './useCardMotion'
import { CardOverlay, type CardOrigin } from './Card'
import { Column } from './Column'

type DragData = { issue: Issue }
type DropData = { status: StatusRef }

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
  onDelete: (issue: Issue) => void
  onOpen: (origin: CardOrigin) => void
}) {
  const { submit } = useSubmit()
  const project = useBoards().data?.find((board) => board.id === boardId)?.projectKey
  const changes = useChanges().filter(({ issue }) => issue.key.split('-')[0] === project)
  const [activeIssue, setActiveIssue] = useState<Issue | null>(null)
  const { board, drop } = useCardMotion(boardId, assigneeId)

  // A small activation distance so clicking a card / its delete button doesn't
  // start a drag.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

  function onDragStart(e: DragStartEvent) {
    const issue = (e.active.data.current as DragData | undefined)?.issue ?? null
    setActiveIssue(issue)
  }

  // Project the drop immediately, then let Jira resolve the workflow transition.
  function onDragEnd(e: DragEndEvent) {
    setActiveIssue(null)
    if (!e.over) return
    const active = e.active.data.current as DragData | undefined
    const target = e.over.data.current as DropData | undefined
    if (!active || !target || target.status.id === active.issue.statusId) return
    const { issue } = active
    // Start the transition at the pointer's release position, not the dimmed source.
    const point = e.active.rect.current.translated
    if (point) drop.current = { key: issue.key, point, time: performance.now() }
    submit({ kind: 'move', issue, statusIds: [target.status.id], statusName: target.status.name })
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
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
            changes={changes}
            onDelete={onDelete}
            onOpen={onOpen}
          />
        ))}
      </div>
      {/* Only the board animates the drop; dnd-kit would fly back to the source. */}
      <DragOverlay dropAnimation={null}>
        {activeIssue ? <CardOverlay issue={activeIssue} /> : null}
      </DragOverlay>
    </DndContext>
  )
}
