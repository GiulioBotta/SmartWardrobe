import React from 'react'
import { QueryClientProvider, focusManager } from '@tanstack/react-query'
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api'
import type { Outfit } from '@/lib/types'

const server = vi.hoisted(() => ({
  calls: [] as string[],
  today: [] as unknown[],
  recent: [] as unknown[],
  down: false,
  suggest: (() => Promise.resolve([])) as () => Promise<unknown>,
}))
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: null, status: 'authenticated' }) }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/lib/api', async (original) => {
  const reply = (method: string) => async (path: string, options?: { params?: Record<string, string> }) => {
    server.calls.push(`${method} ${path}${options?.params?.source ? '?on_demand' : ''}`)
    if (path === '/users/me') return { timezone: 'UTC', display_name: 'Giulio Rossi' }
    if (path === '/users/me/preferences') return { default_occasion: 'casual' }
    if (path === '/health/features') return { garment_cutouts: false }
    if (path === '/outfits') {
      if (server.down && !options?.params?.source) throw new Error('unreachable')
      const outfits = options?.params?.source ? server.today : server.recent
      return { outfits: [...outfits], total: outfits.length, page: 1, page_size: 100, has_more: false }
    }
    if (path === '/outfits/suggest-options') return server.suggest()
    return {}
  }
  return {
    ...(await original<typeof import('@/lib/api')>()),
    api: { get: reply('GET'), post: reply('POST'), delete: reply('DELETE'), patch: reply('PATCH') },
  }
})

import TodayHome from '@/app/dashboard/page'
import { WeekStrip } from '@/components/today/week-strip'
import { createQueryClient } from '@/lib/query-client'
import { weekOf } from '@/lib/week'
import { fieldFor } from '@/lib/outfit-color'

// The first render of the page loads a lot, and the machine may be busy with other suites.
configure({ asyncUtilTimeout: 5000 })

const TODAY = new Date().toISOString().slice(0, 10)
const daysBack = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)

function look(id: string, extra: Partial<Outfit> = {}): Outfit {
  return {
    id,
    occasion: 'casual',
    name: null,
    reasoning: `Look ${id}`,
    highlights: null,
    status: 'pending',
    source: 'on_demand',
    scheduled_for: TODAY,
    feedback: null,
    items: [
      { id: `${id}-top`, type: 'sweater', name: `Maglione ${id}`, primary_color: 'red', thumbnail_url: null, image_url: null },
      { id: `${id}-bottom`, type: 'jeans', name: `Jeans ${id}`, primary_color: 'black', thumbnail_url: null, image_url: null },
    ],
    ...extra,
  } as unknown as Outfit
}
const worn = (id: string, day: string, extra: Partial<Outfit> = {}) =>
  look(id, { status: 'accepted', feedback: { worn_at: day, actually_worn: true } as Outfit['feedback'], ...extra })

const posts = () => server.calls.filter((c) => c === 'POST /outfits/suggest-options').length
let client = createQueryClient()
const open = () =>
  render(
    <QueryClientProvider client={client}>
      <TodayHome />
    </QueryClientProvider>,
  )
const title = (name: string) => screen.findByRole('heading', { level: 1, name })
const button = (name: string) => screen.getByRole('button', { name })

