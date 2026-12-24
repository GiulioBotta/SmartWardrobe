import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { toast } from 'sonner'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SwipeScreen } from '@/components/swipe/swipe-screen'
import { TodayHeading, dayTitle } from '@/components/today/today-heading'
import {
  EMPTY_DECK,
  combinationKey,
  decideSwipe,
  deckReducer,
  dragIntent,
  needsMore,
  splitAnswered,
  splitNew,
} from '@/lib/swipe-deck'
import type { Outfit } from '@/lib/types'
import { getTodayDateStringInTimezone } from '@/lib/utils'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const TODAY = getTodayDateStringInTimezone('UTC')

function look(id: string, itemIds: string[] = [`${id}-1`, `${id}-2`], extra: Partial<Outfit> = {}): Outfit {
  return {
    id,
    occasion: 'casual',
    status: 'pending',
    source: 'on_demand',
    scheduled_for: TODAY,
    name: null,
    reasoning: `Look ${id}`,
    highlights: [`Why ${id}`, 'never shown'],
    items: itemIds.map((i) => ({ id: i, type: 'shirt', name: `Piece ${i}`, thumbnail_url: null })),
    feedback: null,
    ...extra,
  } as unknown as Outfit
}

// ---------------------------------------------------------------------------------------------
// A small stand-in for the server.

type Reply = { status?: number; json?: unknown } | Promise<{ status?: number; json?: unknown }> | 'network'

interface Server {
  calls: string[]
  bodies: Record<string, unknown[]>
  recent: Outfit[]
  proposals: Outfit[]
  suggest: Reply[]
  overrides: Record<string, Reply[]>
}

let server: Server
const callsTo = (call: string) => server.calls.filter((c) => c === call).length

function answer(call: string, url: URL): Reply {
  const queued = server.overrides[call]?.shift()
  if (queued) return queued
  if (call === 'GET /users/me/preferences') return { json: { default_occasion: 'casual', temperature_unit: 'celsius' } }
  if (call === 'GET /users/me') return { json: { id: 'u', timezone: 'UTC' } }
  if (call === 'GET /weather/current') return { json: { temperature: 6, condition: 'cloudy' } }
  if (call === 'GET /outfits') {
    const list =
      url.searchParams.get('source') === 'on_demand'
        ? server.proposals.filter((o) => o.occasion === url.searchParams.get('occasion'))
        : server.recent
    return { json: { outfits: list, total: list.length, page: 1, page_size: 100, has_more: false } }
  }
  if (call === 'POST /outfits/suggest-options') return server.suggest.shift() ?? { json: [] }
  return { json: {} }
}

beforeEach(() => {
  vi.mocked(toast.error).mockReset()
  vi.mocked(toast.success).mockReset()
  server = { calls: [], bodies: {}, recent: [], proposals: [], suggest: [], overrides: {} }
  vi.mocked(global.fetch).mockReset()
  vi.mocked(global.fetch).mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'http://localhost')
    const call = `${init?.method} ${url.pathname.replace('/api/v1', '')}`
    server.calls.push(call)
    if (init?.body) (server.bodies[call] ??= []).push(JSON.parse(init.body as string))
    const reply = await answer(call, url)
    if (reply === 'network') throw new TypeError('Failed to fetch')
    return new Response(JSON.stringify(reply.json ?? {}), { status: reply.status ?? 200 })
  })
})

const CARD_WIDTH = 340
const offsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth')!
beforeAll(() => Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, value: CARD_WIDTH }))
afterAll(() => Object.defineProperty(HTMLElement.prototype, 'offsetWidth', offsetWidth))

function open(ui = <SwipeScreen />) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

const card = () => screen.getByTestId('swipe-card')
const topIs = (id: string) => waitFor(() => expect(within(card()).getByText(`Look ${id}`)).toBeInTheDocument())
const button = (name: string) => screen.getByRole('button', { name })
const settle = () => act(() => new Promise((r) => setTimeout(r, 0)))

function point(type: 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel', x: number, y: number, time: number, extra = {}) {
  const event = createEvent[type](card(), {
    clientX: x,
    clientY: y,
    pointerId: 1,
    isPrimary: true,
    pointerType: 'touch',
    button: 0,
    ...extra,
  })
  // React replaces a timestamp of 0 with the current time.
  Object.defineProperty(event, 'timeStamp', { value: 1000 + time })
  fireEvent(card(), event)
}

