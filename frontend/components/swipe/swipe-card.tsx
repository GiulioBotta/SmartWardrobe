'use client';

// Fork: the card on top of the pile. It follows the finger and tips like a hanger pushed along its
// rail: the top leads, the bottom trails.
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useSwipeGesture, type SwipeOffset } from '@/lib/hooks/use-swipe-gesture';
import { dragIntent, type SwipeDirection } from '@/lib/swipe-deck';
import { cn } from '@/lib/utils';

export const LEAVE_MS = 200;
const MAX_TILT = 7;

const FACE = 'absolute inset-0 overflow-hidden rounded-2xl border bg-card shadow-sm';

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function hang({ x, y, width }: SwipeOffset): CSSProperties {
  if (x === 0 && y === 0) return { transform: 'none' };
  const tilt = width > 0 ? Math.max(-1, Math.min(1, x / width)) * MAX_TILT : 0;
  // Upwards nothing happens, so the card barely gives.
  const down = y < 0 ? y / 6 : y;
  return { transform: `translate3d(${x}px, ${down}px, 0) rotate(${tilt}deg)` };
}

interface SwipeCardProps {
  children: ReactNode;
  disabled: boolean;
  /** Its answer is being saved: it waits to one side until the server says yes. */
  saving: boolean;
  /** Came back from the left, after an undo. */
  returning: boolean;
  onSwipe: (direction: SwipeDirection, offset: SwipeOffset) => void;
}

export function SwipeCard({ children, disabled, saving, returning, onSwipe }: SwipeCardProps) {
  const { dragging, offset, handlers } = useSwipeGesture({ disabled, onSwipe });
  const { direction, progress } = saving
    ? { direction: 'right' as const, progress: 1 }
    : dragIntent({ dx: offset.x, dy: offset.y, width: offset.width });

  return (
    <div
      {...handlers}
      data-testid="swipe-card"
      aria-busy={saving}
      onDragStart={(event) => event.preventDefault()}
      style={saving ? undefined : hang(offset)}
      className={cn(
        FACE,
        // The top edge is what hangs from the rail.
        'origin-top select-none',
        disabled ? 'touch-auto' : 'cursor-grab touch-none',
        dragging && 'cursor-grabbing',
        !dragging && 'transition-transform duration-200 ease-out motion-reduce:transition-none',
        saving && 'translate-x-6 rotate-1 motion-reduce:translate-x-0 motion-reduce:rotate-0',
        returning &&
          'animate-in fade-in slide-in-from-left-full duration-200 ease-out motion-reduce:slide-in-from-left-0',
      )}
    >
      {children}
      {direction && <ActionLabel direction={direction} progress={progress} />}
    </div>
  );
}

function ActionLabel({ direction, progress }: { direction: SwipeDirection; progress: number }) {
  const t = useTranslations('swipe');
  const decided = progress >= 1;
  return (
    <span
      aria-hidden="true"
      data-testid="swipe-label"
      data-decided={decided}
      // Readable from the first pixels, then solid once letting go decides.
      style={{ opacity: decided ? 1 : 0.35 + progress * 0.5 }}
      className={cn(
        'pointer-events-none absolute top-3 rounded-full border border-primary px-4 py-2 text-sm font-semibold',
        decided ? 'bg-primary text-primary-foreground' : 'bg-card text-foreground',
        direction === 'right' && 'left-3',
        direction === 'left' && 'right-3',
        direction === 'down' && 'left-1/2 -translate-x-1/2',
      )}
    >
      {direction === 'right' ? t('wear') : direction === 'left' ? t('discard') : t('edit')}
    </span>
  );
}

/** The next outfit, waiting behind. */
export function CardBehind({ children }: { children: ReactNode }) {
  return (
    <div aria-hidden="true" data-testid="swipe-behind" className={cn(FACE, 'translate-y-3 scale-[0.97] shadow-none')}>
      {children}
    </div>
  );
}

/** A card that has been answered, sliding off from where it was let go. */
export function LeavingCard({
  children,
  direction,
  from,
}: {
  children: ReactNode;
  direction: 'left' | 'right';
  from: SwipeOffset;
}) {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    // Two frames, so that the starting position is painted before the transition begins.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setGone(true));
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const side = direction === 'right' ? 1 : -1;
  const away: CSSProperties = {
    transform: `translate3d(${side * 115}%, ${from.y}px, 0) rotate(${side * MAX_TILT}deg)`,
  };
  return (
    <div
      aria-hidden="true"
      style={{
        ...(gone && !prefersReducedMotion() ? away : hang(from)),
        opacity: gone ? 0 : 1,
        transitionDuration: `${LEAVE_MS}ms`,
      }}
      className={cn(FACE, 'pointer-events-none origin-top transition-[transform,opacity] ease-out')}
    >
      {children}
    </div>
  );
}
