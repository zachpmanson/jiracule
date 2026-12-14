import { createContext, useContext } from 'react'
import { useMutationState } from '@tanstack/react-query'
import { NOT_AUTHENTICATED } from './auth-constants'
import { isJiraRefusal, WriteRejected, type Submission, type Write } from './intent'
import { errMsg } from './util'

export const writeKey = ['issue-write'] as const
export const SubmissionContext = createContext<Submission[]>([])
export const useSubmissions = () => useContext(SubmissionContext)

export function rejected(error: unknown) {
  const message = errMsg(error)
  return error instanceof WriteRejected || message === NOT_AUTHENTICATED || isJiraRefusal(message)
}

// Subscribe once for the entire board, not once per card or field.
export function useWriteQueue() {
  return useMutationState<Submission>({
    filters: { mutationKey: writeKey, predicate: (m) => m.state.status === 'pending' || m.state.status === 'error' },
    select: (m) => ({
      id: m.mutationId, write: m.state.variables as Write, queued: m.state.isPaused,
      error: m.state.status !== 'error' ? null : rejected(m.state.error) ? 'rejected' : 'unconfirmed',
    }),
  })
}
