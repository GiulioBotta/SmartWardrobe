'use client';

// Fork: the last seven days as the colours that were worn, today last.
import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { OutfitComposition } from '@/components/outfits/outfit-composition';
import { useOutfitWords } from '@/components/swipe/outfit-face';
import { dayTitle } from '@/components/today/today-heading';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { fieldColor, fieldStyle, outfitSwatch } from '@/lib/outfit-color';
import type { Outfit } from '@/lib/types';
import { cn } from '@/lib/utils';
import { weekOf } from '@/lib/week';

const CELL = 'flex h-16 w-full items-start p-2 text-sm font-semibold';

export function WeekStrip({ outfits, today }: { outfits: readonly Outfit[]; today: string }) {
  const t = useTranslations('wearly.today');
  const locale = useLocale();
  const words = useOutfitWords();
  const [opened, setOpened] = useState<{ day: string; outfit: Outfit } | null>(null);

  return (
    <>
      <ol aria-label={t('week')} className="grid grid-cols-7">
        {weekOf(outfits, today).map(({ day, outfit }) => {
          const name = dayTitle(day, locale);
          const letter = new Date(`${day}T12:00:00`).toLocaleDateString(locale, { weekday: 'narrow' });
          return (
            <li key={day} aria-current={day === today ? 'date' : undefined}>
              {outfit ? (
                <button
                  type="button"
                  aria-label={`${name}: ${words(outfit, false).title}`}
                  onClick={() => setOpened({ day, outfit })}
                  style={outfitSwatch(outfit.items)}
                  className={cn(
                    CELL,
                    'transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-white',
                  )}
                >
                  {letter}
                </button>
              ) : (
                <div className={cn(CELL, day === today && 'bg-ink text-white')}>
                  <span aria-hidden="true">{letter}</span>
                  <span className="sr-only">{t('noOutfitThatDay', { day: name })}</span>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <Dialog open={opened !== null} onOpenChange={(isOpen) => !isOpen && setOpened(null)}>
        {opened && (
          <DialogContent
            style={fieldStyle(fieldColor(opened.outfit.items))}
            className="field flex h-[min(80dvh,40rem)] max-w-md flex-col border-0 p-5"
          >
            <div className="space-y-1 pr-8">
              <DialogTitle className="font-display text-2xl leading-tight">{words(opened.outfit, false).title}</DialogTitle>
              <DialogDescription>{dayTitle(opened.day, locale)}</DialogDescription>
            </div>
            <div className="min-h-0 flex-1">
              <OutfitComposition items={opened.outfit.items} />
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
