'use client';

// Fork: an outfit laid out as on a bed, with the garments cut out of their photos. Fills the
// height it is given.
import { PieceGrid } from '@/components/swipe/piece-grid';
import { useCutouts } from '@/lib/hooks/use-cutouts';
import { useTypeLabel } from '@/lib/hooks/use-translated-constants';
import { layoutOutfit } from '@/lib/outfit-layout';
import type { OutfitItem } from '@/lib/types';
import { cn } from '@/lib/utils';

export function OutfitComposition({ items, className }: { items: OutfitItem[]; className?: string }) {
  const { urlFor, settled } = useCutouts();
  const typeLabel = useTypeLabel();
  const placed = layoutOutfit(items);

  if (!placed) return <PieceGrid items={items} />;
  return (
    <div data-testid="outfit-composition" className={cn('relative mx-auto h-full w-full max-w-lg', className)}>
      {placed.map(({ item, x, y, w, h, z, tilt }) => {
        const label = item.name || typeLabel(item.type);
        const cutout = urlFor(item.id);
        const src = cutout ?? item.image_url ?? item.thumbnail_url;
        return (
          <div
            key={item.id}
            style={{
              left: `${x}%`,
              top: `${y}%`,
              width: `${w}%`,
              height: `${h}%`,
              zIndex: z,
              transform: tilt ? `rotate(${tilt}deg)` : undefined,
            }}
            className="absolute flex items-center justify-center"
          >
            {!settled ? null : src ? (
              <img
                src={src}
                alt={label}
                draggable={false}
                className={cn(
                  'max-h-full max-w-full object-contain',
                  cutout ? 'h-full w-full drop-shadow-[0_8px_10px_rgb(27_20_22/0.25)]' : 'rounded-xl',
                )}
              />
            ) : (
              <span className="rounded-xl bg-background/50 px-3 py-2 text-center text-sm">{label}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}

const SHAPES = layoutOutfit([{ type: 'coat' }, { type: 'sweater' }, { type: 'jeans' }, { type: 'sneakers' }])!;

/** The places the pieces will take, while an outfit is on its way. */
export function OutfitShapes() {
  return (
    <div aria-hidden="true" className="relative mx-auto h-full w-full max-w-lg">
      {SHAPES.map(({ item, x, y, w, h }) => (
        <div
          key={item.type}
          style={{ left: `${Math.max(x, 0) + 4}%`, top: `${y + 3}%`, width: `${w - 12}%`, height: `${h - 8}%` }}
          className="absolute animate-pulse rounded-3xl bg-foreground/10 motion-reduce:animate-none"
        />
      ))}
    </div>
  );
}
