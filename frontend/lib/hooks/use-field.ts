'use client';

// Fork: paints the whole dashboard in an outfit's colour while a screen shows one (.field in
// globals.css). On <html>, because the page's frame is drawn above the screen that knows the colour.
import { useEffect } from 'react';
import type { FieldColor } from '@/lib/outfit-color';

export function useField(color: FieldColor | null): void {
  const light = color?.light;
  const dark = color?.dark;
  useEffect(() => {
    const root = document.documentElement;
    if (!light || !dark) {
      root.removeAttribute('data-field');
      return;
    }
    root.style.setProperty('--field-light', light);
    root.style.setProperty('--field-dark', dark);
    root.setAttribute('data-field', '');
  }, [light, dark]);
  // Apart from the effect above, so that going from one colour to the next does not pass through
  // the plain page.
  useEffect(() => () => document.documentElement.removeAttribute('data-field'), []);
}
