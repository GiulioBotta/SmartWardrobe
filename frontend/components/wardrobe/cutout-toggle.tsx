'use client';

// Fork: outfits show a garment without its background. When the cut went wrong (a sleeve gone with
// the wall), this puts the whole photo back.
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { getErrorMessage } from '@/lib/api';
import { useChoosePicture, useCutouts } from '@/lib/hooks/use-cutouts';

export function CutoutToggle({ itemId }: { itemId: string }) {
  const t = useTranslations('wearly.cutout');
  const cutout = useCutouts().find(itemId);
  const choose = useChoosePicture();
  if (!cutout) return null;
  return (
    <Button
      variant="link"
      className="h-11 px-0 underline"
      disabled={choose.isPending}
      onClick={() =>
        choose.mutate(
          { itemId, usePhoto: !cutout.use_photo },
          { onError: (error) => toast.error(getErrorMessage(error, t('failed'))) },
        )
      }
    >
      {cutout.use_photo ? t('useCutout') : t('usePhoto')}
    </Button>
  );
}
