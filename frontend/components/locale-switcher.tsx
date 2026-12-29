'use client';

import { useTransition } from 'react';
import { useLocale } from 'next-intl';
import { useRouter } from 'next/navigation';
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, type SupportedLocale } from '@/lib/i18n/locales';

// Fork: the globe button is gone; the languages are listed in the profile menu.
export function useChangeLocale(): (locale: SupportedLocale) => void {
  const currentLocale = useLocale();
  const router = useRouter();
  const [, startTransition] = useTransition();

  return (nextLocale) => {
    if (nextLocale === currentLocale) return;

    // The cookie is what the server reads on the next render, so it must be set before the
    // refresh. ProfileLocaleSync saves the new language to the profile once it renders.
    document.cookie = `${LOCALE_COOKIE}=${nextLocale};path=/;max-age=${LOCALE_COOKIE_MAX_AGE};SameSite=Lax`;

    startTransition(() => {
      router.refresh();
    });
  };
}
