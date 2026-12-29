'use client';

// Fork: the avatar, and behind it everything that is not Oggi, Armadio or Outfit: the pages that
// do not fit in the phone's bottom bar, theme, language, sign out.
import { useState } from 'react';
import Link from 'next/link';
import { Check, ChevronDown, Globe, LogOut, Moon, Sun } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { signOut } from 'next-auth/react';
import { useTheme } from 'next-themes';
import { useChangeLocale } from '@/components/locale-switcher';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/lib/hooks/use-auth';
import { useAuthConfig } from '@/lib/hooks/use-auth-config';
import { LOCALE_METADATA, SUPPORTED_LOCALES, type SupportedLocale } from '@/lib/i18n/locales';
import { useNavigation } from '@/lib/navigation';
import { cn } from '@/lib/utils';

const ROW = 'min-h-11 gap-3 px-3 text-base';

function initials(name?: string | null): string {
  if (!name) return '?';
  return name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

export function ProfileMenu() {
  const t = useTranslations('nav');
  const tMenu = useTranslations('wearly.nav');
  const { user } = useAuth();
  const { theme, setTheme } = useTheme();
  const authConfig = useAuthConfig();
  const { more } = useNavigation();
  const locale = useLocale() as SupportedLocale;
  const changeLocale = useChangeLocale();
  const [languages, setLanguages] = useState(false);

  const handleLogout = () => {
    // The proxy session outlives the NextAuth one, so /auth/logout has to end it too or /login
    // would sign the user straight back in. A config that failed to load takes this path as
    // well, because /auth/logout also works without a proxy. The route clears the session
    // cookies itself; a client signOut first would tell every tab, and one of them could sign
    // back in through the still-live proxy session before the proxy logout.
    if (authConfig.data?.forward_auth !== false) {
      window.location.assign('/auth/logout');
      return;
    }
    signOut({ callbackUrl: '/login' });
  };

  return (
    <DropdownMenu onOpenChange={() => setLanguages(false)}>
      <DropdownMenuTrigger
        aria-label={tMenu('profile')}
        className="-mr-1.5 flex h-11 w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Avatar className="h-8 w-8">
          <AvatarImage src={user?.avatar_url || ''} alt="" />
          <AvatarFallback className="bg-primary text-sm text-primary-foreground">{initials(user?.display_name)}</AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[calc(100dvh-6rem)] w-64 overflow-y-auto rounded-xl p-1.5">
        <p className="truncate px-3 py-2 font-semibold">{user?.display_name || t('userFallback')}</p>
        {more.map((entry) => (
          <DropdownMenuItem key={entry.key} asChild className={cn(ROW, 'lg:hidden')}>
            <Link href={entry.href}>
              <entry.icon className="h-5 w-5" aria-hidden="true" />
              {entry.name}
            </Link>
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem className={ROW} onSelect={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
          <Sun className="h-5 w-5 dark:hidden" aria-hidden="true" />
          <Moon className="hidden h-5 w-5 dark:block" aria-hidden="true" />
          {t('toggleTheme')}
        </DropdownMenuItem>
        <DropdownMenuItem
          className={ROW}
          aria-expanded={languages}
          onSelect={(event) => {
            event.preventDefault();
            setLanguages((shown) => !shown);
          }}
        >
          <Globe className="h-5 w-5" aria-hidden="true" />
          {t('changeLanguage')}
          <ChevronDown className={cn('ml-auto h-4 w-4 transition-transform', languages && 'rotate-180')} aria-hidden="true" />
        </DropdownMenuItem>
        {languages &&
          SUPPORTED_LOCALES.map((value) => (
            <DropdownMenuItem key={value} lang={value} className={cn(ROW, 'pl-11')} onSelect={() => changeLocale(value)}>
              {LOCALE_METADATA[value].nativeName}
              {value === locale && <Check className="ml-auto h-4 w-4" aria-hidden="true" />}
            </DropdownMenuItem>
          ))}
        <DropdownMenuItem className={ROW} onSelect={handleLogout}>
          <LogOut className="h-5 w-5" aria-hidden="true" />
          {t('signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
