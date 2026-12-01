// Server-only OAuth session handling. Tokens live in an encrypted (sealed)
// cookie via TanStack Start's session API — no server-side store, survives
// restarts, and keeps the app stateless. Import only from server code.
import { useSession } from '@tanstack/react-start/server'

export interface JiraAuth {
  token: string
  cloudId: string
  siteUrl: string
}

interface SessionData {
  accessToken?: string
  refreshToken?: string
  expiresAt?: number // epoch ms
  cloudId?: string
  siteUrl?: string
}

interface OAuthTxn {
  state?: string
  verifier?: string
}

const AUTH_URL = 'https://auth.atlassian.com'
const API_URL = 'https://api.atlassian.com'

export function oauthConfig() {
  const clientId = process.env.ATLASSIAN_CLIENT_ID
  const clientSecret = process.env.ATLASSIAN_CLIENT_SECRET
  const redirectUri = process.env.OAUTH_REDIRECT_URI ?? 'http://localhost:3000/auth/callback'
  if (!clientId || !clientSecret) {
    throw new Error('missing ATLASSIAN_CLIENT_ID / ATLASSIAN_CLIENT_SECRET')
  }
  return { clientId, clientSecret, redirectUri }
}

function sessionPassword() {
  const secret = process.env.SESSION_SECRET
  if (secret && secret.length >= 32) return secret
  // Dev fallback so the app runs before a real secret is set; logs a warning.
  console.warn('SESSION_SECRET missing or <32 chars — using an insecure dev fallback')
  return 'jiracule-dev-insecure-session-password-change-me'
}

// Classic scopes cover the platform endpoints (projects, issues, statuses,
// transitions, comments, users). The one granular jira-software scope is for the
// Agile board API (/rest/agile/1.0/board*): its endpoints reject the classic
// read:jira-work token with "scope does not match", so board column config needs
// an explicit board scope. Every granular scope listed here must also be enabled
// on the OAuth app in the Atlassian developer console, or the consent step fails.
export const SCOPES = [
  'read:jira-work',
  'write:jira-work',
  'read:jira-user',
  'read:board-scope:jira-software',
  'read:board-scope.admin:jira-software',
  'read:project:jira',
  'offline_access',
].join(' ')

export function getMainSession() {
  return useSession<SessionData>({ password: sessionPassword(), name: 'jiracule_session' })
}

export function getOAuthSession() {
  return useSession<OAuthTxn>({
    password: sessionPassword(),
    name: 'jiracule_oauth',
    maxAge: 600, // the login round-trip is short-lived
  })
}

// exchangeCode swaps an authorization code (+ PKCE verifier) for tokens.
export async function exchangeCode(code: string, verifier: string) {
  const { clientId, clientSecret, redirectUri } = oauthConfig()
  const res = await fetch(`${AUTH_URL}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'authorization_code',
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    }),
  })
  if (!res.ok) throw new Error(`token exchange failed: ${res.status} ${await res.text()}`)
  return (await res.json()) as { access_token: string; refresh_token?: string; expires_in: number }
}

async function refreshTokens(refreshToken: string) {
  const { clientId, clientSecret } = oauthConfig()
  const res = await fetch(`${AUTH_URL}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'refresh_token',
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
    }),
  })
  // Atlassian returns 403 for a refresh token it will no longer accept.
  // OAuth providers can also report an invalid grant as a 400.
  if (res.status === 401 || res.status === 403) return null
  if (res.status === 400) {
    const body = await res.json().catch(() => null)
    if (body?.error === 'invalid_grant') return null
  }
  if (!res.ok) throw new Error(`token refresh failed: ${res.status}`)
  return (await res.json()) as { access_token: string; refresh_token?: string; expires_in: number }
}

// accessibleResources lists the Jira sites the token can reach (for cloudId).
export async function accessibleResources(accessToken: string) {
  const res = await fetch(`${API_URL}/oauth/token/accessible-resources`, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
  })
  if (!res.ok) throw new Error(`accessible-resources failed: ${res.status}`)
  return (await res.json()) as Array<{ id: string; url: string; name: string }>
}

// getAuthContext resolves the current session into a usable Jira auth context,
// refreshing the access token if it is expired. Returns null when unauthenticated.
export async function getAuthContext(): Promise<JiraAuth | null> {
  const session = await getMainSession()
  const d = session.data
  if (!d.accessToken || !d.cloudId || !d.siteUrl) return null

  const expired = d.expiresAt != null && Date.now() > d.expiresAt - 60_000
  if (expired) {
    if (!d.refreshToken) return null
    const t = await refreshTokens(d.refreshToken)
    // Let a new sign-in replace the session. A failed refresh must not clear a
    // cookie that a concurrent successful refresh may have just updated.
    if (!t) return null
    await session.update({
      accessToken: t.access_token,
      refreshToken: t.refresh_token ?? d.refreshToken,
      expiresAt: Date.now() + t.expires_in * 1000,
    })
    return { token: t.access_token, cloudId: d.cloudId, siteUrl: d.siteUrl }
  }
  return { token: d.accessToken, cloudId: d.cloudId, siteUrl: d.siteUrl }
}
