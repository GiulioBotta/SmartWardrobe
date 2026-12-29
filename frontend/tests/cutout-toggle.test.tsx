import React from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const server = vi.hoisted(() => ({
  cutouts: {} as Record<string, { url: string; use_photo: boolean }>,
  patch: vi.fn(),
}))
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: null, status: 'authenticated' }) }))
vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof import('@/lib/api')>()),
  api: {
    get: async (path: string) =>
      path === '/health/features' ? { garment_cutouts: true } : { cutouts: { ...server.cutouts } },
    patch: server.patch,
  },
}))

import { CutoutToggle } from '@/components/wardrobe/cutout-toggle'
import { createQueryClient } from '@/lib/query-client'

function open(itemId: string) {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <CutoutToggle itemId={itemId} />
    </QueryClientProvider>,
  )
}

describe('choosing between cutout and photo', () => {
  beforeEach(() => {
    server.cutouts = { shirt: { url: '/shirt.webp', use_photo: false } }
    server.patch.mockReset()
    server.patch.mockImplementation(async (_path: string, body: { use_photo: boolean }) => {
      server.cutouts.shirt = { ...server.cutouts.shirt, use_photo: body.use_photo }
    })
  })

  it('goes to the whole photo and back', async () => {
    open('shirt')
    fireEvent.click(await screen.findByRole('button', { name: 'usePhoto' }))
    fireEvent.click(await screen.findByRole('button', { name: 'useCutout' }))
    await screen.findByRole('button', { name: 'usePhoto' })
    expect(server.patch.mock.calls).toEqual([
      ['/item-cutouts/shirt', { use_photo: true }],
      ['/item-cutouts/shirt', { use_photo: false }],
    ])
  })

  it('is not offered for a garment without a cutout', async () => {
    open('hat')
    await waitFor(() => expect(screen.queryByRole('button')).not.toBeInTheDocument())
  })
})
