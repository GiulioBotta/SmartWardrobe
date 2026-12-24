'use client';

// Fork: the swipe screen's pile of outfits and its calls to the server. Suggestions are stored as
// pending as soon as they are made, so every one shown here has to end up worn or skipped.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSession } from 'next-auth/react';
import { api, ApiError, getErrorMessage } from '@/lib/api';
import { invalidateEveryItemWearCache, invalidateOutfitCaches } from '@/lib/hooks/cache-invalidation';
import { queryKeys } from '@/lib/hooks/query-keys';
import type { OutfitListResponse } from '@/lib/hooks/use-outfits';
import { applySessionToken } from '@/lib/hooks/use-session-token';
import { MAX_PAGE_SIZE } from '@/lib/pagination';
import { skipSuggestion, undoWearToday, wearSuggestionToday } from '@/lib/quick-log';
import {
  EMPTY_DECK,
  deckReducer,
  needsMore,
  splitAnswered,
  splitNew,
  type Deck,
  type DeckAction,
} from '@/lib/swipe-deck';
import type { Outfit } from '@/lib/types';

/**
 * idle: nothing in flight · loading · finished: the server only repeats itself ·
 * tooFew: it cannot build an outfit (HTTP 400) · failed: anything else, worth a retry.
 */
export type LoadPhase = 'idle' | 'loading' | 'finished' | 'tooFew' | 'failed';

export interface LoadState {
  phase: LoadPhase;
  /** The server's explanation, when it gave one. */
  message: string | null;
}

const ATTEMPTS_FOR_SOMETHING_NEW = 2;

function serverMessage(error: unknown): string | null {
  // getErrorMessage hides every 5xx, but on this endpoint a 503 says why the AI cannot answer
  // (daily quota used up, model not reachable).
  if (error instanceof ApiError && error.status === 503) return error.message;
  return getErrorMessage(error, '') || null;
}

