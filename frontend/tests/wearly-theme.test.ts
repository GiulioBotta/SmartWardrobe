import { readFileSync } from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'

// "Il colore di oggi": a neutral page that leaves the colour to the clothes (spec 2026-12-24-color-of-the-day).
const LIGHT: Record<string, string> = {
  '--background': '#f2f1f0',
  '--card': '#f2f1f0',
  '--foreground': '#1b1416',
  '--secondary': '#e5e3e1',
  '--muted': '#e5e3e1',
  '--accent': '#e5e3e1',
  '--muted-foreground': '#5f5659',
  '--border': '#d2cecb',
  '--input': '#d2cecb',
  '--primary': '#1b1416',
  '--primary-foreground': '#ffffff',
  '--brand': '#1b1416',
  '--ring': '#1b1416',
}
const DARK: Record<string, string> = {
  '--background': '#1b1416',
  '--card': '#1b1416',
  '--foreground': '#f2f1f0',
  '--secondary': '#2b2326',
  '--muted': '#2b2326',
  '--accent': '#2b2326',
  '--muted-foreground': '#b5abae',
  '--border': '#42383c',
  '--input': '#42383c',
  '--primary': '#f2f1f0',
  '--primary-foreground': '#1b1416',
  '--brand': '#f2f1f0',
  '--ring': '#f2f1f0',
}

const css = readFileSync(path.resolve(__dirname, '../app/globals.css'), 'utf8')

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`)
  if (start < 0) return {}
  const body = css.slice(start, css.indexOf('}', start))
  const vars: Record<string, string> = {}
  for (const m of Array.from(body.matchAll(/(--[\w-]+):\s*([^;]+);/g))) vars[m[1]] = m[2].trim()
  return vars
}

function hslToRgb(value: string): [number, number, number] {
  const [h, s, l] = value.replace(/%/g, '').split(/\s+/).map(Number)
  const sat = s / 100
  const lig = l / 100
  const k = (n: number) => (n + h / 30) % 12
  const a = sat * Math.min(lig, 1 - lig)
  const f = (n: number) => lig - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return [f(0), f(8), f(4)].map((c) => Math.round(c * 255)) as [number, number, number]
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function expectClose(actual: string | undefined, hex: string, name: string) {
  expect(actual, `${name} is missing`).toBeDefined()
  const got = hslToRgb(actual!)
  const want = hexToRgb(hex)
  got.forEach((c, i) => expect(Math.abs(c - want[i]), `${name}: ${got} vs ${hex}`).toBeLessThanOrEqual(1))
}

describe('Wearly theme tokens', () => {
  it('light theme is ink on a neutral page', () => {
    const vars = block(':root')
    for (const [name, hex] of Object.entries(LIGHT)) expectClose(vars[name], hex, name)
  })

  it('dark theme is the same pair the other way round', () => {
    const vars = block('.dark')
    for (const [name, hex] of Object.entries(DARK)) expectClose(vars[name], hex, name)
  })

  it('exposes the brand colour and the one typeface to Tailwind', async () => {
    const config = (await import('../tailwind.config.js')).default as {
      theme: { extend: { colors: Record<string, unknown>; fontFamily: Record<string, string[]> } }
    }
    expect(config.theme.extend.colors.brand).toBeDefined()
    expect(config.theme.extend.fontFamily.sans[0]).toBe('var(--font-sans)')
    expect(config.theme.extend.fontFamily.serif).toBeUndefined()
  })

  it('defines the detail and title styles', () => {
    expect(css).toMatch(/\.label-caps\s*\{/)
    expect(css).toMatch(/\.font-display\s*\{/)
  })
})

function luminance([r, g, b]: [number, number, number]) {
  const lin = (c: number) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(hslToRgb(a)), luminance(hslToRgb(b))].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

describe('the field', () => {
  it('has its own ink, so the dark theme does not put light text on a mid tone', () => {
    const vars = block('html[data-field] .field')
    for (const name of ['--foreground', '--muted-foreground', '--primary', '--destructive']) {
      expectClose(vars[name], '#1b1416', name)
    }
  })
})

describe('readable text', () => {
  it.each([
    [':root', 'light'],
    ['.dark', 'dark'],
  ])('secondary text reaches WCAG AA on the page and on surfaces (%s)', (selector) => {
    const vars = block(selector)
    expect(contrast(vars['--muted-foreground'], vars['--background'])).toBeGreaterThanOrEqual(4.5)
    expect(contrast(vars['--muted-foreground'], vars['--secondary'])).toBeGreaterThanOrEqual(4.5)
  })
})
