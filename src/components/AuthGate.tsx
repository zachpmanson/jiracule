import type { ReactNode } from 'react'
import { NOT_AUTHENTICATED } from '../auth-constants'
import { withBase } from '../base-path'
import { useMe } from '../queries'
import { errMsg } from '../util'

const AUTH_ERRORS: Record<string, string> = {
  state: 'Login could not be verified. Please try again.',
  nosite: 'No accessible Jira site was found for your account.',
  exchange: 'Could not complete sign-in with Atlassian. Please try again.',
}

function ConnectScreen({ failure, retry, retrying }: {
  failure?: string
  retry?: () => void
  retrying?: boolean
}) {
  const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null
  const err = params?.get('authError')
  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="bg-surface border border-solid border-line rounded-[10px] shadow-card p-8 max-w-[360px] w-full text-center">
        <h1 className="mt-0 mb-1 text-accent">jiracule</h1>
        <p className="muted">{failure ? 'Could not check your Jira session.' : 'Connect your Jira account to continue.'}</p>
        {failure && <p className="text-danger text-[13px]" role="alert">{failure}</p>}
        {err && <p className="text-danger text-[13px]">{AUTH_ERRORS[err] ?? 'Sign-in failed.'}</p>}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {retry && (
            <button
              type="button"
              className="px-[18px] py-2.5 rounded-card border border-solid border-line bg-surface text-inherit cursor-pointer disabled:opacity-60"
              onClick={retry}
              disabled={retrying}
            >
              {retrying ? 'Retrying…' : 'Retry'}
            </button>
          )}
          <a
            className="px-[18px] py-2.5 rounded-card no-underline bg-accent text-accent-fg font-semibold hover:brightness-105"
            href={withBase('/auth/login')}
          >
            {failure ? 'Sign in again' : 'Connect Jira'}
          </a>
        </div>
      </div>
    </div>
  )
}

// AuthGate renders the app only when the user has a valid Jira session; otherwise
// it shows the connect screen. Unauthenticated server functions reject with
// NOT_AUTHENTICATED, which `useMe` surfaces here.
export function AuthGate({ children }: { children: ReactNode }) {
  const me = useMe()
  if (me.isLoading) return <div className="placeholder">Loading…</div>
  if (me.error) {
    const msg = errMsg(me.error)
    if (msg === NOT_AUTHENTICATED) return <ConnectScreen />
    return <ConnectScreen failure={msg} retry={() => void me.refetch()} retrying={me.isFetching} />
  }
  return <>{children}</>
}
