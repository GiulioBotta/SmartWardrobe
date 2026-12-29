'use client';

// Fork: what the swipe screen shows when there is no card to answer.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { OutfitShapes } from '@/components/outfits/outfit-composition';
import { FiltersLink } from '@/components/swipe/occasion-button';
import type { LoadState } from '@/components/swipe/use-swipe-deck';
import { Button } from '@/components/ui/button';

const SLOW_AFTER_MS = 8000;

function DeckLoading() {
  const t = useTranslations('swipe');
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div role="status" className="flex h-full flex-col gap-3 p-4">
      <div className="min-h-0 flex-1">
        <OutfitShapes />
      </div>
      <p className="font-display text-3xl leading-none">{t('loading')}</p>
      <p className="min-h-5 text-sm">{slow && t('loadingSlow')}</p>
    </div>
  );
}

export function DeckMessage({ load, onRetry }: { load: LoadState; onRetry: () => void }) {
  const t = useTranslations('swipe');
  if (load.phase === 'loading' || load.phase === 'idle') return <DeckLoading />;

  const { title, text } =
    load.phase === 'finished'
      ? { title: t('finishedTitle'), text: t('finishedText') }
      : load.phase === 'tooFew'
        ? { title: t('tooFewTitle'), text: t('tooFewText') }
        : { title: t('failedTitle'), text: load.message ?? t('failedText') };

  return (
    <div
      role={load.phase === 'finished' ? 'status' : 'alert'}
      data-testid={`swipe-${load.phase}`}
      className="flex h-full flex-col justify-center gap-4 p-4"
    >
      <div className="space-y-2">
        <h2 className="text-balance font-display text-4xl leading-none">{title}</h2>
        <p>{text}</p>
      </div>
      <div className="flex flex-col gap-2">
        {load.phase === 'tooFew' && (
          <Button asChild className="h-12 rounded-full text-base font-semibold">
            <Link href="/dashboard/wardrobe">{t('wardrobe')}</Link>
          </Button>
        )}
        <Button
          variant={load.phase === 'failed' ? 'default' : 'outline'}
          className="h-12 rounded-full text-base font-semibold"
          onClick={onRetry}
        >
          {load.phase === 'finished' ? t('searchAgain') : t('retry')}
        </Button>
        <FiltersLink />
      </div>
    </div>
  );
}
