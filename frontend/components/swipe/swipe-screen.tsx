'use client';

// Fork: "which outfit today?", one card at a time. Right wears it, left sets it aside, down changes
// a piece; every gesture also has a button and an arrow key.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Undo2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { SwapItemDialog } from '@/components/suggest/swap-item-dialog';
import { DeckMessage } from '@/components/swipe/deck-message';
import { FiltersLink, OccasionButton } from '@/components/swipe/occasion-button';
import { OutfitFace, useOutfitWords } from '@/components/swipe/outfit-face';
import { CardBehind, LEAVE_MS, LeavingCard, SwipeCard } from '@/components/swipe/swipe-card';
import { useSwipeDeck } from '@/components/swipe/use-swipe-deck';
import { WornToday } from '@/components/swipe/worn-today';
import { useWeatherLine } from '@/components/today/today-heading';
import { Button } from '@/components/ui/button';
import { getErrorMessage } from '@/lib/api';
import { useField } from '@/lib/hooks/use-field';
import { useOutfits } from '@/lib/hooks/use-outfits';
import { usePreferences } from '@/lib/hooks/use-preferences';
import { NO_OFFSET, type SwipeOffset } from '@/lib/hooks/use-swipe-gesture';
import { useUserProfile, useUserToday } from '@/lib/hooks/use-user';
import { NO_COLOR_FIELD, fieldColor } from '@/lib/outfit-color';
import { NOT_SKIPPED, WORN_WINDOW_DAYS, daysAgo, wornToday } from '@/lib/quick-log';
import type { SwipeDirection } from '@/lib/swipe-deck';
import type { Outfit, OutfitItem } from '@/lib/types';
import { cn } from '@/lib/utils';

interface Leaving {
  outfit: Outfit;
  direction: 'left' | 'right';
  from: SwipeOffset;
}

const ACTION = 'h-12 rounded-full text-base font-semibold';

/** Where the card waits while its answer is saved. */
const HELD: SwipeOffset = { x: 24, y: 0, width: 0 };

/** Arrow keys belong to a dialog, a menu or a text field when one is in use. */
function keysAreTaken(target: EventTarget | null): boolean {
  if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) return true;
  return target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select'));
}

