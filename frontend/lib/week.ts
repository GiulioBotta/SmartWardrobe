// Fork: what was worn in the last seven days, today last, for the strip of colours on the home.
import { daysAgo, wornOn } from '@/lib/quick-log';
import type { Outfit } from '@/lib/types';

export interface DayWorn {
  day: string;
  outfit: Outfit | null;
}

export function weekOf(outfits: readonly Outfit[], today: string): DayWorn[] {
  return [6, 5, 4, 3, 2, 1, 0].map((back) => {
    const day = daysAgo(today, back);
    return { day, outfit: outfits.find((o) => o.items.length > 0 && wornOn(o) === day) ?? null };
  });
}
