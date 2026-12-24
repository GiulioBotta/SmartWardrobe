import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from '@/lib/api'
import {
  useBulkDeleteOutfits,
  useCalendarOutfits,
  useInfiniteOutfits,
  useOutfits,
} from '@/lib/hooks/use-outfits'
import { OUTFIT_STATUSES } from '@/lib/types'

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn() },
  setAccessToken: vi.fn(),
}))

const EVERY_STATUS_BUT_SKIPPED = OUTFIT_STATUSES.filter((s) => s !== 'skipped')

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

async function requestedStatus(useHook: () => unknown): Promise<string | undefined> {
  vi.mocked(api.get).mockResolvedValue({ outfits: [], total: 0, page: 1, page_size: 1, has_more: false })
  renderHook(useHook, { wrapper })
  await waitFor(() => expect(api.get).toHaveBeenCalled())
  const options = vi.mocked(api.get).mock.lastCall?.[1] as { params: Record<string, string> }
  return options.params.status
}

afterEach(() => {
  vi.mocked(api.get).mockReset()
  vi.mocked(api.post).mockReset()
})

describe('skipped outfits', () => {
  it.each([
    ['Outfit list', () => useInfiniteOutfits({})],
    ['calendar and history', () => useCalendarOutfits(2026, 12, {})],
  ])('are left out of the %s when no status is picked', async (_name, useHook) => {
    const status = await requestedStatus(useHook)
    expect(status?.split(',')).toEqual(EVERY_STATUS_BUT_SKIPPED)
  })

  it.each([
    ['Outfit list', () => useInfiniteOutfits({ status: 'skipped' })],
    ['calendar and history', () => useCalendarOutfits(2026, 12, { status: 'skipped' })],
  ])('are listed in the %s when that status is picked', async (_name, useHook) => {
    expect(await requestedStatus(useHook)).toBe('skipped')
  })

  it('stay in the plain query other screens rely on', async () => {
    expect(await requestedStatus(() => useOutfits({}))).toBeUndefined()
  })
})

describe('deleting every matching outfit', () => {
  async function deletedFilters(filters: Parameters<typeof useInfiniteOutfits>[0]) {
    vi.mocked(api.post).mockResolvedValue({ deleted: 0, failed: 0, errors: [] })
    const { result } = renderHook(useBulkDeleteOutfits, { wrapper })
    await act(() => result.current.mutateAsync({ select_all: true, excluded_ids: ['x'], filters }))
    const [path, body] = vi.mocked(api.post).mock.lastCall as [string, { filters: Record<string, unknown> }]
    expect(path).toBe('/outfits/bulk/delete')
    expect(body).toMatchObject({ select_all: true, excluded_ids: ['x'] })
    return body.filters
  }

  // The bulk endpoint calls it status_filter and silently ignores an unknown `status`.
  it('never reaches the skipped outfits the list was hiding', async () => {
    const filters = await deletedFilters({ search: 'navy' })
    expect(filters).toEqual({ search: 'navy', status_filter: EVERY_STATUS_BUT_SKIPPED.join(',') })
  })

  it('is limited to the status the list was showing', async () => {
    const filters = await deletedFilters({ is_lookbook: false, status: 'accepted' })
    expect(filters).toEqual({ is_lookbook: false, status_filter: 'accepted' })
  })

  it('stays restricted even when no filters are given', async () => {
    const filters = await deletedFilters(undefined)
    expect(filters).toEqual({ status_filter: EVERY_STATUS_BUT_SKIPPED.join(',') })
  })

  it('sends a hand-picked selection as it is', async () => {
    vi.mocked(api.post).mockResolvedValue({ deleted: 1, failed: 0, errors: [] })
    const { result } = renderHook(useBulkDeleteOutfits, { wrapper })
    await act(() => result.current.mutateAsync({ outfit_ids: ['a'] }))
    expect(api.post).toHaveBeenCalledWith('/outfits/bulk/delete', { outfit_ids: ['a'] })
  })
})