export function SwipeScreen() {
  const t = useTranslations('swipe');
  const words = useOutfitWords();
  const weather = useWeatherLine();
  const today = useUserToday();
  const prefs = usePreferences();
  // The profile carries the timezone, and with it which day "today" is.
  const profile = useUserProfile();
  const day = today();
  const recent = useOutfits(
    { date_from: daysAgo(day, WORN_WINDOW_DAYS), date_to: day, status: NOT_SKIPPED },
    1,
    100,
  );
  const ready = !prefs.isPending && !profile.isPending && !recent.isPending && !recent.isFetching;
  const defaultOccasion = prefs.data?.default_occasion ?? 'casual';

  const [view, setView] = useState<'deck' | 'worn'>('deck');
  const [worn, setWorn] = useState<Outfit[]>([]);
  const [saving, setSaving] = useState(false);
  // State updates too late to stop a second tap in the same frame.
  const savingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [swapping, setSwapping] = useState<{ outfit: Outfit; item: OutfitItem } | null>(null);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const [returningId, setReturningId] = useState<string | null>(null);
  const [said, setSaid] = useState<string[]>([]);
  const cardRef = useRef<HTMLDivElement>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);

  const deckApi = useSwipeDeck({
    today,
    paused: view === 'worn',
    onSkipFailed: (outfit) => toast.error(t('skipFailed', { title: titleOf(outfit) })),
  });
  const { deck, load, occasion, start, stop } = deckApi;
  const titleOf = (outfit: Outfit) => words(outfit, deck.edited.has(outfit.id)).title;
  const [top, next] = deck.cards;
  // The page is the colour of the outfit on it, and changes as soon as the next one is up.
  const shown = view === 'worn' && !leaving ? worn[0] : top;
  useField(shown ? fieldColor(shown.items) : NO_COLOR_FIELD);

  // Once, when what is worn today is known. The cleanup lets a remount start over, as in
  // development, where React mounts everything twice.
  const started = useRef(false);
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    const already = wornToday(recent.data?.outfits ?? [], today());
    if (already.length > 0) {
      setWorn(already);
      setView('worn');
    } else {
      start(defaultOccasion);
    }
  }, [ready, recent.data, today, start, defaultOccasion]);
  useEffect(
    () => () => {
      started.current = false;
      stop();
    },
    [stop],
  );

  // Pulling down is a gesture here, so the browser must not reload the page.
  useEffect(() => {
    const roots = [document.documentElement, document.body];
    const before = roots.map((el) => el.style.overscrollBehaviorY);
    roots.forEach((el) => (el.style.overscrollBehaviorY = 'none'));
    return () => roots.forEach((el, i) => (el.style.overscrollBehaviorY = before[i]));
  }, []);

  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setLeaving(null), LEAVE_MS + 50);
    return () => clearTimeout(timer);
  }, [leaving]);

  const canAct = view === 'deck' && !!top && !editing && !saving;

  const discard = (from: SwipeOffset = NO_OFFSET) => {
    if (!canAct || savingRef.current) return;
    setError(null);
    setReturningId(null);
    setLeaving({ outfit: top, direction: 'left', from });
    deckApi.discard(top);
    setSaid([t('said.discarded', { title: titleOf(top) }), ...(next ? [t('said.now', { title: titleOf(next) })] : [])]);
  };

  const wear = async () => {
    if (!canAct || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    setReturningId(null);
    try {
      await deckApi.wear(top);
      setLeaving({ outfit: top, direction: 'right', from: HELD });
      setWorn((list) => [top, ...list.filter((o) => o.id !== top.id)]);
      setView('worn');
      setSaid([t('said.worn', { title: titleOf(top) })]);
    } catch (reason) {
      setError(getErrorMessage(reason, t('wearFailed')));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const edit = () => {
    if (!canAct || savingRef.current) return;
    setError(null);
    setEditing(true);
    setSaid([t('pickPiece')]);
  };

  const stopEditing = useCallback(() => {
    setEditing(false);
    setSwapping(null);
    // The buttons are back only after this render.
    requestAnimationFrame(() => editButtonRef.current?.focus());
  }, []);

  useEffect(() => {
    if (editing) cardRef.current?.querySelector<HTMLElement>('button')?.focus();
  }, [editing]);

  const canUndo = view === 'deck' && !editing && !saving && deck.discarded.length > 0;
  const undo = () => {
    if (!canUndo || savingRef.current) return;
    const back = deckApi.undoDiscard();
    if (!back) return;
    setError(null);
    setLeaving(null);
    setReturningId(back.id);
    setSaid([t('said.returned', { title: titleOf(back) })]);
  };

  const undoWear = async (outfit: Outfit) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await deckApi.undoWear(outfit);
      setWorn((list) => list.filter((o) => o.id !== outfit.id));
      setLeaving(null);
      setReturningId(outfit.id);
      setView('deck');
      setSaid([t('said.undone', { title: titleOf(outfit) })]);
    } catch (reason) {
      setError(getErrorMessage(reason, t('undoFailed')));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const chooseAnother = () => {
    setError(null);
    setLeaving(null);
    if (occasion === null) start(defaultOccasion);
    else deckApi.resume();
    setView('deck');
  };

  const changeOccasion = (value: string) => {
    setError(null);
    setLeaving(null);
    setReturningId(null);
    start(value);
  };

  const onSwipe = (direction: SwipeDirection, from: SwipeOffset) => {
    if (direction === 'left') discard(from);
    else if (direction === 'right') void wear();
    else edit();
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || view !== 'deck' || keysAreTaken(event.target)) return;
    const undoKey = event.key.toLowerCase() === 'z' && (event.metaKey || event.ctrlKey) && !event.shiftKey;
    if (!undoKey && (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)) return;
    const action = undoKey || event.key === 'Backspace'
      ? undo
      : event.key === 'Escape' && editing
        ? stopEditing
        : { ArrowLeft: () => discard(), ArrowRight: () => void wear(), ArrowDown: edit }[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  };
  const onKeyRef = useRef(onKey);
  onKeyRef.current = onKey;
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyRef.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const pick = useCallback((item: OutfitItem) => {
    if (top) setSwapping({ outfit: top, item });
  }, [top]);

  const live = (
    <div role="status" aria-live="polite" data-testid="swipe-said" className="sr-only">
      {said.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );

  // The chosen card slides off first; then what is worn today takes the screen.
  if (view === 'worn' && !leaving) {
    return (
      <>
        {live}
        <WornToday
          outfits={worn}
          edited={deck.edited}
          busy={saving}
          error={error}
          onUndo={(outfit) => void undoWear(outfit)}
          onChooseAnother={chooseAnother}
        />
      </>
    );
  }

  const showCards = view === 'deck';
  return (
    // The height left above the bottom bar, so nothing here scrolls on a phone.
    <div className="mx-auto flex h-[calc(100dvh-5.5rem-var(--safe-bottom))] min-h-96 max-w-md flex-col gap-3 lg:h-[calc(100dvh-3rem)] lg:max-h-[52rem]">
      {live}
      <h1 className="sr-only">{t('title')}</h1>
      <div className="flex h-11 shrink-0 items-center gap-2">
        <OccasionButton
          occasion={occasion ?? defaultOccasion}
          extraOccasions={[prefs.data?.default_occasion]}
          disabled={saving || editing || occasion === null}
          onChange={changeOccasion}
        />
        <p className="min-w-0 flex-1 truncate text-sm">{weather}</p>
        <Button variant="ghost" className="-mr-3 h-11 gap-2 px-3 text-base" disabled={!canUndo} onClick={undo}>
          <Undo2 className="h-4 w-4" aria-hidden="true" />
          {t('undo')}
        </Button>
      </div>

      <div ref={cardRef} className="relative -mx-4 min-h-0 flex-1 sm:mx-0">
        {showCards && next && (
          <CardBehind key={`behind-${next.id}`} color={fieldColor(next.items)}>
            <OutfitFace outfit={next} edited={deck.edited.has(next.id)} />
          </CardBehind>
        )}
        {showCards && top && (
          <SwipeCard
            key={top.id}
            color={fieldColor(top.items)}
            disabled={!canAct}
            saving={saving}
            returning={returningId === top.id}
            onSwipe={onSwipe}
          >
            <OutfitFace outfit={top} edited={deck.edited.has(top.id)} onPick={editing ? pick : undefined} />
          </SwipeCard>
        )}
        {showCards && !top && <DeckMessage load={load} onRetry={() => void deckApi.retry()} />}
        {leaving && (
          <LeavingCard
            key={`leaving-${leaving.outfit.id}`}
            color={fieldColor(leaving.outfit.items)}
            direction={leaving.direction}
            from={leaving.from}
          >
            <OutfitFace outfit={leaving.outfit} edited={deck.edited.has(leaving.outfit.id)} />
          </LeavingCard>
        )}
      </div>

      {error && (
        <p role="alert" className="shrink-0 text-sm text-destructive">
          {error}
        </p>
      )}

      {showCards && top && (
        editing ? (
          <Button variant="outline" className="h-12 shrink-0 rounded-full text-base font-semibold" onClick={stopEditing}>
            {t('keepIt')}
          </Button>
        ) : (
          // In the direction of each gesture: left sets aside, right wears.
          <div className="flex shrink-0 items-center justify-between gap-2">
            <Button variant="ghost" className={cn(ACTION, '-ml-3 px-3')} disabled={saving} onClick={() => discard()}>
              {t('discard')}
            </Button>
            <Button ref={editButtonRef} variant="ghost" className={cn(ACTION, 'px-3')} disabled={saving} onClick={edit}>
              {t('edit')}
            </Button>
            <Button className={cn(ACTION, 'gap-2 px-7')} disabled={saving} onClick={() => void wear()}>
              {t('wear')}
              {saving && <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />}
            </Button>
          </div>
        )
      )}
      {showCards && top && (
        // Only where there is room to spare; on a short phone the occasion dialog has it.
        <div className="hidden shrink-0 text-center [@media(min-height:760px)]:block">
          <FiltersLink />
        </div>
      )}

      {swapping && (
        <SwapItemDialog
          outfit={swapping.outfit}
          item={swapping.item}
          onClose={() => setSwapping(null)}
          onSwapped={(updated) => {
            deckApi.swapped(updated);
            stopEditing();
            setSaid([t('said.swapped')]);
          }}
        />
      )}
    </div>
  );
}
