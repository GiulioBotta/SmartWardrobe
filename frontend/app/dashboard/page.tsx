'use client';

// Fork: Wearly's home, "Oggi". Replaces the upstream dashboard: an outfit to wear today, on a colour
// taken from its clothes; the colours of the last seven days; pieces picked by hand or a recent
// look again; and photos waiting for review. The upstream cards it dropped live on in
// components/legacy (Settings › Notifiche and Analisi).
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CalendarCheck, Loader2, Repeat, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { OccasionChips } from '@/components/shared/occasion-chips';
import { useOutfitWords } from '@/components/swipe/outfit-face';
import { InboxReminder } from '@/components/today/inbox-reminder';
import { OutfitComposition } from '@/components/outfits/outfit-composition';
import { ItemPickerGrid } from '@/components/today/item-picker-grid';
import { OutfitStrip } from '@/components/today/outfit-strip';
import { TodayStage } from '@/components/today/today-stage';
import { WeekStrip } from '@/components/today/week-strip';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { getErrorMessage } from '@/lib/api';
import { invalidateEveryItemWearCache, invalidateOutfitCaches } from '@/lib/hooks/cache-invalidation';
import { useField } from '@/lib/hooks/use-field';
import { useItemPages } from '@/lib/hooks/use-items';
import { useOutfits } from '@/lib/hooks/use-outfits';
import { usePreferences } from '@/lib/hooks/use-preferences';
import { useTodayProposal } from '@/lib/hooks/use-today-proposal';
import { useOccasionLabel } from '@/lib/hooks/use-translated-constants';
import { useUserProfile, useUserToday } from '@/lib/hooks/use-user';
import { NO_COLOR_FIELD, fieldColor } from '@/lib/outfit-color';
import {
  NOT_SKIPPED,
  WORN_WINDOW_DAYS,
  daysAgo,
  groupBySlot,
  logWornToday,
  outfitsToRepeat,
  pendingForToday,
  skipSuggestion,
  undoWearToday,
  wearSuggestionToday,
  wornOn,
  wornToday,
} from '@/lib/quick-log';
import type { Outfit } from '@/lib/types';

const ITEM_PAGE_SIZE = 100;
// Up to 500 pieces; the grid is for picking, not for browsing a huge wardrobe.
const MAX_ITEM_PAGES = 5;

type Mode = 'none' | 'pick' | 'repeat';

const PILL = 'h-12 rounded-full px-7 text-base font-semibold';

