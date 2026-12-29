'use client';

// Fork: the phone's bottom bar, Oggi · Armadio · Outfit. Everything else is in the profile menu.
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { isActive, useNavigation } from '@/lib/navigation';
import { cn } from '@/lib/utils';

export function MobileNav() {
  const pathname = usePathname();
  const { primary } = useNavigation();

  return (
    // Dark in both themes, so that it stays put while the page behind it changes colour.
    <nav className="fixed inset-x-0 bottom-0 z-50 border-t border-white/10 bg-ink pb-[var(--safe-bottom)] text-white lg:hidden">
      <div className="flex h-16 items-stretch justify-around">
        {primary.map((item) => {
          const active = isActive(item.href, pathname);
          return (
            <Link
              key={item.key}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex min-w-20 items-center justify-center px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white',
                active ? 'font-semibold' : 'text-white/70 hover:text-white',
              )}
            >
              {item.name}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