/** A slow drag: it is the distance that counts. */
function drag(dx: number, dy: number, from = { x: 180, y: 200 }) {
  point('pointerDown', from.x, from.y, 0)
  point('pointerMove', from.x + dx / 2, from.y + dy / 2, 500)
  point('pointerMove', from.x + dx, from.y + dy, 1000)
  point('pointerUp', from.x + dx, from.y + dy, 1400)
}

const DISCARD = 'POST /outfits/a/skip'
const threeLooks = () => (server.suggest = [{ json: [look('a'), look('b'), look('c')] }])

// ---------------------------------------------------------------------------------------------

describe('the pile', () => {
  it('treats the same pieces as the same outfit, in any order', () => {
    expect(combinationKey(look('a', ['2', '1']))).toBe(combinationKey(look('b', ['1', '2'])))
    const { fresh, repeated } = splitNew(new Set(['1,2']), [
      look('a', ['2', '1']),
      look('b', ['3']),
      look('c', ['3']),
      look('d', ['4']),
    ])
    expect(fresh.map((o) => o.id)).toEqual(['b', 'd'])
    expect(repeated.map((o) => o.id)).toEqual(['a', 'c'])
  })

  it('discards, undoes in reverse order and never adds a combination twice', () => {
    let deck = deckReducer(EMPTY_DECK, { type: 'add', outfits: [look('a'), look('b'), look('c')] })
    deck = deckReducer(deck, { type: 'discard', id: 'a' })
    deck = deckReducer(deck, { type: 'discard', id: 'b' })
    expect(deck.cards.map((o) => o.id)).toEqual(['c'])
    expect(needsMore(deck)).toBe(true)
    deck = deckReducer(deck, { type: 'add', outfits: [look('again', ['a-1', 'a-2'])] })
    expect(deck.cards.map((o) => o.id)).toEqual(['c'])
    deck = deckReducer(deck, { type: 'undo' })
    deck = deckReducer(deck, { type: 'undo' })
    expect(deck.cards.map((o) => o.id)).toEqual(['a', 'b', 'c'])
    expect(deckReducer(deck, { type: 'undo' })).toBe(deck)
  })

  it('puts a card whose skip failed behind the one being looked at', () => {
    let deck = deckReducer(EMPTY_DECK, { type: 'add', outfits: [look('a'), look('b'), look('c')] })
    deck = deckReducer(deck, { type: 'discard', id: 'a' })
    deck = deckReducer(deck, { type: 'skipFailed', id: 'a' })
    expect(deck.cards.map((o) => o.id)).toEqual(['b', 'a', 'c'])
    expect(deck.discarded).toEqual([])
  })

  it('remembers a swapped combination and drops its double from the pile', () => {
    let deck = deckReducer(EMPTY_DECK, { type: 'add', outfits: [look('a', ['1', '2']), look('b', ['1', '3'])] })
    deck = deckReducer(deck, { type: 'swapped', outfit: look('a', ['1', '3']) })
    expect(deck.cards.map((o) => o.id)).toEqual(['a'])
    expect(deck.edited.has('a')).toBe(true)
    expect(splitNew(deck.seen, [look('z', ['3', '1'])]).fresh).toEqual([])
  })

  it('resumes only what is still to answer', () => {
    const { open: waiting, answered } = splitAnswered([
      look('p'),
      look('s', undefined, { status: 'skipped' }),
      look('w', undefined, { feedback: { worn_at: TODAY } as Outfit['feedback'] }),
    ])
    expect(waiting.map((o) => o.id)).toEqual(['p'])
    expect(answered.map((o) => o.id)).toEqual(['s', 'w'])
  })
})

describe('letting go of the card', () => {
  const still = { vx: 0, vy: 0, width: CARD_WIDTH }
  it('decides by distance or by a fast flick the same way', () => {
    expect(decideSwipe({ ...still, dx: 100, dy: 0 })).toBe('right')
    expect(decideSwipe({ ...still, dx: -100, dy: 20 })).toBe('left')
    expect(decideSwipe({ ...still, dx: 30, dy: 115 })).toBe('down')
    expect(decideSwipe({ ...still, dx: 60, dy: 0 })).toBeNull()
    expect(decideSwipe({ ...still, dx: 60, dy: 0, vx: 0.9 })).toBe('right')
    // Dragged right, then flicked back: a change of mind.
    expect(decideSwipe({ ...still, dx: 60, dy: 0, vx: -0.9 })).toBeNull()
    expect(decideSwipe({ ...still, dx: 8, dy: 0, vx: 3 })).toBeNull()
    expect(decideSwipe({ ...still, dx: 0, dy: -200, vy: -3 })).toBeNull()
  })

  it('reports how close the drag is to deciding', () => {
    expect(dragIntent({ dx: 0, dy: 55, width: CARD_WIDTH })).toEqual({ direction: 'down', progress: 0.5 })
    expect(dragIntent({ dx: -300, dy: 0, width: CARD_WIDTH })).toEqual({ direction: 'left', progress: 1 })
  })
})

