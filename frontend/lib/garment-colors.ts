// Fork: the secondary colours of a garment. The server stores one list with every colour, the
// main one included, and the outfit scorer reads the whole list.
import { normalizeColor } from '@/lib/colors';

export interface ColoredGarment {
  primary_color?: string | null;
  colors?: string[] | null;
}

export interface ColorChanges {
  primary_color?: string;
  colors: string[];
}

// A name outside the vocabulary is kept as it is, so editing never loses it.
const known = (name: string) => normalizeColor(name) ?? name;

export function otherColors(
  primary: string | null | undefined,
  colors: string[] | null | undefined,
): string[] {
  const main = primary ? known(primary) : null;
  return Array.from(new Set((colors ?? []).map(known))).filter((color) => color !== main);
}

export function colorList(primary: string | null | undefined, others: string[]): string[] {
  return [...(primary ? [known(primary)] : []), ...otherColors(primary, others)];
}

// The main colour travels with the list: sent alone, it would leave the old one in the list,
// where it keeps counting when outfits are matched.
export function colorChanges(
  before: ColoredGarment,
  primary: string | null | undefined,
  others: string[],
): ColorChanges | undefined {
  const start = colorList(before.primary_color, otherColors(before.primary_color, before.colors));
  const next = colorList(primary, others);
  const sameMain = (before.primary_color ? known(before.primary_color) : '') === (primary ? known(primary) : '');
  if (sameMain && start.length === next.length && next.every((color) => start.includes(color))) {
    return undefined;
  }
  return { ...(primary ? { primary_color: known(primary) } : {}), colors: next };
}
