'use client';

// Fork: the end of the swipe screen: what is logged as worn today, and the way back.
import { useTranslations } from 'next-intl';
import { useOutfitWords } from '@/components/swipe/outfit-face';
import { PieceGrid } from '@/components/swipe/piece-grid';
import { Button } from '@/components/ui/button';
import type { Outfit } from '@/lib/types';

interface WornTodayProps {
  outfits: Outfit[];
  edited: ReadonlySet<string>;
  busy: boolean;
  error: string | null;
  onUndo: (outfit: Outfit) => void;
  onChooseAnother: () => void;
}

export function WornToday({ outfits, edited, busy, error, onUndo, onChooseAnother }: WornTodayProps) {
  const t = useTranslations('swipe');
  const words = useOutfitWords();
  return (
    <div className="mx-auto max-w-md space-y-6" data-testid="swipe-worn">
      <h1 className="font-serif text-3xl tracking-tight">{t('wornTitle')}</h1>
      {outfits.map((outfit) => (
        <article key={outfit.id} className="space-y-3">
          <h2 className="font-serif text-lg leading-snug">{words(outfit, edited.has(outfit.id)).title}</h2>
          <div className="h-56">
            <PieceGrid items={outfit.items} />
          </div>
          <Button variant="outline" className="h-11 w-full" disabled={busy} onClick={() => onUndo(outfit)}>
            {t('changedMind')}
          </Button>
        </article>
      ))}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button variant="ghost" className="h-11 w-full" disabled={busy} onClick={onChooseAnother}>
        {t('chooseAnother')}
      </Button>
    </div>
  );
}
