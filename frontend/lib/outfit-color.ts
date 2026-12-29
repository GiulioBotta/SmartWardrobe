// Fork: "il colore di oggi", the colour the home and the swipe screen take from an outfit. A mid
// tone in both themes: on a near-black page black garments would disappear.
import type { CSSProperties } from 'react';
import { colorSwatch, normalizeColor } from '@/lib/colors';
import { slotOf, type Slot } from '@/lib/quick-log';

export interface FieldColor {
  light: string;
  dark: string;
}

/** Text on every field; each colour below is at least 4.5:1 against it. */
export const FIELD_INK = '#1B1416';

/** For outfits all in black, white and gray. */
export const NO_COLOR_FIELD: FieldColor = { light: '#CFCBC6', dark: '#8D867D' };

// How much a colour says about the outfit. Three fixed levels rather than a computed saturation:
// by the numbers khaki trousers would beat a burgundy sweater.
const QUIET = 1;
const MEDIUM = 2;
const STRONG = 3;

const FIELDS: Record<string, FieldColor & { strength: number }> = {
  red: { light: '#E08A7E', dark: '#C96D60', strength: STRONG },
  burgundy: { light: '#C98F95', dark: '#B2777D', strength: STRONG },
  pink: { light: '#E3A3B2', dark: '#C46C81', strength: STRONG },
  green: { light: '#A3B796', dark: '#778D68', strength: STRONG },
  olive: { light: '#B1B586', dark: '#868A5D', strength: STRONG },
  yellow: { light: '#E0BC62', dark: '#A38231', strength: STRONG },
  orange: { light: '#E09A62', dark: '#BF753A', strength: STRONG },
  purple: { light: '#B09FC6', dark: '#927FAB', strength: STRONG },
  gold: { light: '#D0B062', dark: '#9F833F', strength: STRONG },
  navy: { light: '#9DB6CF', dark: '#6A8AAA', strength: MEDIUM },
  blue: { light: '#93B4D8', dark: '#608AB7', strength: MEDIUM },
  'light-blue': { light: '#8FB6CC', dark: '#5D8DA8', strength: MEDIUM },
  brown: { light: '#C29C85', dark: '#A67E66', strength: QUIET },
  tan: { light: '#C6B28C', dark: '#9B8459', strength: QUIET },
  beige: { light: '#CDBB9C', dark: '#9B835A', strength: QUIET },
  cream: { light: '#CFC29F', dark: '#968557', strength: QUIET },
};

// The bigger the piece, the more of its colour is on show.
const SIZE: Record<Slot, number> = { outerwear: 5, tops: 4, bottoms: 3, shoes: 2, accessories: 1 };

/** The field of one garment colour; null for black, white, gray, silver and unknown names. */
export function fieldFor(color: string | null): FieldColor | null {
  const known = color ? FIELDS[normalizeColor(color) ?? ''] : undefined;
  return known ? { light: known.light, dark: known.dark } : null;
}

/** The most colourful piece; between equals, the biggest. */
function colorOf(items: readonly { type: string; primary_color: string | null }[]): string | null {
  let best: string | null = null;
  let bestScore = 0;
  for (const item of items) {
    const color = item.primary_color ? normalizeColor(item.primary_color) : null;
    const field = color ? FIELDS[color] : undefined;
    if (!field) continue;
    const score = field.strength * 10 + SIZE[slotOf(item.type)];
    if (score > bestScore) {
      bestScore = score;
      best = color;
    }
  }
  return best;
}

export function fieldColor(items: readonly { type: string; primary_color: string | null }[]): FieldColor {
  return fieldFor(colorOf(items)) ?? NO_COLOR_FIELD;
}

/** For an element with the class "field" that has a colour of its own: a card, a dialog. */
export function fieldStyle(color: FieldColor): CSSProperties {
  return { '--field-light': color.light, '--field-dark': color.dark } as CSSProperties;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The garment's own colour, with the more readable of black and white on it. */
export function outfitSwatch(items: readonly { type: string; primary_color: string | null }[]): {
  backgroundColor: string;
  color: string;
} {
  const color = colorOf(items);
  const backgroundColor = color ? colorSwatch(color) : NO_COLOR_FIELD.dark;
  // 0.179 is where the two are equally readable.
  return { backgroundColor, color: luminance(backgroundColor) > 0.179 ? '#000000' : '#FFFFFF' };
}
