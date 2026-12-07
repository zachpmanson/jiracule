import { useLayoutEffect, useRef, type RefObject } from 'react'

// Cards remount across lanes. Compare placements after React commits so only
// existing cards changing lanes animate, not freshly loaded or paged-in cards.
export function useCardMotion(
  boardId: string,
  assigneeId: string | undefined,
  skip: RefObject<Map<string, symbol>>,
) {
  const board = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = board.current
    if (!node) return
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const cards = () => node.querySelectorAll<HTMLElement>('[data-issue-key]')
    const last = new Map<string, { lane: string; removedAt?: number }>()
    const readPlacements = (animate: boolean) => {
      const now = performance.now()
      const seen = new Set<string>()
      for (const card of cards()) {
        const key = card.dataset.issueKey!
        const lane = card.closest<HTMLElement>('[data-lane]')?.dataset.lane
        if (!lane) continue
        seen.add(key)
        const previous = last.get(key)
        last.set(key, { lane })
        if (!animate || !previous || previous.lane === lane ||
          (previous.removedAt != null && now - previous.removedAt > 600)) continue
        if (skip.current.has(key) || reduced.matches) continue
        card.animate(
          [{ opacity: 0.55, translate: '0 8px' }, { opacity: 1, translate: '0 0' }],
          { duration: 180, easing: 'ease-out', id: 'lane-arrival' },
        )
      }
      // Source and destination queries can notify React in separate commits.
      // Briefly retain departures so we still recognize a move across commits.
      for (const [key, placement] of last) {
        if (seen.has(key)) continue
        placement.removedAt ??= now
        if (now - placement.removedAt > 600) last.delete(key)
      }
    }
    readPlacements(false)
    const observer = new MutationObserver(() => readPlacements(true))
    observer.observe(node, { childList: true, subtree: true })
    return () => {
      observer.disconnect()
      skip.current.clear()
    }
  }, [assigneeId, boardId, skip])
  return board
}
