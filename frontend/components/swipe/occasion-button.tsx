'use client';

// Fork: the occasion the proposals are for, and the way to change it.
import { useState } from 'react';
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { OccasionChips } from '@/components/shared/occasion-chips';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useOccasionLabel } from '@/lib/hooks/use-translated-constants';

interface OccasionButtonProps {
  occasion: string;
  extraOccasions: readonly (string | null | undefined)[];
  disabled: boolean;
  onChange: (occasion: string) => void;
}

export function OccasionButton({ occasion, extraOccasions, disabled, onChange }: OccasionButtonProps) {
  const t = useTranslations('swipe');
  const occasionLabel = useOccasionLabel();
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="h-11 gap-1 px-3" disabled={disabled}>
          {occasionLabel(occasion)}
          <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-serif text-xl font-normal">{t('occasion')}</DialogTitle>
          <DialogDescription>{t('occasionHint')}</DialogDescription>
        </DialogHeader>
        <OccasionChips
          selected={occasion}
          extraOccasions={extraOccasions}
          onSelect={(next) => {
            setOpen(false);
            if (next !== occasion) onChange(next);
          }}
        />
        <FiltersLink />
      </DialogContent>
    </Dialog>
  );
}

/** The other way to get proposals: a form with filters and pieces that must be in the outfit. */
export function FiltersLink() {
  const t = useTranslations('swipe');
  return (
    <Link
      href="/dashboard/suggest"
      className="inline-flex min-h-11 items-center justify-center text-sm text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground"
    >
      {t('filters')}
    </Link>
  );
}
