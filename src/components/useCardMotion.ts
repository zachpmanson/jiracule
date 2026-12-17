import { useLayoutEffect, useRef } from 'react'

type Position = { left: number; top: number }
type Placement = { lane: HTMLElement; top: number; removedAt?: number }
type Move = { card: HTMLElement; dx: number; dy: number; changedLane: boolean }

const MOVE_WINDOW_MS = 600

// React has already committed the new layout. Put just the moving cards at
// their previous positions for the old snapshot, then let them settle into
// their real slots. No Jira request or React render waits for the animation.
function transitionCards(moves: Move[]) {
  for (const [i, { card, dx, dy, changedLane }] of moves.entries()) {
    card.style.viewTransitionName = `issue-${i}`
    if (changedLane) card.style.zIndex = '1' // Fly above cards making room.
    card.style.translate = `${dx}px ${dy}px`
  }
  const reset = () => {
    for (const { card } of moves) card.style.translate = ''
  }
  const transition = document.startViewTransition(reset)
  // Interrupted transitions reject ready, but still run the update callback.
  void transition.ready.catch(() => {})
  const clean = () => {
    for (const { card } of moves) {
      card.style.viewTransitionName = ''
      card.style.zIndex = ''
    }
    // A skipped transition's callbacks can run after the next move starts.
    moves = []
  }
  void transition.finished.then(clean)
  return () => {
    if (!moves.length) return
    transition.skipTransition()
    reset()
    clean()
  }
}

export function useCardMotion(boardId: string, assigneeId?: string) {
  const board = useRef<HTMLDivElement>(null)
  const drop = useRef<{ key: string; point: Position; time: number } | null>(null)
  useLayoutEffect(() => {
    const node = board.current
    if (!node) return
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const last = new Map<string, Placement>()
    let cancel: (() => void) | undefined
    const readPlacements = () => {
      if (!document.startViewTransition || document.hidden) {
        last.clear()
        drop.current = null
        return
      }
      const now = performance.now()
      const seen = new Set<string>()
      const moves: Move[] = []
      for (const card of node.querySelectorAll<HTMLElement>('[data-issue-key]')) {
        const key = card.dataset.issueKey!
        const lane = card.closest<HTMLElement>('[data-lane]')!
        const top = card.offsetTop
        seen.add(key)
        const previous = last.get(key)
        last.set(key, { lane, top })
        if (!previous || reduced.matches) continue
        if (previous.removedAt != null && now - previous.removedAt > MOVE_WINDOW_MS) continue
        // Lane-relative offsets keep scrolling from looking like a move.
        const changedLane = previous.lane !== lane
        if (!changedLane && previous.top === top) continue
        const to = lane.getBoundingClientRect()
        const y = to.top + top - lane.scrollTop
        if (y >= to.bottom || y + card.offsetHeight <= to.top || to.right <= 0 || to.left >= innerWidth) continue
        const origin = previous.lane.getBoundingClientRect()
        let from: Position = { left: origin.left, top: origin.top + previous.top - previous.lane.scrollTop }
        if (changedLane && drop.current?.key === key) {
          if (now - drop.current.time < MOVE_WINDOW_MS) from = drop.current.point
          drop.current = null
        }
        moves.push({ card, changedLane, dx: from.left - to.left, dy: from.top - y })
      }
      // Source and destination queries can notify React in separate commits.
      for (const [key, placement] of last) {
        if (seen.has(key)) continue
        placement.removedAt ??= now
        if (now - placement.removedAt > MOVE_WINDOW_MS) last.delete(key)
      }
      if (moves.length) {
        cancel?.()
        cancel = transitionCards(moves)
      }
    }
    readPlacements()
    const observer = new MutationObserver(readPlacements)
    observer.observe(node, { childList: true, subtree: true })
    return () => {
      observer.disconnect()
      cancel?.()
      drop.current = null
    }
  }, [assigneeId, boardId])
  return { board, drop }
}
