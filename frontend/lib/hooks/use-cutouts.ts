'use client';

// Fork: the garments without their background (GARMENT_CUTOUTS_ENABLED), one map for the whole
// wardrobe, so that any screen can look up the pieces it shows.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from 'next-auth/react';
import { api } from '@/lib/api';
import { useFeatures } from '@/lib/hooks/use-features';
import { queryKeys } from '@/lib/hooks/query-keys';
import { useSetTokenIfAvailable } from '@/lib/hooks/use-session-token';

export interface Cutout {
  url: string;
  /** The user prefers the whole photo. */
  use_photo: boolean;
}

interface CutoutList {
  cutouts: Record<string, Cutout>;
}

const STALE_TIME = 5 * 60 * 1000;

export function useCutouts() {
  const { status } = useSession();
  useSetTokenIfAvailable();
  const features = useFeatures();
  const on = features.data?.garment_cutouts ?? false;
  const list = useQuery({
    queryKey: queryKeys.cutouts,
    queryFn: () => api.get<CutoutList>('/item-cutouts'),
    enabled: on && status !== 'loading',
    staleTime: STALE_TIME,
    retry: false,
    // The whole photos are shown instead.
    meta: { toastsOwnErrors: true },
  });
  const find = (itemId: string): Cutout | null => list.data?.cutouts[itemId] ?? null;
  return {
    find,
    urlFor: (itemId: string): string | null => {
      const cutout = find(itemId);
      return cutout && !cutout.use_photo ? cutout.url : null;
    },
    /** False until it is known whether there are cutouts, so that photos do not flash first. */
    settled: !features.isPending && (!on || !list.isPending),
  };
}

export function useChoosePicture() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ itemId, usePhoto }: { itemId: string; usePhoto: boolean }) =>
      api.patch(`/item-cutouts/${itemId}`, { use_photo: usePhoto }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.cutouts }),
  });
}
