import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = { batch: true, pathname: '/dashboard' }

vi.mock('@/lib/hooks/use-batch-inbox', () => ({
  useBatchUploadEnabled: () => state.batch,
}))
vi.mock('next/navigation', () => ({
  usePathname: () => state.pathname,
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

import { MobileNav } from '@/components/mobile-nav'
import { isActive, useNavigation } from '@/lib/navigation'

function keys() {
  let result: ReturnType<typeof useNavigation> | null = null
  function Probe() {
    result = useNavigation()
    return null
  }
  render(<Probe />)
  return { primary: result!.primary.map((e) => e.key), more: result!.more.map((e) => e.key) }
}

describe('Wearly navigation', () => {
  beforeEach(() => {
    state.batch = true
    state.pathname = '/dashboard'
  })

  it('has Oggi, Armadio and Outfit, and the rest apart', () => {
    expect(keys()).toEqual({ primary: ['today', 'wardrobe', 'outfits'], more: ['inbox', 'analytics', 'settings'] })
  })

  it('leaves "Da rivedere" out while batch upload is off', () => {
    state.batch = false
    expect(keys().more).toEqual(['analytics', 'settings'])
  })

  it('marks the right entry as current', () => {
    expect(isActive('/dashboard', '/dashboard')).toBe(true)
    expect(isActive('/dashboard', '/dashboard/wardrobe')).toBe(false)
    expect(isActive('/dashboard/outfits', '/dashboard/outfits/abc')).toBe(true)
    expect(isActive('/dashboard/outfits', '/dashboard/outfitsx')).toBe(false)
  })

  it('shows three entries on the phone, none current on the pages of the profile menu', () => {
    state.pathname = '/dashboard/wardrobe'
    const { unmount } = render(<MobileNav />)
    const links = screen.getAllByRole('link')
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/dashboard', '/dashboard/wardrobe', '/dashboard/outfits'])
    expect(links.map((l) => l.getAttribute('aria-current'))).toEqual([null, 'page', null])
    unmount()
    state.pathname = '/dashboard/settings'
    render(<MobileNav />)
    expect(screen.getAllByRole('link').some((l) => l.hasAttribute('aria-current'))).toBe(false)
  })
})
