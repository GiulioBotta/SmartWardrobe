import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OutfitItem } from '@/lib/types'

const get = vi.fn()
vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof import('@/lib/api')>()),
  api: { get: (...args: unknown[]) => get(...args) },
}))
const session = vi.hoisted(() => ({ status: 'authenticated' }))
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: null, status: session.status }) }))

import { OutfitComposition } from '@/components/outfits/outfit-composition'
import { layoutOutfit } from '@/lib/outfit-layout'

const piece = (id: string, type: string) =>
  ({ id, type, name: `${type} ${id}`, primary_color: 'navy', thumbnail_url: `/photo/${id}.jpg`, image_url: `/big/${id}.jpg` }) as OutfitItem

const ids = (types: string[]) => {
  const items = types.map((type, i) => piece(String(i), type))
  return { items, placed: layoutOutfit(items) }
}

describe('layoutOutfit', () => {
  it.each([
    [['coat', 'sweater', 'jeans', 'sneakers']],
    [['jacket', 'sweater', 't-shirt', 'jeans', 'boots', 'scarf']],
    [['hoodie', 't-shirt', 'jeans', 'sneakers']],
    [['t-shirt', 'shorts', 'sneakers']],
    [['dress', 'sandals', 'bag']],
    [['coat', 'dress', 'boots', 'hat', 'scarf']],
    [['shirt', 'pants']],
    [['scarf']],
  ])('gives every piece of %j its own place', (types) => {
    const { items, placed } = ids(types)
    expect(placed!.map((p) => p.item.id).sort()).toEqual(items.map((i) => i.id))
    expect(new Set(placed!.map((p) => `${p.x} ${p.y}`)).size).toBe(items.length)
  })

  it('puts knitwear in front and the T-shirt under it to one side', () => {
    const { placed } = ids(['t-shirt', 'sweater', 'jeans'])
    const width = (id: string) => placed!.find((p) => p.item.id === id)!.w
    expect(width('1')).toBeGreaterThan(width('0'))
  })

  it('gives up on more pieces than it has places for', () => {
    expect(ids(['hat', 'scarf', 'belt', 'bag', 'tie', 'shirt', 'pants']).placed).toBeNull()
    expect(layoutOutfit([])).toBeNull()
  })
})

function show(items: OutfitItem[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <OutfitComposition items={items} />
    </QueryClientProvider>,
  )
}

function serve({ on = true, cutouts = {} as Record<string, unknown>, fails = false }) {
  get.mockImplementation((path: string) => {
    if (path === '/health/features') return Promise.resolve({ garment_cutouts: on })
    if (path === '/item-cutouts') return fails ? Promise.reject(new Error('no')) : Promise.resolve({ cutouts })
    return Promise.reject(new Error(path))
  })
}

describe('OutfitComposition', () => {
  beforeEach(() => {
    get.mockReset()
  })

  it('shows the cutout where there is one and the whole photo elsewhere', async () => {
    serve({ cutouts: { a: { url: '/cut/a.webp', use_photo: false }, b: { url: '/cut/b.webp', use_photo: true } } })
    show([piece('a', 'coat'), piece('b', 'sweater'), piece('c', 'jeans')])
    expect(await screen.findByRole('img', { name: 'coat a' })).toHaveAttribute('src', '/cut/a.webp')
    expect(screen.getByRole('img', { name: 'sweater b' })).toHaveAttribute('src', '/big/b.jpg')
    expect(screen.getByRole('img', { name: 'jeans c' })).toHaveAttribute('src', '/big/c.jpg')
  })

  it('does not flash the photo while the cutouts are on their way', async () => {
    serve({ cutouts: { a: { url: '/cut/a.webp', use_photo: false } } })
    show([piece('a', 'coat')])
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(await screen.findByRole('img')).toHaveAttribute('src', '/cut/a.webp')
  })

  it.each([
    ['are switched off', { on: false }],
    ['cannot be read', { fails: true }],
  ])('shows the photos when cutouts %s', async (_, how) => {
    serve(how)
    show([piece('a', 'coat')])
    expect(await screen.findByRole('img', { name: 'coat a' })).toHaveAttribute('src', '/big/a.jpg')
  })

  it('names a piece that has no picture', async () => {
    serve({ on: false })
    show([{ ...piece('a', 'coat'), thumbnail_url: null, image_url: null }])
    await waitFor(() => expect(screen.getByText('coat a')).toBeInTheDocument())
  })

  it('lists the pieces it cannot lay out', async () => {
    serve({ on: false })
    show(['hat', 'scarf', 'belt', 'bag', 'tie', 'shirt', 'pants'].map((type, i) => piece(String(i), type)))
    expect(await screen.findAllByTestId('swipe-piece')).toHaveLength(7)
  })
})
