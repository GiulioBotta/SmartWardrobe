import { describe, expect, it } from 'vitest'
import { CLOTHING_COLORS } from '@/lib/generated/garment-vocabulary'
import { FIELD_INK, NO_COLOR_FIELD, fieldColor, fieldFor, outfitSwatch } from '@/lib/outfit-color'

const piece = (type: string, primary_color: string | null) => ({ type, primary_color })

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

describe('fieldColor', () => {
  it('has a readable field for every colour a garment can have', () => {
    const neutral = ['black', 'white', 'gray', 'silver']
    for (const { value } of CLOTHING_COLORS) {
      const field = fieldFor(value)
      expect(field === null, value).toBe(neutral.includes(value))
      for (const hex of field ? [field.light, field.dark] : []) {
        expect(contrast(hex, FIELD_INK), `${value} ${hex}`).toBeGreaterThanOrEqual(4.5)
      }
    }
    expect(contrast(NO_COLOR_FIELD.light, FIELD_INK)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(NO_COLOR_FIELD.dark, FIELD_INK)).toBeGreaterThanOrEqual(4.5)
  })

  it('keeps black garments visible in the dark theme', () => {
    for (const { value, hex } of CLOTHING_COLORS) {
      if (value !== 'black') continue
      expect(contrast(NO_COLOR_FIELD.dark, hex)).toBeGreaterThanOrEqual(3)
    }
  })

  it('takes the colour from the piece that has one', () => {
    const outfit = [piece('jacket', 'black'), piece('sweater', 'red'), piece('jeans', 'cream'), piece('boots', 'black')]
    expect(fieldColor(outfit)).toEqual(fieldFor('red'))
  })

  it('prefers a clear colour to a brown one, whatever their size', () => {
    const outfit = [piece('jacket', 'black'), piece('pants', 'tan'), piece('sweater', 'burgundy')]
    expect(fieldColor(outfit)).toEqual(fieldFor('burgundy'))
  })

  it('lets the bigger piece win between equals', () => {
    const outfit = [piece('jeans', 'blue'), piece('sweater', 'cream'), piece('coat', 'navy'), piece('sneakers', 'white')]
    expect(fieldColor(outfit)).toEqual(fieldFor('navy'))
  })

  it('falls back to a warm gray without a colour to take', () => {
    expect(fieldColor([piece('coat', 'black'), piece('sweater', 'gray'), piece('jeans', null)])).toEqual(NO_COLOR_FIELD)
    expect(fieldColor([piece('coat', 'salmon')])).toEqual(NO_COLOR_FIELD)
    expect(fieldColor([])).toEqual(NO_COLOR_FIELD)
  })

  it('writes readably on every colour of the week', () => {
    for (const { value } of CLOTHING_COLORS) {
      const { backgroundColor, color } = outfitSwatch([piece('sweater', value)])
      expect(contrast(backgroundColor, color), value).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('reads the names the API may hold', () => {
    expect(fieldColor([piece('sweater', 'Light Blue')])).toEqual(fieldFor('light-blue'))
  })
})