describe('starting', () => {
  it('asks at once for the default occasion, without excluding pieces', async () => {
    threeLooks()
    open()
    await topIs('a')
    expect(server.bodies['POST /outfits/suggest-options']).toEqual([{ occasion: 'casual', include_items: [] }])
    expect(within(card()).getByText('Why a')).toBeInTheDocument()
    expect(screen.queryByText('never shown')).not.toBeInTheDocument()
    expect(within(screen.getByTestId('swipe-behind')).getByText('Look b')).toBeInTheDocument()
  })

  it('asks only once when React mounts it twice, as in development', async () => {
    threeLooks()
    open(<StrictMode><SwipeScreen /></StrictMode>)
    await topIs('a')
    expect(callsTo('POST /outfits/suggest-options')).toBe(1)
  })

  it('resumes today\'s unanswered proposals before asking for more', async () => {
    server.proposals = [
      look('gone', ['x'], { status: 'skipped' }),
      look('p1'),
      look('p2'),
      look('double', ['x']),
    ]
    open()
    await topIs('p1')
    expect(callsTo('POST /outfits/suggest-options')).toBe(0)
    await waitFor(() => expect(callsTo('POST /outfits/double/skip')).toBe(1))
    expect(callsTo('POST /outfits/p1/skip')).toBe(0)
  })

  it('shows what is worn today instead, with a way back', async () => {
    server.recent = [look('w', undefined, { occasion: 'office', feedback: { worn_at: TODAY, actually_worn: true } as Outfit['feedback'] })]
    open()
    expect(await screen.findByTestId('swipe-worn')).toBeInTheDocument()
    expect(callsTo('POST /outfits/suggest-options')).toBe(0)

    server.suggest = [{ json: [look('n1', undefined, { occasion: 'office' })] }]
    fireEvent.click(button('changedMind'))
    await topIs('w')
    expect(callsTo('DELETE /outfits/w/wear')).toBe(1)
    await waitFor(() =>
      expect(server.bodies['POST /outfits/suggest-options']).toEqual([{ occasion: 'office', include_items: [] }]),
    )
  })

  it('can choose another outfit and keep the one already worn', async () => {
    server.recent = [look('w', undefined, { feedback: { worn_at: TODAY, actually_worn: true } as Outfit['feedback'] })]
    threeLooks()
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'chooseAnother' }))
    await topIs('a')
    expect(callsTo('DELETE /outfits/w/wear')).toBe(0)
  })
})

