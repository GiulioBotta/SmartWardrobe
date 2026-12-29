'use client';

// Fork: the colours of a garment besides the main one (two-tone pieces, prints).
import { Check } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { otherColors } from '@/lib/garment-colors';
import { useClothingColors, useColorLabel } from '@/lib/hooks/use-translated-constants';
import { cn } from '@/lib/utils';

interface OtherColorsPickerProps {
  primary: string | null | undefined;
  value: string[];
  onChange: (value: string[]) => void;
}

export function OtherColorsPicker({ primary, value, onChange }: OtherColorsPickerProps) {
  const t = useTranslations('batchInbox.fields');
  const palette = useClothingColors();
  const colorLabel = useColorLabel();
  const selected = otherColors(primary, value);

  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">{t('otherColors')}</legend>
      <div className="-mx-2 flex flex-wrap">
        {palette
          .filter((color) => color.value !== primary)
          .map((color) => {
            const active = selected.includes(color.value);
            return (
              <button
                key={color.value}
                type="button"
                aria-label={color.name}
                aria-pressed={active}
                title={color.name}
                onClick={() =>
                  onChange(
                    active ? selected.filter((c) => c !== color.value) : [...selected, color.value],
                  )
                }
                className="flex h-11 w-11 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span
                  className={cn(
                    'flex h-7 w-7 items-center justify-center rounded-full border',
                    active && 'ring-2 ring-primary ring-offset-2 ring-offset-background',
                  )}
                  style={{ backgroundColor: color.hex }}
                >
                  {active && (
                    <Check aria-hidden className="h-4 w-4 rounded-full bg-background p-0.5 text-foreground" />
                  )}
                </span>
              </button>
            );
          })}
      </div>
      {/* The dots have no visible name, and a phone shows no tooltip. */}
      <p aria-live="polite" className="min-h-5 text-sm text-muted-foreground">
        {selected.map((color) => colorLabel(color)).join(', ')}
      </p>
    </fieldset>
  );
}
