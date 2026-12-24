'use client';

// Fork: what the swipe screen shows when there is no card to answer.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { FiltersLink } from '@/components/swipe/occasion-button';
import type { LoadState } from '@/components/swipe/use-swipe-deck';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

const SLOW_AFTER_MS = 8000;

function DeckLoading() {
  const t = useTranslations('swipe');
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div role="status" className="flex h-full flex-col gap-3 rounded-2xl border p-3 sm:p-4">
      <p className="font-serif text-lg leading-snug">{t('loading')}</p>
      <p className="min-h-5 text-sm text-muted-foreground">{slow && t('loadingSlow')}</p>
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-2" aria-hidden="true">
        {[0, 1, 2, 3].map((n) => (
          <Skeleton key={n} className="h-full rounded-md" />
        ))}
      </div>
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
      className="flex h-full flex-col justify-center gap-4 rounded-2xl border p-6"
    >
      <div className="space-y-2">
        <h2 className="text-balance font-serif text-2xl">{title}</h2>
        <p className="text-sm text-muted-foreground">{text}</p>
      </div>
      <div className="flex flex-col gap-2">
        {load.phase === 'tooFew' && (
          <Button asChild className="h-11">
            <Link href="/dashboard/wardrobe">{t('wardrobe')}</Link>
          </Button>
        )}
        <Button
          variant={load.phase === 'failed' ? 'default' : 'outline'}
          className="h-11"
          onClick={onRetry}
        >
          {load.phase === 'finished' ? t('searchAgain') : t('retry')}
        </Button>
        <FiltersLink />
      </div>
    </div>
  );
}
