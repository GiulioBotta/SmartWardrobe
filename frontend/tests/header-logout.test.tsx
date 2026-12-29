import React from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { signOut } from 'next-auth/react'
import { ProfileMenu } from '@/components/profile-menu'
import { queryKeys } from '@/lib/hooks/query-keys'

function mockAuthConfig(forwardAuth: boolean) {
  global.fetch = vi.fn(() =>
    Promise.resolve(
      new Response(
        JSON.stringify({
          oidc: { enabled: false, issuer_url: null, client_id: null },
          dev_mode: false,
          forward_auth: forwardAuth,
          mobile_notice: null,
        }),
        { status: 200 }
      )
    )
  ) as unknown as typeof fetch
}

function renderMenu() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <ProfileMenu />
    </QueryClientProvider>
  )
  return client
}

describe('logout from the profile menu', () => {
  const originalLocation = window.location
  const assign = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(signOut).mockResolvedValue(undefined as never)
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, assign },
    })
  })

  afterEach(() => {
    Object.defineProperty(window, 'location', { configurable: true, value: originalLocation })
  })

  it('ends the proxy session through /auth/logout in forward-auth mode', async () => {
    mockAuthConfig(true)
    const client = renderMenu()
    await waitFor(() => expect(client.getQueryData(queryKeys.authConfig)).toBeDefined())

    fireEvent.keyDown(screen.getByRole('button', { name: 'profile' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('menuitem', { name: 'signOut' }))

    await waitFor(() => expect(assign).toHaveBeenCalledWith('/auth/logout'))
    expect(signOut).not.toHaveBeenCalled()
  })

  it('ends the proxy session through /auth/logout when the auth config could not be read', async () => {
    global.fetch = vi.fn(() => Promise.resolve(new Response('{}', { status: 503 }))) as unknown as typeof fetch
    const client = renderMenu()
    await waitFor(() => expect(client.getQueryState(['auth-config'])?.status).toBe('error'))

    fireEvent.keyDown(screen.getByRole('button', { name: 'profile' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('menuitem', { name: 'signOut' }))

    await waitFor(() => expect(assign).toHaveBeenCalledWith('/auth/logout'))
    expect(signOut).not.toHaveBeenCalled()
  })

  it('keeps the NextAuth sign-out redirect outside forward-auth mode', async () => {
    mockAuthConfig(false)
    const client = renderMenu()
    await waitFor(() => expect(client.getQueryData(queryKeys.authConfig)).toBeDefined())

    fireEvent.keyDown(screen.getByRole('button', { name: 'profile' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('menuitem', { name: 'signOut' }))

    await waitFor(() => expect(signOut).toHaveBeenCalledWith({ callbackUrl: '/login' }))
    expect(assign).not.toHaveBeenCalled()
  })
})
