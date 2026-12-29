import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ColorDots } from '@/components/wardrobe/color-dots'
import { OtherColorsPicker } from '@/components/wardrobe/other-colors-picker'
import { colorChanges, colorList, otherColors } from '@/lib/garment-colors'

describe('otherColors', () => {
  it('is every colour but the main one, once each', () => {
    expect(otherColors('tan', ['tan', 'cream', 'cream'])).toEqual(['cream'])
    expect(otherColors(null, ['tan'])).toEqual(['tan'])
    expect(otherColors('tan', null)).toEqual([])
  })

  it('reads aliases as the stored colour', () => {
    expect(otherColors('gray', ['Grey', 'Light Blue'])).toEqual(['light-blue'])
  })

  it('keeps a colour outside the vocabulary', () => {
    expect(otherColors('tan', ['salmon'])).toEqual(['salmon'])
  })
})

describe('colorList', () => {
  it('puts the main colour first and never twice', () => {
    expect(colorList('cream', ['tan', 'cream'])).toEqual(['cream', 'tan'])
    expect(colorList('', ['tan'])).toEqual(['tan'])
  })
})

describe('colorChanges', () => {
  const item = { primary_color: 'tan', colors: ['cream', 'tan'] }

  it('is undefined when nothing changed, whatever the stored order', () => {
    expect(colorChanges(item, 'tan', ['cream'])).toBeUndefined()
  })

  it('sends the whole list when another colour is added or removed', () => {
    expect(colorChanges(item, 'tan', ['cream', 'black'])).toEqual({
      primary_color: 'tan',
      colors: ['tan', 'cream', 'black'],
    })
    expect(colorChanges(item, 'tan', [])).toEqual({ primary_color: 'tan', colors: ['tan'] })
  })

  it('drops the old main colour when the main colour changes', () => {
    expect(colorChanges({ primary_color: 'brown', colors: ['brown'] }, 'gray', [])).toEqual({
      primary_color: 'gray',
      colors: ['gray'],
    })
  })

  it('leaves the main colour out when there is none', () => {
    expect(colorChanges({ primary_color: null, colors: [] }, '', ['red'])).toEqual({ colors: ['red'] })
  })
})

describe('OtherColorsPicker', () => {
  it('adds and removes a colour, and does not offer the main one', () => {
    const onChange = vi.fn()
    render(<OtherColorsPicker primary="tan" value={['cream']} onChange={onChange} />)
    expect(screen.queryByRole('button', { name: 'tan' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'cream' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'black' }))
    expect(onChange).toHaveBeenLastCalledWith(['cream', 'black'])
    fireEvent.click(screen.getByRole('button', { name: 'cream' }))
    expect(onChange).toHaveBeenLastCalledWith([])
  })
})

describe('ColorDots', () => {
  it('shows a dot and a name for each colour, the main one first', () => {
    render(<ColorDots primary="tan" colors={['cream', 'tan']} />)
    expect(screen.getByText('tan, cream')).toBeInTheDocument()
    expect(screen.getAllByTestId('color-dot')).toHaveLength(2)
  })

  it('shows nothing without colours', () => {
    const { container } = render(<ColorDots primary={null} colors={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})
