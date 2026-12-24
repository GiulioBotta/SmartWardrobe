'use client';

// Fork: an outfit's pieces laid out to fill the height they are given, photos whole.
import { Shirt } from 'lucide-react';
import { useTypeLabel } from '@/lib/hooks/use-translated-constants';
import type { OutfitItem } from '@/lib/types';
import { cn } from '@/lib/utils';

interface PieceGridProps {
  items: OutfitItem[];
  /** Turns the pieces into buttons, to choose the one to change. */
  onPick?: (item: OutfitItem) => void;
}

export function PieceGrid({ items, onPick }: PieceGridProps) {
  const typeLabel = useTypeLabel();
  const columns = items.length <= 1 ? 1 : items.length <= 4 ? 2 : 3;

  return (
    <ul
      className={cn(
        'grid h-full min-h-0 auto-rows-[minmax(0,1fr)] gap-2',
        columns === 1 && 'grid-cols-1',
        columns === 2 && 'grid-cols-2',
        columns === 3 && 'grid-cols-3',
      )}
    >
      {items.map((item, index) => {
        const label = item.name || typeLabel(item.type);
        return (
          <li
            key={item.id}
            data-testid="swipe-piece"
            className={cn(
              'relative min-h-0 min-w-0',
              // Two small pieces beside a large one, instead of a hole in the last row.
              items.length === 3 && index === 0 && 'row-span-2',
              onPick && 'p-1',
            )}
          >
            <div className="flex h-full flex-col items-center justify-center gap-1 [container-type:size]">
              {/* The largest square that leaves a line for the name: the photos are square. */}
              <div className="flex aspect-square w-[min(100cqw,100cqh-1.25rem)] shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted">
                {item.thumbnail_url ? (
                  <img src={item.thumbnail_url} alt="" draggable={false} className="h-full w-full object-contain" />
                ) : (
                  <Shirt className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
                )}
              </div>
              <span
                aria-hidden={onPick ? true : undefined}
                className="w-full shrink-0 truncate text-center text-xs text-muted-foreground"
              >
                {label}
              </span>
            </div>
            {onPick && (
              // Laid over the piece rather than around it, so the photo is not loaded again.
              <button
                type="button"
                aria-label={label}
                onClick={() => onPick(item)}
                className="absolute inset-0 rounded-lg border border-input transition-colors hover:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}