describe.each([
  ['gesture', { left: () => drag(-120, 0), right: () => drag(120, 0), down: () => drag(0, 130) }],
  [
    'button',
    {
      left: () => fireEvent.click(button('discard')),
      right: () => fireEvent.click(button('wear')),
      down: () => fireEvent.click(button('edit')),
    },
  ],
  [
    'arrow key',
    {
      left: () => fireEvent.keyDown(document.body, { key: 'ArrowLeft' }),
      right: () => fireEvent.keyDown(document.body, { key: 'ArrowRight' }),
      down: () => fireEvent.keyDown(document.body, { key: 'ArrowDown' }),
    },
  ],
])('answering by %s', (_name, go) => {
  beforeEach(async () => {
    threeLooks()
    open()
    await topIs('a')
  })

  it('left skips the outfit, without rejecting it', async () => {
    go.left()
    await topIs('b')
    await waitFor(() => expect(callsTo(DISCARD)).toBe(1))
    expect(server.calls.some((c) => c.includes('reject'))).toBe(false)
    expect(screen.getByTestId('swipe-said')).toHaveTextContent('said.discarded')
  })

  it('right logs it as worn today and skips the ones left over', async () => {
    go.right()
    expect(await screen.findByTestId('swipe-worn')).toBeInTheDocument()
    const sent = server.calls.filter((c) => c.startsWith('POST') && !c.includes('suggest'))
    expect(sent.slice(0, 2)).toEqual(['POST /outfits/a/accept', 'POST /outfits/a/feedback'])
    expect(sent.slice(2).sort()).toEqual(['POST /outfits/b/skip', 'POST /outfits/c/skip'])
    expect(screen.getByTestId('swipe-said')).toHaveTextContent('said.worn')
  })

  it('down swaps a piece and comes back to the updated card, logging nothing', async () => {
    server.overrides['GET /outfits/a/swap-options'] = [
      { json: [{ id: 'new', type: 'shirt', name: 'Piece new', thumbnail_url: null }] },
    ]
    server.overrides['PATCH /outfits/a'] = [{ json: look('a', ['new', 'a-2']) }]
    go.down()
    fireEvent.click(await within(card()).findByRole('button', { name: 'Piece a-1' }))
    fireEvent.click(await screen.findByTestId('swap-option'))
    await waitFor(() => expect(within(card()).getByText('Piece new')).toBeInTheDocument())
    expect(within(card()).queryByText('Piece a-1')).not.toBeInTheDocument()
    // Title and reason were written about the pieces it had before.
    expect(within(card()).queryByText('Why a')).not.toBeInTheDocument()
    expect(within(card()).queryByText('Look a')).not.toBeInTheDocument()
    expect(within(card()).getByText('outfitFallback')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'wear' })).toBeEnabled()
    expect(server.calls.some((c) => /accept|feedback|skip/.test(c))).toBe(false)
  })
})

describe('the gesture', () => {
  beforeEach(async () => {
    threeLooks()
    open()
    await topIs('a')
  })
  const nothingHappened = async () => {
    await settle()
    expect(within(card()).getByText('Look a')).toBeInTheDocument()
    expect(card().style.transform).toBe('none')
    expect(server.calls.some((c) => /accept|skip/.test(c))).toBe(false)
  }

  it('names the action while dragging, solid once letting go would decide', () => {
    point('pointerDown', 180, 200, 0)
    point('pointerMove', 150, 200, 500)
    expect(screen.getByTestId('swipe-label')).toHaveTextContent('discard')
    expect(screen.getByTestId('swipe-label')).toHaveAttribute('data-decided', 'false')
    point('pointerMove', 60, 200, 900)
    expect(screen.getByTestId('swipe-label')).toHaveAttribute('data-decided', 'true')
    expect(card().style.transform).toContain('translate3d(-120px')
  })

  it('springs back after a short drag', async () => {
    drag(50, 10)
    await nothingHappened()
  })

  it('springs back when the browser takes the pointer away', async () => {
    point('pointerDown', 180, 200, 0)
    point('pointerMove', 320, 200, 500)
    point('pointerCancel', 320, 200, 600)
    await nothingHappened()
  })

  it('drops the drag when a second finger lands', async () => {
    point('pointerDown', 180, 200, 0)
    point('pointerMove', 320, 200, 500)
    point('pointerDown', 100, 300, 600, { pointerId: 2, isPrimary: false })
    point('pointerUp', 320, 200, 700)
    await nothingHappened()
  })

  it('leaves the left edge of the screen to Safari', async () => {
    drag(200, 0, { x: 20, y: 200 })
    await nothingHappened()
  })
})