export function useSwipeDeck({
  today,
  paused,
  onSkipFailed,
}: {
  today: () => string;
  /** No new requests while today's outfit is on screen. */
  paused: boolean;
  onSkipFailed: (outfit: Outfit) => void;
}) {
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const onSkipFailedRef = useRef(onSkipFailed);
  onSkipFailedRef.current = onSkipFailed;

  const [deck, setDeck] = useState<Deck>(EMPTY_DECK);
  const deckRef = useRef(deck);
  const apply = useCallback((action: DeckAction) => {
    deckRef.current = deckReducer(deckRef.current, action);
    setDeck(deckRef.current);
  }, []);

  const [load, setLoad] = useState<LoadState>({ phase: 'loading', message: null });
  const [occasion, setOccasion] = useState<string | null>(null);
  const occasionRef = useRef<string | null>(null);
  // Bumped when the pile is started again or the screen closes: an older answer is then ignored.
  const run = useRef(0);
  const resumed = useRef(false);
  // Skips on their way, by outfit, so that a later answer about the same outfit waits for them.
  const skips = useRef(new Map<string, Promise<void>>());
  // Every outfit shown or stored in this visit and not answered yet, whatever its occasion.
  const unanswered = useRef(new Set<string>());
  const chosen = useRef(false);
  // Wears that failed here but may have been saved, when only the answer got lost.
  const doubtfulWears = useRef(new Set<string>());

  const markStale = useCallback(() => {
    // Stale but not refetched now: the lists are on other screens.
    queryClient.invalidateQueries({ queryKey: queryKeys.outfits.all, refetchType: 'none' });
    queryClient.invalidateQueries({ queryKey: queryKeys.calendarOutfits.all, refetchType: 'none' });
    queryClient.invalidateQueries({ queryKey: queryKeys.pendingOutfits.all, refetchType: 'none' });
  }, [queryClient]);

  const refreshWearCaches = useCallback(() => {
    invalidateOutfitCaches(queryClient);
    invalidateEveryItemWearCache(queryClient);
  }, [queryClient]);

  const skip = useCallback(
    (outfitId: string): Promise<void> => {
      const previous = skips.current.get(outfitId) ?? Promise.resolve();
      const request = previous
        .catch(() => undefined)
        .then(async () => {
          applySessionToken(sessionRef.current);
          if (doubtfulWears.current.has(outfitId)) {
            // A skip alone would hide the outfit and leave its pieces counted as worn.
            await undoWearToday(outfitId);
            doubtfulWears.current.delete(outfitId);
            refreshWearCaches();
          }
          return skipSuggestion(outfitId);
        })
        .then(() => {
          // Undone meanwhile? Then the card is still waiting for an answer.
          if (!deckRef.current.cards.some((o) => o.id === outfitId)) unanswered.current.delete(outfitId);
          markStale();
        })
        .finally(() => {
          if (skips.current.get(outfitId) === request) skips.current.delete(outfitId);
        });
      skips.current.set(outfitId, request);
      return request;
    },
    [markStale, refreshWearCaches],
  );
  const skipQuietly = useCallback((outfitId: string) => void skip(outfitId).catch(() => undefined), [skip]);

  const fetchMore = useCallback(async () => {
    const forOccasion = occasionRef.current;
    if (!forOccasion) return;
    const current = run.current;
    const isOld = () => current !== run.current;
    setLoad({ phase: 'loading', message: null });
    applySessionToken(sessionRef.current);

    const take = (outfits: Outfit[]) => {
      const { fresh, repeated } = splitNew(deckRef.current.seen, outfits);
      fresh.forEach((o) => unanswered.current.add(o.id));
      repeated.forEach((o) => skipQuietly(o.id));
      apply({ type: 'add', outfits: fresh });
      // The choice was made while these were on their way.
      if (chosen.current) fresh.forEach((o) => skipQuietly(o.id));
      return fresh.length;
    };

    try {
      if (!resumed.current) {
        await Promise.allSettled(Array.from(skips.current.values()));
        const day = today();
        const list = await api.get<OutfitListResponse>('/outfits', {
          params: {
            source: 'on_demand',
            occasion: forOccasion,
            date_from: day,
            date_to: day,
            page: '1',
            page_size: String(MAX_PAGE_SIZE),
          },
        });
        if (isOld()) return;
        resumed.current = true;
        const { open, answered } = splitAnswered(list.outfits);
        apply({ type: 'markSeen', outfits: answered });
        // An undone wear is already on top of the pile, and may still be open in the list.
        const inPile = new Set(deckRef.current.cards.map((o) => o.id));
        take(open.filter((o) => !inPile.has(o.id)));
        if (!needsMore(deckRef.current)) {
          setLoad({ phase: 'idle', message: null });
          return;
        }
      }
      for (let attempt = 0; attempt < ATTEMPTS_FOR_SOMETHING_NEW; attempt++) {
        const outfits = await api.post<Outfit[]>('/outfits/suggest-options', {
          occasion: forOccasion,
          include_items: [],
        });
        markStale();
        if (isOld()) {
          // Left pending: they are picked up again if the user comes back to this occasion.
          outfits.forEach((o) => {
            unanswered.current.add(o.id);
            if (chosen.current) skipQuietly(o.id);
          });
          return;
        }
        if (take(outfits) > 0) {
          setLoad({ phase: 'idle', message: null });
          return;
        }
      }
      setLoad({ phase: 'finished', message: null });
    } catch (error) {
      const message = serverMessage(error);
      if (isOld()) return;
      const tooFew = error instanceof ApiError && error.status === 400;
      setLoad({ phase: tooFew ? 'tooFew' : 'failed', message });
    }
  }, [apply, markStale, skipQuietly, today]);

  const start = useCallback(
    (nextOccasion: string, cards: Outfit[] = []) => {
      run.current += 1;
      occasionRef.current = nextOccasion;
      resumed.current = false;
      chosen.current = false;
      setOccasion(nextOccasion);
      apply({ type: 'reset', cards });
      cards.forEach((o) => unanswered.current.add(o.id));
      void fetchMore();
    },
    [apply, fetchMore],
  );

  const stop = useCallback(() => {
    run.current += 1;
  }, []);
  useEffect(() => stop, [stop]);

  const wantsMore = !paused && occasion !== null && load.phase === 'idle' && needsMore(deck);
  useEffect(() => {
    if (wantsMore) void fetchMore();
  }, [wantsMore, fetchMore]);

  const discard = useCallback(
    (outfit: Outfit) => {
      apply({ type: 'discard', id: outfit.id });
      const request = skip(outfit.id);
      request.catch(() => {
        // Undone, or discarded again since: this answer no longer matters.
        const again = skips.current.has(outfit.id);
        const stillDiscarded = deckRef.current.discarded.some((o) => o.id === outfit.id);
        if (again || !stillDiscarded) return;
        apply({ type: 'skipFailed', id: outfit.id });
        onSkipFailedRef.current(outfit);
      });
    },
    [apply, skip],
  );

  const undoDiscard = useCallback((): Outfit | null => {
    const last = deckRef.current.discarded[deckRef.current.discarded.length - 1] ?? null;
    if (last) {
      unanswered.current.add(last.id);
      apply({ type: 'undo' });
    }
    return last;
  }, [apply]);

  /** Rejects when the wear could not be saved; the card is then still in the pile. */
  const wear = useCallback(
    async (outfit: Outfit) => {
      // A skip still on its way would otherwise land after this answer and overwrite it.
      await skips.current.get(outfit.id)?.catch(() => undefined);
      applySessionToken(sessionRef.current);
      doubtfulWears.current.add(outfit.id);
      await wearSuggestionToday(outfit.id);
      doubtfulWears.current.delete(outfit.id);
      chosen.current = true;
      unanswered.current.delete(outfit.id);
      apply({ type: 'worn', id: outfit.id });
      // The others stay in the pile, in case of a change of mind: wearing one overwrites its skip.
      Array.from(unanswered.current).forEach(skipQuietly);
      refreshWearCaches();
    },
    [apply, refreshWearCaches, skipQuietly],
  );

  /** Rejects when the wear is still there. */
  const undoWear = useCallback(
    async (outfit: Outfit) => {
      applySessionToken(sessionRef.current);
      await undoWearToday(outfit.id);
      refreshWearCaches();
      if (occasionRef.current === outfit.occasion) {
        chosen.current = false;
        unanswered.current.add(outfit.id);
        apply({ type: 'putOnTop', outfit });
      } else {
        start(outfit.occasion, [outfit]);
      }
    },
    [apply, refreshWearCaches, start],
  );

  const swapped = useCallback(
    (outfit: Outfit) => {
      const before = deckRef.current.cards;
      apply({ type: 'swapped', outfit });
      const kept = new Set(deckRef.current.cards.map((o) => o.id));
      before.filter((o) => !kept.has(o.id)).forEach((o) => skipQuietly(o.id));
      markStale();
    },
    [apply, markStale, skipQuietly],
  );

  const resume = useCallback(() => {
    chosen.current = false;
  }, []);

  return {
    deck,
    load,
    occasion,
    start,
    stop,
    resume,
    retry: fetchMore,
    discard,
    undoDiscard,
    wear,
    undoWear,
    swapped,
  };
}
