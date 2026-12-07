// Shared, client-safe domain types. No server-only imports here so this file is
// safe to import from both server functions and browser components.

export interface User {
  accountId: string
  displayName: string
  email?: string
  avatarUrl?: string
}

export interface Board {
  // Opaque key that also encodes the board kind: `agile-<boardId>` for a Jira
  // Software Agile board, or `project-<projectId>` for a non-software (e.g. Jira
  // Work Management "business") project surfaced as a status-column board.
  id: string
  name: string
  type: string
  projectKey?: string
  projectName?: string
}

export interface StatusRef {
  id: string
  name: string
}

export interface Column {
  name: string
  statusIds: string[]
  // Named statuses the column incorporates. For a stacked column (pooled: falsy)
  // the UI renders one labeled lane per status (e.g. a "Done" column holding both
  // Done and Abandoned). For a pooled column they instead surface as chips in the
  // header. May be absent when names couldn't be resolved.
  statuses?: StatusRef[]
  // True for Agile columns, which pool their mapped statuses into a single lane
  // (as Jira renders them) rather than stacking one lane per status.
  pooled?: boolean
}

export interface Assignee {
  accountId: string
  displayName: string
  avatarUrl?: string
}

export interface Issue {
  id: string
  key: string
  summary: string
  statusId: string
  statusName: string
  issueType?: string
  issueTypeIconUrl?: string
  priority?: string
  assignee?: Assignee
  parent?: { key: string; summary?: string }
}

// One page of a lane's issues, plus the cursor for the next page and the lane's
// (approximate) server-side total. `total` is only present on the first page.
export interface LanePage {
  issues: Issue[]
  nextCursor: string | null
  total: number | null
}

export interface Comment {
  id: string
  author?: Assignee
  // Markdown; see src/markdown.ts for the ADF ⇄ Markdown bridge.
  body: string
  created?: string
  updated?: string
}

// A lightweight reference to a child (sub-)issue, as surfaced on the parent's
// read-only `subtasks` field. Enough to render a row and click through to it.
export interface SubtaskRef {
  id: string
  key: string
  summary: string
  statusId: string
  statusName: string
  issueTypeIconUrl?: string
  assignee?: Assignee
}

// An issue-level attachment. Binary content is never exposed to the browser
// directly; the UI streams it through the `/attachment/$id` proxy route, so this
// carries only metadata. `isImage` gates thumbnail rendering.
export interface Attachment {
  id: string
  filename: string
  mimeType: string
  size: number
  created?: string
  author?: Assignee
  isImage: boolean
}

export interface IssueDetail extends Issue {
  // Markdown; see src/markdown.ts for the ADF ⇄ Markdown bridge.
  description: string
  reporter?: Assignee
  labels: string[]
  created?: string
  updated?: string
  browseUrl?: string
  comments: Comment[]
  subtasks: SubtaskRef[]
  attachments: Attachment[]
  // Whether this issue is itself a subtask type (subtasks can't be nested, so the
  // UI hides the "add subtask" affordance for these).
  isSubtask: boolean
}

export interface Transition {
  id: string
  name: string
  toStatusId: string
  toStatusName?: string
}

export interface CreateIssueInput {
  projectKey: string
  issueType: string
  summary: string
  description?: string
  // null explicitly leaves the issue unassigned; undefined uses Jira's default.
  assigneeId?: string | null
  // When set, the created issue is linked as a child of this issue. For subtasks
  // `issueType` must be a subtask-type name and the project must match the parent.
  parentKey?: string
}

// A project issue type, tagged with whether it's a subtask type.
export interface IssueTypeRef {
  id: string
  name: string
  iconUrl?: string
  subtask: boolean
}
