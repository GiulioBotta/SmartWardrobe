'use client';

// Fork: the first thing on the home: a title, an outfit as big as the screen allows, what to do.
import type { ReactNode } from 'react';
import { OutfitComposition, OutfitShapes } from '@/components/outfits/outfit-composition';
import type { OutfitItem } from '@/lib/types';

interface TodayStageProps {
  title: string;
  text?: ReactNode;
  /** 'loading' draws the places the pieces will take. */
  items: OutfitItem[] | 'loading' | null;
  children?: ReactNode;
}

export function TodayStage({ title, text, items, children }: TodayStageProps) {
  return (
    <>
      <div className="space-y-2">
        <h1 className="line-clamp-3 text-balance font-display text-4xl leading-none sm:text-5xl">{title}</h1>
        {text && <div className="max-w-prose">{text}</div>}
      </div>
      {items === 'loading' ? (
        <div role="status" aria-label={title} className="relative min-h-60 flex-1">
          <div className="absolute inset-0">
            <OutfitShapes />
          </div>
        </div>
      ) : items ? (
        // The pieces fill their parent, which has no height of its own to give: only what is left.
        <div className="relative min-h-60 flex-1">
          <div className="absolute inset-0">
            <OutfitComposition items={items} />
          </div>
        </div>
      ) : null}
      {children && <div className="flex flex-wrap items-center gap-x-5 gap-y-2">{children}</div>}
    </>
  );
}
