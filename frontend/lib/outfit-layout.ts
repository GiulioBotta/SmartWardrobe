// Fork: where each piece of an outfit lies when it is laid out as on a bed: jacket to the left, top
// over trousers to the right, shoes at the bottom. Places are percentages of the stage; pieces
// overlap on purpose; a jacket, which is tilted, starts a little outside the edge.

export interface Place {
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  /** Degrees. */
  tilt: number;
}

export type Placed<T> = Place & { item: T };

type Kind = 'outer' | 'top' | 'full' | 'bottom' | 'shoes' | 'extra';

const KIND: Record<string, Kind> = {
  jacket: 'outer',
  coat: 'outer',
  blazer: 'outer',
  dress: 'full',
  jumpsuit: 'full',
  suit: 'full',
  pants: 'bottom',
  jeans: 'bottom',
  shorts: 'bottom',
  skirt: 'bottom',
  shoes: 'shoes',
  sneakers: 'shoes',
  boots: 'shoes',
  sandals: 'shoes',
  // Hoodies and cardigans are worn over a top here, never as the outer layer (outfit_layers.py).
  hoodie: 'top',
  cardigan: 'top',
  sweater: 'top',
  vest: 'top',
  shirt: 'top',
  't-shirt': 'top',
  top: 'top',
  polo: 'top',
  blouse: 'top',
  'tank-top': 'top',
};

// Of two tops, the one worn over the other is the one you see.
const OVER = ['cardigan', 'hoodie', 'vest', 'sweater'];

const place = (x: number, y: number, w: number, h: number, z: number, tilt = 0): Place => ({ x, y, w, h, z, tilt });

interface Template {
  main: Partial<Record<Kind, Place>>;
  extras: Place[];
}

const WITH_JACKET: Template = {
  main: {
    outer: place(-3, 1, 53, 62, 2, -5),
    top: place(40, 1, 57, 52, 3),
    bottom: place(46, 36, 45, 63, 1),
    shoes: place(4, 70, 42, 29, 4),
  },
  extras: [place(74, 70, 25, 28, 5, 6), place(0, 48, 27, 24, 5, -6), place(74, 48, 25, 22, 5, 4)],
};

const WITHOUT_JACKET: Template = {
  main: {
    top: place(2, 1, 60, 58, 3),
    bottom: place(50, 16, 48, 82, 1),
    shoes: place(4, 68, 44, 30, 4),
  },
  extras: [place(70, 0, 28, 26, 5, 6), place(40, 72, 24, 26, 5, -6), place(74, 72, 25, 26, 5, 4)],
};

const DRESS: Template = {
  main: {
    outer: place(-3, 4, 50, 66, 1, -5),
    full: place(32, 1, 54, 97, 2),
    shoes: place(4, 70, 40, 28, 4),
  },
  extras: [place(74, 64, 26, 32, 5, 6), place(74, 4, 25, 26, 5, -4), place(74, 34, 25, 26, 5, 4)],
};

/** Null when there are more pieces than places: the caller shows a plain grid. */
export function layoutOutfit<T extends { type: string }>(items: readonly T[]): Placed<T>[] | null {
  if (items.length === 0) return null;
  if (items.length === 1) return [{ ...place(8, 4, 84, 92, 1), item: items[0] }];

  const byKind = (kind: Kind) => items.filter((item) => (KIND[item.type] ?? 'extra') === kind);
  const tops = byKind('top');
  const over = tops.find((item) => OVER.includes(item.type));
  const main: Partial<Record<Kind, T>> = {
    outer: byKind('outer')[0],
    full: byKind('full')[0],
    top: over ?? tops[0],
    bottom: byKind('bottom')[0],
    shoes: byKind('shoes')[0],
  };
  const template = main.full ? DRESS : main.outer ? WITH_JACKET : WITHOUT_JACKET;

  const placed: Placed<T>[] = [];
  const taken = new Set<T>();
  for (const [kind, item] of Object.entries(main) as [Kind, T | undefined][]) {
    const where = template.main[kind];
    if (!item || !where) continue;
    placed.push({ ...where, item });
    taken.add(item);
  }
  const rest = items.filter((item) => !taken.has(item));
  if (rest.length > template.extras.length) return null;
  rest.forEach((item, i) => placed.push({ ...template.extras[i], item }));
  return placed;
}
