'use client';

// Fork: the outfit waiting on the home. Today's open proposals if there are any; on a day without
// a single one, answered ones included, the server is asked for three. That is one AI request a
// day: later proposals are asked for on the swipe screen, which picks these up too.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, getErrorMessage } from '@/lib/api';
import { queryKeys } from '@/lib/hooks/query-keys';
import type { OutfitListResponse } from '@/lib/hooks/use-outfits';
import { useSetTokenIfAvailable } from '@/lib/hooks/use-session-token';
import { MAX_PAGE_SIZE } from '@/lib/pagination';
import { splitAnswered } from '@/lib/swipe-deck';
import type { Outfit } from '@/lib/types';

/** answered: today's proposals were all worn or set aside · tooFew: no outfit can be built. */
export type ProposalPhase = 'loading' | 'ready' | 'answered' | 'tooFew' | 'failed';

/** What the server said about a failed suggestion, when it is worth showing. */
export function suggestionError(error: unknown): string | null {
  // getErrorMessage hides every 5xx, but on this endpoint a 503 says why the AI cannot answer
  // (daily quota used up, model not reachable).
  if (error instanceof ApiError && error.status === 503) return error.message;
  return getErrorMessage(error, '') || null;
}

const isTooFew = (error: unknown) => error instanceof ApiError && error.status === 400;

export function useTodayProposal({
  day,
  occasion,
  enabled,
}: {
  day: string;
  occasion: string;
  enabled: boolean;
}) {
  useSetTokenIfAvailable();
  const queryClient = useQueryClient();
  const filters = { source: 'on_demand', date_from: day, date_to: day };
  const list = useQuery({
    queryKey: queryKeys.outfits.list(filters, 1, MAX_PAGE_SIZE),
    queryFn: () =>
      api.get<OutfitListResponse>('/outfits', {
        params: { ...filters, page: '1', page_size: String(MAX_PAGE_SIZE) },
      }),
    enabled,
    meta: { toastsOwnErrors: true },
  });
  // Coming back from the swipe screen, the cached list still has the outfits discarded there.
  const outdated = list.isStale && list.isFetching && !list.isFetchedAfterMount;
  const none = enabled && !outdated && list.data?.outfits.length === 0;

  const suggestion = useQuery({
    queryKey: queryKeys.todayProposals(day),
    queryFn: async () => {
      const outfits = await api.post<Outfit[]>('/outfits/suggest-options', { occasion, include_items: [] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.outfits.all });
      return outfits;
    },
    enabled: none,
    // A request costs quota: once per day, and again only from the retry button. With too few
    // clothes the server refuses before asking the AI, and some may have been added since.
    retry: false,
    retryOnMount: (query) => isTooFew(query.state.error),
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    meta: { toastsOwnErrors: true },
  });

  const outfits = none ? (suggestion.data ?? []) : (list.data?.outfits ?? []);
  const { open } = splitAnswered(outfits);
  // The occasion used every day first, then whatever else is still open.
  const proposals = [...open.filter((o) => o.occasion === occasion), ...open.filter((o) => o.occasion !== occasion)];

  let phase: ProposalPhase;
  let error: unknown = null;
  if (list.isError && !list.data) {
    phase = 'failed';
    error = list.error;
  } else if (!enabled || !list.data || outdated || (none && suggestion.isFetching)) {
    phase = 'loading';
  } else if (none && suggestion.isError) {
    error = suggestion.error;
    phase = isTooFew(error) ? 'tooFew' : 'failed';
  } else if (none && suggestion.isPending) {
    phase = 'loading';
  } else {
    phase = proposals.length > 0 ? 'ready' : 'answered';
  }

  // For when something else is worn. Called before that is saved: joins the request that is still
  // preparing proposals, which would otherwise arrive later and stay open.
  const toSetAside = async (): Promise<Outfit[]> => {
    if (queryClient.isFetching({ queryKey: queryKeys.todayProposals(day) }) === 0) return proposals;
    return (await suggestion.refetch({ cancelRefetch: false })).data ?? [];
  };

  return {
    outfit: phase === 'ready' ? proposals[0] : null,
    toSetAside,
    open: proposals,
    phase,
    message: error ? suggestionError(error) : null,
    retry: () => void (list.isError ? list.refetch() : suggestion.refetch()),
  };
}