describe('Oggi', () => {
  beforeEach(() => {
    client = createQueryClient()
    server.calls = []
    server.today = []
    server.recent = []
    server.down = false
    server.suggest = () => Promise.resolve([look('a'), look('b'), look('c')])
  })

  it('shows an open proposal of today without asking for others', async () => {
    server.today = [look('skipped', { status: 'skipped' }), look('a')]
    open()
    await title('Look a')
    expect(screen.getByText('Maglione a')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'more' })).toHaveAttribute('href', '/dashboard/swipe')
    expect(document.documentElement.style.getPropertyValue('--field-light')).toBe(fieldFor('red')!.light)
    expect(posts()).toBe(0)
  })

  it('asks once on a day without proposals, whatever happens to the page afterwards', async () => {
    server.suggest = async () => {
      server.today = [look('a'), look('b'), look('c')]
      return server.today
    }
    open()
    await title('Look a')
    act(() => {
      focusManager.setFocused(false)
      focusManager.setFocused(true)
    })
    cleanup()
    open()
    await title('Look a')
    focusManager.setFocused(undefined)
    expect(posts()).toBe(1)
  })

  it('does not ask again once today’s proposals were all answered', async () => {
    server.today = [look('a', { status: 'skipped' }), look('b', { status: 'skipped' })]
    open()
    await title('question')
    expect(screen.getByRole('link', { name: 'suggest' })).toHaveAttribute('href', '/dashboard/swipe')
    expect(button('pick')).toBeEnabled()
    expect(posts()).toBe(0)
  })

  it('stays usable when the quota is used up, and tries again only when told to', async () => {
    server.suggest = () => Promise.reject(new ApiError('Quota finita fino a domani', 503, null))
    open()
    expect(await screen.findByText(/Quota finita fino a domani/)).toBeInTheDocument()
    expect(button('pick')).toBeEnabled()
    expect(button('repeat')).toBeEnabled()
    cleanup()
    open()
    await screen.findByText(/Quota finita fino a domani/)
    expect(posts()).toBe(1)

    server.suggest = () => Promise.resolve([look('a')])
    fireEvent.click(button('retry'))
    await title('Look a')
    expect(posts()).toBe(2)
  })

  it('does not guess that nothing is worn when the outfits cannot be read', async () => {
    server.down = true
    client.setDefaultOptions({ queries: { retry: false } })
    open()
    await screen.findByRole('alert')
    expect(server.calls).not.toContain('GET /outfits?on_demand')
    expect(posts()).toBe(0)
    server.down = false
    server.today = [look('a')]
    fireEvent.click(button('retry'))
    await title('Look a')
    expect(posts()).toBe(0)
  })

  it('invites to add clothes when there are too few', async () => {
    server.suggest = () => Promise.reject(new ApiError('Not enough items', 400, null))
    open()
    await title('tooFewTitle')
    expect(screen.getByRole('link', { name: 'wardrobe' })).toHaveAttribute('href', '/dashboard/wardrobe')
  })

  it('looks again after clothes were added', async () => {
    server.suggest = () => Promise.reject(new ApiError('Not enough items', 400, null))
    open()
    await title('tooFewTitle')
    cleanup()
    server.suggest = () => Promise.resolve([look('a')])
    open()
    await title('Look a')
    expect(posts()).toBe(2)
  })

  it('sets the proposals aside when a past look is worn instead', async () => {
    server.today = [look('a'), look('b'), look('old', { status: 'skipped' })]
    server.recent = [worn('past', daysBack(3))]
    open()
    await title('Look a')
    fireEvent.click(button('repeat'))
    fireEvent.click(within(await screen.findByTestId('repeat-outfit')).getByRole('button'))
    await waitFor(() => expect(server.calls).toContain('POST /outfits/studio'))
    await waitFor(() => expect(server.calls).toContain('POST /outfits/b/skip'))
    expect(server.calls).toContain('POST /outfits/a/skip')
    expect(server.calls).not.toContain('POST /outfits/old/skip')
    expect(server.calls).not.toContain('POST /outfits/past/skip')
  })

  it('sets aside the proposals that arrive after something else was worn', async () => {
    let finish = (_: unknown) => {}
    server.suggest = () => new Promise((resolve) => (finish = resolve))
    server.recent = [worn('past', daysBack(3))]
    open()
    await title('preparing')
    await waitFor(() => expect(posts()).toBe(1))
    fireEvent.click(button('repeat'))
    fireEvent.click(within(await screen.findByTestId('repeat-outfit')).getByRole('button'))
    await waitFor(() => expect(server.calls).toContain('POST /outfits/studio'))
    await act(async () => finish([look('a'), look('b')]))
    await waitFor(() => expect(server.calls).toContain('POST /outfits/b/skip'))
    expect(server.calls).toContain('POST /outfits/a/skip')
    expect(posts()).toBe(1)
  })

  it('never sets aside the outfit already worn when another one is added', async () => {
    server.today = [look('a'), look('b')]
    server.recent = [worn('past', daysBack(3))]
    open()
    await title('Look a')
    // Worn now, while the cached proposals still say it is open.
    server.recent = [worn('a', TODAY), worn('past', daysBack(3))]
    fireEvent.click(button('repeat'))
    fireEvent.click(button('wear'))
    await title('loggedTitle')
    server.calls = []
    fireEvent.click(within(await screen.findByTestId('repeat-outfit')).getByRole('button'))
    await waitFor(() => expect(server.calls).toContain('POST /outfits/studio'))
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(server.calls.filter((c) => c.endsWith('/skip'))).toEqual([])
  })

  it('shows what is worn today and asks for nothing', async () => {
    server.recent = [worn('w', TODAY)]
    open()
    await title('loggedTitle')
    expect(screen.getByText('Look w')).toBeInTheDocument()
    fireEvent.click(button('changedMind'))
    await waitFor(() => expect(server.calls).toContain('DELETE /outfits/w/wear'))
    expect(server.calls).not.toContain('GET /outfits?on_demand')
    expect(posts()).toBe(0)
  })

  it('wears the proposal and sets the others aside', async () => {
    server.today = [look('a'), look('b'), look('old', { status: 'skipped' })]
    open()
    await title('Look a')
    fireEvent.click(button('wear'))
    await waitFor(() => expect(server.calls).toContain('POST /outfits/b/skip'))
    expect(server.calls).toContain('POST /outfits/a/accept')
    expect(server.calls).toContain('POST /outfits/a/feedback')
    expect(server.calls).not.toContain('POST /outfits/a/skip')
    expect(server.calls).not.toContain('POST /outfits/old/skip')
  })

  it('puts the daily notification’s outfit first, to wear or skip', async () => {
    server.recent = [look('n', { source: 'scheduled' })]
    open()
    await title('Look n')
    fireEvent.click(button('skip'))
    await waitFor(() => expect(server.calls).toContain('POST /outfits/n/skip'))
    expect(posts()).toBe(0)
  })
})

describe('the week', () => {
  it('ends today and keeps the days without an outfit', () => {
    const week = weekOf([worn('x', daysBack(2)), worn('older', daysBack(9)), look('never')], TODAY)
    expect(week.map((d) => d.day)).toEqual([6, 5, 4, 3, 2, 1, 0].map(daysBack))
    expect(week.map((d) => d.outfit?.id ?? null)).toEqual([null, null, null, null, 'x', null, null])
  })

  it('opens the outfit of a day', async () => {
    render(
      <QueryClientProvider client={client}>
        <WeekStrip outfits={[worn('x', daysBack(2))]} today={TODAY} />
      </QueryClientProvider>,
    )
    expect(screen.getAllByRole('listitem')).toHaveLength(7)
    const days = screen.getAllByRole('button')
    expect(days).toHaveLength(1)
    fireEvent.click(days[0])
    expect(within(await screen.findByRole('dialog')).getByText('Look x')).toBeInTheDocument()
  })
})
