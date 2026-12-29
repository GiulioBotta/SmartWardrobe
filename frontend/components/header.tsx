'use client';

// Fork: one quiet row, not a bar: where you are on the left, the profile on the right. It scrolls
// away with the page.
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLocale } from 'next-intl';
import { LogoMark } from '@/components/brand/logo-mark';
import { ProfileMenu } from '@/components/profile-menu';
import { dayTitle, useWeatherLine } from '@/components/today/today-heading';
import { APP_NAME } from '@/lib/brand';
import { useUserToday } from '@/lib/hooks/use-user';

/** "Giovedì 24 dicembre" and, when known, the weather. */
function TodayLine() {
  const locale = useLocale();
  const today = useUserToday()();
  const weather = useWeatherLine();
  return (
    <p className="min-w-0 truncate font-medium">
      {dayTitle(today, locale)}
      {weather && <span className="ml-3 font-normal">{weather}</span>}
    </p>
  );
}

export function Header() {
  const pathname = usePathname();
  // The swipe screen has a row of its own up there, and needs the height for the clothes.
  if (pathname === '/dashboard/swipe') return null;
  return (
    <header className="flex h-14 items-center justify-between gap-3 px-4 pt-2 sm:px-6 lg:px-8">
      {pathname === '/dashboard' ? (
        <TodayLine />
      ) : (
        <Link href="/dashboard" className="flex min-h-11 items-center gap-2 lg:invisible">
          <LogoMark size={28} />
          <span className="font-display text-xl">{APP_NAME}</span>
        </Link>
      )}
      <ProfileMenu />
    </header>
  );
}