describe('undo', () => {
  it.each([
    ['the button', () => fireEvent.click(button('undo'))],
    ['Backspace', () => fireEvent.keyDown(document.body, { key: 'Backspace' })],
    ['Cmd+Z', () => fireEvent.keyDown(document.body, { key: 'z', metaKey: true })],
  ])('brings the last card back with %s, and it can be worn', async (_name, undo) => {
    threeLooks()
    open()
    await topIs('a')
    expect(button('undo')).toBeDisabled()
    fireEvent.click(button('discard'))
    await topIs('b')
    undo()
    await topIs('a')
    fireEvent.click(button('wear'))
    await screen.findByTestId('swipe-worn')
    expect(callsTo('POST /outfits/a/accept')).toBe(1)
  })

  it('waits for a skip still on its way before wearing, so the wear has the last word', async () => {
    threeLooks()
    let finishSkip = () => {}
    server.overrides[DISCARD] = [new Promise((r) => (finishSkip = () => r({ json: {} })))]
    open()
    await topIs('a')
    fireEvent.click(button('discard'))
    fireEvent.click(button('undo'))
    fireEvent.click(button('wear'))
    await settle()
    expect(callsTo('POST /outfits/a/accept')).toBe(0)
    finishSkip()
    await screen.findByTestId('swipe-worn')
    expect(server.calls.lastIndexOf('POST /outfits/a/accept')).toBeGreaterThan(server.calls.lastIndexOf(DISCARD))
  })

  it('ignores a failed skip once the card is back', async () => {
    threeLooks()
    let failSkip = () => {}
    server.overrides[DISCARD] = [new Promise((r) => (failSkip = () => r({ status: 500 })))]
    open()
    await topIs('a')
    fireEvent.click(button('discard'))
    fireEvent.click(button('undo'))
    failSkip()
    await settle()
    await topIs('a')
    expect(within(screen.getByTestId('swipe-behind')).getByText('Look b')).toBeInTheDocument()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('takes back a wear and puts the card on top again', async () => {
    threeLooks()
    open()
    await topIs('a')
    fireEvent.click(button('wear'))
    fireEvent.click(await screen.findByRole('button', { name: 'changedMind' }))
    await topIs('a')
    expect(callsTo('DELETE /outfits/a/wear')).toBe(1)
    expect(within(screen.getByTestId('swipe-behind')).getByText('Look b')).toBeInTheDocument()
  })

  it('stays on today\'s outfit when the wear cannot be taken back', async () => {
    threeLooks()
    server.overrides['DELETE /outfits/a/wear'] = ['network']
    open()
    await topIs('a')
    fireEvent.click(button('wear'))
    fireEvent.click(await screen.findByRole('button', { name: 'changedMind' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('undoFailed')
    expect(screen.getByTestId('swipe-worn')).toBeInTheDocument()
  })
})

describe('when saving fails', () => {
  it('keeps the card and says so, then a retry works', async () => {
    threeLooks()
    server.overrides['POST /outfits/a/feedback'] = [{ status: 500 }]
    open()
    await topIs('a')
    fireEvent.click(button('wear'))
    expect(await screen.findByRole('alert')).toHaveTextContent('wearFailed')
    await topIs('a')
    expect(callsTo('POST /outfits/b/skip')).toBe(0)
    fireEvent.click(button('wear'))
    await screen.findByTestId('swipe-worn')
  })

  it('takes back a wear whose answer was lost before discarding the card', async () => {
    threeLooks()
    // Saved on the server, but the answer never arrived.
    server.overrides['POST /outfits/a/feedback'] = ['network']
    open()
    await topIs('a')
    fireEvent.click(button('wear'))
    await screen.findByRole('alert')
    fireEvent.click(button('discard'))
    await topIs('b')
    await waitFor(() => expect(callsTo(DISCARD)).toBe(1))
    expect(callsTo('DELETE /outfits/a/wear')).toBe(1)
    expect(server.calls.indexOf('DELETE /outfits/a/wear')).toBeLessThan(server.calls.indexOf(DISCARD))
    // A card that was never worn needs no undo.
    fireEvent.click(button('discard'))
    await waitFor(() => expect(callsTo('POST /outfits/b/skip')).toBe(1))
    expect(callsTo('DELETE /outfits/b/wear')).toBe(0)
  })

  it('takes one answer at a time', async () => {
    threeLooks()
    let finish = () => {}
    server.overrides['POST /outfits/a/accept'] = [new Promise((r) => (finish = () => r({ json: {} })))]
    open()
    await topIs('a')
    fireEvent.click(button('wear'))
    fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' })
    drag(-150, 0)
    await settle()
    expect(button('discard')).toBeDisabled()
    finish()
    await screen.findByTestId('swipe-worn')
    expect(callsTo('POST /outfits/a/accept')).toBe(1)
    expect(callsTo(DISCARD)).toBe(0)
  })

  it('puts a card back in the pile when its skip fails, and says so', async () => {
    threeLooks()
    server.overrides[DISCARD] = ['network']
    open()
    await topIs('a')
    fireEvent.click(button('discard'))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('skipFailed'))
    await topIs('b')
    expect(within(screen.getByTestId('swipe-behind')).getByText('Look a')).toBeInTheDocument()
    expect(button('undo')).toBeDisabled()
  })
})

describe('asking for more', () => {
  it('prefetches when one card is left, and drops combinations already seen', async () => {
    server.suggest = [
      { json: [look('a'), look('b')] },
      { json: [look('a2', ['a-2', 'a-1']), look('d')] },
    ]
    open()
    await topIs('a')
    expect(callsTo('POST /outfits/suggest-options')).toBe(1)
    fireEvent.click(button('discard'))
    await topIs('b')
    await waitFor(() => expect(within(screen.getByTestId('swipe-behind')).getByText('Look d')).toBeInTheDocument())
    await waitFor(() => expect(callsTo('POST /outfits/a2/skip')).toBe(1))
  })

  it('tries once more when everything is a repeat, then says it is finished', async () => {
    const repeat = (id: string) => ({ json: [look(id, ['a-1', 'a-2'])] })
    server.suggest = [{ json: [look('a')] }, repeat('r1'), repeat('r2')]
    open()
    await topIs('a')
    await waitFor(() => expect(callsTo('POST /outfits/suggest-options')).toBe(3))
    fireEvent.click(button('discard'))
    expect(await screen.findByTestId('swipe-finished')).toBeInTheDocument()
    expect(callsTo('POST /outfits/suggest-options')).toBe(3)
    expect(button('undo')).toBeEnabled()

    server.suggest = [{ json: [look('n1'), look('n2')] }]
    fireEvent.click(button('searchAgain'))
    await topIs('n1')
  })

  it('explains when there are too few pieces', async () => {
    server.suggest = [{ status: 400, json: { detail: 'Not enough items in wardrobe' } }]
    open()
    const state = await screen.findByTestId('swipe-tooFew')
    // In the user's language, not the server's English.
    expect(state).toHaveTextContent('tooFewText')
    expect(state).not.toHaveTextContent('Not enough items in wardrobe')
    expect(within(state).getByRole('link', { name: 'wardrobe' })).toHaveAttribute('href', '/dashboard/wardrobe')
  })

  it.each([
    ['the AI quota is used up', { status: 503, json: { detail: 'Daily quota used up' } } as Reply, 'Daily quota used up'],
    ['the network is down', 'network' as Reply, 'failedText'],
  ])('offers a retry when %s', async (_name, reply, message) => {
    server.suggest = [reply, { json: [look('a'), look('b')] }]
    open()
    expect(await screen.findByTestId('swipe-failed')).toHaveTextContent(message)
    fireEvent.click(button('retry'))
    await topIs('a')
  })

  it('keeps an answer for the old occasion out of the new pile', async () => {
    let late = () => {}
    server.suggest = [
      new Promise((r) => (late = () => r({ json: [look('old')] }))),
      { json: [look('n1', undefined, { occasion: 'office' }), look('n2', undefined, { occasion: 'office' })] },
    ]
    open()
    await waitFor(() => expect(callsTo('POST /outfits/suggest-options')).toBe(1))
    fireEvent.click(button('casual'))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /office/ }))
    await topIs('n1')
    late()
    await settle()
    await topIs('n1')
    expect(screen.queryByText('Look old')).not.toBeInTheDocument()
    // It was stored on the server all the same, so choosing an outfit closes it too.
    fireEvent.click(button('wear'))
    await waitFor(() => expect(callsTo('POST /outfits/old/skip')).toBe(1))
  })
})

describe('the keyboard', () => {
  it('leaves the keys to an open dialog and to text fields', async () => {
    threeLooks()
    open(
      <>
        <input aria-label="field" />
        <SwipeScreen />
      </>,
    )
    await topIs('a')
    fireEvent.keyDown(screen.getByLabelText('field'), { key: 'ArrowLeft' })
    fireEvent.keyDown(screen.getByLabelText('field'), { key: 'Backspace' })
    fireEvent.click(button('casual'))
    fireEvent.keyDown(await screen.findByRole('dialog'), { key: 'ArrowLeft' })
    await settle()
    expect(callsTo(DISCARD)).toBe(0)
  })

  it('leaves choosing a piece with Escape', async () => {
    threeLooks()
    open()
    await topIs('a')
    fireEvent.keyDown(document.body, { key: 'ArrowDown' })
    expect(await within(card()).findByRole('button', { name: 'Piece a-1' })).toBeInTheDocument()
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' })
    fireEvent.keyDown(document.body, { key: 'Escape' })
    await topIs('a')
    expect(callsTo(DISCARD)).toBe(0)
  })
})

describe('the home', () => {
  it('has the date as its title and the weather under it', async () => {
    expect(dayTitle('2026-12-24', 'it')).toBe('Giovedì 24 dicembre')
    open(<TodayHeading today="2026-12-24" />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Thursday, December 24')
    expect(await screen.findByText(/6°C/)).toBeInTheDocument()
  })
})
