import { existsSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { APP_NAME } from '@/lib/brand'

vi.mock('next/font/google', () => ({ Bricolage_Grotesque: () => ({ variable: 'font' }) }))
vi.mock('next-intl/server', () => ({ getLocale: vi.fn(), getMessages: vi.fn() }))

describe('added to the phone home screen', () => {
  it('opens on Oggi without the browser bars', async () => {
    const { default: manifest } = await import('@/app/manifest')
    expect(manifest()).toMatchObject({
      name: APP_NAME,
      short_name: APP_NAME,
      start_url: '/dashboard',
      scope: '/',
      display: 'standalone',
    })
  })

  it('lists icons that exist', async () => {
    const { default: manifest } = await import('@/app/manifest')
    const icons = manifest().icons ?? []
    expect(icons.map((icon) => icon.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']))
    for (const icon of icons) {
      expect(existsSync(path.join(__dirname, '../public', icon.src)), icon.src).toBe(true)
    }
  })

  it('tells iPhones to do the same, and exposes the home indicator area', async () => {
    const { metadata, viewport } = await import('@/app/layout')
    expect(metadata.appleWebApp).toMatchObject({ capable: true, title: APP_NAME })
    expect(viewport.viewportFit).toBe('cover')
  })
})