function ChangedMind({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  const t = useTranslations('wearly.today');
  return (
    <Button variant="link" className="h-11 px-0 text-base underline" disabled={busy} onClick={onClick}>
      {t('changedMind')}
    </Button>
  );
}

export default function TodayHome() {
  const t = useTranslations('wearly.today');
  const tLog = useTranslations('quickLog');
  const tSwipe = useTranslations('swipe');
  const words = useOutfitWords();
  const locale = useLocale();
  const occasionLabel = useOccasionLabel();
  const queryClient = useQueryClient();
  const today = useUserToday()();
  const { data: prefs, isPending: prefsPending } = usePreferences();
  // The profile carries the timezone, and with it which day "today" is.
  const { isPending: profilePending } = useUserProfile();
  const [mode, setMode] = useState<Mode>('none');
  const sectionRef = useRef<HTMLElement>(null);

  const outfitQuery = useOutfits(
    { date_from: daysAgo(today, WORN_WINDOW_DAYS), date_to: today, status: NOT_SKIPPED },
    1,
    100,
  );
  const [pageCount, setPageCount] = useState(1);
  const picking = mode === 'pick';
  const { items, hasMore, isLoading: itemsLoading, isFetching } = useItemPages({}, picking ? pageCount : 0, ITEM_PAGE_SIZE);
  useEffect(() => {
    if (picking && hasMore && !isFetching && pageCount < MAX_ITEM_PAGES) setPageCount((n) => n + 1);
  }, [picking, hasMore, isFetching, pageCount]);

  const outfits = useMemo(() => outfitQuery.data?.outfits ?? [], [outfitQuery.data]);
  const loggedToday = wornToday(outfits, today);
  const pending = pendingForToday(outfits, today);
  const toRepeat = outfitsToRepeat(outfits, today);
  const groups = useMemo(() => groupBySlot(items), [items]);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [occasion, setOccasion] = useState<string | null>(null);
  const defaultOccasion = prefs?.default_occasion ?? 'casual';
  const chosenOccasion = occasion ?? defaultOccasion;

  // Without the list it is not known whether something is already worn, and asking costs quota.
  const unreachable = outfitQuery.isError && !outfitQuery.data;
  const known = !!outfitQuery.data && !prefsPending && !profilePending;
  const isWorn = loggedToday.length > 0;
  const proposal = useTodayProposal({
    day: today,
    occasion: defaultOccasion,
    // The daily notification's outfit, when there is one, is today's proposal.
    enabled: known && !isWorn && !pending,
  });
  const proposed = isWorn ? null : (pending ?? proposal.outfit);
  const shown = isWorn ? loggedToday[0] : proposed;
  useField(shown ? fieldColor(shown.items) : NO_COLOR_FIELD);

  const refreshWearCaches = () => {
    invalidateOutfitCaches(queryClient);
    invalidateEveryItemWearCache(queryClient);
  };

  const log = useMutation({
    mutationFn: async (args: { itemIds: string[]; occasion: string }) => {
      // With an outfit already worn today the others were set aside then.
      const others = isWorn ? null : proposal.toSetAside();
      await logWornToday(args.itemIds, args.occasion, today);
      // Not waited for: proposals still being prepared can take a while.
      void others
        ?.then((open) => Promise.allSettled(open.map((o) => skipSuggestion(o.id))))
        .then(() => invalidateOutfitCaches(queryClient));
    },
    onSuccess: () => {
      toast.success(tLog('wornLogged'));
      setSelected(new Set());
      setMode('none');
      refreshWearCaches();
    },
    onError: (error) => toast.error(getErrorMessage(error, tLog('wornFailed'))),
  });
  const answer = useMutation({
    mutationFn: async ({ outfit, wear }: { outfit: Outfit; wear: boolean }) => {
      if (!wear) return skipSuggestion(outfit.id);
      await wearSuggestionToday(outfit.id);
      // Today is decided. One that stays open is only offered again by the swipe screen.
      const others = proposal.open.filter((o) => o.id !== outfit.id);
      await Promise.allSettled(others.map((o) => skipSuggestion(o.id)));
    },
    onSuccess: (_, { wear }) => {
      if (wear) toast.success(tLog('wornLogged'));
    },
    onError: (error) => toast.error(getErrorMessage(error, tLog('wornFailed'))),
    // Also after an error: the wear may have been saved and only the answer lost.
    onSettled: refreshWearCaches,
  });
  const undoWear = useMutation({
    mutationFn: (outfit: Outfit) => undoWearToday(outfit.id),
    onSuccess: () => {
      toast.success(t('wearUndone'));
      refreshWearCaches();
    },
    onError: (error) => toast.error(getErrorMessage(error, t('undoFailed'))),
  });

  const open = (next: Mode) => {
    setMode(next);
    // Let the section render, then bring it into view on a phone.
    requestAnimationFrame(() => sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const toggle = (itemId: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });

  const dayLabel = (day: string) =>
    new Date(`${day}T12:00:00`).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });

  const busy = answer.isPending || undoWear.isPending;
  const byHand = (
    <>
      <Button variant="link" className="h-11 px-0 text-base underline" onClick={() => open('pick')}>
        {isWorn ? t('addAnother') : t('pick')}
      </Button>
      {!isWorn && (
        <Button variant="link" className="h-11 px-0 text-base underline" onClick={() => open('repeat')}>
          {t('repeat')}
        </Button>
      )}
    </>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-8 pb-40 lg:pb-24">
      <div>
        {/* The height left between the header and the bottom bar, with the row below still in it. */}
        <section className="flex min-h-[calc(100dvh-12.5rem-var(--safe-bottom))] flex-col gap-3 lg:min-h-[calc(100dvh-9rem)]">
          {isWorn ? (
            <>
              <TodayStage title={t('loggedTitle')} text={words(loggedToday[0], false).title} items={loggedToday[0].items}>
                <ChangedMind busy={busy} onClick={() => undoWear.mutate(loggedToday[0])} />
              </TodayStage>
              {loggedToday.slice(1).map((outfit) => (
                <div key={outfit.id} className="border-t pt-3">
                  <p className="font-medium">{words(outfit, false).title}</p>
                  <div className="h-80">
                    <OutfitComposition items={outfit.items} />
                  </div>
                  <ChangedMind busy={busy} onClick={() => undoWear.mutate(outfit)} />
                </div>
              ))}
            </>
          ) : proposed ? (
            <TodayStage title={words(proposed, false).title} items={proposed.items}>
              <Button className={PILL} disabled={busy} onClick={() => answer.mutate({ outfit: proposed, wear: true })}>
                {answer.isPending && answer.variables.wear && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                {tSwipe('wear')}
              </Button>
              {pending && (
                <Button
                  variant="link"
                  className="h-12 px-0 text-base underline"
                  disabled={busy}
                  onClick={() => answer.mutate({ outfit: proposed, wear: false })}
                >
                  {t('skip')}
                </Button>
              )}
              <Button asChild variant="link" className="ml-auto h-12 px-0 text-base underline">
                <Link href="/dashboard/swipe">{t('more')}</Link>
              </Button>
            </TodayStage>
          ) : !unreachable && (!known || proposal.phase === 'loading' || proposal.phase === 'ready') ? (
            <TodayStage title={t('preparing')} items="loading" />
          ) : proposal.phase === 'answered' ? (
            <TodayStage title={t('question')} text={t('allSeen')} items={null}>
              <Button asChild className={PILL}>
                <Link href="/dashboard/swipe">{t('suggest')}</Link>
              </Button>
            </TodayStage>
          ) : proposal.phase === 'tooFew' ? (
            <TodayStage title={tSwipe('tooFewTitle')} text={tSwipe('tooFewText')} items={null}>
              <Button asChild className={PILL}>
                <Link href="/dashboard/wardrobe">{tSwipe('wardrobe')}</Link>
              </Button>
            </TodayStage>
          ) : (
            <TodayStage
              title={t('question')}
              text={
                <p role="alert">
                  {tSwipe('failedTitle')}. {proposal.message ?? tSwipe('failedText')}
                </p>
              }
              items={null}
            >
              <Button className={PILL} onClick={unreachable ? () => void outfitQuery.refetch() : proposal.retry}>
                {tSwipe('retry')}
              </Button>
            </TodayStage>
          )}
          <div className="-mx-4 mt-auto sm:mx-0">
            <WeekStrip outfits={outfits} today={today} />
          </div>
        </section>
        <div className="flex h-14 items-center justify-between gap-4">{byHand}</div>
      </div>

      {mode !== 'none' && (
        <section ref={sectionRef} className="scroll-mt-20 space-y-3" aria-labelledby="today-mode-title">
          <div className="flex items-center justify-between gap-2">
            <h2 id="today-mode-title" className="font-display text-xl">
              {mode === 'pick' ? t('pickTitle') : t('repeatTitle')}
            </h2>
            <Button variant="ghost" size="icon" onClick={() => setMode('none')} aria-label={t('close')}>
              <X className="h-4 w-4" />
            </Button>
          </div>
          {mode === 'pick' ? (
            <>
              <p className="text-sm text-muted-foreground">{t('pickHint')}</p>
              {itemsLoading ? (
                <Skeleton className="h-48 w-full" />
              ) : items.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('noItems')}</p>
              ) : (
                <ItemPickerGrid groups={groups} selected={selected} onToggle={toggle} />
              )}
            </>
          ) : toRepeat.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('nothingToRepeat')}</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {toRepeat.map((outfit) => (
                <div key={outfit.id} data-testid="repeat-outfit" className="space-y-2 rounded-xl border p-3">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="truncate font-medium">{outfit.name || occasionLabel(outfit.occasion)}</span>
                    <span className="label-caps shrink-0">{dayLabel(wornOn(outfit)!)}</span>
                  </div>
                  <OutfitStrip items={outfit.items} />
                  <Button
                    variant="outline"
                    className="h-11 w-full"
                    disabled={log.isPending}
                    onClick={() => log.mutate({ itemIds: outfit.items.map((i) => i.id), occasion: outfit.occasion })}
                  >
                    <Repeat className="mr-1 h-4 w-4" />
                    {t('repeatThis')}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <InboxReminder />

      {picking && selected.size > 0 && (
        // Above the mobile bottom navigation (h-16), flush with the bottom next to the sidebar.
        <div className="fixed inset-x-0 bottom-[calc(4rem+var(--safe-bottom))] z-40 border-t bg-card p-3 shadow-lg lg:bottom-0 lg:left-72">
          <div className="mx-auto max-w-5xl space-y-2">
            {/* One scrolling row, so the bar does not cover half the grid on a phone. */}
            <div className="-mx-3 overflow-x-auto px-3 pb-1 [&>div]:flex-nowrap [&_button]:shrink-0">
              <OccasionChips selected={chosenOccasion} onSelect={setOccasion} extraOccasions={[prefs?.default_occasion]} />
            </div>
            <div className="flex items-center gap-2">
              <span className="mr-auto text-sm font-medium">{tLog('selected', { count: selected.size })}</span>
              <Button size="icon" variant="ghost" className="h-11 w-11" onClick={() => setSelected(new Set())} aria-label={tLog('clear')}>
                <X className="h-4 w-4" />
              </Button>
              <Button
                className="h-11"
                disabled={log.isPending}
                onClick={() => log.mutate({ itemIds: Array.from(selected), occasion: chosenOccasion })}
              >
                {log.isPending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <CalendarCheck className="mr-1 h-4 w-4" />}
                {tLog('save')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
