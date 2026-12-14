import { useEffect, useState } from 'react'
import { useSearch } from '../queries'
import { useChanges } from '../writes'
import { Pending } from './SubmissionState'
import { changeList } from '../intent'

// SearchPanel is a debounced search over the current board's project. In the
// default mode it matches issue summaries; with the JQL toggle on, the input is
// sent to Jira as a raw JQL query. The committed query `q` is ephemeral UI state
// held by the parent; the `jql` flag lives in the URL so the mode is shareable.
export function SearchPanel({
  boardId,
  q,
  jql,
  onQueryChange,
  onJqlChange,
  onOpen,
}: {
  boardId: string
  q: string
  jql: boolean
  onQueryChange: (q: string) => void
  onJqlChange: (jql: boolean) => void
  onOpen: (issueKey: string) => void
}) {
  const [input, setInput] = useState(q)
  // Results only show while the search box (input, clear, or a result) holds
  // focus, so the dropdown doesn't linger over the board after you move away.
  const [focused, setFocused] = useState(false)

  // Reflect external resets of the committed query into the box.
  useEffect(() => setInput(q), [q])

  // Debounce edits into the committed query (only when actually changed).
  useEffect(() => {
    if (input === q) return
    const t = setTimeout(() => onQueryChange(input), 600)
    return () => clearTimeout(t)
  }, [input, q, onQueryChange])

  const { data, isFetching, error, refetch } = useSearch(q, boardId, jql)
  const changes = useChanges()
  const results = data && changes.reduce((list, change) => changeList(list, change), data)
  const open = focused && q.trim().length > 0

  return (
    <div
      className="search"
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        // Keep open while focus stays within the search box (moving to the clear
        // button or a result); close once it leaves entirely.
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false)
      }}
    >
      <div className="search-box">
        <input
          type="search"
          placeholder={jql ? 'JQL, e.g. status = "In Progress" ORDER BY updated DESC' : 'Search issues…'}
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        {input && (
          <button
            type="button"
            className="search-clear"
            title="Clear search"
            aria-label="Clear search"
            onClick={() => {
              setInput('')
              onQueryChange('')
            }}
          >
            ×
          </button>
        )}
        <label className="jql-toggle" title="Treat the query as raw JQL">
          <input type="checkbox" checked={jql} onChange={(e) => onJqlChange(e.target.checked)} />
          JQL
        </label>
      </div>
      {open && (
        <div className="search-results">
          {isFetching && <div className="search-item muted">Searching…</div>}
          {!isFetching && error && (
            <button className="search-item" onClick={() => void refetch()}>Retry search</button>
          )}
          {!isFetching && !error && results?.length === 0 && (
            <div className="search-item muted">No matches</div>
          )}
          {results?.map((i) => (
            <button
              key={i.key}
              type="button"
              className="search-item"
              onClick={() => onOpen(i.key)}
            >
              <span className="card-key">{i.key}</span>
              <Pending issueKey={i.key} />
              <span className="search-summary">{i.summary}</span>
              <span className="muted">{i.statusName}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
