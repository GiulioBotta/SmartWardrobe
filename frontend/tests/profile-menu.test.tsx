import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, renderHook, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const setTheme = vi.fn()
vi.mock('next-themes', () => ({ useTheme: () => ({ theme: 'light', setTheme }) }))
const refresh = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }), usePathname: () => '/dashboard' }))
vi.mock('@/lib/hooks/use-batch-inbox', () => ({ useBatchUploadEnabled: () => true }))

import { ProfileMenu } from '@/components/profile-menu'
import { useField } from '@/lib/hooks/use-field'

function openMenu() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ProfileMenu />
    </QueryClientProvider>,
  )
  fireEvent.keyDown(screen.getByRole('button', { name: 'profile' }), { key: 'Enter' })
}
const item = (name: string) => screen.getByRole('menuitem', { name })

describe('profile menu', () => {
  beforeEach(() => {
    global.fetch = vi.fn(() => Promise.resolve(new Response('{}'))) as unknown as typeof fetch
  })

  it('holds the pages that are not in the bottom bar', () => {
    openMenu()
    expect(item('inbox')).toHaveAttribute('href', '/dashboard/inbox')
    expect(item('analytics')).toHaveAttribute('href', '/dashboard/analytics')
    expect(item('settings')).toHaveAttribute('href', '/dashboard/settings')
    expect(item('signOut')).toBeInTheDocument()
  })

  it('switches the theme', () => {
    openMenu()
    fireEvent.click(item('toggleTheme'))
    expect(setTheme).toHaveBeenCalledWith('dark')
  })

  it('lists the languages on request and remembers the one chosen', () => {
    openMenu()
    expect(screen.queryByRole('menuitem', { name: 'Italiano' })).not.toBeInTheDocument()
    fireEvent.click(item('changeLanguage'))
    fireEvent.click(item('Italiano'))
    expect(document.cookie).toContain('NEXT_LOCALE=it')
    expect(refresh).toHaveBeenCalled()
  })
})

describe('useField', () => {
  it('paints the page while there is a colour, and cleans up after itself', () => {
    const root = document.documentElement
    const red = { light: '#E08A7E', dark: '#C96D60' }
    const { rerender, unmount } = renderHook(({ color }) => useField(color), {
      initialProps: { color: red as typeof red | null },
    })
    expect(root).toHaveAttribute('data-field')
    expect(root.style.getPropertyValue('--field-light')).toBe('#E08A7E')
    expect(root.style.getPropertyValue('--field-dark')).toBe('#C96D60')
    rerender({ color: null })
    expect(root).not.toHaveAttribute('data-field')
    rerender({ color: red })
    expect(root).toHaveAttribute('data-field')
    unmount()
    expect(root).not.toHaveAttribute('data-field')
  })
})
