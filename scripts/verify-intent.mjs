// Run with node --test scripts/verify-intent.mjs in the project devshell.
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { changeDetail, changeLane, isJiraRefusal, jiraErrorMessage, pendingChange, pendingLabel, progressLabel } from '../src/intent.ts'

const me = { accountId: 'me', displayName: 'Me' }
const issue = { key: 'P-1', summary: 'A', statusId: '1', statusName: 'Open', assignee: me }
const child = { ...issue, key: 'P-2', isSubtask: true, parent: { key: issue.key } }
const page = (issues) => ({ issues, total: issues.length, nextCursor: null })

test('mark the latest outstanding intent per field without mistaking cleared values or failures for success', () => {
  const first = { write: { kind: 'edit', issue, patch: { assignee: undefined } } }
  const move = { write: { kind: 'move', issue, statusIds: ['2'], statusName: 'Done' }, queued: true }
  const entries = [first, move, { ...first, queued: true }]
  assert.equal(pendingLabel(entries, issue.key, 'assignee'), 'Queued…')
  assert.equal(pendingLabel(entries, issue.key, 'statusId'), 'Queued…')
  assert.equal(pendingLabel(entries, issue.key, 'priority'), null)
  assert.equal(pendingLabel(entries, child.key), null)
  entries[2].error = 'rejected'
  assert.equal(pendingLabel(entries, issue.key, 'assignee'), 'Saving…')
  assert.equal(pendingLabel([{ ...move, queued: false }], issue.key), 'Moving…')
  assert.equal(pendingLabel([{ ...first, error: 'unconfirmed' }], issue.key), null)
  assert.equal(progressLabel({ write: { kind: 'delete', issue } }), 'Deleting P-1…')
})

test('explicit Jira refusals are retryable; timeouts, server errors and lost replies are unconfirmed', () => {
  const refusal = jiraErrorMessage(403, 'No permission')
  assert.equal(isJiraRefusal(refusal), true)
  assert.equal(isJiraRefusal(jiraErrorMessage(409, 'No transition')), true)
  assert.equal(isJiraRefusal(jiraErrorMessage(408, 'Timeout')), false)
  assert.equal(isJiraRefusal(jiraErrorMessage(503, refusal)), false)
  assert.equal(isJiraRefusal('Failed to fetch'), false)
})

test('independent create confirmations merge by Jira key, not by summary or arrival order', () => {
  const parent = { ...issue, subtasks: [] }
  const first = { created: true, parentKey: issue.key, issue: child }
  const second = { ...first, issue: { ...child, key: 'P-3' } }
  const confirmed = [second, first, second].reduce(changeDetail, parent)
  assert.deepEqual(confirmed.subtasks.map((s) => s.key).sort(), ['P-2', 'P-3'])
  assert.deepEqual(parent.subtasks, [])
  assert.equal(changeDetail({ ...parent, key: 'Q-1' }, first).subtasks.length, 0)
})

test('dropping a failed write leaves newer edits and confirmed siblings intact', () => {
  const parent = { ...issue, subtasks: [child, { ...child, key: 'P-3' }] }
  const clear = pendingChange({ kind: 'edit', issue: child, patch: { assignee: undefined } })
  const rename = pendingChange({ kind: 'edit', issue: child, patch: { summary: 'New' } })
  const remove = pendingChange({ kind: 'delete', issue: parent.subtasks[1] })
  const pending = [clear, rename, remove].reduce(changeDetail, parent)
  assert.equal(pending.subtasks.length, 1)
  assert.equal(pending.subtasks[0].assignee, undefined)
  const rolledBack = [rename].reduce(changeDetail, parent)
  assert.deepEqual(rolledBack.subtasks, [{ ...child, summary: 'New' }, parent.subtasks[1]])
  assert.equal(parent.subtasks[0].summary, 'A')
})

test('a modal move updates the correct lanes, including pooled, paginated and filtered views', () => {
  const move = pendingChange({ kind: 'move', issue, statusIds: ['2'], statusName: 'Done', transitionId: '21' })
  const source = [{ ...page([]), total: 5, nextCursor: 'more' }, page([issue])]
  const moved = changeLane(source, move, ['1'])
  assert.equal(moved[0].total, 4)
  assert.equal(moved[1].issues.length, 0)
  const pooled = changeLane(source, move, ['1', '2'])
  assert.equal(pooled[0].total, 5)
  assert.equal(pooled[1].issues[0].statusName, 'Done')
  const target = changeLane([page([])], move, ['2'], 'me')
  assert.equal(target[0].total, 1)
  assert.deepEqual(changeLane(target, move, ['2'], 'me'), target)
  assert.equal(changeLane([page([])], move, ['2'], 'other')[0].total, 0)
  assert.equal(source[1].issues[0].statusName, 'Open')
})

test('changing parent moves a subtask but does not turn a regular issue into a subtask', () => {
  const next = { ...issue, key: 'P-4', subtasks: [] }
  const patch = { parent: { key: next.key } }
  const change = { issue: child, patch }
  assert.equal(changeDetail({ ...issue, subtasks: [child] }, change).subtasks.length, 0)
  assert.equal(changeDetail(next, change).subtasks[0].key, child.key)
  assert.equal(changeDetail(next, { issue, patch }).subtasks.length, 0)
})
