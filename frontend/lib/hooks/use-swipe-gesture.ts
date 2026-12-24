'use client';

// Fork: drags one card with the finger or the mouse and reports where it was let go.
import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { decideSwipe, type SwipeDirection } from '@/lib/swipe-deck';

/** Safari's "back" gesture starts here. */
const SCREEN_EDGE = 24;
const VELOCITY_WINDOW_MS = 100;

interface Sample {
  x: number;
  y: number;
  time: number;
}

interface ActiveDrag {
  pointerId: number;
  start: Sample;
  recent: Sample[];
  width: number;
}

export interface SwipeOffset {
  x: number;
  y: number;
  width: number;
}

export const NO_OFFSET: SwipeOffset = { x: 0, y: 0, width: 0 };

const sampleOf = (event: PointerEvent): Sample => ({
  x: event.clientX,
  y: event.clientY,
  time: event.timeStamp,
});

export function useSwipeGesture({
  disabled,
  onSwipe,
}: {
  disabled: boolean;
  onSwipe: (direction: SwipeDirection, offset: SwipeOffset) => void;
}) {
  const drag = useRef<ActiveDrag | null>(null);
  const [dragging, setDragging] = useState(false);
  const [offset, setOffset] = useState<SwipeOffset>(NO_OFFSET);

  const cancel = useCallback(() => {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
    setOffset(NO_OFFSET);
  }, []);

  useEffect(() => {
    if (disabled) cancel();
  }, [disabled, cancel]);

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    // A second finger is not a swipe: drop the drag instead of guessing which one counts.
    if (drag.current || !event.isPrimary) {
      cancel();
      return;
    }
    if (disabled || event.button !== 0) return;
    if (event.pointerType !== 'mouse' && event.clientX < SCREEN_EDGE) return;
    const start = sampleOf(event);
    drag.current = {
      pointerId: event.pointerId,
      start,
      recent: [start],
      width: event.currentTarget.offsetWidth,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDragging(true);
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const current = drag.current;
    if (!current || event.pointerId !== current.pointerId) return;
    const now = sampleOf(event);
    current.recent = [...current.recent.filter((s) => now.time - s.time <= VELOCITY_WINDOW_MS), now];
    setOffset({ x: now.x - current.start.x, y: now.y - current.start.y, width: current.width });
  };

  const onPointerUp = (event: PointerEvent<HTMLElement>) => {
    const current = drag.current;
    if (!current || event.pointerId !== current.pointerId) return;
    const end = sampleOf(event);
    const from = current.recent.find((s) => end.time - s.time <= VELOCITY_WINDOW_MS) ?? end;
    const elapsed = Math.max(1, end.time - from.time);
    const released = {
      x: end.x - current.start.x,
      y: end.y - current.start.y,
      width: current.width,
    };
    const direction = decideSwipe({
      dx: released.x,
      dy: released.y,
      vx: (end.x - from.x) / elapsed,
      vy: (end.y - from.y) / elapsed,
      width: current.width,
    });
    cancel();
    if (direction) onSwipe(direction, released);
  };

  const onLost = (event: PointerEvent<HTMLElement>) => {
    if (drag.current?.pointerId === event.pointerId) cancel();
  };

  return {
    dragging,
    offset,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel: onLost,
      onLostPointerCapture: onLost,
    },
  };
}
