import { useRef } from 'react'

// InlineEditor is the shared textarea + actions block used for editing a
// title/description and composing a comment. Controlled: the parent owns the
// draft value. Omit `onCancel` for composers that only have a submit action.
export function InlineEditor({
  value,
  onChange,
  onSave,
  onCancel,
  saveLabel = 'Save',
  rows = 2,
  autoFocus = false,
  placeholder,
  requireNonEmpty = false,
  singleLine = false,
  className,
}: {
  value: string
  onChange: (v: string) => void
  onSave: () => void
  onCancel?: () => void
  saveLabel?: string
  rows?: number
  autoFocus?: boolean
  placeholder?: string
  requireNonEmpty?: boolean
  // Single-line fields (e.g. a title) save on plain Enter; multi-line fields
  // (descriptions, comments) reserve Enter for newlines and save on Cmd/Ctrl+Enter.
  singleLine?: boolean
  className?: string
}) {
  const input = useRef<HTMLTextAreaElement>(null)
  const canSave = !requireNonEmpty || !!value.trim()
  function save() {
    if (!canSave) return
    onSave()
    if (!onCancel) input.current?.focus()
  }
  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
    const wantsSave = singleLine ? !e.shiftKey : e.metaKey || e.ctrlKey
    if (!wantsSave) return
    e.preventDefault()
    save()
  }
  return (
    <div className={`editor${className ? ` ${className}` : ''}`}>
      <textarea
        ref={input}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        rows={singleLine ? 1 : rows}
        autoFocus={autoFocus}
        placeholder={placeholder}
      />
      <div className="editor-actions">
        {onCancel && <button onClick={onCancel}>Cancel</button>}
        <button
          className="primary"
          onClick={save}
          disabled={!canSave}
        >
          {saveLabel}
        </button>
      </div>
    </div>
  )
}
