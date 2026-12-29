'use client';

// Fork: every colour of a garment, the main one first.
import { colorSwatch } from '@/lib/colors';
import { colorList } from '@/lib/garment-colors';
import { useColorLabel } from '@/lib/hooks/use-translated-constants';

interface ColorDotsProps {
  primary: string | null | undefined;
  colors: string[] | null | undefined;
}

export function ColorDots({ primary, colors }: ColorDotsProps) {
  const colorLabel = useColorLabel();
  const all = colorList(primary, colors ?? []);
  if (all.length === 0) return null;

  return (
    <>
      <span aria-hidden className="flex shrink-0 gap-1">
        {all.map((color) => (
          <span
            key={color}
            data-testid="color-dot"
            className="h-4 w-4 rounded-full border"
            style={{ backgroundColor: colorSwatch(color) }}
          />
        ))}
      </span>
      <span className="min-w-0 break-words">{all.map((color) => colorLabel(color)).join(', ')}</span>
    </>
  );
}
