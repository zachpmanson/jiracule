import { useState } from 'react'
import { HeadContent, Scripts, createRootRoute } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Header } from '../components/Header'
import { AuthGate } from '../components/AuthGate'
import { ToastProvider } from '../components/Toasts'
import { withBase } from '../base-path'
import appCss from '../styles.css?url'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'jiracule' },
      {
        name: 'description',
        content: 'A fast, lightweight board for viewing and updating Jira issues.',
      },
      { name: 'theme-color', content: '#0052cc' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'icon', type: 'image/svg+xml', href: withBase('/favicon.svg') },
      { rel: 'manifest', href: withBase('/manifest.json') },
    ],
  }),
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  // One QueryClient per render tree. Jira data is per-user and fetched on the
  // client after hydration, so there is no SSR cache to share across requests.
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
      }),
  )

  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <QueryClientProvider client={queryClient}>
          <ToastProvider>
            <AuthGate>
              <div className="app">
                <Header />
                <main className="content">{children}</main>
              </div>
            </AuthGate>
          </ToastProvider>
        </QueryClientProvider>
        <Scripts />
      </body>
    </html>
  )
}
