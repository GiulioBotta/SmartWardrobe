// Fork: the pile of proposed outfits on the swipe screen, as pure functions. Everything that talks
// to the server is in components/swipe/use-swipe-deck.ts.
import type { Outfit } from '@/lib/types';

export interface Deck {
  /** The first one is on top. */
  cards: Outfit[];
  /** Set aside in this session, the last one last: what undo brings back. */
  discarded: Outfit[];
  /** Combinations already proposed today for this occasion. */
  seen: ReadonlySet<string>;
  /** Outfits with a swapped piece: their title and reason may still name the piece that left. */
  edited: ReadonlySet<string>;
}

export const EMPTY_DECK: Deck = { cards: [], discarded: [], seen: new Set(), edited: new Set() };

export type DeckAction =
  | { type: 'reset'; cards?: Outfit[] }
  | { type: 'markSeen'; outfits: readonly Outfit[] }
  | { type: 'add'; outfits: readonly Outfit[] }
  | { type: 'discard'; id: string }
  | { type: 'undo' }
  | { type: 'skipFailed'; id: string }
  | { type: 'swapped'; outfit: Outfit }
  | { type: 'worn'; id: string }
  | { type: 'putOnTop'; outfit: Outfit };

/** The same pieces are the same outfit, whatever their order. */
export function combinationKey(outfit: Pick<Outfit, 'items'>): string {
  return outfit.items
    .map((item) => item.id)
    .sort()
    .join(',');
}

/** Splits a new answer into combinations not seen yet and repeats, also within the answer itself. */
export function splitNew(
  seen: ReadonlySet<string>,
  outfits: readonly Outfit[],
): { fresh: Outfit[]; repeated: Outfit[] } {
  const known = new Set(seen);
  const fresh: Outfit[] = [];
  const repeated: Outfit[] = [];
  for (const outfit of outfits) {
    const key = combinationKey(outfit);
    if (known.has(key)) {
      repeated.push(outfit);
    } else {
      known.add(key);
      fresh.push(outfit);
    }
  }
  return { fresh, repeated };
}

const withKeys = (seen: ReadonlySet<string>, outfits: readonly Outfit[]) =>
  new Set([...Array.from(seen), ...outfits.map(combinationKey)]);

export function deckReducer(deck: Deck, action: DeckAction): Deck {
  switch (action.type) {
    case 'reset': {
      const cards = action.cards ?? [];
      return { ...EMPTY_DECK, cards, seen: withKeys(new Set(), cards) };
    }
    case 'markSeen':
      return { ...deck, seen: withKeys(deck.seen, action.outfits) };
    case 'add': {
      const { fresh } = splitNew(deck.seen, action.outfits);
      return { ...deck, cards: [...deck.cards, ...fresh], seen: withKeys(deck.seen, fresh) };
    }
    case 'discard': {
      const card = deck.cards.find((o) => o.id === action.id);
      if (!card) return deck;
      return {
        ...deck,
        cards: deck.cards.filter((o) => o !== card),
        discarded: [...deck.discarded, card],
      };
    }
    case 'undo': {
      const card = deck.discarded[deck.discarded.length - 1];
      if (!card) return deck;
      return { ...deck, cards: [card, ...deck.cards], discarded: deck.discarded.slice(0, -1) };
    }
    case 'skipFailed': {
      // Back in the pile right behind the card on top: replacing the one under the finger
      // would make the next swipe decide about the wrong outfit.
      const card = deck.discarded.find((o) => o.id === action.id);
      if (!card) return deck;
      const [top, ...rest] = deck.cards;
      return {
        ...deck,
        cards: top ? [top, card, ...rest] : [card],
        discarded: deck.discarded.filter((o) => o !== card),
      };
    }
    case 'swapped': {
      const { outfit } = action;
      const replace = (list: Outfit[]) => list.map((o) => (o.id === outfit.id ? outfit : o));
      const key = combinationKey(outfit);
      return {
        // The new combination may already be waiting further down the pile.
        cards: replace(deck.cards).filter((o) => o.id === outfit.id || combinationKey(o) !== key),
        discarded: replace(deck.discarded),
        seen: withKeys(deck.seen, [outfit]),
        edited: new Set([...Array.from(deck.edited), outfit.id]),
      };
    }
    case 'worn':
      return { ...deck, cards: deck.cards.filter((o) => o.id !== action.id) };
    case 'putOnTop': {
      const { outfit } = action;
      return {
        ...deck,
        cards: [outfit, ...deck.cards.filter((o) => o.id !== outfit.id)],
        discarded: deck.discarded.filter((o) => o.id !== outfit.id),
        seen: withKeys(deck.seen, [outfit]),
      };
    }
  }
}

/** Ask for more while the last card is still being looked at, so the next one is ready. */
export function needsMore(deck: Pick<Deck, 'cards'>): boolean {
  return deck.cards.length <= 1;
}

const OPEN_STATUSES = new Set(['pending', 'sent', 'viewed']);

/** Today's proposals split into those still to answer and those already answered or worn. */
export function splitAnswered(outfits: readonly Outfit[]): { open: Outfit[]; answered: Outfit[] } {
  const isOpen = (o: Outfit) =>
    OPEN_STATUSES.has(o.status) && !o.feedback?.worn_at && o.items.length > 0;
  return { open: outfits.filter(isOpen), answered: outfits.filter((o) => !isOpen(o)) };
}

export type SwipeDirection = 'left' | 'right' | 'down';

export interface Drag {
  dx: number;
  dy: number;
  /** Pixels per millisecond over the last moments of the drag. */
  vx: number;
  vy: number;
  /** Width of the card. */
  width: number;
}

const SIDE_FRACTION = 0.28;
const DOWN_DISTANCE = 110;
const FLICK_SPEED = 0.5;
const FLICK_DISTANCE = 32;

/** Where a drag is heading and how far it is from deciding, from 0 to 1 (1 = past the threshold). */
export function dragIntent({ dx, dy, width }: Pick<Drag, 'dx' | 'dy' | 'width'>): {
  direction: SwipeDirection | null;
  progress: number;
} {
  if (dy > Math.abs(dx)) return { direction: 'down', progress: Math.min(1, dy / DOWN_DISTANCE) };
  if (dx === 0) return { direction: null, progress: 0 };
  return {
    direction: dx > 0 ? 'right' : 'left',
    progress: width > 0 ? Math.min(1, Math.abs(dx) / (width * SIDE_FRACTION)) : 0,
  };
}

/** What letting go means: far enough, or a fast flick the same way. Null springs back. */
export function decideSwipe(drag: Drag): SwipeDirection | null {
  const { direction, progress } = dragIntent(drag);
  if (!direction) return null;
  if (progress >= 1) return direction;
  const [distance, speed] =
    direction === 'down'
      ? [drag.dy, drag.vy]
      : direction === 'right'
        ? [drag.dx, drag.vx]
        : [-drag.dx, -drag.vx];
  return distance >= FLICK_DISTANCE && speed >= FLICK_SPEED ? direction : null;
}
