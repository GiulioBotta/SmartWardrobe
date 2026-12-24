'use client';

// Fork: what an outfit card shows: title, one reason, the pieces.
import { memo } from 'react';
import { useTranslations } from 'next-intl';
import { PieceGrid } from '@/components/swipe/piece-grid';
import { useOccasionLabel } from '@/lib/hooks/use-translated-constants';
import type { Outfit, OutfitItem } from '@/lib/types';

/**
 * After a swap neither the title nor the reason is shown: both are written about the pieces the
 * outfit started with ("Eleganza serale con maglione nero") and may name the one that left.
 */
export function useOutfitWords(): (outfit: Outfit, edited: boolean) => { title: string; reason: string | null } {
  const t = useTranslations('outfits.cards');
  const occasionLabel = useOccasionLabel();
  return (outfit, edited) => {
    const plain = t('outfitFallback', { occasion: occasionLabel(outfit.occasion) });
    if (edited) return { title: outfit.name || plain, reason: null };
    return { title: outfit.reasoning || outfit.name || plain, reason: outfit.highlights?.[0] ?? null };
  };
}

interface OutfitFaceProps {
  outfit: Outfit;
  edited: boolean;
  onPick?: (item: OutfitItem) => void;
}

export const OutfitFace = memo(function OutfitFace({ outfit, edited, onPick }: OutfitFaceProps) {
  const t = useTranslations('swipe');
  const { title, reason } = useOutfitWords()(outfit, edited);
  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-3 sm:p-4">
      <div className="shrink-0 space-y-1">
        <h2 className="line-clamp-2 text-balance font-serif text-lg leading-snug">
          {onPick ? t('pickPiece') : title}
        </h2>
        {!onPick && reason && (
          <p className="line-clamp-2 text-sm leading-snug text-muted-foreground">{reason}</p>
        )}
      </div>
      <div className="min-h-0 flex-1">
        <PieceGrid items={outfit.items} onPick={onPick} />
      </div>
    </div>
  );
});
